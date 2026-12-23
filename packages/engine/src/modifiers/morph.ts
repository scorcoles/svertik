import { mixColor, parseColor, toHex } from '../color';
import { bounds, flatten, line, placedCopy, type Geometry, type Shape, type SubPath, type Vec2 } from '../geometry';
import { apply, IDENTITY, multiply, type Mat } from '../matrix';
import { defineModifier } from '../modifier';

/**
 * Morph: from this drawing to the shape of another object. Elements (Clone copies, letters…) are paired in their
 * order, the first with the first, and their paths the largest with the largest; paths are resampled to the same number of points along their length and interpolated.
 * If one has more paths than the other, the extra ones grow from (or shrink to) a point. The fill
 * also goes from one colour to the other. `amount` from 0 to 1: to animate it.
 * Nested in a Stagger, Field, Range or Each it gets one element at a time, and that one goes to its counterpart: the
 * letters of a word change one after another. (A target that is one drawing: every element becomes it, whole.)
 * With `steps`: the original, `steps` in-between shapes and the target, each one
 * an element (Step, Color, Explosion…). Amount then says how far the sequence goes.
 */
export const morph = defineModifier({
  type: 'morph',
  label: 'Morph',
  kind: 'deformer',
  params: {
    target: { type: 'node', default: '', label: 'To' },
    amount: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Amount' },
    points: { type: 'number', default: 200, min: 16, max: 1000, step: 8, label: 'Points', ramp: false },
    colors: { type: 'boolean', default: true, label: 'Blend colors', animatable: false },
    steps: { type: 'number', default: 0, min: 0, max: 100, step: 1, ramp: false, label: 'Steps' },
  },
  apply(geo, p, ctx) {
    const target = p.target ? ctx.target?.(p.target) : null;
    if (!target) return geo;
    const T = Math.max(0, Math.min(1, p.amount));
    const n = Math.max(16, Math.round(p.points));
    const pairs = ctx.element ? pairsOfOne(geo, target, n, ctx.element.index) : pairsOf(geo, target, n);
    if (!pairs) return geo;
    const fillOf = (s: Shape) => parseColor(s.style.fill ?? '#000000');
    const at = (t: number, clone?: number): Shape[] => pairs.map(({ shape, to, paths, whole }) => {
      let style = shape.style;
      if (p.colors) {
        const ca = fillOf(shape), cb = fillOf(to);
        if (ca && cb && shape.style.fill !== 'none') style = { ...style, fill: toHex(mixColor(ca, cb, t)) };
      }
      const { subpaths: _subpaths, instance, ...rest } = shape;
      const own = { ...rest, style, ...(clone !== undefined ? { clone } : {}) };
      if (whole) {
        // The same outline placed elsewhere: its own curves moved, a copy the renderer draws as one.
        const m = IDENTITY.map((v, k) => v + (whole[k]! - v) * t) as Mat;
        if (Math.abs(m[0] * m[3] - m[1] * m[2]) > 1e-9) {
          return placedCopy({
            ...own,
            instance: instance ? { source: instance.source, matrix: multiply(m, instance.matrix) } : { source: shape.subpaths, matrix: m },
            ...(shape.materialTransform ? { materialTransform: multiply(m, shape.materialTransform) } : {}),
          }, shape.subpaths, m, true);
        }
      }
      return { ...own, subpaths: paths.map(({ pa, pb }): SubPath => {
        const pts = pa.map((q, k) => [q[0] + (pb[k]![0] - q[0]) * t, q[1] + (pb[k]![1] - q[1]) * t] as Vec2);
        return { start: pts[0]!, segs: pts.map((q, k) => line(q, pts[(k + 1) % pts.length]!)), closed: true };
      }) };
    });
    const steps = Math.max(0, Math.round(p.steps));
    const packed = ctx.packed && steps ? packedSteps(pairs, steps, T, p.colors) : null;
    if (packed) return { viewBox: geo.viewBox, shapes: [packed] };
    // Without steps: one shape at `amount`. With steps: the whole sequence, from the original (0) up to `amount`.
    const out: Shape[] = steps === 0 ? at(T) : Array.from({ length: steps + 2 }, (_, i) => at((i / (steps + 1)) * T, i)).flat();
    return { viewBox: geo.viewBox, shapes: out };
  },
});

