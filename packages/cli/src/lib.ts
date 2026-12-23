// svertik without a browser: read projects, draw them to SVG or PNG and describe the effects.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createRequire, registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import { Window } from 'happy-dom';
import {
  attachSources,
  BakeError,
  bakeSimulation,
  builtins,
  createEngine,
  effectDescriptions,
  fontKey,
  hasFont,
  sceneFonts,
  loadFonts,
  initKernels,
  isScene,
  missingSources,
  registerFont,
  sampleScene,
  sceneDuration,
  sceneTrailWindow,
  walkNodes,
  setPictureReader,
  shapeDescriptions,
  shapes,
  type ModifierInstance,
  type Pixels,
  type SceneNode,
  type SceneV1,
} from '@svertik/engine';

// The SVG importer uses DOMParser: in Node, happy-dom's.
const g = globalThis as unknown as { DOMParser?: unknown };
g.DOMParser ??= new Window().DOMParser;

const require = createRequire(import.meta.url);
const engine = createEngine(builtins);
// The heavy kernels (WebAssembly), when they are there: the scenes with Metaball go several times
// faster. If they cannot be read, the engine uses its versions in TypeScript (same drawing).
await initKernels();

// Pictures as pixels (Field › Image reads their brightness): a data: URL or a file, drawn by resvg at its own size.
function pictureSize(bytes: Buffer): [number, number] | null {
  // PNG: width and height in its header.
  if (bytes.length > 24 && bytes.readUInt32BE(0) === 0x89504e47) return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  // JPEG: the first start-of-frame marker.
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    for (let i = 2; i + 9 < bytes.length;) {
      if (bytes[i] !== 0xff) { i++; continue; }
      const marker = bytes[i + 1]!, length = bytes.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return [bytes.readUInt16BE(i + 7), bytes.readUInt16BE(i + 5)];
      i += 2 + length;
    }
  }
  return null;
}
const pictures = new Map<string, Pixels | null>();
setPictureReader((href) => {
  if (pictures.has(href)) return pictures.get(href)!;
  let out: Pixels | null = null;
  try {
    const m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(href);
    const bytes = m ? Buffer.from(m[2] ? m[3]! : decodeURIComponent(m[3]!), m[2] ? 'base64' : 'utf8') : existsSync(href) ? readFileSync(href) : null;
    const size = bytes && pictureSize(bytes);
    if (bytes && size && size[0] > 0 && size[1] > 0) {
      const [w, h] = size;
      const url = m ? href : `data:image/${bytes[0] === 0x89 ? 'png' : 'jpeg'};base64,${bytes.toString('base64')}`;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><image href="${url}" width="${w}" height="${h}"/></svg>`;
      const image = new Resvg(svg).render();
      out = { data: new Uint8Array(image.pixels), width: image.width, height: image.height };
    }
  } catch { out = null; }
  pictures.set(href, out);
  return out;
});

/** The bundled text fonts: Commit Mono regular and bold. */
export async function registerBundledFonts() {
  for (const weight of [400, 700]) {
    const key = fontKey('Commit Mono', weight);
    if (hasFont(key)) continue;
    const b = readFileSync(require.resolve(`@fontsource/commit-mono/files/commit-mono-latin-${weight}-normal.woff`));
    await registerFont(key, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
  }
}

/** Downloads from Fontsource the fonts the scene's texts use, as the editor does; says which couldn't be had (their texts come out in Commit Mono). */
export async function registerSceneFonts(scene: SceneV1): Promise<string[]> {
  await loadFonts(scene);
  return [...new Set(sceneFonts(scene).filter((f) => !hasFont(f.key)).map((f) => f.family))];
}

/** Registers a font of your own (in case the project uses a system font): name=path. */
export async function registerFontFile(spec: string) {
  const [name, path] = spec.split('=');
  if (!name || !path) throw new Error(`--font expects name=path ("${spec}")`);
  const b = readFileSync(path);
  await registerFont(name, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
}

export interface Loaded {
  scene: SceneV1;
  name: string;
}

/**
 * A project's JSON (or a bare scene's) or an SVG (which becomes an object without effects). SVGs the project
 * keeps outside (`href`) are read next to the file.
 */
/**
 * A svertikJS script (.js, .mjs, .ts): runs it and takes its default export, a `scene(…)` (or a SceneV1, or
 * a function returning either). `@svertik/js` resolves to the CLI's own copy, wherever the script lives.
 */
export async function loadScript(fileName: string): Promise<Loaded & { warnings: string[] }> {
  shareSvertikJS();
  const mod = (await import(pathToFileURL(resolve(fileName)).href)) as { default?: unknown };
  let value = mod.default;
  if (typeof value === 'function') value = await (value as () => unknown)();
  const name = fileName.replace(/^.*[\\/]/, '').replace(/\.(m?[jt]s)$/i, '');
  if (value && typeof (value as { build?: unknown }).build === 'function') {
    const { scene, warnings } = (value as { build: () => { scene: SceneV1; warnings: string[] } }).build();
    return { scene, name, warnings };
  }
  if (isScene(value)) return { scene: value, name, warnings: [] };
  throw new Error(`${fileName} must export default a scene (export default scene({ … }, …))`);
}
let shared = false;
function shareSvertikJS() {
  if (shared) return;
  shared = true;
  const url = import.meta.resolve('@svertik/js');
  registerHooks({ resolve: (specifier, context, next) => (specifier === '@svertik/js' ? { url, shortCircuit: true } : next(specifier, context)) });
}

export function loadInput(text: string, fileName: string): Loaded {
  const base = fileName.replace(/^.*[\\/]/, '').replace(/\.(json|svg)$/i, '');
  if (/<svg[\s>]/i.test(text) && !/^\s*\{/.test(text)) {
    return { scene: { version: 1, objects: [{ kind: 'object', id: 'object-1', name: `${base}.svg`, source: text, stack: [] }] }, name: base };
  }
  const data = JSON.parse(text) as { svertik?: string; name?: string; scene?: unknown; canvas?: string };
  const scene = data.svertik === 'project' ? data.scene : data;
  if (!isScene(scene)) throw new Error(`${fileName} is neither an svertik project nor an SVG`);
  // Projects from before scene.background kept it as the editor's canvas colour.
  if (data.svertik === 'project' && data.canvas && !scene.background) scene.background = data.canvas;
  const missing = missingSources(scene);
  if (!missing.length) return { scene, name: data.name ?? base };
  const files = new Map<string, string>();
  for (const href of missing) {
    const path = resolve(dirname(fileName), href);
    if (!existsSync(path)) throw new Error(`${fileName} uses ${href}, which is not next to it (${path})`);
    files.set(href, readFileSync(path, 'utf8'));
  }
  return { scene: attachSources(scene, files), name: data.name ?? base };
}

/**
 * The scene with its Gravity and Physics baked (each that can be: those of soft bodies, and a Gravity inside a group
 * with Physics, stay as they are), and a line about each. `apart`: each in a file named after it.
 */
export async function bakeScene(scene: SceneV1, options: { seconds?: number; samples?: number; effect?: string; apart?: string } = {}): Promise<{ scene: SceneV1; done: string[] }> {
  await initKernels();
  const ids: string[] = [], find = (stack: ModifierInstance[]) => { for (const m of stack) { if ((m.type === 'gravity' || m.type === 'physics') && m.enabled !== false && (!options.effect || m.id === options.effect)) ids.push(m.id); find(m.children ?? []); } };
  for (const { node } of walkNodes(scene.objects)) find(node.stack);
  if (!ids.length) throw new Error(options.effect ? `there is no Gravity or Physics "${options.effect}"` : 'there is no Gravity or Physics to bake');
  const length = sceneDuration(scene), seconds = options.seconds ?? (scene.animation?.infinite ? Math.min(10, length) : length);
  if (!(seconds > 0)) throw new Error('--seconds must be more than 0');
  const done: string[] = [], bakes = { ...scene.bakes };
  for (const id of ids) {
    try {
      const bake = await bakeSimulation(createEngine(builtins), scene, id, { seconds, fps: options.samples });
      bakes[id] = { ...bake, ...(options.apart ? { href: `${options.apart}${ids.length > 1 ? `-${id}` : ''}.bake.json` } : {}) };
      done.push(`${id}: ${seconds} s, ${Math.round(bake.data.length / 1024)} KB`);
    } catch (error) {
      if (!(error instanceof BakeError)) throw error;
      done.push(`${id}: not baked (${error.message})`);
    }
  }
  return { scene: { ...scene, bakes }, done };
}

/**
 * The engine traces a trail with what it has already seen, so for a still frame the scene has to
 * have been played a little before (otherwise the trail would be empty). The scenes already
 * prepared are remembered, so a sequence of frames is not replayed from the start each time.
 */
const prepared = new WeakSet<SceneV1>();

/** Plays the stretch before `t` so that the trails of the scene are complete. */
function prepareTrail(scene: SceneV1, t: number): void {
  if (prepared.has(scene)) return;
  prepared.add(scene);
  const window = sceneTrailWindow(scene);
  if (!window || t <= 0) return;
  const fps = scene.animation?.fps ?? 30;
  const step = 1 / fps;
  for (let s = Math.max(0, t - window); s < t - 1e-9; s += step) engine.toSVG(sampleScene(scene, s));
}

/** The plain SVG at time `t` (s); `background` replaces the scene's own (`scene.background`). */
export function renderSVG(scene: SceneV1, t = 0, background?: string): string {
  prepareTrail(scene, t);
  return engine.toSVG(sampleScene(background ? { ...scene, background } : scene, t));
}

/**
 * resvg aborts the whole process (a Rust panic Node cannot catch) on a path with `opacity` lying entirely
 * outside the canvas, e.g. a body still falling far above the page. Such a path is invisible in the PNG,
 * so it is dropped. Its box is taken from all its coordinates (control points included), a superset.
 */
function withoutOffCanvasOpacity(svg: string): string {
  const vb = /viewBox="([^"]+)"/.exec(svg)?.[1]?.split(/[\s,]+/).map(Number);
  if (!vb || vb.length !== 4 || vb.some((n) => !Number.isFinite(n))) return svg;
  const [x0, y0, w, h] = vb as [number, number, number, number];
  // The same with a filter whose whole region is off the canvas (cloth fallen far below the page): its group
  // is invisible in the PNG, so the filter goes (resvg would abort on it).
  const offRegions = new Set<string>();
  for (const m of svg.matchAll(/<filter\b[^>]*\bid="([^"]+)"[^>]*>/g)) {
    const attr = (name: string) => Number(new RegExp(`\\b${name}="([^"]+)"`).exec(m[0])?.[1]);
    const [fx, fy, fw, fh] = ['x', 'y', 'width', 'height'].map(attr) as [number, number, number, number];
    if (/userSpaceOnUse/.test(m[0]) && [fx, fy, fw, fh].every(Number.isFinite) && (fx + fw < x0 || fx > x0 + w || fy + fh < y0 || fy > y0 + h)) offRegions.add(m[1]!);
  }
  if (offRegions.size) svg = svg.replace(/\sfilter="url\(#([^)]+)\)"/g, (all, id: string) => offRegions.has(id) ? '' : all);
  return svg.replace(/<path\b[^>]*\bopacity="[^"]*"[^>]*\/>/g, (tag) => {
    const d = / d="([^"]*)"/.exec(tag)?.[1];
    if (!d || /\btransform=/.test(tag)) return tag;
    const nums = d.match(/-?\d*\.?\d+(?:e-?\d+)?/gi)?.map(Number) ?? [];
    if (nums.length < 2 || /[aAhHvV]/.test(d)) return tag;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i + 1 < nums.length; i += 2) { minX = Math.min(minX, nums[i]!); maxX = Math.max(maxX, nums[i]!); minY = Math.min(minY, nums[i + 1]!); maxY = Math.max(maxY, nums[i + 1]!); }
    const outside = maxX < x0 || minX > x0 + w || maxY < y0 || minY > y0 + h;
    return outside ? '' : tag;
  });
}

