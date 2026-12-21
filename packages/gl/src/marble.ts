// Marble on the GPU: the engine's Marble (modifiers/marble.ts, Shape.marble) as inks in a liquid held inside the
// drawing's outline, stepped from frame to frame and painted as the drawing's fill. The liquid is a grid of
// velocities kept to the rules of an incompressible fluid (advection, vorticity confinement, a pressure solved by
// Jacobi passes); slow eddies of a drifting noise stir it and drops of ink push out as they fall in. The inks are
// a colour per cell carried by the liquid with MacCormack's correction, so their threads stay sharp; the paint
// reads them per pixel and lights them as a wet surface.
import { asFaces, OUTLINE_SAMPLES, IDENTITY, areaSamples, bounds, builtins, noise2D, parseColor, marbleFill, pouredSolid, solidSheet, type Geometry, type MarbleFill, type ModifierContext, type ModifierDef, type Shape, type SubPath } from '@svertik/engine';
import { Fn, If, abs, dFdx, dFdy, dot, exp, float, floor, instanceIndex, instancedArray, int, ivec2, length, max, min, mix, normalize, pow, positionGeometry, select, smoothstep, storage, texture, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { Color, DoubleSide, Mesh, NearestFilter, OrthographicCamera, Scene, Vector2, Vector3, Vector4, type BufferAttribute, type BufferGeometry } from 'three';
import { MeshBasicNodeMaterial, RenderTarget, type WebGPURenderer } from 'three/webgpu';
import type { NoiseTables } from './deform';
import { deferredWarps, fillable, unpainted, type Warp } from './each';
import { entry, patternColour, textureUniforms, updateTexture, type TextureLook, type TextureUniforms } from './texture';
import { tuning } from './tuning';
import type { Copies, Copy } from './copies';
import { createRewind, type Rewind } from './rewind';
import type { Blast } from './sand';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

const STEP = 1 / 60;
/** Steps one liquid step may cover at most (catching up: more); seconds it catches up with at most when it starts
 *  again (the document's Head start, up to 10 s, is run in full); the gap from which it does. */
const STRIDE = 3;
const QUICK_STRIDE = 6;
const CATCH_UP = 10;
const JUMP = 1;
/** Bytes the states kept to go back may take in all (28 a cell each): a smaller grid keeps them closer together. */
const KEPT = 210e6;
/** Jacobi passes a step (even), and while catching up. */
const PASSES = 20;
const QUICK = 8;
/** Drops falling in at once, at most; and how long each pours (s). */
export const MARBLE_DROPS = 4;
const POUR = 0.4;
/** Where a sheet's sides meet: from here on (a fraction of it) its eddies and first inks turn into the other side's. */
const SEAM = 0.75;
/** Colours of the palette the first inks are laid from. */
const MAX_COLORS = 8;

export interface MarbleSpec {
  key: string;
  fill: MarbleFill;
  /** The grid: x, y, width, height in the drawing's units, and its cells. */
  box: [number, number, number, number];
  cols: number;
  rows: number;
  /** The drawing's outlines (a pattern that follows them, Contours, reads them). */
  drawing: SubPath[];
  /** Where drops may fall (x, y, …, as `areaSamples`): worked out only when a drop is born. */
  spots: () => Float32Array | null;
  /** On a solid: the sides of its sheet that meet (the liquid runs out of one and in by the other). */
  wrap?: [boolean, boolean];
  /**
   * On a Clone 3D's copies (Each › Marble): `count` liquids side by side, `cols` to a row, each `step` (x, y) further
   * on and `size` (the sheet's width and height) across; copy k shows liquid k mod count.
   */
  tiles?: { count: number; cols: number; step: [number, number]; size: [number, number] };
}

/** On a solid, what its faces show (Shape.liquid): one liquid for all of them, read at `surface.at`. */
export interface Liquid { spec: MarbleSpec }
export const liquidOf = (shape: Shape): Liquid | null => (shape.liquid && laidOut(shape) ? (shape.liquid as Liquid) : null);
/** Whether a solid's face still knows where each of its corners is on the surface: no effect has cut or drawn its outline again. */
export const laidOut = (shape: Shape): boolean => {
  const at = shape.surface?.at;
  if (!at) return false;
  let corners = 0;
  for (const sp of shape.subpaths) corners += sp.segs.length;
  return corners * 3 === at.length;
};

export interface MarbleBatch {
  kind: 'marble';
  spec: MarbleSpec;
  drawing: Shape;
  outline: SubPath[];
  /** Deformers after it: they bend the painted liquid, which runs on inside the drawing as it was. */
  warps?: Warp[];
}

export const marbleBatchOf = (shape: Shape | undefined): MarbleBatch | null => {
  const batch = shape?.batch as MarbleBatch | undefined;
  return batch?.kind === 'marble' ? batch : null;
};

const realMarble = builtins.find((d) => d.type === 'marble')!;
/** The grid each Marble was last given (by its effect's id). */
const grids = new Map<string, { cols: number; rows: number }>();
/** Every outline of a drawing, together: the same list while the drawing is the same, so its mesh isn't made again each frame. */
const outlines = new WeakMap<Geometry, SubPath[]>();
/** What may come after it and leave it on the GPU: filters (they work on the painted result), and the Wind that a Cloth among them reads. */
const FILTERS = new Set([...builtins.filter((d) => d.kind === 'filter').map((d) => d.type), 'wind']);

/** More liquids than this in one Each are not simulated: each has shaders of its own to build. */
export const MOST_LIQUIDS = 24;
export const LIQUIDS = 'Too many elements for a Marble each (24 at most). Take it out of the Each and put it after it: one liquid for all of them.';

/** Where each solid's faces lie on its sheet, while its surface stays the same (it may turn): by its Marble's id. */
const sheets = new Map<string, { sum: string; scaled: [number, number][][]; cols: number; rows: number; width: number; height: number; wrap: [boolean, boolean] }>();
const rectangle = (x: number, y: number, width: number, height: number): SubPath[] => {
  const corner = (a: number, b: number) => ({ c1: [a, b] as [number, number], c2: [a, b] as [number, number], p: [a, b] as [number, number] });
  return [{ start: [x, y], closed: true, segs: [corner(x + width, y), corner(x + width, y + height), corner(x, y + height), corner(x, y)] } as SubPath];
};
/** A solid as Marble left it, while it is the same one in the same light: only what its liquid is doing changes. */
const poured = new WeakMap<Geometry, { like: string; geo: Geometry; liquid: Liquid }>();
/** Cells along a side of a solid's grid, at most; and how much its sheet may be stretched to keep the grid it has. */
const MOST_CELLS = 2048;
const STRETCH = 1.2;

/** One liquid over a solid's whole surface, which each of its faces shows where it lies on it. */
function onSolid(geo: Geometry, p: Record<string, any>, ctx: ModifierContext): Geometry | null {
  const model = geo.solid3d!, fill = marbleFill(p, (at) => at);
  if (!fill) return geo;
  // Each › Marble on a Clone 3D: one liquid each, laid side by side in one simulation.
  const many = (ctx as { copyLiquids?: boolean }).copyLiquids && model.copies ? Math.min(MOST_LIQUIDS, model.copies.places.length) : 0;
  const across = many ? Math.ceil(Math.sqrt(many)) : 1, tall = many ? Math.ceil(many / across) : 1;
  const key = `${ctx.id ?? 'marble'}#solid${many ? `#${many}` : ''}`;
  let total = 0, count = 0;
  for (const f of model.faces) for (const [u, v] of f.uv ?? []) { count++; total = (total * 31 + u * 7 + v) % 1e9; }
  // (A pattern to start from has no reason to meet itself at the seam: it doesn't go round.)
  const sum = `${model.faces.length}|${count}|${total}|${fill.resolution}|${!!fill.start}`;
  let sheet = sheets.get(key);
  if (sheet?.sum !== sum) {
    const laid = solidSheet(model.faces);
    if (!laid) return null;
    const wrap: [boolean, boolean] = fill.start || many ? [false, false] : laid.wrap;
    // As many cells as a square drawing would have. (Two spare ones for the wall at each side that doesn't meet another.)
    const cell = Math.max(Math.sqrt(laid.width * laid.height * across * tall) / fill.resolution, Math.max(laid.width * across, laid.height * tall) / (MOST_CELLS - 4 * Math.max(across, tall)));
    const spare = wrap.map((w) => (w ? 0 : 4)) as [number, number];
    let cols = Math.max(8, Math.round(laid.width / cell)) + spare[0], rows = Math.max(8, Math.round(laid.height / cell)) + spare[1];
    // The grid it has, if the sheet still fits it nearly as it is: a solid that changes size keeps its liquid.
    if (sheet && sheet.wrap[0] === wrap[0] && sheet.wrap[1] === wrap[1]) {
      const change = ((sheet.cols - spare[0]) / (sheet.rows - spare[1])) / (laid.width / laid.height);
      const size = (sheet.cols * sheet.rows) / (cols * rows);
      if (change < STRETCH && change > 1 / STRETCH && size < 1.5 && size > 1 / 1.5) ({ cols, rows } = sheet);
    }
    // The sheet made to fill its cells exactly, so that its sides meet.
    const own = laid.width / (cols - spare[0]), down = ((rows - spare[1]) * own) / laid.height;
    const done = new Map<[number, number][], [number, number][]>();
    const scaled = laid.uv.map((uv) => { let s = done.get(uv); if (!s) done.set(uv, (s = uv.map(([u, v]) => [u, v * down]))); return s; });
    sheets.set(key, (sheet = { sum, scaled, cols, rows, width: laid.width, height: laid.height * down, wrap }));
  }
  const { cols: tileCols, rows: tileRows, width, height, wrap } = sheet, cell = width / (tileCols - (wrap[0] ? 0 : 4));
  const cols = tileCols * across, rows = tileRows * tall, step: [number, number] = [tileCols * cell, tileRows * cell];
  const box: [number, number, number, number] = [wrap[0] ? 0 : -2 * cell, wrap[1] ? 0 : -2 * cell, cols * cell, rows * cell];
  const drawing = many ? Array.from({ length: many }, (_, k) => rectangle((k % across) * step[0], Math.floor(k / across) * step[1], width, height)).flat() : rectangle(0, 0, width, height);
  let spots: Float32Array | null | undefined;
  const spec: MarbleSpec = {
    key, fill: fill.stir ? { ...fill, stir: { ...fill.stir, at: [fill.stir.at[0] * width, fill.stir.at[1] * height] } } : fill,
    box, cols, rows, drawing, wrap, ...(many ? { tiles: { count: many, cols: across, step, size: [width, height] as [number, number] } } : {}),
    spots: () => (spots === undefined ? (spots = areaSamples({ viewBox: geo.viewBox, shapes: [{ subpaths: drawing, style: { fill: '#000000' } }] } as Geometry)) : spots),
  };
  const like = `${key}|${sum}|${cols}x${rows}|${fill.colors[0]}|${JSON.stringify(ctx.light ?? null)}`, had = poured.get(geo);
  if (had?.like === like) { had.liquid.spec = spec; return had.geo; }
  const liquid: Liquid = { spec }, made = pouredSolid(geo, model, fill.colors[0]!, ctx.light, { uv: sheet.scaled, of: liquid });
  poured.set(geo, { like, geo: made, liquid });
  return made;
}

/** Marble left to the GPU when it is the last thing done to the drawing and compute shaders run. */
export const deferredMarble: ModifierDef<any> = {
  ...realMarble,
  apply(geo, p, ctx) {
    // (Its faces are still a solid's, with their light: whatever comes after them finds them as ever.)
    if (tuning.compute && geo.solid3d && geo.solid3d.shapes === geo.shapes) { const poured = onSolid(geo, p, ctx); if (poured) return poured; }
    geo = asFaces(geo);
    const whole = realMarble.apply(geo, p, ctx);
    const fill = whole.shapes[0]?.marble;
    if (!ctx.final || !tuning.compute || !fill || !geo.shapes.length) return whole;
    // In an Each, every element has a liquid of its own, all of them together on as many cells as one would have.
    const alone = ctx.element ?? { index: 0, count: 1 };
    if (alone.count > MOST_LIQUIDS) return { ...whole, diagnostics: [...(whole.diagnostics ?? []), { code: 'liquids', effectId: ctx.id, message: LIQUIDS }] };
    // (Filters after it work on the painted result, and the GPU's deformers bend it: it stays on the GPU.)
    if (ctx.following?.some((type) => !FILTERS.has(type) && type !== 'noise' && type !== 'relief' && !(type in deferredWarps))) return whole;
    const first = geo.shapes[0]!;
    if (first.batch || first.image || first.imageFill || first.deform?.length) return whole;
    // The drawing: every shape's outlines together, filled as the first one is.
    let joined = outlines.get(geo);
    if (!joined) outlines.set(geo, (joined = geo.shapes.length === 1 ? first.subpaths : geo.shapes.flatMap((s) => s.subpaths)));
    const drawing: Shape = { ...first, subpaths: joined, style: { ...first.style, fill: fill.colors[0]! } };
    if (unpainted(drawing.style.fill) || !fillable(drawing.subpaths, drawing.style['fill-rule'])) return whole;
    const b = bounds({ viewBox: geo.viewBox, shapes: [drawing] });
    if (!(b.width > 0 && b.height > 0)) return whole;
    const cell = Math.max(b.width, b.height) / Math.max(64, fill.resolution / Math.sqrt(alone.count));
    let cols = Math.ceil(b.width / cell) + 4, rows = Math.ceil(b.height / cell) + 4;
    // The grid it already has, while the drawing still fits it well: its size is the simulation's (a new one is
    // compiled and its inks start again), so a drawing that changes shape (an animated Metaball) keeps its liquid.
    // The grid's box then grows along its spare side, around the drawing.
    const key = `${ctx.id ?? 'marble'}${ctx.element ? `#${alone.index}` : ''}`, had = grids.get(key);
    if (had && Math.max(had.cols, had.rows) === Math.max(cols, rows) && cols <= had.cols && rows <= had.rows && cols * rows >= 0.4 * had.cols * had.rows) ({ cols, rows } = had);
    else grids.set(key, { cols, rows });
    const box: [number, number, number, number] = [b.x + b.width / 2 - (cols * cell) / 2, b.y + b.height / 2 - (rows * cell) / 2, cols * cell, rows * cell];
    const outline = rectangle(b.x, b.y, b.width, b.height);
    let spots: Float32Array | null | undefined;
    const spec: MarbleSpec = { key, fill, box, cols, rows, drawing: drawing.subpaths, spots: () => (spots === undefined ? (spots = areaSamples({ viewBox: geo.viewBox, shapes: [drawing] } as Geometry)) : spots) };
    const batch: MarbleBatch = { kind: 'marble', spec, drawing, outline };
    return { viewBox: geo.viewBox, shapes: [{ subpaths: outline, style: drawing.style, batch }], ...(geo.filters ? { filters: geo.filters } : {}) };
  },
};

/** A simulation on a grid painted as a drawing's fill (Marble, Sand): this frame's values, then its steps. */
export interface GridSim {
  key: string;
  /** The paint's colour node. */
  paint: N;
  /** The same at a point of the drawing, and how light the ink is there (0–1: its height under a Relief). */
  inks?: { colour(at: N): N; height(at: N): N; step: N };
  update(spec: never, tables: NoiseTables): void;
  /** The drawing's fill mesh (in its own units), for a simulation that keeps its liquid inside it. */
  outline?(geometry: BufferGeometry): void;
  /** `copies`: where its state can be kept, for one that can be taken back (see rewind.ts). */
  run(compute: (nodes: unknown) => void, renderer?: WebGPURenderer, copies?: Copies): void;
  /** Sand under an Explosion: a unit square per cell placed and coloured as its grain flies, and this frame's Explosion. */
  thrown?: { position: N; color: N; count: number };
  blast?(by: Blast): void;
}

/** A Marble as a GridSim. */
export function marbleSim(key: string, cols: number, rows: number, noise: (x: N, y: N, row: N) => N, start?: TextureLook, wrap?: [boolean, boolean]): GridSim {
  const marble = createMarble(key, cols, rows, noise, start, wrap);
  return {
    key, paint: marble.paint, inks: marble.inks,
    update: (spec: MarbleSpec, tables: NoiseTables) => updateMarble(marble, spec, tables),
    outline: (geometry) => { if (marble.walls.mesh.geometry !== geometry) { marble.walls.mesh.geometry = geometry; marble.walls.drawn = ''; } },
    run: (compute, renderer, copies) => {
      if (renderer) drawWalls(marble, renderer);
      if (marble.scrubbing && copies) scrubMarble(marble, compute, copies); else stepMarble(marble, compute);
    },
  } as GridSim;
}

export interface Marble {
  key: string;
  cols: number;
  rows: number;
  uniforms: Record<string, N>;
  velocity: [N, N];
  pressure: [N, N];
  /**
   * Where the liquid is: the drawing's fill painted on the GPU into a picture of the grid's cells (a cell is inside
   * where its centre is), redrawn when the drawing or the grid's box changes. `drawn`: what it shows now.
   */
  walls: { target: RenderTarget; scene: Scene; camera: OrthographicCamera; mesh: Mesh; drawn: string };
  /** The inks: now, carried forward, and carried back (for the correction). */
  dye: [N, N, N];
  steps: { velocity: N[]; jacobi: [N, N]; project: N; dye: N[]; touch: N };
  /** The clock and what it owes this frame. */
  time: number;
  started: string;
  owed: number;
  quick: boolean;
  /** This frame is a moment looked for (see rewind.ts), and what takes it there, with the states it keeps. */
  scrubbing: boolean;
  rewind: { to: Rewind; drop(): void } | null;
  spec: MarbleSpec | null;
  /** Where each drop (by its number) falls. */
  drops: Map<number, [number, number] | null>;
  /** The values of the pattern it starts from. */
  tex: TextureUniforms | null;
  /** The paint's colour node: the inks at the pixel, lit. */
  paint: N;
  inks: NonNullable<GridSim['inks']>;
}

const rgb = (hex: string): [number, number, number] => { const c = parseColor(hex) ?? [0, 0, 0, 1]; return [c[0] / 255, c[1] / 255, c[2] / 255]; };

export function createMarble(key: string, cols: number, rows: number, noise: (x: N, y: N, row: N) => N, start?: TextureLook, wrap: [boolean, boolean] = [false, false]): Marble {
  // With a pattern to start from, what the liquid carries isn't its colours, which would blur into each other as they
  // are stretched, but the place each bit of it comes from (xy): the pattern is painted there, sharp at any size. The
  // drops that have fallen go in z (which ink) and w (how much of it).
  const tex = start ? textureUniforms() : null;
  const cells = cols * rows;
  const velocity: [N, N] = [instancedArray(new Float32Array(cells * 2), 'vec2'), instancedArray(new Float32Array(cells * 2), 'vec2')];
  const pressure: [N, N] = [instancedArray(new Float32Array(cells), 'float'), instancedArray(new Float32Array(cells), 'float')];
  const curl: N = instancedArray(new Float32Array(cells), 'float');
  const divergence: N = instancedArray(new Float32Array(cells), 'float');
  const target = new RenderTarget(cols, rows, { depthBuffer: false });
  target.texture.minFilter = target.texture.magFilter = NearestFilter;
  const camera = new OrthographicCamera(0, 1, 0, 1, -1000, 1000);
  const mesh = new Mesh(undefined, new MeshBasicNodeMaterial({ color: 0xffffff, side: DoubleSide }));
  mesh.frustumCulled = false;
  const scene = new Scene();
  scene.add(mesh);
  const walls = { target, scene, camera, mesh, drawn: '' };
  const inside: N = texture(target.texture);
  const dye: [N, N, N] = [instancedArray(new Float32Array(cells * 4), 'vec4'), instancedArray(new Float32Array(cells * 4), 'vec4'), instancedArray(new Float32Array(cells * 4), 'vec4')];
  const u: Record<string, N> = {
    time: uniform(0), dt: uniform(STEP), cell: uniform(1), origin: uniform(new Vector2()), speed: uniform(0), eddy: uniform(100), change: uniform(0),
    vorticity: uniform(0), stir: uniform(new Vector4(0, 0, 1, -1)), row: uniform(0), detail: uniform(0.5), shine: uniform(0.5),
    drops: Array.from({ length: MARBLE_DROPS }, () => uniform(new Vector4())), inks: Array.from({ length: MARBLE_DROPS }, () => uniform(new Vector3())),
  };
  const C = int(cols), R = int(rows);
  const imax: N = max, imin: N = min;
  // (Where two sides meet, past one is in by the other.)
  const col = (i: N): N => (wrap[0] ? i.add(C).mod(C) : imax(int(0), imin(i, C.sub(1)))), line = (j: N): N => (wrap[1] ? j.add(R).mod(R) : imax(int(0), imin(j, R.sub(1))));
  const index = (i: N, j: N): N => line(j).mul(C).add(col(i));
  const within = (v: N, n: number, round: boolean): N => (round ? v.sub(floor(v.div(n)).mul(n)) : v.clamp(0, n - 1));
  const where = () => { const c: N = int(instanceIndex); return { c, i: c.mod(C), j: c.div(C) }; };
  const sample = (field: N, g: N): N => {
    const x: N = within(g.x, cols, wrap[0]), y: N = within(g.y, rows, wrap[1]);
    const i0: N = int(floor(x)), j0: N = int(floor(y)), fx: N = x.sub(float(i0)), fy: N = y.sub(float(j0));
    return mix(mix(field.element(index(i0, j0)), field.element(index(i0.add(1), j0)), fx), mix(field.element(index(i0, j0.add(1))), field.element(index(i0.add(1), j0.add(1))), fx), fy);
  };
  const place = (i: N, j: N): N => u.origin.add(vec2(float(i).add(0.5), float(j).add(0.5)).mul(u.cell));
  // (Row j of the picture is row j of the grid: the camera's top is the box's top, painted first.)
  const wall = (c: N): N => (inside.load(ivec2(c.mod(C), c.div(C))) as N).r.lessThan(0.5);
  /** How much of drop `k` reaches a place (0–1), and its way out from the drop's centre. */
  /** The way from a place to another, the short one where the sides meet. */
  const away = (to: N): N => {
    const round = (v: N, n: number): N => { const w: N = u.cell.mul(n); return v.sub(floor(v.div(w).add(0.5)).mul(w)); };
    return wrap[0] || wrap[1] ? vec2(wrap[0] ? round(to.x, cols) : to.x, wrap[1] ? round(to.y, rows) : to.y) : to;
  };
  const drop = (k: number, p: N) => {
    const d: N = u.drops[k], off: N = away(p.sub(d.xy)).toVar();
    const w: N = exp(dot(off, off).div(max(d.z.mul(d.z), float(1e-6))).negate()).mul(d.w);
    return { w, out: off.div(max(length(off), float(1e-6))) };
  };

  const [A, B] = velocity;
  // Carried by itself, steered towards the stirring's eddies and pushed out by the drops falling in.
  const advect = Fn(() => {
    const { c, i, j } = where();
    const back: N = vec2(float(i), float(j)).sub(A.element(c).mul(u.dt).div(u.cell));
    const v: N = sample(A, back).toVar();
    const p: N = place(i, j), q: N = p.div(u.eddy).toVar(), t: N = u.time.mul(u.change), h = 0.05;
    const flat = (x: N, y: N): N => noise(x.add(t.mul(0.37)), y.sub(t.mul(0.23)), u.row).add(noise(x.mul(2.1).sub(t.mul(0.51)), y.mul(2.1).add(t.mul(0.29)), u.row).mul(0.45));
    // (Where two sides meet, the eddies turn into those of the other side towards the end: they meet too.)
    const turning = (one: (x: N, y: N) => N, axis: 0 | 1, n: number) => (x: N, y: N): N => {
      const w: N = u.cell.mul(n).div(u.eddy), v: N = axis ? y : x;
      return mix(one(x, y), axis ? one(x, y.sub(w)) : one(x.sub(w), y), smoothstep(w.mul(SEAM), w, v));
    };
    const round = wrap[0] ? turning(flat, 0, cols) : flat, psi = wrap[1] ? turning(round, 1, rows) : round;
    const swirl: N = vec2(psi(q.x, q.y.add(h)).sub(psi(q.x, q.y.sub(h))), psi(q.x.sub(h), q.y).sub(psi(q.x.add(h), q.y))).div(2 * h).mul(u.speed).mul(0.6).toVar();
    // (From a point: full there, less out to its reach, which grows; past it the liquid only gives way and calms down.)
    const reach: N = u.stir.z.add(max(u.stir.w, float(0)).mul(u.time));
    swirl.mulAssign(select(u.stir.w.lessThan(0), float(1), float(1).sub(smoothstep(reach.sub(u.stir.z), reach, length(away(p.sub(u.stir.xy)))))));
    v.addAssign(swirl.sub(v).mul(float(1).sub(exp(u.dt.mul(-0.8)))));
    for (let k = 0; k < MARBLE_DROPS; k++) { const d = drop(k, p); v.addAssign(d.out.mul(d.w).mul(u.speed).mul(u.dt).mul(14)); }
    B.element(c).assign(select(wall(c), vec2(0, 0), v));
  })().compute(cells);
  const spin = Fn(() => {
    const { c, i, j } = where();
    const r: N = B.element(index(i.add(1), j)), l: N = B.element(index(i.sub(1), j)), t: N = B.element(index(i, j.add(1))), b: N = B.element(index(i, j.sub(1)));
    curl.element(c).assign(r.y.sub(l.y).sub(t.x.sub(b.x)).div(u.cell.mul(2)));
  })().compute(cells);
  const confine = Fn(() => {
    const { c, i, j } = where();
    if (tex) {
      // On eddies some cells wide: those of a single cell would leave teeth on the pattern's edges.
      const R = 3;
      const wide = (x: N, y: N): N => curl.element(index(x, y)).mul(2).add(curl.element(index(x.add(2), y))).add(curl.element(index(x.sub(2), y))).add(curl.element(index(x, y.add(2)))).add(curl.element(index(x, y.sub(2)))).div(6);
      const w: N = wide(i, j).toVar();
      const g: N = vec2(abs(wide(i.add(R), j)).sub(abs(wide(i.sub(R), j))), abs(wide(i, j.add(R))).sub(abs(wide(i, j.sub(R))))).toVar();
      // (Where the spin is even there is no way to push: faded out, not a direction at random.)
      const n: N = g.div(length(g).add(abs(w).mul(0.25)).add(1e-6));
      A.element(c).assign(select(wall(c), vec2(0, 0), B.element(c).add(vec2(n.y.mul(w), n.x.mul(w).negate()).mul(u.vorticity).mul(u.cell).mul(u.dt))));
      return;
    }
    const w: N = curl.element(c);
    const g: N = vec2(abs(curl.element(index(i.add(1), j))).sub(abs(curl.element(index(i.sub(1), j)))), abs(curl.element(index(i, j.add(1)))).sub(abs(curl.element(index(i, j.sub(1)))))).toVar();
    const n: N = g.div(max(length(g), float(1e-6)));
    const force: N = vec2(n.y.mul(w), n.x.mul(w).negate()).mul(u.vorticity).mul(u.cell);
    A.element(c).assign(select(wall(c), vec2(0, 0), B.element(c).add(force.mul(u.dt))));
  })().compute(cells);
  const diverge = Fn(() => {
    const { c, i, j } = where();
    // (A wall's velocity is none: what flows into it counts.)
    const at = (x: N, y: N): N => { const k: N = index(x, y); return select(wall(k), vec2(0, 0), A.element(k)); };
    divergence.element(c).assign(at(i.add(1), j).x.sub(at(i.sub(1), j).x).add(at(i, j.add(1)).y.sub(at(i, j.sub(1)).y)).div(u.cell.mul(2)));
  })().compute(cells);
  const [P, Q] = pressure;
  const jacobi = (from: N, to: N) => Fn(() => {
    const { c, i, j } = where();
    const own: N = from.element(c);
    const side = (x: N, y: N): N => { const k: N = index(x, y); return select(wall(k), own, from.element(k)); };
    to.element(c).assign(side(i.add(1), j).add(side(i.sub(1), j)).add(side(i, j.add(1))).add(side(i, j.sub(1))).sub(divergence.element(c).mul(u.cell).mul(u.cell)).mul(0.25));
  })().compute(cells);
  const project = Fn(() => {
    const { c, i, j } = where();
    const own: N = P.element(c);
    const side = (x: N, y: N): N => { const k: N = index(x, y); return select(wall(k), own, P.element(k)); };
    const gradient: N = vec2(side(i.add(1), j).sub(side(i.sub(1), j)), side(i, j.add(1)).sub(side(i, j.sub(1)))).div(u.cell.mul(2));
    A.element(c).assign(select(wall(c), vec2(0, 0), A.element(c).sub(gradient)));
  })().compute(cells);

  // The inks: carried forward, carried back, and corrected by half the error, within what was around (MacCormack).
  const [D0, D1, D2] = dye;
  const forward = Fn(() => {
    const { c, i, j } = where();
    const g: N = vec2(float(i), float(j)).toVar();
    if (!tex) { D1.element(c).assign(sample(D0, g.sub(A.element(c).mul(u.dt).div(u.cell)))); return; }
    // Places vary smoothly, and the pattern shows the least unevenness in them: read with a cubic (Catmull-Rom, which
    // neither blurs nor needs the correction, whose limits leave teeth), from where the liquid came half a step ago.
    const calm = (at: N): N => sample(A, at).mul(2).add(sample(A, at.add(vec2(1, 0)))).add(sample(A, at.sub(vec2(1, 0)))).add(sample(A, at.add(vec2(0, 1)))).add(sample(A, at.sub(vec2(0, 1)))).div(6);
    const half: N = g.sub(calm(g).mul(u.dt).div(u.cell).mul(0.5)).toVar();
    const back: N = g.sub(calm(half).mul(u.dt).div(u.cell)).clamp(vec2(0, 0), vec2(cols - 1, rows - 1)).toVar();
    const at: N = floor(back).toVar(), f: N = back.sub(at).toVar(), i0: N = int(at.x).toVar(), j0: N = int(at.y).toVar();
    const weights = (t: N): N[] => { const t2: N = t.mul(t), t3: N = t2.mul(t); return [t2.sub(t.add(t3).mul(0.5)), t3.mul(1.5).sub(t2.mul(2.5)).add(1), t2.mul(2).add(t.mul(0.5)).sub(t3.mul(1.5)), t3.sub(t2).mul(0.5)]; };
    const wx = weights(f.x), wy = weights(f.y), sum: N = vec4(0, 0, 0, 0).toVar();
    for (let b = 0; b < 4; b++) for (let a = 0; a < 4; a++) sum.addAssign(D0.element(index(i0.add(a - 1), j0.add(b - 1))).mul(wx[a]).mul(wy[b]));
    D1.element(c).assign(sum);
  })().compute(cells);
  const backward = Fn(() => {
    const { c, i, j } = where();
    D2.element(c).assign(sample(D1, vec2(float(i), float(j)).add(A.element(c).mul(u.dt).div(u.cell))));
  })().compute(cells);
  const correct = Fn(() => {
    const { c, i, j } = where();
    const back: N = vec2(float(i), float(j)).sub(A.element(c).mul(u.dt).div(u.cell)).toVar();
    const i0: N = int(floor(back.x)), j0: N = int(floor(back.y));
    const a: N = D0.element(index(i0, j0)), b: N = D0.element(index(i0.add(1), j0)), e: N = D0.element(index(i0, j0.add(1))), f: N = D0.element(index(i0.add(1), j0.add(1)));
    const low: N = min(min(a, b), min(e, f)), high: N = max(max(a, b), max(e, f));
    const ink: N = (tex ? D1.element(c) : D1.element(c).add(D0.element(c).sub(D2.element(c)).mul(0.5)).clamp(low, high)).toVar();
    // Drops pouring in: their ink, most at their centre.
    const p: N = place(i, j);
    for (let k = 0; k < MARBLE_DROPS; k++) { const d = drop(k, p); const much: N = d.w.mul(u.dt).mul(1 / POUR * 3).clamp(0, 1); ink.assign(tex ? vec4(ink.xy, mix(ink.z, u.inks[k].x, much), mix(ink.w, float(1), much)) : mix(ink, vec4(u.inks[k], 1), much)); }
    // A cell of the wall takes the ink of the liquid beside it, so what touches the outline doesn't mix with what was there.
    const near: N = vec4(0, 0, 0, 0).toVar(), sides: N = float(0).toVar();
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) { const k: N = index(i.add(x), j.add(y)).toVar(), wet: N = select(wall(k), float(0), float(1)).toVar(); near.addAssign(D1.element(k).mul(wet)); sides.addAssign(wet); }
    D2.element(c).assign(select(wall(c), select(sides.greaterThan(0), near.div(max(sides, float(1))), D0.element(c)), ink));
  })().compute(cells);
  const keep = Fn(() => { const { c } = where(); D0.element(c).assign(D2.element(c)); })().compute(cells);
  // Changes nothing of the state: what `lay` wrote goes to the GPU, where it can be copied.
  const touch = Fn(() => { const { c } = where(); B.element(c).assign(A.element(c)); Q.element(c).assign(P.element(c)); D1.element(c).assign(D0.element(c)); })().compute(cells);

  // The paint: the inks at the pixel (read only, from the fragment shader), their threads darkened, lit as wet.
  const seen: N = storage(D0.value, 'vec4', cells).toReadOnly();
  const carried = (g: N): N => {
    const x: N = within(g.x, cols, wrap[0]), y: N = within(g.y, rows, wrap[1]);
    const i0: N = int(floor(x)), j0: N = int(floor(y)), fx: N = x.sub(float(i0)), fy: N = y.sub(float(j0));
    return (mix(mix(seen.element(index(i0, j0)), seen.element(index(i0.add(1), j0)), fx), mix(seen.element(index(i0, j0.add(1))), seen.element(index(i0.add(1), j0.add(1))), fx), fy) as N);
  };
  const look = (g: N): N => {
    const at: N = carried(g).toVar();
    if (!tex || !start) return at.xyz;
    const soft: N = max(abs(dFdx(at.w)).add(abs(dFdy(at.w))), float(1e-3));
    return mix(patternColour(start, tex, at.xy), entry(tex, at.z.add(0.5)), smoothstep(float(0.5).sub(soft), float(0.5).add(soft), at.w));
  };
  const luma = (v: N): N => dot(v, vec3(0.3, 0.59, 0.11));
  const gridAt = (at: N): N => at.sub(u.origin).div(u.cell).sub(0.5);
  const paintAt = (at: N): N => Fn(() => {
    // (Where the pixel is in the drawing before any deformer: the position as given, not as moved.)
    const g: N = gridAt(at).toVar();
    const ink: N = look(g).toVar();
    // (The inks beside the pixel are read only for what is on: each is the whole pattern once more.)
    If(u.detail.greaterThan(0), () => {
      const r: N = look(g.add(vec2(1, 0))), l: N = look(g.sub(vec2(1, 0))), d: N = look(g.add(vec2(0, 1))), t: N = look(g.sub(vec2(0, 1)));
      // Where inks meet: a thread, darker as Detail says.
      const meet: N = length(r.sub(l)).add(length(d.sub(t))).toVar();
      ink.mulAssign(float(1).sub(u.detail.mul(0.55).mul(smoothstep(0.15, 0.9, meet))));
    });
    // (Without Shine the inks are flat, their colours as given.)
    If(u.shine.greaterThan(0), () => {
      // A liquid's surface: almost flat, with soft swells where the inks change (read wide, so no edge stands out
      // as carved), that mirror a soft window light and show a faint sheen towards the edges of the swells.
      const R: N = look(g.add(vec2(3, 0))), L: N = look(g.sub(vec2(3, 0))), Dn: N = look(g.add(vec2(0, 3))), T: N = look(g.sub(vec2(0, 3)));
      const n: N = normalize(vec3(luma(L).sub(luma(R)).mul(0.6), luma(T).sub(luma(Dn)).mul(0.6), 1));
      const light: N = normalize(vec3(-0.35, -0.55, 0.76)), half: N = normalize(light.add(vec3(0, 0, 1)));
      const lit: N = ink.mul(mix(float(1), float(0.94).add(dot(n, light).sub(light.z).mul(0.5)), u.shine.mul(5).min(1)));
      const gloss: N = pow(max(dot(n, half), float(0)), float(160)).mul(0.75).add(pow(max(dot(n, half), float(0)), float(12)).mul(0.08));
      ink.assign(lit.add(gloss.mul(u.shine)));
    });
    return ink;
  })();
  const paint = paintAt(positionGeometry.xy);
  const inks = { colour: paintAt, height: (at: N): N => luma(look(gridAt(at))), step: u.cell };
  return {
    key, cols, rows, uniforms: u, velocity, pressure, walls, dye,
    tex,
    steps: { velocity: [advect, spin, confine, diverge], jacobi: [jacobi(P, Q), jacobi(Q, P)], project, dye: tex ? [forward, correct, keep] : [forward, backward, correct, keep], touch },
    time: 0, started: '', owed: 0, quick: false, scrubbing: false, rewind: null, spec: null, drops: new Map(), paint, inks,
  };
}

