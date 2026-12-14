// Growth on the GPU (differential growth, the engine's modifiers/growth.ts): the drawing's lines as points in a
// storage buffer, each linked to the one before and the one after it. Each step, in compute passes: the points are
// sorted into a grid (atomics), each one is pushed away by those near it, kept its Spacing from its neighbours and
// smoothed between them, and every piece grown too long gets a point in its middle, taken from the free end of the
// buffer with an atomic counter. Drawn as a capsule per piece, as wide as the stroke.
import { bounds, brightnessAt, builtins, parseColor, rasterize, rng, flatten, type Geometry, type ModifierDef, type Shape, type SubPath, type Vec2 } from '@svertik/engine';
import * as tsl from 'three/tsl';
import { BufferGeometry, Float32BufferAttribute, InstancedBufferGeometry, Vector3 } from 'three';
import { tuning } from './tuning';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
// (TSL's node types are too strict to write this with: it works on untyped nodes.)
const { Fn, If, Loop, atomicAdd, atomicLoad, atomicStore, attribute, float, instanceIndex, instancedArray, int, length, max, min, select, sqrt, uint, uniform, varyingProperty, vec2, vec3 } = tsl as N;

/** Steps a second at Speed 1; most steps in one frame (more owed: it slows down), and on a restart. */
const RATE = 30;
const MAX_STEPS = 6;
const CATCH_UP = 600;
/** Points a grid cell holds at most. */
const PER_CELL = 16;
/** Cells a side of the grid at most; of the Inside mask. */
const MAX_SIDE = 384;
const WALL_SIDE = 512;
const MAP_SIDE = 256;
/**
 * Repulsion reaches this many Spacings; a piece longer than this many is always split, and one at least GATE long
 * (not squeezed by its neighbours) with a chance of CHANCE a step: the new points need room, push the line
 * longer and make it fold, until there is no room left. MOVE: the most a point moves in a step, in Spacings.
 */
const REACH = 2;
const SPLIT = 1.5;
const GATE = 0.95;
const CHANCE = 0.01;
const MOVE = 0.1;
const SPRING = 0.5;
const PUSH = 0.5;

/** What the painter needs to run and draw a Growth (filled in by deferredGrowth). */
export interface GrowthSpec {
  key: string;
  /** Points the buffer holds. */
  capacity: number;
  /** The first state: x, y per point; the next and previous point of each (−1: none); how many. */
  start: { points: Float32Array; next: Int32Array; prev: Int32Array; count: number };
  /** Changes when the first state does. */
  version: string;
  spacing: number;
  speed: number;
  smooth: number;
  time: number;
  /** The grid's box (x, y, w, h), and its cells a side. */
  grid: { box: [number, number, number, number]; cols: number; rows: number };
  /** Inside: where points may go (1) over its box, cols × rows; null: anywhere. */
  wall: { box: [number, number, number, number]; cols: number; rows: number; inside: Uint8Array } | null;
  /**
   * Map: how bright another object is (0–1) over the grid's box, cols × rows (`version` changes with it, without
   * starting again); Spacing on map where it is white; Only on map: still where it is black.
   */
  map: { cols: number; rows: number; values: Float32Array; version: string; spacing: number; only: boolean } | null;
}

export interface GrowthBatch {
  kind: 'growth';
  spec: GrowthSpec;
  /** A rectangle that stands for the lines: how it was moved is how they are. */
  outline: SubPath[];
}

export const growthBatchOf = (shape: Shape | undefined): GrowthBatch | null => {
  const batch = shape?.batch as GrowthBatch | undefined;
  return batch?.kind === 'growth' ? batch : null;
};

const realGrowth = builtins.find((d) => d.type === 'growth')!;
const FILTERS = new Set(builtins.filter((d) => d.kind === 'filter').map((d) => d.type));
const corner = (x: number, y: number) => ({ c1: [x, y] as Vec2, c2: [x, y] as Vec2, p: [x, y] as Vec2 });
const rectangle = (x: number, y: number, w: number, h: number): SubPath[] => [{ start: [x, y], closed: true, segs: [corner(x + w, y), corner(x + w, y + h), corner(x, y + h), corner(x, y)] } as SubPath];

