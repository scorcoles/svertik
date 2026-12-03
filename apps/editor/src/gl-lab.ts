// svertikGL lab: a scene painted with the GPU (svertikGL) or with SVG, to compare look and cost. The engine
// evaluates each frame on the CPU either way; the panel shows how long that took and how long painting took.
// Scene: ?scene=<url of a .json> (a project file or a bare scene), a dropped file, or a built-in sample.
import '@fontsource/commit-mono/400.css';
import { createEngine, renderInto, sampleScene, type SceneV1 } from '@svertik/engine';
import { createGLView, glModifiers, type GLView } from '@svertik/gl';
import { builtins } from './effects';

const canvas = document.getElementById('stage') as HTMLCanvasElement;
const svg = document.getElementById('svg') as unknown as SVGSVGElement;
const stats = document.getElementById('stats')!;
const glButton = document.getElementById('gl') as HTMLButtonElement;
const svgButton = document.getElementById('svgmode') as HTMLButtonElement;
const fileInput = document.getElementById('file') as HTMLInputElement;

/** A few primitives and an overlap, to check fills, holes, strokes and order. */
const SAMPLE: SceneV1 = {
  version: 1,
  document: { width: 800, height: 800 },
  background: '#101216',
  objects: [
    { kind: 'shape', id: 'star', name: 'Star', shape: 'star', params: { radius: 150, inner: 0.45, points: 7, fill: true, fillColor: '#09fdd1', stroke: true, strokeColor: '#ffffff', strokeWidth: 6 }, transform: { x: -150, y: -150 }, opacity: 0.85, stack: [{ id: 'star-3d', type: 'rotate3d', params: { rotateX: 0, rotateY: { $expr: 'scene.time * 60', fallback: 0 } } }] },
    { kind: 'shape', id: 'donut', name: 'Donut', shape: 'donut', params: { radius: 140, innerRadius: 70, fill: true, fillColor: '#ff5a1f' }, transform: { x: 150, y: -150 }, stack: [] },
    { kind: 'shape', id: 'ring', name: 'Ring', shape: 'ellipse', params: { width: 260, height: 260, fill: false, stroke: true, strokeColor: '#ffc857', strokeWidth: 24 }, transform: { x: -150, y: 160 }, opacity: 0.6, stack: [] },
    { kind: 'shape', id: 'rect', name: 'Rect', shape: 'rectangle', params: { width: 260, height: 200, fill: true, fillColor: '#4d8dff' }, transform: { x: 150, y: 160, rotation: 15 }, stack: [{ id: 'rect-turn', type: 'transform', params: { rotation: { $expr: 'scene.time * 45', fallback: 0 } } }] },
    // 24 × 24 dots behind, apart from each other and turning: one instanced draw on the GPU.
    { kind: 'shape', id: 'dots', name: 'Dots', shape: 'ellipse', params: { width: 10, height: 10, fill: true, fillColor: '#3a3f4b' }, stack: [
      { id: 'dots-grid', type: 'clone', params: { mode: 'grid', rows: 24, columns: 24, spacing: [3, 3] } },
      { id: 'dots-turn', type: 'transform', params: { rotation: { $expr: 'scene.time * 10', fallback: 0 } } },
    ] },
  ],
} as SceneV1;

let scene: SceneV1 = SAMPLE;
let mode: 'gl' | 'svg' = new URLSearchParams(location.search).get('mode') === 'svg' ? 'svg' : 'gl';
let view: GLView | null = null;
// GPU: shapes say what they were before their trailing Transform / Transform 3D (locals), and Noise is left to the
// shader (glModifiers). SVG: the engine as everywhere else.
const engines = { gl: createEngine(glModifiers(builtins), { locals: true }), svg: createEngine(builtins) };
const started = performance.now();