/** The first inks: bands of the palette in a warped noise, so they already look poured; or, for a pattern, where each
 *  cell is (what the liquid carries then). */
function lay(marble: Marble, spec: MarbleSpec): void {
  for (const v of marble.velocity) { (v.value.array as Float32Array).fill(0); v.value.needsUpdate = true; }
  for (const p of marble.pressure) { (p.value.array as Float32Array).fill(0); p.value.needsUpdate = true; }
  if (spec.fill.start) {
    const { cols, rows, box } = spec, cell = box[2] / cols, from = marble.dye[0].value.array as Float32Array;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) from.set([box[0] + (i + 0.5) * cell, box[1] + (j + 0.5) * cell, 0, 0], (j * cols + i) * 4);
    marble.dye[0].value.needsUpdate = true;
    return;
  }
  const { cols, rows, box } = spec, cell = box[2] / cols;
  const colors = spec.fill.colors.slice(0, MAX_COLORS).map(rgb);
  const n = noise2D(spec.fill.seed), warp = noise2D(spec.fill.seed + 101);
  const scale = Math.max(1, spec.fill.eddy * 1.4);
  const dye = marble.dye[0].value.array as Float32Array;
  const values = new Float32Array(cols * rows);
  const flat = (x: number, y: number) => {
    const wx = x + warp(x * 0.7, y * 0.7) * 1.2, wy = y + warp(x * 0.7 + 9.1, y * 0.7 - 3.7) * 1.2;
    return n(wx, wy) + 0.5 * n(wx * 2.3, wy * 2.3);
  };
  // (Where two sides meet, as the eddies do: towards the end, what the other side begins with.)
  const turning = (one: (x: number, y: number) => number, axis: 0 | 1) => (x: number, y: number): number => {
    const from = box[axis] / scale, w = box[axis + 2]! / scale, f = ((axis ? y : x) - from) / w;
    if (f <= SEAM) return one(x, y);
    const g = (f - SEAM) / (1 - SEAM), s = g * g * (3 - 2 * g);
    return one(x, y) * (1 - s) + (axis ? one(x, y - w) : one(x - w, y)) * s;
  };
  const round = spec.wrap?.[0] ? turning(flat, 0) : flat, value = spec.wrap?.[1] ? turning(round, 1) : round;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    values[j * cols + i] = value((box[0] + (i + 0.5) * cell) / scale, (box[1] + (j + 0.5) * cell) / scale);
  }
  // Each ink as much as the others: by the rank of the noise, not its value (it gathers round the middle).
  const sorted = values.slice().sort();
  const rank = (v: number) => { let lo = 0, hi = sorted.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid]! < v) lo = mid + 1; else hi = mid; } return lo / sorted.length; };
  for (let k = 0; k < values.length; k++) {
    const f = Math.min(0.99999, rank(values[k]!)) * colors.length, c = Math.floor(f), next = Math.min(colors.length - 1, c + 1), s = f - c;
    // Mostly one ink, blending only near the band's edge.
    const m = Math.max(0, (s - 0.9) / 0.1);
    const a = colors[c]!, b = colors[next]!;
    dye.set([a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m, a[2] + (b[2] - a[2]) * m, 1], k * 4);
  }
  marble.dye[0].value.needsUpdate = true;
}