/**
 * The whole sequence packed, for a renderer that draws the copies itself (see ModifierContext.packed): when every
 * shape is the same drawing in the same colours, only placed elsewhere at each step. Null otherwise.
 */
function packedSteps(pairs: Pair[], steps: number, T: number, colors: boolean): Shape | null {
  const placed = pairs.map(({ shape, whole }) => (whole ? shape.instance ?? { source: shape.subpaths, matrix: IDENTITY } : null));
  const first = pairs[0]!.shape, source = placed[0]?.source;
  if (!source || first.imageFill || first.texture || first.image || first.gradients) return null;
  const look = JSON.stringify([first.style, first.wrap]), fill = first.style.fill ?? '#000000';
  for (const [i, { shape, to }] of pairs.entries()) {
    if (placed[i]?.source !== source || JSON.stringify([shape.style, shape.wrap]) !== look) return null;
    if (colors && fill !== 'none' && (to.style.fill ?? '#000000') !== fill) return null;
  }
  const per = pairs.length, matrices = new Float64Array((steps + 2) * per * 6);
  const b = bounds({ viewBox: [0, 0, 0, 0], shapes: [{ subpaths: source, style: {} }] });
  const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  let o = 0;
  for (let s = 0; s < steps + 2; s++) {
    const t = (s / (steps + 1)) * T;
    for (let i = 0; i < per; i++) {
      const { whole } = pairs[i]!;
      const m = multiply(IDENTITY.map((v, k) => v + (whole![k]! - v) * t) as Mat, placed[i]!.matrix);
      for (let k = 0; k < 6; k++) matrices[o++] = m[k]!;
      for (let c = 0; c < 4; c++) {
        const [x, y] = apply(m, [b.x + (c & 1) * b.width, b.y + (c >> 1) * b.height]);
        box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
      }
    }
  }
  const { subpaths: _s, instance: _i, clone: _c, materialTransform: _m, ...rest } = first;
  return { ...rest, subpaths: [], packed: { source, matrices, box, per } };
}

interface Item { pts: Vec2[]; shape: Shape; area: number }
/** A shape of the drawing: where its paths' points come from and go, the shape it takes its colour from. */
interface Pair {
  shape: Shape; to: Shape; paths: { pa: Vec2[]; pb: Vec2[] }[];
  /** The whole shape only moves, turns or stretches: the matrix that takes it there. */
  whole: Mat | null;
}

// The pairs of two drawings, kept while neither changes (Amount may be animated over them).
const known = new WeakMap<Geometry, { target: Geometry; n: number; pairs: Pair[] | null }>();

function pairsOf(geo: Geometry, target: Geometry, n: number): Pair[] | null {
  const held = known.get(geo);
  if (held?.target === target && held.n === n) return held.pairs;
  const pairs = makePairs(geo, target, n);
  known.set(geo, { target, n, pairs });
  return pairs;
}

// The pairs of one element of a drawing (nested in an effector), kept by its first shape: the element comes in a new
// geometry every frame, with the same shapes while nothing before it changes.
const knownOne = new WeakMap<Shape, { shapes: readonly Shape[]; target: Geometry; n: number; index: number; pairs: Pair[] | null }>();
const targets = new WeakMap<Geometry, { n: number; items: Item[][] }>();