// The pointer, as formulas read it (scene.mouse.*): position in document coordinates.
const pointer = { posX: 0, posY: 0, fracX: 0.5, fracY: 0.5, down: 0, inside: 0, velX: 0, velY: 0, downMs: 0, rightDown: 0, middleDown: 0, clicks: 0, clickMs: 0, rightClicks: 0, rightDownMs: 0, wheel: 0 };
let lastBox: [number, number, number, number] = [0, 0, 1, 1];
const track = (e: PointerEvent) => {
  const [vx, vy, vw, vh] = lastBox;
  const fit = Math.min(innerWidth / vw, innerHeight / vh);
  const x = vx + vw / 2 + (e.clientX - innerWidth / 2) / fit, y = vy + vh / 2 + (e.clientY - innerHeight / 2) / fit;
  pointer.posX = x; pointer.posY = y;
  pointer.fracX = (x - vx) / vw; pointer.fracY = (y - vy) / vh;
  pointer.inside = 1;
  pointer.down = e.buttons & 1 ? 1 : 0;
};
for (const el of [canvas, svg as unknown as HTMLElement]) {
  el.addEventListener('pointermove', track);
  el.addEventListener('pointerdown', track);
  el.addEventListener('pointerup', track);
  el.addEventListener('pointerleave', () => { pointer.inside = 0; pointer.down = 0; });
  el.addEventListener('click', () => { pointer.clicks++; });
}

// Rolling averages, so the numbers can be read.
const avg = { evaluate: 0, paint: 0, frame: 0 };
const ease = (key: keyof typeof avg, v: number) => { avg[key] = avg[key] ? avg[key] * 0.92 + v * 0.08 : v; };
let last = performance.now();

function frame() {
  const now = performance.now();
  ease('frame', now - last);
  last = now;
  const t = (now - started) / 1000;
  const a = performance.now();
  const doc = engines[mode === 'gl' && view ? 'gl' : 'svg'].evaluateDocument({ ...sampleScene(scene, t), at: t, pointer: { ...pointer } } as SceneV1);
  const b = performance.now();
  lastBox = doc.geometry.viewBox;
  let kept = '';
  if (mode === 'gl' && view) {
    const r = view.render(doc.geometry);
    kept = `\nkept ${r.kept} · built ${r.built} · batches ${r.batches}`;
  } else {
    renderInto(svg, doc.geometry);
    // As the player does: the scene's background is the SVG's CSS background (renderInto leaves it out).
    svg.style.background = doc.geometry.background ?? '';
  }
  const c = performance.now();
  ease('evaluate', b - a);
  ease('paint', c - b);
  const shapes = doc.geometry.shapes.length;
  const segments = doc.geometry.shapes.reduce((n, s) => n + s.subpaths.reduce((m, sp) => m + sp.segs.length, 0), 0);
  stats.textContent = `${mode === 'gl' ? `GPU · ${view?.backend ?? '…'}` : 'SVG'}\nengine   ${avg.evaluate.toFixed(1)} ms\npaint    ${avg.paint.toFixed(1)} ms\nfps      ${(1000 / avg.frame).toFixed(0)}\n${shapes} shapes · ${segments} segments${kept}`;
  requestAnimationFrame(frame);
}

function setMode(next: 'gl' | 'svg') {
  mode = next;
  canvas.hidden = mode !== 'gl';
  svg.toggleAttribute('hidden', mode !== 'svg');
  glButton.setAttribute('aria-pressed', String(mode === 'gl'));
  svgButton.setAttribute('aria-pressed', String(mode === 'svg'));
  if (mode === 'gl') view?.resize();
  avg.evaluate = avg.paint = avg.frame = 0;
}

async function load(text: string) {
  const data = JSON.parse(text) as { scene?: SceneV1; version?: number };
  const next = data.scene ?? (data.version === 1 ? (data as SceneV1) : null);
  if (!next) throw new Error('Not a svertik scene');
  scene = next;
  document.body.style.background = next.background ?? '#0b0b0b';
}

glButton.addEventListener('click', () => setMode('gl'));
svgButton.addEventListener('click', () => setMode('svg'));
document.getElementById('open')!.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', async () => { const f = fileInput.files?.[0]; if (f) await load(await f.text()); });
addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('dragging'); });
addEventListener('dragleave', () => document.body.classList.remove('dragging'));
addEventListener('drop', async (e) => {
  e.preventDefault();
  document.body.classList.remove('dragging');
  const f = e.dataTransfer?.files[0];
  if (f) await load(await f.text());
});
addEventListener('resize', () => view?.resize());

void (async () => {
  const url = new URLSearchParams(location.search).get('scene');
  if (url) await load(await (await fetch(url)).text()).catch((err) => { stats.textContent = String(err); });
  try {
    view = await createGLView(canvas, { forceWebGL: new URLSearchParams(location.search).has('webgl') });
  } catch (err) {
    stats.textContent = `svertikGL could not start: ${err instanceof Error ? err.message : err}`;
    mode = 'svg';
  }
  setMode(mode);
  requestAnimationFrame(frame);
})();