const hash = (a: number, b: number) => { let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35); h ^= h >>> 13; h = Math.imul(h, 0x27d4eb2f); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };

/** The drops pouring in at `time`: the newest ones still pouring. */
function pour(marble: Marble, spec: MarbleSpec, time: number): void {
  const u = marble.uniforms, fill = spec.fill;
  const colors = fill.colors.map(rgb);
  const last = fill.drops > 0 ? Math.floor(time * fill.drops) : -1;
  for (let k = 0; k < MARBLE_DROPS; k++) {
    const n = last - k, at = n / Math.max(fill.drops, 1e-9), age = time - at;
    if (n < 0 || age < 0 || age > POUR) { (u.drops[k].value as Vector4).set(0, 0, 1, 0); continue; }
    // Where it falls, taken from the drawing as it is when the drop is born (and kept while it pours).
    let spot = marble.drops.get(n);
    if (spot === undefined) {
      const spots = spec.spots(), s = Math.min(OUTLINE_SAMPLES - 1, Math.floor(hash(n, fill.seed) * OUTLINE_SAMPLES)) * 4;
      spot = spots ? [spots[s]!, spots[s + 1]!] : null;
      if (marble.drops.size > 4 * MARBLE_DROPS) marble.drops.clear();
      marble.drops.set(n, spot);
    }
    if (!spot) { (u.drops[k].value as Vector4).set(0, 0, 1, 0); continue; }
    (u.drops[k].value as Vector4).set(spot[0], spot[1], fill.dropSize / 2, 1 - age / POUR);
    const which = Math.floor(hash(n, fill.seed + 17) * colors.length), c = colors[which]!;
    if (fill.start) (u.inks[k].value as Vector3).set(which, 0, 0);
    else (u.inks[k].value as Vector3).set(c[0], c[1], c[2]);
  }
}

