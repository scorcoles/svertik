import { ease, EASES, type Ease } from '../animation';
import { mapPoints, placeInstance, type Shape } from '../geometry';
import { defineModifier } from '../modifier';
import { rng } from '../random';
import { keyFor } from './weighted';

/**
 * Hop: the elements of a grid (Clone grid copies, Mosaic tiles…) move to neighbouring cells and stay there. Every
 * Interval seconds a Share of them sets off, each in a random direction (Directions: straight, diagonal or both)
 * up to Steps cells, never off the grid (with Free, only to cells nobody is in), and gets there in Travel seconds
 * along its Ease. Where each one is follows from the start, step by step, so a given time always gives the same
 * picture. A Clone per layer, each with its own Hop and Seed, makes layers that move on their own.
 */

/** Each element's cell (row, column) after each step, worked out once and carried on. */
interface Walk { step: number; rows: Int32Array[]; cols: Int32Array[] }
const walks = new Map<string, Walk>();

const STRAIGHT: [number, number][] = [[0, 1], [0, -1], [1, 0], [-1, 0]];
const DIAGONAL: [number, number][] = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

export interface HopSettings { interval: number; travel: number; ease: string; share: number; directions: string; steps: number; free: boolean; time: unknown; seed: number }

/**
 * Where each element is now, as a shift (dx, dy per element) from where it was drawn: `cells` its grid row and
 * column, `centres` where it is drawn (for the pitch between cells). Null when nothing moves. svertikGL's Hop
 * uses it on a Clone's packed copies.
 */
export function hopShifts(cells: Int32Array, centres: Float64Array, p: HopSettings, id: string): Float64Array | null {
  const n = cells.length / 2;
  if (!n) return null;
  let rows = 0, cols = 0;
  for (let i = 0; i < n; i++) { rows = Math.max(rows, cells[i * 2]! + 1); cols = Math.max(cols, cells[i * 2 + 1]! + 1); }
  // The pitch between cells, from where the elements are: the mean centre of the first and last column (row).
  const along = (axis: 0 | 1, last: number) => {
    let a = 0, na = 0, b = 0, nb = 0, lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) { const c = cells[i * 2 + 1 - axis]!; lo = Math.min(lo, c); hi = Math.max(hi, c); }
    if (hi <= lo || last < 2) return 0;
    for (let i = 0; i < n; i++) {
      const c = cells[i * 2 + 1 - axis]!, v = centres[i * 2 + axis]!;
      if (c === lo) { a += v; na++; } else if (c === hi) { b += v; nb++; }
    }
    return (b / nb - a / na) / (hi - lo);
  };
  const px = along(0, cols), py = along(1, rows);

  // The walk: step by step from each element's own cell.
  const dirs = p.directions === 'diagonal' ? DIAGONAL : p.directions === 'all' ? [...STRAIGHT, ...DIAGONAL] : STRAIGHT;
  const reach = Math.max(1, Math.round(p.steps));
  const interval = Math.max(0.05, p.interval);
  const time = Math.max(0, Number(p.time) || 0);
  const target = Math.floor(time / interval + 1e-9) + 1;
  const key = `${id}|${rows}x${cols}|${n}|${p.share}|${p.directions}|${reach}|${p.free}|${p.seed}`;
  let walk = walks.get(key);
  if (!walk || walk.step > target) {
    const r = new Int32Array(n), c = new Int32Array(n);
    for (let i = 0; i < n; i++) { r[i] = cells[i * 2]!; c[i] = cells[i * 2 + 1]!; }
    walk = { step: 0, rows: [r], cols: [c] };
  }
  for (let budget = 20000; walk.step < target && budget > 0; budget--) {
    const r0: Int32Array = walk.rows[walk.step]!, c0: Int32Array = walk.cols[walk.step]!;
    const r1: Int32Array = r0.slice(), c1: Int32Array = c0.slice();
    const random = rng(Math.round(p.seed) * 7919 + (walk.step + 1) * 104729);
    const taken = new Set<number>();
    if (p.free) for (let i = 0; i < n; i++) taken.add(r0[i]! * cols + c0[i]!);
    // In a random order, so no element always goes first.
    const order = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [order[i], order[j]] = [order[j]!, order[i]!]; }
    for (const i of order) {
      const go = random() < p.share, pick = random(), far = random();
      if (!go) continue;
      const [dr, dc] = dirs[Math.floor(pick * dirs.length)]!;
      const k = 1 + Math.floor(far * reach);
      const r = r0[i]! + dr * k, c = c0[i]! + dc * k;
      if (r < 0 || c < 0 || r >= rows || c >= cols) continue;
      if (p.free) {
        if (taken.has(r * cols + c)) continue;
        taken.delete(r0[i]! * cols + c0[i]!);
        taken.add(r * cols + c);
      }
      r1[i] = r; c1[i] = c;
    }
    walk = { step: walk.step + 1, rows: [...walk.rows, r1], cols: [...walk.cols, c1] };
  }
  if (walks.size > 64 && !walks.has(key)) walks.clear();
  walks.set(key, walk);

  // Now: on the way from the cell of the step before to this one's, over the first Travel seconds of the interval.
  const k = Math.min(walk.step, target);
  const from = Math.max(0, k - 1);
  const travel = Math.max(0, p.travel);
  const local = time - (k - 1) * interval;
  const done = travel <= 0 ? 1 : ease(p.ease as Ease, Math.max(0, Math.min(1, local / travel)));
  const out = new Float64Array(n * 2);
  let any = false;
  for (let i = 0; i < n; i++) {
    const rA = walk.rows[from]![i]!, cA = walk.cols[from]![i]!, rB = walk.rows[k]![i]!, cB = walk.cols[k]![i]!;
    const r = rA + (rB - rA) * done, c = cA + (cB - cA) * done;
    const dx = (c - cells[i * 2 + 1]!) * px, dy = (r - cells[i * 2]!) * py;
    out[i * 2] = dx; out[i * 2 + 1] = dy;
    if (dx || dy) any = true;
  }
  return any ? out : null;
}