/** A circle of radius r about (x, y), as a closed path (four quarter arcs). */
function ring(x: number, y: number, r: number): SubPath {
  const k = 0.5523 * r, pt = (a: number, b: number): Vec2 => [x + a, y + b];
  return {
    start: pt(r, 0), closed: true,
    segs: [
      { c1: pt(r, k), c2: pt(k, r), p: pt(0, r) },
      { c1: pt(-k, r), c2: pt(-r, k), p: pt(-r, 0) },
      { c1: pt(-r, -k), c2: pt(-k, -r), p: pt(0, -r) },
      { c1: pt(k, -r), c2: pt(r, -k), p: pt(r, 0) },
    ],
  } as SubPath;
}

/** A path as points about `spacing` apart (its ends kept), each moved a little at random. */
function resample(sp: SubPath, spacing: number, random: () => number): Vec2[] {
  const line = flatten(sp);
  if (sp.closed && line.length > 1) line.push(line[0]!);
  const lengths = [0];
  for (let i = 1; i < line.length; i++) lengths.push(lengths[i - 1]! + Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]));
  const total = lengths[lengths.length - 1]!;
  if (!(total > 0)) return [];
  const n = Math.max(sp.closed ? 3 : 2, Math.round(total / spacing) + (sp.closed ? 0 : 1));
  const out: Vec2[] = [];
  const step = total / (sp.closed ? n : n - 1);
  for (let k = 0, j = 1; k < n; k++) {
    const at = k * step;
    while (j < lengths.length - 1 && lengths[j]! < at) j++;
    const a = line[j - 1]!, b = line[j]!, span = lengths[j]! - lengths[j - 1]!, t = span > 0 ? (at - lengths[j - 1]!) / span : 0;
    const jitter = spacing * 0.15;
    out.push([a[0] + (b[0] - a[0]) * t + (random() - 0.5) * jitter, a[1] + (b[1] - a[1]) * t + (random() - 0.5) * jitter]);
  }
  return out;
}

/** The brightness of the maps (by their drawing), and a count that names each new one. */
const brightness = new WeakMap<Geometry, { key: string; values: Float32Array; version: string }>();
let mapVersions = 0;