/** What its first inks depend on: another, and it starts again. */
const startedBy = ({ fill }: MarbleSpec): string => `${fill.seed}|${fill.start ? '' : fill.colors.join()}|${fill.start ? 'pattern' : fill.eddy}`;

/** This frame's values and what the liquid owes; started again when it is new, changed, or time went back or jumped. */
export function updateMarble(marble: Marble, spec: MarbleSpec, tables: NoiseTables): void {
  const u = marble.uniforms, fill = spec.fill, time = fill.time;
  marble.spec = spec;
  u.cell.value = spec.box[2] / spec.cols;
  (u.origin.value as Vector2).set(spec.box[0], spec.box[1]);
  u.speed.value = fill.speed; u.eddy.value = fill.eddy; u.change.value = fill.change; u.vorticity.value = fill.vorticity;
  u.row.value = tables.row(Math.round(fill.seed)); u.detail.value = fill.detail; u.shine.value = fill.shine;
  const stir = fill.stir;
  (u.stir.value as Vector4).set(stir?.at[0] ?? 0, stir?.at[1] ?? 0, stir?.radius ?? 1, stir ? stir.spread : -1);
  // (A pattern's inks are read when painted: its colours, size… may change as it goes.)
  if (fill.start && marble.tex) updateTexture(marble.tex, fill.start, undefined, { subpaths: spec.drawing, toLocal: IDENTITY, local: true });
  marble.scrubbing = tuning.scrubbing;
  if (marble.scrubbing) return;
  // Playing on again: from where it is, without the states kept.
  if (marble.rewind) { marble.rewind.drop(); marble.rewind = null; }
  const started = startedBy(spec);
  const owed = time - marble.time;
  if (marble.started !== started || owed < -1e-9 || owed > JUMP) {
    lay(marble, spec);
    marble.drops.clear();
    marble.started = started;
    marble.time = Math.max(0, time - CATCH_UP);
    marble.quick = true;
  } else marble.quick = false;
  marble.owed = Math.max(0, Math.floor((time - marble.time) / STEP + 1e-6));
}

