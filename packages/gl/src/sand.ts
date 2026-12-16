// Sand on the GPU: the engine's Sand (modifiers/sand.ts, Shape.sand) as falling sand, a grid of cells each empty or
// holding a grain, stepped from frame to frame. Grains are poured into the top row over the stream; each pass moves
// them a cell down, or down and aside when the cell below is taken, in 2×2 blocks whose corners alternate between
// passes (a Margolus neighbourhood, so every block can be worked out at once). The drawing is a vessel open at the
// top: a grain inside it never leaves it, one outside moves freely and is lost at the bottom of the grid.
import { SAND_MASK, builtins, bounds, explosionTravel, parseColor, rasterize, type Geometry, type ModifierDef, type SandFill, type Shape, type SubPath } from '@svertik/engine';
import { Fn, If, cos, float, floor, fract, length, mix, positionGeometry, sin, varyingProperty, vec2, vec3, instanceIndex, instancedArray, int, max, min, positionLocal, select, storage, uint, uniform, vec4 } from 'three/tsl';
import { Vector2, Vector3 } from 'three';
import { unpainted } from './each';
import { tuning } from './tuning';
import type { GridSim } from './marble';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

const STEP = 1 / 60;
/** Cells at most (the grain grows past it); seconds caught up with at most; the gap from which it starts again. */
const MAX_CELLS = 1_500_000;
const CATCH_UP = 30;
const JUMP = 1;
/** Seconds of Pour a frame's steps can read (a catch-up's, one a second). */
const SCHEDULE = CATCH_UP + 4;
/** Passes a step at most (how fast grains may fall, in cells a step). */
const MAX_PASSES = 16;

export interface SandSpec {
  key: string;
  fill: SandFill;
  box: [number, number, number, number];
  cols: number;
  rows: number;
  /** 1 where the cell is inside the drawing. */
  inside: Uint8Array;
}

export interface SandBatch {
  kind: 'sand';
  spec: SandSpec;
  /** The rectangle painted (the grid's box), and where it is. */
  drawing: Shape;
  outline: SubPath[];
  /** An Explosion after it: every grain thrown from where it is, the falling ones too. */
  blast?: Blast;
}

/** An Explosion as the grains take it (modifiers/explosion.ts): its centre, how far it has thrown them and they have fallen (px), the way (a unit vector; null: away from the centre), and the turn (radians), shrink and chaos of each. */
export interface Blast { center: [number, number]; distance: number; fall: number; way: [number, number] | null; spin: number; shrink: number; chaos: number }

export const sandBatchOf = (shape: Shape | undefined): SandBatch | null => {
  const batch = shape?.batch as SandBatch | undefined;
  return batch?.kind === 'sand' ? batch : null;
};

const realSand = builtins.find((d) => d.type === 'sand')!;
const realExplosion = builtins.find((d) => d.type === 'explosion')!;

/** Explosion over a Sand left to the GPU throws its grains; over anything else, as the engine's. */
export const deferredExplosion: ModifierDef<any> = {
  ...realExplosion,
  batchesOf: ['sand'],
  apply(geo, p, ctx) {
    const batch = geo.shapes.length === 1 ? sandBatchOf(geo.shapes[0]) : null;
    if (!batch) return realExplosion.apply(geo, p, ctx);
    const { go, fall, shrunk } = explosionTravel(p as never);
    if (go === 0) return geo;
    const b = ctx.bounds, on = (q: readonly [number, number]): [number, number] => [b.x + q[0] * b.width, b.y + q[1] * b.height];
    const c = on(p.center), to = on(p.to), reach = Math.hypot(to[0] - c[0], to[1] - c[1]), aimed = p.aim === 'vector' && reach > 1e-6;
    const physical = p.motion === 'impulse', size = Math.max(b.width, b.height) || 1;
    const blast: Blast = {
      center: c, distance: physical ? 0 : p.force * (aimed ? reach : size) * go, fall: fall * p.gravity * size, way: aimed ? [(to[0] - c[0]) / reach, (to[1] - c[1]) / reach] : null,
      spin: physical ? 0 : (p.spin * go * Math.PI) / 180, shrink: p.shrink * shrunk, chaos: p.chaos,
    };
    // (The grains may fly anywhere: a filter after it works on the whole document.)
    return { ...geo, shapes: [{ ...geo.shapes[0]!, batch: { ...batch, blast }, roams: true }] };
  },
};