/** Growth left to the GPU when it is the last thing done to the drawing (filters aside) and compute shaders run. */
export const deferredGrowth: ModifierDef<any> = {
  ...realGrowth,
  apply(geo, p, ctx) {
    if (!ctx.final || !tuning.compute || !geo.shapes.length) return geo;
    if (ctx.following?.some((type) => !FILTERS.has(type))) return geo;
    if (geo.shapes.some((s) => s.batch || s.image || s.imageFill)) return geo;
    const spacing = Math.max(1, Number(p.spacing) || 6), capacity = Math.max(100, Math.min(200000, Math.round(p.points)));
    // The first points, path after path, each linked to its neighbours (a closed path round).
    const random = rng(Math.round(p.seed) * 7919 + 17);
    const b = bounds(geo);
    // Start: a small ring at At, or the drawing's own lines.
    const seeds: SubPath[] = p.start === 'outline' ? geo.shapes.flatMap((s) => s.subpaths) : [ring(b.x + p.at[0] * b.width, b.y + p.at[1] * b.height, Math.max(1, Number(p.size) || 20))];
    const paths = seeds.map((sp) => ({ closed: sp.closed, points: resample(sp, spacing, random) })).filter((l) => l.points.length > 1);
    const count = Math.min(capacity, paths.reduce((n, l) => n + l.points.length, 0));
    if (!count) return geo;
    const points = new Float32Array(capacity * 2), next = new Int32Array(capacity).fill(-1), prev = new Int32Array(capacity).fill(-1);
    let at = 0;
    for (const { closed, points: list } of paths) {
      const first = at, n = Math.min(list.length, capacity - at);
      if (n < 2) break;
      for (let k = 0; k < n; k++, at++) {
        points[at * 2] = list[k]![0]; points[at * 2 + 1] = list[k]![1];
        if (k > 0) prev[at] = at - 1;
        if (k < n - 1) next[at] = at + 1;
      }
      if (closed && n === list.length) { next[at - 1] = first; prev[first] = at - 1; }
    }
    // Inside itself: the drawing's closed shapes, as a mask over its box.
    let wall: GrowthSpec['wall'] = null;
    const closed = geo.shapes.map((s) => ({ ...s, subpaths: s.subpaths.filter((sp) => sp.closed) })).filter((s) => s.subpaths.length);
    if (p.contain && closed.length && b.width > 0 && b.height > 0) {
      const fit = WALL_SIDE / Math.max(b.width, b.height), cols = Math.max(1, Math.round(b.width * fit)), rows = Math.max(1, Math.round(b.height * fit));
      const box: [number, number, number, number] = [b.x, b.y, b.width, b.height];
      const inside = rasterize([{ viewBox: geo.viewBox, shapes: closed }], box, cols, rows);
      if (inside.some((v) => v)) wall = { box, cols, rows, inside };
    }
    // The grid: the Inside's box, or the drawing's and as much again on every side; cells at least the reach.
    const area = wall ? { x: wall.box[0], y: wall.box[1], width: wall.box[2], height: wall.box[3] } : { x: b.x - Math.max(b.width, b.height), y: b.y - Math.max(b.width, b.height), width: b.width + 2 * Math.max(b.width, b.height), height: b.height + 2 * Math.max(b.width, b.height) };
    const widest = p.map ? Math.max(spacing, Number(p.mapSpacing) || 0) : spacing;
    const cell = Math.max(widest * REACH, Math.max(area.width, area.height) / MAX_SIDE);
    const grid = { box: [area.x, area.y, area.width, area.height] as [number, number, number, number], cols: Math.max(1, Math.ceil(area.width / cell)), rows: Math.max(1, Math.ceil(area.height / cell)) };
    // Map: the other object's brightness over the grid's box (worked out again only when its drawing changes).
    const mapped = p.map ? ctx.target?.(p.map) ?? null : null;
    let map: GrowthSpec['map'] = null;
    if (mapped?.shapes.length) {
      const fit = MAP_SIDE / Math.max(grid.box[2], grid.box[3]), cols = Math.max(1, Math.round(grid.box[2] * fit)), rows = Math.max(1, Math.round(grid.box[3] * fit));
      const key = `${grid.box.join(',')}|${cols}x${rows}`;
      let held = brightness.get(mapped);
      if (!held || held.key !== key) {
        const values = new Float32Array(cols * rows), [x0, y0, w, h] = grid.box;
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) values[r * cols + c] = brightnessAt(mapped, [x0 + ((c + 0.5) / cols) * w, y0 + ((r + 0.5) / rows) * h]);
        brightness.set(mapped, (held = { key, values, version: `${key}|${++mapVersions}` }));
      }
      map = { cols, rows, values: held.values, version: held.version, spacing: Math.max(0.5, Number(p.mapSpacing) || 2), only: !!p.only };
    }
    const version = [capacity, count, spacing, Math.round(p.seed), p.start, String(p.at), p.size, p.contain, ...geo.shapes.map((s) => s.subpaths.length), points[0], points[1], points[count * 2 - 2], wall ? wall.box.join(',') : ''].join('|');
    const spec: GrowthSpec = {
      key: ctx.id ?? 'growth', capacity, start: { points, next, prev, count }, version, spacing,
      speed: Math.max(0, Number(p.speed) || 0), smooth: Math.max(0, Math.min(1, Number(p.smooth) || 0)), time: Math.max(0, Number(p.time) || 0), grid, wall, map,
    };
    // The lines' paint: the stroke, or the fill colour as a line.
    const first = geo.shapes[0]!, stroked = first.style.stroke && first.style.stroke !== 'none';
    const style: Shape['style'] = stroked ? first.style : { ...first.style, stroke: parseColor(String(first.style.fill ?? '')) ? String(first.style.fill) : '#000000', 'stroke-width': '1.5' };
    const outline = rectangle(b.x, b.y, Math.max(b.width, 1e-3), Math.max(b.height, 1e-3));
    const batch: GrowthBatch = { kind: 'growth', spec, outline };
    return { viewBox: geo.viewBox, shapes: [{ subpaths: outline, style: { ...style, fill: 'none' }, batch }], ...(geo.filters ? { filters: geo.filters } : {}) };
  },
};

/** A number from 0 to 1 from two whole numbers (a PCG-style hash). */
const hash = (a: N, b: N): N => {
  const h: N = uint(a).mul(uint(747796405)).add(uint(b).mul(uint(2891336453))).add(uint(1013904223)).toVar();
  h.assign(h.bitXor(h.shiftRight(uint(16))).mul(uint(2246822519)));
  h.assign(h.bitXor(h.shiftRight(uint(13))).mul(uint(3266489917)));
  return float(h.bitXor(h.shiftRight(uint(16))).bitAnd(uint(0xffffff))).div(16777216);
};