/** Paints the drawing's fill into the walls' picture, when the drawing or the grid's box changed since. */
function drawWalls(marble: Marble, renderer: WebGPURenderer): void {
  const spec = marble.spec, w = marble.walls;
  if (!spec || !w.mesh.geometry) return;
  const [x, y, width, height] = spec.box;
  // (The same geometry may have been written over with another outline: its version says so.)
  const drawn = `${w.mesh.geometry.uuid}|${(w.mesh.geometry.getAttribute('position') as BufferAttribute | undefined)?.version}|${x}|${y}|${width}|${height}`;
  if (drawn === w.drawn) return;
  w.drawn = drawn;
  // top < bottom: y grows downwards, as in the document (view.ts).
  w.camera.left = x; w.camera.right = x + width; w.camera.top = y; w.camera.bottom = y + height;
  w.camera.updateProjectionMatrix();
  const before = renderer.getRenderTarget(), clear = renderer.getClearAlpha(), colour = renderer.getClearColor(new Color());
  renderer.setRenderTarget(w.target);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(w.scene, w.camera);
  renderer.setRenderTarget(before);
  renderer.setClearColor(colour, clear);
}

/** Runs what the liquid owes: a step every STRIDE of the clock's at most, each its passes in one submission. */
export function stepMarble(marble: Marble, compute: (nodes: unknown) => void): void {
  const spec = marble.spec;
  if (!spec || !marble.owed) return;
  const stride = marble.quick ? QUICK_STRIDE : Math.min(STRIDE, marble.owed);
  for (let done = 0; done < marble.owed; done += stride) {
    const n = Math.min(stride, marble.owed - done);
    marble.time += n * STEP;
    step(marble, spec, compute, marble.time, n * STEP, marble.quick ? QUICK : PASSES);
  }
  marble.owed = 0;
}

