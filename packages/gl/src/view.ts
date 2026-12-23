// svertikGL's view: a <canvas> that paints the engine's frames with the GPU, through three.js's WebGPU renderer.
// WebGPU only: where the browser has none it doesn't start (three would fall back to WebGL2, which svertikGL is not
// written or tested for), and whoever asked paints as SVG. An orthographic camera on the frame's viewBox, with y
// pointing down as in SVG.
import { createSubmissions } from './submission';
import { parseColor, type Geometry, type Shape } from '@svertik/engine';
import { Color, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, LinearSRGBColorSpace, OrthographicCamera, Scene } from 'three';
import { keepPerspective } from './projection';
import { BasicNodeLibrary, Renderer, RenderTarget, WebGPUBackend, type WebGPURenderer } from 'three/webgpu';
import { createFilters, mapKey, type Blend, type MaskMeshes, SMOOTHED } from './filters';
import { useHeights, type HeightMap } from './height';
import { onImage } from './image';
import { readFlockPlaces, stepFlock } from './flock';
import { stepFall } from './fall';
import { stepParticles } from './particles';
import { stepRopes } from './ropes';
import { createSolver } from './fields';
import { solveFieldsWith } from './inflate';
import { createCopies } from './copies';
import { tuning } from './tuning';
import { createCrew, createPainter, type Painter, type PainterStats } from './painter';

export interface GLView {
  /**
   * Paints a frame. Shapes with a `local` (an engine made with `{ locals: true }`) are kept between frames while
   * they only move. Returns how long building and submitting it took (ms), and how many shapes were kept or built.
   */
  render(geo: Geometry): { ms: number; /** See GLViewOptions.patient. */ behind: boolean } & PainterStats;
  /**
   * The canvas's size in CSS px (it follows its element by default; call after a layout change). With `pixels`,
   * exactly that many, whatever the element or the screen: for frames that are read back (video).
   */
  resize(pixels?: { width: number; height: number }): void;
  /**
   * Where the copies of the last frame's GPU simulations are (Swarm): per Swarm id, x, y and heading (a unit
   * vector) for each copy, in its object's own coordinates. Read back from the GPU, so it takes a moment.
   */
  flocks(): Promise<Map<string, Float32Array>>;
  /**
   * Whether the next frames are moments looked for (a playhead dragged, the page's scroll) instead of the scene
   * playing on: a Marble then keeps its states in the GPU's memory, so it goes back as well as forwards.
   */
  scrub(on: boolean): void;
  dispose(): void;
}

export interface GLViewOptions {
  /** Clear colour when the frame has no background (default: transparent). */
  clear?: string;
  /** To look for a fault in the filters: `off` paints without them, `raw` paints their groups apart but runs none. */
  filters?: 'off' | 'raw' | 'direct' | 'tint';
  /**
   * A simulation started again far from its start (an effect before it changed, a jump in time) catches up over
   * several frames instead of holding the first one: paint again while `render` says it is `behind`.
   */
  patient?: boolean;
  /** Choices under trial (see tuning.ts). */
  fastNoise?: boolean;
  wavePieces?: number;
  /** Pixels painted per CSS px, at most (2 by default): fewer, less work for the GPU (a phone). */
  pixelRatio?: number;
}

/** How many pixels an object read as a height takes across its longest side: at least when it is laid on a drawing, and at most. */
const HEIGHT_LEAST = 1024, HEIGHT_MOST = 2048;

/** (In half floats: a light follows the steps of eight bits. With its softer levels, which Relief reads.) */
function heightTarget(width: number, height: number): RenderTarget {
  const t = new RenderTarget(width, height, { ...SMOOTHED, depthBuffer: true, stencilBuffer: true, type: HalfFloatType });
  t.texture.generateMipmaps = true;
  t.texture.minFilter = LinearMipmapLinearFilter;
  t.texture.magFilter = LinearFilter;
  return t;
}