export interface Growth {
  key: string;
  capacity: number;
  pos: N; to: N; next: N; prev: N;
  /** The points made so far (atomic) and how many are in use (its copy, at most the capacity). */
  count: N; alive: N;
  cellCount: N; cellItems: N; wall: N; map: N;
  uniforms: Record<string, N>;
  passes: { clear: N; bin: N; force: N; move: N; split: N; tally: N };
  cells: number;
  wallCells: number;
  mapCells: number;
  time: number;
  version: string;
  mapVersion: string;
  plan: number;
}

export function createGrowth(key: string, capacity: number, cells: number, wallCells: number, mapCells: number): Growth {
  const pos: N = instancedArray(new Float32Array(capacity * 2), 'vec2');
  const to: N = instancedArray(new Float32Array(capacity * 2), 'vec2');
  const next: N = instancedArray(new Int32Array(capacity).fill(-1), 'int');
  const prev: N = instancedArray(new Int32Array(capacity).fill(-1), 'int');
  const count: N = instancedArray(new Uint32Array(1), 'uint').toAtomic();
  const alive: N = instancedArray(new Uint32Array(1), 'uint');
  const cellCount: N = instancedArray(new Uint32Array(cells), 'uint').toAtomic();
  const cellItems: N = instancedArray(new Int32Array(cells * PER_CELL), 'int');
  const wall: N = instancedArray(new Uint32Array(Math.max(1, wallCells)), 'uint');
  const map: N = instancedArray(new Float32Array(Math.max(1, mapCells)), 'float');
  // The grid's corner, cell size, cols and rows; the Inside's corner, cell width and height, cols, rows and whether there is one.
  const u = { spacing: uniform(6), smooth: uniform(0.5) } as Record<string, N>;
  u.gx = uniform(0); u.gy = uniform(0); u.cell = uniform(1); u.cols = uniform(1, 'int'); u.rows = uniform(1, 'int');
  u.wx = uniform(0); u.wy = uniform(0); u.ww = uniform(1); u.wh = uniform(1); u.wcols = uniform(1, 'int'); u.wrows = uniform(1, 'int'); u.walled = uniform(0);
  // The step's number (a new chance for every piece each step).
  u.tick = uniform(0, 'uint');
  // The map: its cols and rows over the grid's box, whether there is one, Spacing on it, Only on map.
  u.mcols = uniform(1, 'int'); u.mrows = uniform(1, 'int'); u.mapped = uniform(0); u.mapSpacing = uniform(2); u.only = uniform(0);
  const used: N = min(alive.element(0), uint(capacity));
  const cellOf = (q: N): N => {
    const cx: N = int(q.x.sub(u.gx).div(u.cell)).clamp(int(0), u.cols.sub(1));
    const cy: N = int(q.y.sub(u.gy).div(u.cell)).clamp(int(0), u.rows.sub(1));
    return vec2(cx, cy);
  };
  const clear = Fn(() => { atomicStore(cellCount.element(instanceIndex), uint(0)); })().compute(cells);
  const bin = Fn(() => {
    If(instanceIndex.lessThan(used), () => {
      const c: N = cellOf(pos.element(instanceIndex)).toVar();
      const index: N = int(c.y).mul(u.cols).add(int(c.x)).toVar();
      const slot: N = atomicAdd(cellCount.element(index), uint(1)).toVar();
      If(slot.lessThan(uint(PER_CELL)), () => { cellItems.element(index.mul(PER_CELL).add(int(slot))).assign(int(instanceIndex)); });
    });
  })().compute(capacity);
  const inside = (q: N): N => {
    const cx: N = int(q.x.sub(u.wx).div(u.ww)), cy: N = int(q.y.sub(u.wy).div(u.wh));
    const out: N = cx.lessThan(0).or(cy.lessThan(0)).or(cx.greaterThanEqual(u.wcols)).or(cy.greaterThanEqual(u.wrows));
    const c: N = cy.clamp(int(0), u.wrows.sub(1)).mul(u.wcols).add(cx.clamp(int(0), u.wcols.sub(1)));
    return select(u.walled.lessThan(0.5), float(1), select(out, float(0), float(wall.element(c))));
  };
  /** How bright the map is at q (0 off it, or without one). */
  const valueAt = (q: N): N => {
    const fx: N = q.x.sub(u.gx).div(u.cell.mul(float(u.cols))), fy: N = q.y.sub(u.gy).div(u.cell.mul(float(u.rows)));
    const cx: N = int(fx.mul(float(u.mcols))), cy: N = int(fy.mul(float(u.mrows)));
    const out: N = cx.lessThan(0).or(cy.lessThan(0)).or(cx.greaterThanEqual(u.mcols)).or(cy.greaterThanEqual(u.mrows));
    const c: N = cy.clamp(int(0), u.mrows.sub(1)).mul(u.mcols).add(cx.clamp(int(0), u.mcols.sub(1)));
    return select(u.mapped.lessThan(0.5).or(out), float(0), map.element(c));
  };
  /** The Spacing at q: the map's brightness from Spacing to Spacing on map. */
  const spacingAt = (q: N): N => u.spacing.add(u.mapSpacing.sub(u.spacing).mul(valueAt(q)));
  const force = Fn(() => {
    If(instanceIndex.lessThan(used), () => {
      const i: N = int(instanceIndex);
      const p: N = pos.element(i).toVar();
      const s: N = spacingAt(p).toVar(), R: N = s.mul(REACH).toVar();
      const m: N = vec2(0, 0).toVar();
      const a: N = prev.element(i).toVar(), b: N = next.element(i).toVar();
      // Smooth: towards the middle of its neighbours.
      If(a.greaterThanEqual(0).and(b.greaterThanEqual(0)), () => {
        m.addAssign(pos.element(a).add(pos.element(b)).mul(0.5).sub(p).mul(u.smooth.mul(0.5)));
      });
      // Its neighbours kept Spacing away.
      for (const n of [a, b]) {
        If(n.greaterThanEqual(0), () => {
          const d: N = pos.element(n).sub(p).toVar(), l: N = max(length(d), float(1e-6));
          m.addAssign(d.div(l).mul(l.sub(s)).mul(SPRING));
        });
      }
      // Pushed away by every point near it (its neighbours too: what makes the line grow).
      const c: N = cellOf(p).toVar();
      Loop({ start: int(-1), end: int(2), type: 'int', condition: '<' }, ({ i: dy }: { i: N }) => {
        Loop({ start: int(-1), end: int(2), type: 'int', condition: '<' }, ({ i: dx }: { i: N }) => {
          const cx: N = int(c.x).add(dx), cy: N = int(c.y).add(dy);
          If(cx.greaterThanEqual(0).and(cy.greaterThanEqual(0)).and(cx.lessThan(u.cols)).and(cy.lessThan(u.rows)), () => {
            const index: N = cy.mul(u.cols).add(cx).toVar();
            const many: N = int(min(atomicLoad(cellCount.element(index)), uint(PER_CELL))).toVar();
            Loop({ start: int(0), end: many, type: 'int', condition: '<' }, ({ i: k }: { i: N }) => {
              const j: N = cellItems.element(index.mul(PER_CELL).add(k)).toVar();
              If(j.notEqual(i), () => {
                const d: N = p.sub(pos.element(j)).toVar(), r: N = length(d).toVar();
                If(r.lessThan(R).and(r.greaterThan(1e-6)), () => { m.addAssign(d.div(r).mul(R.sub(r).div(R)).mul(s.mul(PUSH))); });
              });
            });
          });
        });
      });
      // At most MOVE Spacings a step; never out of the drawing.
      const ml: N = length(m);
      const limited: N = select(ml.greaterThan(s.mul(MOVE)), m.mul(s.mul(MOVE).div(max(ml, float(1e-6)))), m);
      // Only on map: as much as the map is bright there.
      const moved: N = select(u.only.greaterThan(0.5).and(u.mapped.greaterThan(0.5)), limited.mul(valueAt(p)), limited);
      const q: N = p.add(moved).toVar();
      to.element(i).assign(select(inside(q).greaterThan(0.5), q, p));
    });
  })().compute(capacity);
  const move = Fn(() => { If(instanceIndex.lessThan(used), () => { pos.element(instanceIndex).assign(to.element(instanceIndex)); }); })().compute(capacity);
  // A piece longer than Split Spacings gets a point in its middle (one per piece and step: each point splits the
  // piece after it, and is the only one that writes its own `next` and its next one's `prev`).
  const split = Fn(() => {
    If(instanceIndex.lessThan(used), () => {
      const i: N = int(instanceIndex);
      const j: N = next.element(i).toVar();
      If(j.greaterThanEqual(0), () => {
        const a: N = pos.element(i).toVar(), b: N = pos.element(j).toVar();
        const mid: N = a.add(b).mul(0.5);
        const here: N = select(u.only.greaterThan(0.5).and(u.mapped.greaterThan(0.5)), valueAt(mid), float(1)).toVar();
        const l: N = length(b.sub(a)).toVar(), sm: N = spacingAt(mid).toVar();
        const chance: N = l.greaterThan(sm.mul(GATE)).and(hash(uint(instanceIndex), u.tick).lessThan(here.mul(CHANCE)));
        If(here.greaterThan(0.02).and(l.greaterThan(sm.mul(SPLIT)).or(chance)), () => {
          const k: N = atomicAdd(count.element(0), uint(1)).toVar();
          If(k.lessThan(uint(capacity)), () => {
            const kk: N = int(k);
            pos.element(kk).assign(a.add(b).mul(0.5));
            to.element(kk).assign(a.add(b).mul(0.5));
            next.element(kk).assign(j);
            prev.element(kk).assign(i);
            next.element(i).assign(kk);
            prev.element(j).assign(kk);
          });
        });
      });
    });
  })().compute(capacity);
  // How many are in use now (the counter held at the capacity, so it never runs on).
  const tally = Fn(() => {
    const n: N = min(atomicLoad(count.element(0)), uint(capacity)).toVar();
    atomicStore(count.element(0), n);
    alive.element(0).assign(n);
  })().compute(1);
  return { key, capacity, pos, to, next, prev, count, alive, cellCount, cellItems, wall, map, uniforms: u, passes: { clear, bin, force, move, split, tally }, cells, wallCells, mapCells, time: 0, version: '', mapVersion: '', plan: 0 };
}