/** One step of `dt` seconds that ends at `time`. */
function step(marble: Marble, spec: MarbleSpec, compute: (nodes: unknown) => void, time: number, dt: number, passes: number): void {
  const u = marble.uniforms, s = marble.steps;
  u.time.value = time; u.dt.value = dt;
  pour(marble, spec, time);
  compute([...s.velocity, ...Array.from({ length: passes }, (_, k) => s.jacobi[k % 2]), s.project, ...s.dye]);
}

/** Takes the liquid to the moment this frame asks, backwards too. */
function scrubMarble(marble: Marble, compute: (nodes: unknown) => void, copies: Copies): void {
  const first = marble.spec;
  if (!first) return;
  if (!marble.rewind) {
    const state = [marble.velocity[0], marble.pressure[0], marble.dye[0]], kept = new Map<number, Copy>();
    marble.rewind = {
      to: createRewind({
        lay: () => { lay(marble, marble.spec!); marble.drops.clear(); compute(marble.steps.touch); },
        step: (time, dt) => step(marble, marble.spec!, compute, time, dt, PASSES),
        save: (slot) => { kept.set(slot, copies.save(state, kept.get(slot))); },
        restore: (slot) => copies.restore(state, kept.get(slot)!),
      }, Math.max(12, Math.min(90, Math.floor(KEPT / (marble.cols * marble.rows * 28))))),
      drop: () => { for (const copy of kept.values()) copies.drop(copy); kept.clear(); },
    };
  }
  // Other first inks (its seed, its colours): at once, not when the time moves.
  const started = startedBy(first);
  if (marble.started !== started) marble.rewind.to.forget();
  const { time, ...look } = first.fill;
  marble.rewind.to.go(time, JSON.stringify([look, first.box.map((v) => Math.round(v * 100))]));
  marble.time = time; marble.owed = 0;
  marble.started = started;
}