function pairsOfOne(geo: Geometry, target: Geometry, n: number, index: number): Pair[] | null {
  const first = geo.shapes[0];
  if (!first) return null;
  const held = knownOne.get(first);
  if (held && held.target === target && held.n === n && held.index === index && held.shapes.length === geo.shapes.length && held.shapes.every((s, i) => s === geo.shapes[i])) return held.pairs;
  let theirs = targets.get(target);
  if (theirs?.n !== n) targets.set(target, (theirs = { n, items: elements(target, n) }));
  const to = theirs!.items, last = to.at(-1);
  let pairs: Pair[] | null = null;
  if (last?.length) {
    // A word or a line at a time: its letters, each to its own by the number it has in the text.
    const keys = [...new Set(geo.shapes.map((s) => s.clone ?? -1))].sort((a, b) => a - b), mine = elements(geo, n);
    const several = to.length > 1 && keys.length > 1 && mine.length === keys.length;
    const from = several ? mine : [bySize(mine.flat())];
    if (from.every((items) => items.length)) {
      const theirOwn = from.map((_, i) => (to.length < 2 ? to[0] : to[several ? keys[i]! : index]));
      pairs = pairUp(from, theirOwn, last);
    }
  }
  knownOne.set(first, { shapes: geo.shapes, target, n, index, pairs });
  return pairs;
}

function makePairs(geo: Geometry, target: Geometry, n: number): Pair[] | null {
  let from = elements(geo, n), to = elements(target, n);
  // Elements go one with another in order; a drawing that is not made of them pairs all its paths.
  if (from.length < 2 || to.length < 2) { from = [bySize(from.flat())]; to = [bySize(to.flat())]; }
  if (!from[0]?.length || !to[0]?.length) return null;
  return pairUp(from, to, to.at(-1)!);
}

/** The paths of each element with those of its counterpart (none: it shrinks away at the centre of `last`'s smallest). */
function pairUp(from: readonly Item[][], to: readonly (Item[] | undefined)[], last: Item[]): Pair[] {
  const made = new Map<Shape, Pair>();
  for (let e = 0; e < Math.max(from.length, to.length); e++) {
    const A = from[e], B = to[e];
    const lastA = (A ?? from[from.length - 1]!).at(-1)!, lastB = (B ?? last).at(-1)!;
    for (let i = 0; i < Math.max(A?.length ?? 0, B?.length ?? 0); i++) {
      const a = A?.[i], b = B?.[i];
      // What has no pair grows or shrinks at the centre of its smallest counterpart.
      const pa = a ? a.pts : collapse(b!.pts, centroid(lastA.pts));
      const pb = align(pa, b ? b.pts : collapse(a!.pts, centroid(lastB.pts)));
      const owner = (a ?? lastA).shape;
      const pair = made.get(owner);
      if (pair) pair.paths.push({ pa, pb });
      else made.set(owner, { shape: owner, to: (b ?? lastB).shape, paths: [{ pa, pb }], whole: null });
    }
  }
  for (const pair of made.values()) if (pair.paths.length === pair.shape.subpaths.length) pair.whole = placement(pair.paths);
  return [...made.values()];
}

/** The paths of each element in the order of the elements (all of them in one without any), the largest first. */
function elements(geo: Geometry, n: number): Item[][] {
  const byKey = new Map<number, Item[]>();
  for (const shape of geo.shapes) for (const sp of shape.subpaths) {
    const pts = resample(sp, n);
    if (!pts.length) continue;
    const key = shape.clone ?? -1, list = byKey.get(key), item = { pts, shape, area: Math.abs(areaOf(pts)) };
    if (list) list.push(item); else byKey.set(key, [item]);
  }
  return [...byKey].sort((a, b) => a[0] - b[0]).map(([, items]) => bySize(items));
}

/** The largest first; those of one size (but for rounding) in the order they came. */
function bySize(items: Item[]): Item[] {
  const sorted = items.map((item, order) => ({ item, order })).sort((a, b) => b.item.area - a.item.area);
  const out: Item[] = [];
  for (let i = 0; i < sorted.length;) {
    let j = i + 1;
    while (j < sorted.length && sorted[j]!.item.area >= sorted[i]!.item.area * (1 - 1e-6)) j++;
    out.push(...sorted.slice(i, j).sort((a, b) => a.order - b.order).map(({ item }) => item));
    i = j;
  }
  return out;
}

