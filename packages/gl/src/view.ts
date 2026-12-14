// svertikGL's view: a <canvas> that paints the engine's frames with the GPU, through three.js's WebGPU renderer.
// WebGPU only: where the browser has none it doesn't start (three would fall back to WebGL2, which svertikGL is not
// written or tested for), and whoever asked paints as SVG. An orthographic camera on the frame's viewBox, with y
// pointing down as in SVG.
import { parseColor, type Geometry, type Shape } from '@svertik/engine';
import { Color, LinearSRGBColorSpace, OrthographicCamera, Scene } from 'three';
import { BasicNodeLibrary, Renderer, WebGPUBackend, type WebGPURenderer } from 'three/webgpu';
import { createFilters, mapKey, type Blend, type MaskMeshes } from './filters';
import { onImage } from './image';
import { readFlockPlaces, stepFlock } from './flock';
import { stepParticles } from './particles';
import { stepRopes } from './ropes';
import { stepGrowth } from './growth';
import { tuning } from './tuning';
import { createPainter, type Painter, type PainterStats } from './painter';

export interface GLView {
  /**
   * Paints a frame. Shapes with a `local` (an engine made with `{ locals: true }`) are kept between frames while
   * they only move. Returns how long building and submitting it took (ms), and how many shapes were kept or built.
   */
  render(geo: Geometry): { ms: number } & PainterStats;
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
  dispose(): void;
}

export interface GLViewOptions {
  /** Clear colour when the frame has no background (default: transparent). */
  clear?: string;
  /** To look for a fault in the filters: `off` paints without them, `raw` paints their groups apart but runs none. */
  filters?: 'off' | 'raw' | 'direct' | 'tint';
  /** Choices under trial (see tuning.ts). */
  fastNoise?: boolean;
  wavePieces?: number;
}

export async function createGLView(canvas: HTMLCanvasElement, options: GLViewOptions = {}): Promise<GLView> {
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
  const scene = new Scene();
  const camera = new OrthographicCamera(0, 1, 0, 1, -1000, 1000);
  const painter = createPainter();
  scene.add(painter.group);
  const filters = createFilters(renderer, options.filters && options.filters !== 'off' ? options.filters : null);
  // What draws each mask in use (its shapes come apart from the frame's): a painter each, kept while it is used.
  const maskPainters = new Map<string, Painter>();
  let width = 0, height = 0;

  const resize = (pixels?: { width: number; height: number }) => {
    const rect = pixels ?? canvas.getBoundingClientRect();
    width = Math.max(1, Math.round(rect.width));
    height = Math.max(1, Math.round(rect.height));
    renderer.setPixelRatio(pixels ? 1 : Math.min(2, globalThis.devicePixelRatio || 1));
    renderer.setSize(width, height, false);
  };
  resize();

  // A picture that arrives is painted without waiting for the next frame (a still scene has none).
  let last: Geometry | null = null;
  const view: GLView = {
    render(geo) {
      last = geo;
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
      const stats = painter.update(geo, scale);
      // The simulations the frame reads take their steps first (flock.ts).
      for (const flock of painter.flocks) stepFlock(flock, (node) => { void renderer.compute(node as never); });
      // (Where the copies are now, for the Swarms that others avoid: read back without waiting.)
      readFlockPlaces(painter.flocks, (buffer) => renderer.getArrayBufferAsync(buffer as never));
      for (const particles of painter.particles) stepParticles(particles, (node) => { void renderer.compute(node as never); });
      for (const sim of painter.marbles) sim.run((node) => { void renderer.compute(node as never); });
      for (const growth of painter.growths) stepGrowth(growth, (node) => { void renderer.compute(node as never); });
      for (const ropes of painter.ropes) stepRopes(ropes, (node) => { void renderer.compute(node as never); });
      // With filters or masks, the frame is painted in pieces (see filters.ts); without, at once.
      const meshes = painter.group.children;
      const wrapsOf = (list: readonly { userData: Record<string, unknown> }[]) => list.map((mesh) => mesh.userData.wrap as string[]);
      const wraps = wrapsOf(meshes);
      const grouped = options.filters !== 'off' && wraps.some((w) => w.length);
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
              maskPainters.set(key, (own = createPainter(`${key}/`)));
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
      if (grouped) filters.render(scene, camera, meshes, wraps, geo.filters ?? {}, scale, [camera.left, camera.top, camera.right - camera.left, camera.bottom - camera.top], masks, blends);
      else renderer.render(scene, camera);
      return { ms: performance.now() - t0, ...stats };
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
      painter.dispose();
      for (const own of maskPainters.values()) own.dispose();
      filters.dispose();
      renderer.dispose();
    },
  };
  const arrived = onImage(() => { if (last) view.render(last); });
  return view;
}