/** SVG → PNG with resvg, at `scale` pixels per unit. */
export function renderPNG(svg: string, scale = 2): Buffer {
  const r = new Resvg(withoutOffCanvasOpacity(svg), { fitTo: { mode: 'zoom', value: scale }, font: { loadSystemFonts: false } });
  return r.render().asPng();
}

/** The animation's frames: times from 0 to the duration, at `fps`. */
export function frameTimes(scene: SceneV1, fps?: number): number[] {
  const anim = scene.animation;
  if (!anim) return [0];
  const f = fps ?? anim.fps ?? 30;
  const n = Math.max(1, Math.round(anim.duration * f));
  return Array.from({ length: n }, (_, i) => i / f);
}

/** The effects and primitives, with their parameters: what an agent needs to write scenes. */
export function describeEffects() {
  const spec = (params: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(params).map(([k, v]) => {
        const s = v as Record<string, unknown>;
        const out: Record<string, unknown> = { type: s.type, default: s.default };
        for (const key of ['min', 'max', 'options', 'unit', 'group', 'label']) if (s[key] !== undefined) out[key] = s[key];
        return [k, out];
      }),
    );
  return {
    effects: builtins.map((m) => ({ type: m.type, label: m.label, kind: m.kind, description: effectDescriptions[m.type], params: spec(m.params) })),
    shapes: shapes.map((s) => ({ type: s.type, label: s.label, description: shapeDescriptions[s.type], params: spec(s.params) })),
  };
}

/** Summary of a project: objects, their effects and the animation. */
export function describeScene(scene: SceneV1): string {
  const lines: string[] = [];
  const walk = (nodes: SceneNode[], depth: number) => {
    for (const node of nodes) {
      const what = node.kind === 'shape' ? node.shape : node.kind;
      const stack = (node.stack ?? []).map((m) => m.type + (m.children?.length ? `(${m.children.map((c) => c.type).join(', ')})` : '')).join(' → ');
      lines.push(`${'  '.repeat(depth)}${node.name} [${what}]${stack ? `: ${stack}` : ''}`);
      if (node.kind === 'group') walk(node.children, depth + 1);
    }
  };
  walk(scene.objects, 0);
  const a = scene.animation;
  if (a?.tracks.length) lines.push(`animation: ${a.duration} s${a.loop === false ? '' : ', looping'}, ${a.tracks.length} tracks (${a.tracks.map((t) => t.param).join(', ')})`);
  return lines.join('\n');
}