/** The matrix that takes every point to its pair, or null when none does (a least-squares fit, then checked). */
function placement(paths: Pair['paths']): Mat | null {
  let count = 0, mx = 0, my = 0, ux = 0, uy = 0;
  for (const { pa, pb } of paths) pa.forEach((p, i) => { const q = pb[i]!; count++; mx += p[0]; my += p[1]; ux += q[0]; uy += q[1]; });
  mx /= count; my /= count; ux /= count; uy /= count;
  let xx = 0, xy = 0, yy = 0, xu = 0, yu = 0, xv = 0, yv = 0;
  for (const { pa, pb } of paths) pa.forEach((p, i) => {
    const x = p[0] - mx, y = p[1] - my, u = pb[i]![0] - ux, v = pb[i]![1] - uy;
    xx += x * x; xy += x * y; yy += y * y; xu += x * u; yu += y * u; xv += x * v; yv += y * v;
  });
  const det = xx * yy - xy * xy;
  if (!(det > 1e-9 * (xx + yy) ** 2)) return null;
  const a = (xu * yy - yu * xy) / det, c = (yu * xx - xu * xy) / det, b = (xv * yy - yv * xy) / det, d = (yv * xx - xv * xy) / det;
  const e = ux - a * mx - c * my, f = uy - b * mx - d * my;
  const off = Math.max(1e-3, Math.sqrt((xx + yy) / count) * 1e-3);
  for (const { pa, pb } of paths) for (let i = 0; i < pa.length; i++) {
    const [x, y] = pa[i]!, q = pb[i]!;
    if (Math.abs(a * x + c * y + e - q[0]) > off || Math.abs(b * x + d * y + f - q[1]) > off) return null;
  }
  return [a, b, c, d, e, f];
}

/** n points spread along the path's length (closed or not). */
function resample(sp: SubPath, n: number): Vec2[] {
  const pts = flatten(sp, 12);
  if (sp.closed) pts.push(sp.start);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  const L = cum[cum.length - 1]!;
  if (L <= 0) return [];
  const out: Vec2[] = [];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const d = (k / n) * L;
    while (j < cum.length - 2 && cum[j + 1]! < d) j++;
    const seg = cum[j + 1]! - cum[j]! || 1;
    const f = (d - cum[j]!) / seg;
    const a = pts[j]!, b = pts[j + 1]!;
    out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  return out;
}

/** Reorders b (direction and start point) so each point goes to the nearest one of a: less twisting. */
function align(a: Vec2[], b: Vec2[]): Vec2[] {
  const n = a.length;
  const sameDir = Math.sign(areaOf(a)) === Math.sign(areaOf(b)) || areaOf(b) === 0;
  const base = sameDir ? b : [...b].reverse();
  // (Every point: with some of them, how far apart the two are and their sizes would weigh in the choice.)
  const cost = (off: number) => {
    let s = 0;
    for (let k = 0; k < n; k++) {
      const q = base[(k + off) % n]!, r = a[k]!;
      s += (q[0] - r[0]) ** 2 + (q[1] - r[1]) ** 2;
    }
    return s;
  };
  let best = 0, bestCost = Infinity;
  const stride = Math.max(1, Math.floor(n / 64));
  for (let off = 0; off < n; off += stride) {
    const c = cost(off);
    if (c < bestCost) [best, bestCost] = [off, c];
  }
  for (let off = best - stride; off <= best + stride; off++) {
    const o = (off + n) % n;
    const c = cost(o);
    if (c < bestCost) [best, bestCost] = [o, c];
  }
  return base.map((_, k) => base[(k + best) % n]!);
}

const collapse = (like: Vec2[], at: Vec2): Vec2[] => like.map(() => [at[0], at[1]]);
const centroid = (pts: Vec2[]): Vec2 => [pts.reduce((s, q) => s + q[0], 0) / pts.length, pts.reduce((s, q) => s + q[1], 0) / pts.length];
function areaOf(pts: Vec2[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!, b = pts[(i + 1) % pts.length]!;
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}