/** This frame's values and the steps owed; started again when new, changed, or time went back. */
export function updateGrowth(g: Growth, spec: GrowthSpec): void {
  const u = g.uniforms;
  u.spacing.value = spec.spacing; u.smooth.value = spec.smooth;
  const [gx, gy, gw] = spec.grid.box;
  u.gx.value = gx; u.gy.value = gy; u.cell.value = gw / spec.grid.cols; u.cols.value = spec.grid.cols; u.rows.value = spec.grid.rows;
  if (spec.wall) {
    const [wx, wy, ww, wh] = spec.wall.box;
    u.wx.value = wx; u.wy.value = wy; u.ww.value = ww / spec.wall.cols; u.wh.value = wh / spec.wall.rows; u.wcols.value = spec.wall.cols; u.wrows.value = spec.wall.rows; u.walled.value = 1;
  } else u.walled.value = 0;
  if (spec.map) {
    u.mcols.value = spec.map.cols; u.mrows.value = spec.map.rows; u.mapped.value = 1; u.mapSpacing.value = spec.map.spacing; u.only.value = spec.map.only ? 1 : 0;
    if (g.mapVersion !== spec.map.version) {
      const m = g.map.value.array as Float32Array;
      m.set(spec.map.values.subarray(0, m.length)); g.map.value.needsUpdate = true;
      g.mapVersion = spec.map.version;
    }
  } else { u.mapped.value = 0; g.mapVersion = ''; }
  const rate = RATE * spec.speed;
  g.plan = 0;
  if (g.version !== spec.version || spec.time < g.time - 1e-6) {
    // From the first state again.
    const { points, next, prev, count } = spec.start;
    (g.pos.value.array as Float32Array).set(points); g.pos.value.needsUpdate = true;
    (g.to.value.array as Float32Array).set(points); g.to.value.needsUpdate = true;
    (g.next.value.array as Int32Array).set(next); g.next.value.needsUpdate = true;
    (g.prev.value.array as Int32Array).set(prev); g.prev.value.needsUpdate = true;
    (g.count.value.array as Uint32Array)[0] = count; g.count.value.needsUpdate = true;
    (g.alive.value.array as Uint32Array)[0] = count; g.alive.value.needsUpdate = true;
    if (spec.wall) { const w = g.wall.value.array as Uint32Array; w.set(spec.wall.inside.subarray(0, w.length)); g.wall.value.needsUpdate = true; }
    g.version = spec.version;
    g.uniforms.tick.value = 0;
    // (Far into the timeline: only the last stretch is caught up, as if it had started then.)
    g.time = rate > 0 ? Math.max(0, spec.time - CATCH_UP / rate) : spec.time;
    g.plan = rate > 0 ? Math.min(CATCH_UP, Math.floor((spec.time - g.time) * rate + 1e-6)) : 0;
    g.time += g.plan / Math.max(rate, 1e-9);
    if (!(rate > 0)) g.time = spec.time;
    return;
  }
  if (!(rate > 0)) { g.time = spec.time; return; }
  const owed = Math.floor((spec.time - g.time) * rate + 1e-6);
  g.plan = Math.min(MAX_STEPS, Math.max(0, owed));
  // (More owed than a frame runs: it falls behind instead of catching up.)
  g.time = owed > MAX_STEPS ? spec.time : g.time + g.plan / rate;
}