/** The grid each Sand was last given (by its effect's id), and the grain and drop it was for. */
const grids = new Map<string, { box: [number, number, number, number]; cols: number; rows: number; grain: number; drop: number }>();
/**
 * The grid for a Sand that needs `need` (x0, y0, x1, y1): the one it has while the drawing stays on it, since another
 * is another simulation, which starts again. A drawing that leaves its grid is moving: the new one has room around.
 */
function gridOf(key: string, need: [number, number, number, number], grain: number, drop: number): { box: [number, number, number, number]; cols: number; rows: number; grain: number } {
  const had = grids.get(key);
  const same = had && had.grain === grain && had.drop === drop;
  if (same) {
    const [x, y, w, h] = had.box, e = grain * 1.5;
    const area = (need[2] - need[0]) * (need[3] - need[1]);
    if (need[0] >= x - e && need[1] >= y - e && need[2] <= x + w + e && need[3] <= y + h + e && area > w * h * 0.15) return had;
  }
  let [x0, y0, x1, y1] = need;
  const moving = same && x1 > had.box[0] && x0 < had.box[0] + had.box[2] && y1 > had.box[1] && y0 < had.box[1] + had.box[3];
  if (moving) { const px = (x1 - x0) * 0.35, py = (y1 - y0) * 0.35; x0 -= px; x1 += px; y0 -= py; y1 += py; }
  let cell = grain;
  const w = x1 - x0, h = y1 - y0;
  if ((w / cell) * (h / cell) > MAX_CELLS) cell = Math.sqrt((w * h) / MAX_CELLS);
  // (A cell aside on each side.)
  const cols = Math.ceil(w / cell) + 2, rows = Math.ceil(h / cell) + 1;
  const made = { box: [x0 - cell, y0, cols * cell, rows * cell] as [number, number, number, number], cols, rows, grain, drop };
  grids.set(key, made);
  return made;
}
/** What may come after it and leave it on the GPU: filters (they work on the painted result), and the Wind that a Cloth among them reads. */
const FILTERS = new Set([...builtins.filter((d) => d.kind === 'filter').map((d) => d.type), 'wind']);

const corner = (x: number, y: number) => ({ c1: [x, y] as [number, number], c2: [x, y] as [number, number], p: [x, y] as [number, number] });
const rectangle = (x: number, y: number, w: number, h: number): SubPath[] => [{ start: [x, y], closed: true, segs: [corner(x + w, y), corner(x + w, y + h), corner(x, y + h), corner(x, y)] } as SubPath];

/** Sand left to the GPU when it is the last thing done to the drawing (filters aside) and compute shaders run. */
export const deferredSand: ModifierDef<any> = {
  ...realSand,
  apply(geo, p, ctx) {
    const whole = realSand.apply(geo, p, ctx);
    const fill = whole.shapes[0]?.sand;
    if (!ctx.final || !tuning.compute || !fill || !geo.shapes.length) return whole;
    const after = ctx.following?.filter((type) => !FILTERS.has(type)) ?? [];
    if (after.length > 1 || (after[0] && after[0] !== 'explosion')) return whole;
    const first = geo.shapes[0]!;
    if (first.batch || first.image || first.imageFill || first.deform?.length) return whole;
    const drawing: Shape = { ...first, subpaths: geo.shapes.flatMap((s) => s.subpaths), style: { ...first.style, fill: fill.color } };
    if (unpainted(drawing.style.fill)) return whole;
    const b = bounds({ viewBox: geo.viewBox, shapes: [drawing] });
    if (!(b.width > 0 && b.height > 0)) return whole;
    // (Its pieces may overlap, letters that fly across each other: what counts is which cells are inside any.)
    // The grid: the drawing and the drop above it.
    const x0 = Math.min(b.x, fill.from), x1 = Math.max(b.x + b.width, fill.to);
    // (In an Each, every element its own.)
    const key = `${ctx.id ?? 'sand'}${ctx.element ? `#${ctx.element.index}` : ''}`;
    const { box, cols, rows } = gridOf(key, [x0, b.y - fill.drop, x1, b.y + b.height], fill.grain, fill.drop);
    const grain = box[2] / cols;
    const inside = rasterize([geo], box, cols, rows);
    if (!inside.some((v) => v)) return whole;
    const outline = rectangle(...box);
    const spec: SandSpec = { key, fill: { ...fill, grain }, box, cols, rows, inside };
    const batch: SandBatch = { kind: 'sand', spec, drawing: { subpaths: outline, style: { fill: fill.color } } as Shape, outline };
    return { viewBox: geo.viewBox, shapes: [{ subpaths: outline, style: drawing.style, batch }], ...(geo.filters ? { filters: geo.filters } : {}) };
  },
};