export async function createGLView(canvas: HTMLCanvasElement, options: GLViewOptions = {}): Promise<GLView> {
  keepPerspective();
  tuning.fastNoise = !!options.fastNoise;
  tuning.wavePieces = options.wavePieces && options.wavePieces >= 2 ? options.wavePieces : 8;
  // WebGPURenderer without its WebGL2 fallback and with only the basic materials (all svertikGL draws with): built
  // from three's sources, the rest of three is left out of the download.
  const parameters = { canvas, antialias: true, alpha: true, stencil: true };
  const renderer = new Renderer(new WebGPUBackend(parameters), parameters) as WebGPURenderer;
  renderer.library = new BasicNodeLibrary();
  (renderer as { isWebGPURenderer?: boolean }).isWebGPURenderer = true;
  // No colour conversion on output: colours arrive in sRGB and blend there, as in SVG (see meshes.ts).
  renderer.outputColorSpace = LinearSRGBColorSpace;
  await renderer.init();
  if (!(renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend) {
    renderer.dispose();
    throw new Error('svertikGL needs WebGPU');
  }
  tuning.compute = true;
  const frame = createSubmissions((renderer.backend as unknown as { device: unknown }).device, () => renderer.getRenderTarget() === null);
  const scene = new Scene();
  const camera = new OrthographicCamera(0, 1, 0, 1, -1000, 1000);
  // (The Swarms it runs, for the painters that draw the same copies again.)
  const crew = createCrew();
  const painter = createPainter('', crew);
  scene.add(painter.group);
  const filters = createFilters(renderer, options.filters && options.filters !== 'off' ? options.filters : null);
  // What draws each mask in use (its shapes come apart from the frame's): a painter each, kept while it is used.
  const maskPainters = new Map<string, Painter>();
  let width = 0, height = 0;

  /** What paints a drawing: its scene and camera, its painter, and those of the masks and maps it uses. */
  interface Painting { scene: Scene; camera: OrthographicCamera; painter: Painter; maskPainters: Map<string, Painter> }
  /** Paints what `painter` has laid out of `geo` on the canvas, or on the picture `into`. With filters or masks it goes in pieces (see filters.ts); without, at once. */
  const paint = (geo: Pick<Geometry, 'viewBox' | 'filters'>, { scene, camera, painter, maskPainters }: Painting, scale: number, view: [number, number, number, number], into: RenderTarget | null, stats: PainterStats) => {
    const meshes = painter.group.children;
    const wrapsOf = (list: readonly { userData: Record<string, unknown> }[]) => list.map((mesh) => mesh.userData.wrap as string[]);
    const wraps = wrapsOf(meshes);
    const grouped = options.filters !== 'off' && (wraps.some((w) => w.length) || meshes.some((mesh) => mesh.userData.glass));
    const blends = new Map<string, Blend>(painter.blends);
    // The masks the frame uses, and those that those use.
    const masks = new Map<string, MaskMeshes>();
    const need = (list: readonly string[][]) => {
      for (const wrap of list) for (const id of wrap) {
        // What a mask draws, and the other objects its filters read as maps (Displace › Map › Object).
        const drawings: [string, Shape[]][] = [];
        const def = geo.filters?.[id]?.mask;
        if (def) drawings.push([id, def.shapes]);
        geo.filters?.[id]?.steps?.forEach((s, i) => { if (s.map) drawings.push([mapKey(id, i), s.map]); });
        for (const [key, shapes] of drawings) {
          if (masks.has(key)) continue;
          let own = maskPainters.get(key);
          if (!own) {
            maskPainters.set(key, (own = createPainter(`${key}/`, crew)));
            scene.add(own.group);
          }
          const made = own.update({ viewBox: geo.viewBox, shapes, filters: geo.filters }, scale);
          stats.built += made.built;
          stats.kept += made.kept;
          for (const [k, blend] of own.blends) blends.set(k, blend);
          const drawn = [...own.group.children], inner = wrapsOf(drawn);
          masks.set(key, { meshes: drawn, wraps: inner });
          need(inner);
        }
      }
    };
    if (grouped) need(wraps);
    for (const [id, own] of maskPainters) {
      if (masks.has(id)) continue;
      scene.remove(own.group);
      own.dispose();
      maskPainters.delete(id);
    }
    if (grouped) filters.render(scene, camera, meshes, wraps, geo.filters ?? {}, scale, view, masks, blends, into);
    else {
      if (into) renderer.setRenderTarget(into);
      renderer.render(scene, camera);
      if (into) renderer.setRenderTarget(null);
    }
  };

  // Relief › Height › Object: what paints each object read as a height, on a picture of its own, kept while it is used.
  interface Height extends Painting { target: RenderTarget }
  const heights = new Map<string, Height>();
  const dropHeight = (key: string, h: Height) => {
    h.painter.dispose();
    for (const own of h.maskPainters.values()) own.dispose();
    h.target.dispose();
    heights.delete(key);
  };
  /** The sides a height's picture comes in: few, so that one that grows or turns keeps the same while it can. */
  const side = (n: number) => 2 ** Math.ceil(Math.log2(Math.min(HEIGHT_MOST, Math.max(16, n))));
  const paintHeights = (geo: Geometry, scale: number) => {
    useHeights(null);
    for (const [key, h] of heights) if (!geo.heights?.[key]) dropHeight(key, h);
    if (!geo.heights) return;
    const maps = new Map<string, HeightMap>();
    renderer.setClearColor(0x000000, 0);
    for (const [key, { shapes, box }] of Object.entries(geo.heights)) {
      const [x, y, w, h] = box, longest = Math.max(w, h);
      // As sharp as it is seen where it stays in the document; laid on a drawing, which may be larger than it, at least HEIGHT_LEAST across.
      const sharp = Math.min(HEIGHT_MOST / longest, key.endsWith(':local') ? Math.max(scale, HEIGHT_LEAST / longest) : scale);
      const across = side(w * sharp), down = side(h * sharp);
      let held = heights.get(key);
      if (held && (held.target.width !== across || held.target.height !== down)) { held.target.dispose(); held.target = heightTarget(across, down); }
      if (!held) {
        const own = createPainter(`${key}/`), where = new Scene();
        where.add(own.group);
        heights.set(key, (held = { scene: where, camera: new OrthographicCamera(0, 1, 0, 1, -1000, 1000), painter: own, maskPainters: new Map(), target: heightTarget(across, down) }));
      }
      const view: [number, number, number, number] = [x, y, across / sharp, down / sharp];
      const { camera, painter } = held;
      camera.left = x; camera.right = x + view[2]; camera.top = y; camera.bottom = y + view[3];
      camera.updateProjectionMatrix();
      const drawn = { viewBox: view, shapes, filters: geo.filters };
      const stats = painter.update(drawn, sharp);
      paint(drawn, held, sharp, view, held.target, stats);
      maps.set(key, { texture: held.target.texture, box, part: [(w * sharp) / across, (h * sharp) / down], texels: [w * sharp, h * sharp] });
    }
    useHeights(maps);
  };

  const resize = (pixels?: { width: number; height: number }) => {
    const rect = pixels ?? canvas.getBoundingClientRect();
    width = Math.max(1, Math.round(rect.width));
    height = Math.max(1, Math.round(rect.height));
    renderer.setPixelRatio(pixels ? 1 : Math.min(options.pixelRatio || 2, globalThis.devicePixelRatio || 1));
    renderer.setSize(width, height, false);
  };
  resize();

  // A picture that arrives is painted without waiting for the next frame (a still scene has none).
  let last: Geometry | null = null;
  // The surfaces asked for while a picture is prepared are solved before anything is painted with them.
  const fields = createSolver((nodes) => { void renderer.compute(nodes as never); }), paintNow = renderer.render.bind(renderer);
  renderer.render = ((...args: Parameters<typeof paintNow>) => { fields.flush(); return paintNow(...args); }) as typeof renderer.render;
  let scrubbing = false;
  const copies = createCopies(renderer);
  const view: GLView = {
    scrub(on) { scrubbing = on; },
    render(geo) {
      frame.begin();
      try {
      last = geo;
      tuning.scrubbing = scrubbing;
      tuning.patient = !!options.patient;
      tuning.behind = false;
      fields.begin();
      solveFieldsWith(fields);
      const t0 = performance.now();
      // The viewBox fitted into the canvas without distortion (as SVG's xMidYMid meet).
      const [vx, vy, vw, vh] = geo.viewBox;
      const fit = Math.min(width / Math.max(1e-6, vw), height / Math.max(1e-6, vh));
      const halfW = width / fit / 2, halfH = height / fit / 2;
      const cx = vx + vw / 2, cy = vy + vh / 2;
      // top < bottom: y grows downwards, as in the document.
      camera.left = cx - halfW; camera.right = cx + halfW; camera.top = cy - halfH; camera.bottom = cy + halfH;
      camera.updateProjectionMatrix();
      const background = geo.background ?? options.clear;
      const rgba = background ? parseColor(background) : null;
      if (rgba) renderer.setClearColor(new Color().setRGB(rgba[0] / 255, rgba[1] / 255, rgba[2] / 255, LinearSRGBColorSpace), rgba[3]);
      else renderer.setClearColor(0x000000, 0);
      const scale = fit * renderer.getPixelRatio();
      // The objects Reliefs read as a height go first, each on a picture of its own.
      const clear = rgba ? ([renderer.getClearColor(new Color()), rgba[3]] as const) : null;
      paintHeights(geo, scale);
      if (clear) renderer.setClearColor(clear[0], clear[1]); else renderer.setClearColor(0x000000, 0);
      const stats = painter.update(geo, scale);
      // The simulations the frame reads take their steps first (flock.ts).
      for (const flock of painter.flocks) stepFlock(flock, (node) => { void renderer.compute(node as never); });
      // (Where the copies are now, for the Swarms that others avoid: read back without waiting.)
      readFlockPlaces(painter.flocks, (buffer) => renderer.getArrayBufferAsync(buffer as never));
      for (const fall of painter.falls) stepFall(fall, (node) => { void renderer.compute(node as never); });
      for (const particles of painter.particles) stepParticles(particles, (node) => { void renderer.compute(node as never); });
      for (const sim of painter.marbles) sim.run((node) => { void renderer.compute(node as never); }, renderer, copies);
      for (const ropes of painter.ropes) stepRopes(ropes, (node) => { void renderer.compute(node as never); });
      paint(geo, { scene, camera, painter, maskPainters }, scale, [camera.left, camera.top, camera.right - camera.left, camera.bottom - camera.top], null, stats);
      return { ms: performance.now() - t0, behind: tuning.behind, ...stats };
      } finally { frame.end(); }
    },
    resize: (pixels) => resize(pixels),
    async flocks() {
      const out = new Map<string, Float32Array>();
      for (const flock of [...painter.flocks]) {
        try { out.set(flock.key, new Float32Array(await renderer.getArrayBufferAsync(flock.state.value))); } catch { /* not this time */ }
      }
      return out;
    },
    dispose() {
      arrived();
      last = null;
      solveFieldsWith(null);
      fields.dispose();
      painter.dispose();
      for (const [key, h] of heights) dropHeight(key, h);
      for (const own of maskPainters.values()) own.dispose();
      filters.dispose();
      renderer.dispose();
    },
  };
  const arrived = onImage(() => { if (last) view.render(last); });
  return view;
}