/** Runs the steps owed (`compute`: the renderer's). */
export function stepGrowth(g: Growth, compute: (node: unknown) => void): void {
  for (let s = 0; s < g.plan; s++) {
    g.uniforms.tick.value = (g.uniforms.tick.value + 1) >>> 0;
    const { clear, bin, force, move, split, tally } = g.passes;
    compute(clear); compute(bin); compute(force); compute(move); compute(split); compute(tally);
  }
  g.plan = 0;
}

/** The mesh of one piece, drawn once per point (its piece to the next one): a quad, along 0–1 and across −1…1. */
export function growthGeometry(): InstancedBufferGeometry {
  const quad = new BufferGeometry();
  quad.setAttribute('position', new Float32BufferAttribute([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0], 3));
  quad.setIndex([0, 1, 2, 1, 3, 2]);
  const out = new InstancedBufferGeometry();
  out.index = quad.index;
  out.setAttribute('position', quad.getAttribute('position'));
  return out;
}

export interface GrowthUniforms { depth: N; width: N; opacity: N; scale: N; color: N }
export const growthUniforms = (): GrowthUniforms => ({ depth: uniform(0), width: uniform(1), opacity: uniform(1), scale: uniform(1), color: uniform(new Vector3()) as N });

/** Position, colour and opacity of the pieces: a capsule from each point to the next, its edge faded by coverage. */
export function growthNodes(g: Growth, uniforms: GrowthUniforms): { position: N; color: N; opacity: N } {
  const wide: N = uniforms.width.mul(uniforms.scale), drawn: N = max(wide, float(1));
  const margin: N = drawn.mul(0.5).add(1).div(uniforms.scale);
  const run: N = varyingProperty('float', 'growthRun'), whole: N = varyingProperty('float', 'growthLength'), across: N = varyingProperty('float', 'growthAcross');
  const position = Fn(() => {
    const where: N = attribute('position', 'vec3');
    const i: N = int(instanceIndex);
    const j: N = g.next.element(i).toVar();
    const ok: N = instanceIndex.lessThan(min(g.alive.element(0), uint(g.capacity))).and(j.greaterThanEqual(0));
    const a: N = g.pos.element(i).toVar(), b: N = g.pos.element(select(ok, j, i)).toVar();
    const d: N = b.sub(a).toVar(), l: N = length(d).toVar();
    const unit: N = select(l.greaterThan(1e-9), d.div(max(l, float(1e-9))), vec2(1, 0)).toVar();
    const beyond: N = select(where.x.lessThan(0.5), margin.negate(), margin);
    const p: N = a.add(d.mul(where.x)).add(unit.mul(beyond)).add(vec2(unit.y.negate(), unit.x).mul(where.y).mul(margin));
    run.assign(l.mul(where.x).add(beyond).mul(uniforms.scale));
    whole.assign(l.mul(uniforms.scale));
    across.assign(where.y.mul(drawn.mul(0.5).add(1)));
    // (Unused slots and line ends: nothing.)
    return select(ok, vec3(p, uniforms.depth), vec3(a, uniforms.depth));
  })();
  const out: N = max(max(run.negate(), run.sub(whole)), float(0));
  const cover: N = drawn.mul(0.5).add(0.5).sub(sqrt(out.mul(out).add(across.mul(across)))).clamp(0, 1).mul(wide.div(drawn));
  return { position, color: uniforms.color, opacity: uniforms.opacity.mul(cover) };
}