/** A number from 0 to 1 from three whole numbers (a PCG-style hash). */
const hash = (a: N, b: N, c: N): N => {
  const h: N = uint(a).mul(uint(747796405)).add(uint(b).mul(uint(2891336453))).add(uint(c).mul(uint(1597334677))).toVar();
  h.assign(h.bitXor(h.shiftRight(uint(16))).mul(uint(2246822519)));
  h.assign(h.bitXor(h.shiftRight(uint(13))).mul(uint(3266489917)));
  // (24 bits: a float holds them exactly, so it stays below 1.)
  return float(h.bitXor(h.shiftRight(uint(16))).bitAnd(uint(0xffffff))).div(16777216);
};

export function createSand(key: string, cols: number, rows: number): GridSim {
  const cells = cols * rows;
  // Two layers, each cell 0 empty or 1 + its grain's shade (0–1): the grains falling (through everything, in two
  // buffers a pass moves them from one to the other) and the sand settled inside the drawing.
  const falling: [N, N] = [instancedArray(new Float32Array(cells), 'float'), instancedArray(new Float32Array(cells), 'float')];
  const settled: N = instancedArray(new Float32Array(cells), 'float');
  const inside: N = instancedArray(new Float32Array(cells), 'float');
  const mask: N = instancedArray(new Float32Array(SAND_MASK * SAND_MASK), 'float');
  const u = {
    pour: uniform(0), from: uniform(0), to: uniform(0), seed: uniform(0), stick: uniform(0.25),
    origin: uniform(new Vector2()), grain: uniform(1), color: uniform(new Vector3(1, 1, 1)), shade: uniform(0.3), falling: uniform(0),
    shaped: uniform(0), spin: uniform(1), heap: uniform(0),
    mode: uniform(0), count: uniform(1), period: uniform(2), palette: Array.from({ length: 8 }, () => uniform(new Vector3(1, 1, 1))),
  };
  // The step's number, kept on the GPU and counted up there by `advance` at the start of each step: a uniform set
  // between steps is not seen by all of them when many run in one frame (catching up), and the random draws and
  // the layers read it.
  const clock: N = instancedArray(new Float32Array(1), 'float');
  const advance = Fn(() => { clock.element(0).assign(clock.element(0).add(1)); })().compute(1);
  const T: N = clock.element(0);
  // Pour over the steps of a frame, a value a second from step `base` on (catching up, as it was then; else Pour
  // now), on the GPU too for the same reason.
  const pours: N = instancedArray(new Float32Array(SCHEDULE), 'float');
  const base = uniform(0);
  const poured = (): N => {
    const at: N = T.sub(base).mul(STEP).max(0).min(SCHEDULE - 1.001);
    const k: N = int(floor(at));
    return mix(pours.element(k), pours.element(k.add(1)), fract(at));
  };
  const C = int(cols), R = int(rows);
  const imax: N = max, imin: N = min;
  const at = (x: N, y: N): N => imax(int(0), imin(y, R.sub(1))).mul(C).add(imax(int(0), imin(x, C.sub(1))));

  // Pouring: in the top row over the stream, a cell takes a falling grain, as often as Pour says.
  const pour = Fn(() => {
    const i: N = int(instanceIndex);
    const x: N = u.origin.x.add(float(i).add(0.5).mul(u.grain));
    const over: N = x.greaterThanEqual(u.from).and(x.lessThanEqual(u.to));
    If(over.and(hash(i, T, u.seed).lessThan(poured())), () => {
      // A grain: 1 + (its colour's number + its shade) / 8.
      const random: N = floor(hash(i, T.add(104729), u.seed).mul(u.count));
      const layer: N = floor(T.mul(STEP).div(u.period)).mod(u.count);
      const index: N = select(u.mode.equal(1), random, select(u.mode.equal(2), layer, float(0)));
      falling[0].element(i).assign(float(1).add(index.add(hash(i, T.add(7919), u.seed).mul(0.999)).div(8)));
    });
  })().compute(cols);

  // A fall: every falling grain a cell down (each cell takes the grain above it), except where it settles: a cell
  // inside the drawing with nothing settled in it, on its bottom edge or on settled sand, keeps it as often as
  // `stick` says (so the parts of the drawing below others get sand too). What falls off the bottom is gone.
  const fall = (from: N, to: N) => Fn(() => {
    const i: N = int(instanceIndex), x: N = i.mod(C), y: N = i.div(C);
    const g: N = select(y.greaterThan(0), from.element(at(x, y.sub(1))), float(0)).toVar();
    const last: N = y.greaterThanEqual(R.sub(1));
    const below: N = at(x, y.add(1));
    const floor_: N = last.or(inside.element(below).lessThan(0.5)).or(settled.element(below).greaterThan(0.5));
    const rest: N = inside.element(i).greaterThan(0.5).and(settled.element(i).lessThan(0.5)).and(floor_);
    If(g.greaterThan(0.5).and(rest).and(hash(i, T, u.seed.add(31)).lessThan(u.stick)), () => {
      settled.element(i).assign(g);
      g.assign(0);
    });
    // (The drawing has moved from under it: it falls again.)
    If(inside.element(i).lessThan(0.5).and(settled.element(i).greaterThan(0.5)), () => {
      g.assign(settled.element(i));
      settled.element(i).assign(0);
    });
    to.element(i).assign(g);
  })().compute(cells);
  const falls = [fall(falling[0], falling[1]), fall(falling[1], falling[0])];

  // The settled sand slides: 2×2 blocks, their corners `odd` a cell up and left of the even passes' (a Margolus
  // neighbourhood): a grain goes down where it can, else down and aside, never out of the drawing.
  const slide = (odd: number) => {
    const across = Math.floor(cols / 2) + 1, down = Math.floor(rows / 2) + 1;
    return Fn(() => {
      const k: N = int(instanceIndex);
      const x: N = k.mod(int(across)).mul(2).sub(odd), y: N = k.div(int(across)).mul(2).sub(odd);
      const on = (cx: N, cy: N): N => cx.greaterThanEqual(0).and(cx.lessThan(C)).and(cy.greaterThanEqual(0)).and(cy.lessThan(R));
      // Off the grid or out of the drawing: taken (4), a grain can't go there.
      const read = (cx: N, cy: N): N => select(on(cx, cy).and(inside.element(at(cx, cy)).greaterThan(0.5)), settled.element(at(cx, cy)), float(4));
      const a: N = read(x, y).toVar(), b: N = read(x.add(1), y).toVar(), c: N = read(x, y.add(1)).toVar(), d: N = read(x.add(1), y.add(1)).toVar();
      const real = (v: N): N => v.greaterThan(0.5).and(v.lessThan(3));
      const free = (v: N): N => v.lessThan(0.5);
      If(real(a).and(free(c)), () => { c.assign(a); a.assign(0); });
      If(real(b).and(free(d)), () => { d.assign(b); b.assign(0); });
      const left: N = hash(k, T.mul(2).add(odd), u.seed).lessThan(0.5);
      const slideA = () => If(real(a).and(free(b)).and(free(d)), () => { d.assign(a); a.assign(0); });
      const slideB = () => If(real(b).and(free(a)).and(free(c)), () => { c.assign(b); b.assign(0); });
      If(left, () => { slideB(); slideA(); }).Else(() => { slideA(); slideB(); });
      const put = (cx: N, cy: N, v: N) => If(on(cx, cy).and(v.lessThan(3)), () => { settled.element(at(cx, cy)).assign(v); });
      put(x, y, a); put(x.add(1), y, b); put(x, y.add(1), c); put(x.add(1), y.add(1), d);
    })().compute(across * down);
  };
  const slides = [slide(0), slide(1)];

  // The paint: the grains of the cell under the pixel and of the eight around it (with Heap a grain strays out of
  // its cell and grows, over its neighbours), settled ones or else falling ones; where several cover the pixel the
  // lowest is in front. Each grain's shade darkens or lightens its colour.
  const rest: N = storage(settled.value, 'float', cells).toReadOnly();
  const air: N = storage(falling[0].value, 'float', cells).toReadOnly();
  const shapeOf: N = storage(mask.value, 'float', SAND_MASK * SAND_MASK).toReadOnly();
  const paint = Fn(() => {
    const g: N = positionLocal.xy.sub(u.origin).div(u.grain).toVar();
    const i: N = int(floor(g.x)), j: N = int(floor(g.y));
    const best: N = float(-1).toVar(), found: N = float(0).toVar();
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const ci: N = i.add(dx), cj: N = j.add(dy);
      const on: N = ci.greaterThanEqual(0).and(ci.lessThan(C)).and(cj.greaterThanEqual(0)).and(cj.lessThan(R));
      const k: N = (cj as N).clamp(0, rows - 1).mul(C).add((ci as N).clamp(0, cols - 1));
      const sv: N = rest.element(k), fv: N = air.element(k);
      const v: N = select(on, select(sv.greaterThan(0.5), sv, fv.mul(u.falling)), float(0));
      // The grain's own numbers, from its shade: its turn, where it strays to and how much bigger it is.
      const t: N = v.sub(1).mul(8), shade: N = fract(t);
      const turn: N = fract(shade.mul(13.7)).mul(Math.PI * 2).mul(u.spin);
      const stray: N = vec2(fract(shade.mul(71.3)), fract(shade.mul(191.9))).sub(0.5).mul(u.heap).mul(0.9);
      const size: N = float(1).add(u.heap.mul(float(0.25).add(fract(shade.mul(411.1)).mul(0.45))));
      const local: N = g.sub(vec2(float(ci), float(cj)).add(0.5).add(stray)).div(size);
      const turned: N = vec2(local.x.mul(cos(turn)).sub(local.y.mul(sin(turn))), local.x.mul(sin(turn)).add(local.y.mul(cos(turn)))).add(0.5);
      const within: N = turned.x.greaterThanEqual(0).and(turned.x.lessThan(1)).and(turned.y.greaterThanEqual(0)).and(turned.y.lessThan(1));
      const mx: N = (int(floor(turned.x.mul(SAND_MASK))) as N).clamp(0, SAND_MASK - 1), my: N = (int(floor(turned.y.mul(SAND_MASK))) as N).clamp(0, SAND_MASK - 1);
      const covered: N = within.and(select(u.shaped.greaterThan(0.5), shapeOf.element(my.mul(SAND_MASK).add(mx)), float(1)).greaterThan(0.5));
      // In front: the lowest (then a draw of its own).
      const rank: N = float(cj).add(fract(shade.mul(37.1)).mul(0.5));
      If(v.greaterThan(0.5).and(covered).and(rank.greaterThan(best)), () => { best.assign(rank); found.assign(v); });
    }
    const on: N = select(found.greaterThan(0.5), float(1), float(0));
    const t: N = found.sub(1).mul(8), index: N = floor(t);
    const tone: N = float(1).add(t.sub(index).sub(0.5).mul(u.shade).mul(0.9));
    let colour: N = u.color;
    const wrapped: N = index.mod(u.count);
    u.palette.forEach((c: N, k: number) => { colour = select(u.mode.greaterThan(0).and(wrapped.equal(k)), c, colour); });
    return vec4(colour.mul(tone).mul(on), on);
  })();

  // Thrown by an Explosion after it: a square per cell, where its grain flies to from where it lies (Explosion's
  // motion, each grain's draws from its own shade so they stay its own while the sand moves).
  const b = { center: uniform(new Vector2()), way: uniform(new Vector3()), distance: uniform(0), fall: uniform(0), spin: uniform(0), shrink: uniform(0), chaos: uniform(0) };
  const tint = varyingProperty('vec3', 'sandTint') as N, on2 = varyingProperty('vec2', 'sandAt') as N;
  const thrown = Fn(() => {
    const i: N = int(instanceIndex), sv: N = rest.element(i), fv: N = air.element(i);
    const v: N = select(sv.greaterThan(0.5), sv, fv.mul(u.falling)).toVar();
    const t: N = v.sub(1).mul(8).toVar(), index: N = floor(t), shade: N = t.sub(index).toVar();
    const turn: N = fract(shade.mul(13.7)).mul(Math.PI * 2).mul(u.spin);
    const stray: N = vec2(fract(shade.mul(71.3)), fract(shade.mul(191.9))).sub(0.5).mul(u.heap).mul(0.9);
    const size: N = float(1).add(u.heap.mul(float(0.25).add(fract(shade.mul(411.1)).mul(0.45)))).mul(u.grain);
    const c: N = vec2(float(i.mod(C)), float(i.div(C))).add(0.5).add(stray).mul(u.grain).add(u.origin).toVar();
    const out: N = c.sub(b.center).toVar(), far: N = length(out), any_: N = fract(shade.mul(89.7)).mul(Math.PI * 2);
    const away: N = select(far.greaterThan(1e-4), out.div(max(far, float(1e-4)) as N), vec2(cos(any_), sin(any_)));
    const way: N = select(b.way.z.greaterThan(0.5), b.way.xy, away).toVar();
    const r1: N = fract(shade.mul(157.3)), r2: N = fract(shade.mul(263.9)), r3: N = fract(shade.mul(337.7)), r4: N = fract(shade.mul(53.1));
    const dev: N = r1.sub(0.5).mul(b.chaos).mul(1.2);
    const thrown_: N = vec2(way.x.mul(cos(dev)).sub(way.y.mul(sin(dev))), way.x.mul(sin(dev)).add(way.y.mul(cos(dev)))).mul(b.distance).mul(float(1).sub(b.chaos.mul(0.5)).add(r2.mul(b.chaos)));
    const spun: N = r3.mul(2).sub(1).mul(b.spin).sub(turn).toVar();
    const k: N = float(1).sub(b.shrink.mul(float(0.5).add(r4.mul(0.5)))).mul(size);
    const q: N = positionGeometry.xy;
    on2.assign((q as N).add(0.5));
    const tone: N = float(1).add(shade.sub(0.5).mul(u.shade).mul(0.9));
    let colour: N = u.color;
    const wrapped: N = index.mod(u.count);
    u.palette.forEach((hue: N, n: number) => { colour = select(u.mode.greaterThan(0).and(wrapped.equal(n)), hue, colour); });
    tint.assign((colour as N).mul(tone));
    const placed: N = vec2(q.x.mul(cos(spun)).sub(q.y.mul(sin(spun))), q.x.mul(sin(spun)).add(q.y.mul(cos(spun)))).mul(k).add(c).add(thrown_).add(vec2(0, b.fall));
    // (An empty cell: nothing, its corners all in one point.)
    return vec3(select(v.greaterThan(0.5), placed, u.origin), 0);
  })();
  const thrownColor = Fn(() => {
    const m: N = (floor(on2.mul(SAND_MASK)) as N).clamp(0, SAND_MASK - 1);
    const covered: N = select(u.shaped.greaterThan(0.5), shapeOf.element(int(m.y).mul(SAND_MASK).add(int(m.x))), float(1));
    covered.lessThan(0.5).discard();
    return vec4(tint, 1);
  })();

  const schedule = new Float32Array(SCHEDULE);
  let time = 0, seen = 0, started = '', owed = 0, tick = 0, held: Uint8Array | null = null, heldMask: Uint8Array | null = null, fill: SandFill | null = null;
  const clear = () => { for (const b of [...falling, settled]) { (b.value.array as Float32Array).fill(0); b.value.needsUpdate = true; } };
  return {
    key,
    paint,
    thrown: { position: thrown, color: thrownColor, count: cells },
    blast(by: Blast) {
      b.center.value.set(by.center[0], by.center[1]);
      b.way.value.set(by.way?.[0] ?? 0, by.way?.[1] ?? 0, by.way ? 1 : 0);
      b.distance.value = by.distance; b.fall.value = by.fall; b.spin.value = by.spin; b.shrink.value = by.shrink; b.chaos.value = by.chaos;
    },
    update(spec: SandSpec) {
      fill = spec.fill;
      u.origin.value.set(spec.box[0], spec.box[1]);
      u.grain.value = spec.box[2] / spec.cols;
      const c = parseColor(fill.color) ?? [216, 178, 122, 1];
      u.color.value.set(c[0] / 255, c[1] / 255, c[2] / 255);
      u.falling.value = fill.falling ? 1 : 0;
      u.shaped.value = fill.mask ? 1 : 0; u.spin.value = fill.spin; u.heap.value = fill.heap;
      if (fill.mask && fill.mask !== heldMask) {
        const cells = mask.value.array as Float32Array;
        for (let k = 0; k < cells.length; k++) cells[k] = fill.mask[k] ?? 0;
        mask.value.needsUpdate = true;
        heldMask = fill.mask;
      }
      const colours = fill.colors.length ? fill.colors : [fill.color];
      u.mode.value = fill.coloring === 'random' ? 1 : fill.coloring === 'layers' ? 2 : 0;
      u.count.value = colours.length; u.period.value = fill.period;
      colours.forEach((hex, k) => { const c = parseColor(hex) ?? [255, 255, 255, 1]; u.palette[k]!.value.set(c[0] / 255, c[1] / 255, c[2] / 255); }); u.shade.value = fill.shade; u.pour.value = fill.pour; u.from.value = fill.from; u.to.value = fill.to; u.seed.value = Math.round(fill.seed) >>> 0;
      if (spec.inside !== held) {
        const cells = inside.value.array as Float32Array;
        for (let k = 0; k < cells.length; k++) cells[k] = spec.inside[k] ?? 0;
        inside.value.needsUpdate = true;
        held = spec.inside;
      }
      // (Each grain keeps the number of its colour, not the colour: editing a colour repaints it at once, while
      // another way of numbering them starts it again.)
      const now = `${fill.seed}|${fill.drop}|${fill.grain}|${fill.coloring}|${fill.coloring === 'one' ? '' : `${colours.length}|${fill.coloring === 'layers' ? fill.period : ''}`}`;
      const gap = fill.time - seen;
      seen = fill.time;
      if (started !== now || gap < -1e-9 || gap > JUMP) {
        clear();
        started = now;
        // (From the start when it can, step by step, so a time always looks the same.)
        time = Math.max(0, fill.time - CATCH_UP);
        tick = Math.round(time / STEP);
        (clock.value.array as Float32Array)[0] = tick;
        clock.value.needsUpdate = true;
      }
      owed = Math.max(0, Math.floor((fill.time - time) / STEP + 1e-6));
      // Pour for the steps owed: as it was at each second of them when they span one or more (a catch-up), else
      // Pour now.
      const span = owed * STEP, values = schedule as Float32Array;
      const at = fill.pourAt;
      if (span > 1 && at) for (let k = 0; k < SCHEDULE; k++) values[k] = k <= span + 1 ? at(time + k) : values[k - 1]!;
      else values.fill(fill.pour);
      base.value = tick;
      const sent = pours.value.array as Float32Array;
      if (values.some((v, k) => v !== sent[k])) { sent.set(values); pours.value.needsUpdate = true; }
    },
    run(compute) {
      if (!fill || !owed) return;
      // Cells a step: as fast as Fall speed, an even number (the falling grains end each step where they began).
      const n = 2 * Math.max(1, Math.min(MAX_PASSES / 2, Math.round((fill.speed * STEP) / u.grain.value / 2)));
      const list: unknown[] = [];
      for (; owed > 0; owed--) {
        tick++;
        time += STEP;
        list.length = 0;
        list.push(advance, pour);
        for (let k = 0; k < n; k++) list.push(falls[k % 2]);
        list.push(slides[tick % 2], slides[(tick + 1) % 2]);
        compute([...list]);
      }
    },
  };
}