export const hop = defineModifier({
  type: 'hop',
  label: 'Hop',
  kind: 'deformer',
  params: {
    interval: { type: 'number', default: 1, min: 0.05, max: 20, step: 0.05, unit: 's', label: 'Interval', ramp: false },
    travel: { type: 'number', default: 0.5, min: 0, max: 20, step: 0.05, unit: 's', label: 'Travel', ramp: false },
    ease: { type: 'enum', default: 'ease-in-out', options: EASES.filter((e) => e !== 'hold'), label: 'Ease', animatable: false },
    share: { type: 'number', display: 'percent', default: 0.2, min: 0, max: 1, step: 0.01, label: 'Share', ramp: false },
    directions: { type: 'enum', default: 'straight', options: ['straight', 'diagonal', 'all'] as const, label: 'Directions', animatable: false },
    steps: { type: 'number', default: 1, min: 1, max: 16, step: 1, label: 'Steps', ramp: false },
    free: { type: 'boolean', default: false, label: 'Free cells only', animatable: false },
    time: { type: 'number', default: 0, defaultExpr: 'scene.time', min: 0, step: 0.01, unit: 's', label: 'Time', random: false, ramp: false },
    seed: { type: 'seed', default: 1 },
  },
  apply(geo, p, ctx) {
    // The cells: each element with its grid place (its first shape's row and column), as Life reads them.
    const keyOf = keyFor(geo, 'elements');
    const first = new Map<number, Shape>();
    geo.shapes.forEach((s, i) => { const k = keyOf(s, i); if (k >= 0 && !first.has(k)) first.set(k, s); });
    const keys = [...first.keys()].filter((k) => first.get(k)!.gridRow !== undefined && first.get(k)!.gridColumn !== undefined).sort((a, b) => a - b);
    if (!keys.length) return geo;
    const cells = new Int32Array(keys.length * 2), centres = new Float64Array(keys.length * 2);
    keys.forEach((k, i) => {
      const s = first.get(k)!;
      cells[i * 2] = s.gridRow!; cells[i * 2 + 1] = s.gridColumn!;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const sp of s.subpaths) for (const q of [sp.start, ...sp.segs.map((g) => g.p)]) { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
      centres[i * 2] = (x0 + x1) / 2; centres[i * 2 + 1] = (y0 + y1) / 2;
    });
    const shifts = hopShifts(cells, centres, p, ctx.id ?? '');
    if (!shifts) return geo;
    const shift = new Map<number, [number, number]>();
    keys.forEach((k, i) => { const dx = shifts[i * 2]!, dy = shifts[i * 2 + 1]!; if (dx || dy) shift.set(k, [dx, dy]); });
    if (!shift.size) return geo;
    return {
      ...geo,
      shapes: geo.shapes.map((s, si) => {
        const d = shift.get(keyOf(s, si));
        if (!d) return s;
        const moved = mapPoints({ viewBox: geo.viewBox, shapes: [s] }, ([x, y]) => [x + d[0], y + d[1]]).shapes[0]!;
        return placeInstance(moved, [1, 0, 0, 1, d[0], d[1]]);
      }),
    };
  },
});
