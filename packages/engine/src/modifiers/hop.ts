import { ease, EASES, type Ease } from '../animation';
import { mapPoints, placeInstance, type Geometry, type Shape } from '../geometry';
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
    geo.shapes.forEach((s, i) => {
      const k = keyOf(s, i);
      if (k < 0) return;
      if (!first.has(k)) first.set(k, s);
    });
    const keys = [...first.keys()].filter((k) => first.get(k)!.gridRow !== undefined && first.get(k)!.gridColumn !== undefined).sort((a, b) => a - b);
    if (!keys.length) return geo;
    let rows = 0, cols = 0;
    for (const k of keys) { const s = first.get(k)!; rows = Math.max(rows, s.gridRow! + 1); cols = Math.max(cols, s.gridColumn! + 1); }
    // The pitch between cells, from where the elements are: the centres of each column and each row.
    const colX = new Map<number, number[]>(), rowY = new Map<number, number[]>();
    for (const k of keys) {
      const s = first.get(k)!;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const sp of s.subpaths) for (const q of [sp.start, ...sp.segs.map((g) => g.p)]) { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
      if (!(x1 >= x0)) continue;
      (colX.get(s.gridColumn!) ?? colX.set(s.gridColumn!, []).get(s.gridColumn!)!).push((x0 + x1) / 2);
      (rowY.get(s.gridRow!) ?? rowY.set(s.gridRow!, []).get(s.gridRow!)!).push((y0 + y1) / 2);
    }
    const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    const pitch = (m: Map<number, number[]>) => {
      const at = [...m.entries()].sort((a, b) => a[0] - b[0]);
      if (at.length < 2) return 0;
      return (mean(at[at.length - 1]![1]) - mean(at[0]![1])) / (at[at.length - 1]![0] - at[0]![0]);
    };
    const px = pitch(colX), py = pitch(rowY);

    // The walk: step by step from each element's own cell.
    const n = keys.length;
    const dirs = p.directions === 'diagonal' ? DIAGONAL : p.directions === 'all' ? [...STRAIGHT, ...DIAGONAL] : STRAIGHT;
    const reach = Math.max(1, Math.round(p.steps));
    const interval = Math.max(0.05, p.interval);
    const time = Math.max(0, Number(p.time) || 0);
    const target = Math.floor(time / interval + 1e-9) + 1;
    const id = `${ctx.id ?? ''}|${rows}x${cols}|${n}|${keys.join(',').length}|${p.share}|${p.directions}|${reach}|${p.free}|${p.seed}`;
    let walk = walks.get(id);
    if (!walk || walk.step > target) {
      walk = { step: 0, rows: [Int32Array.from(keys, (k) => first.get(k)!.gridRow!)], cols: [Int32Array.from(keys, (k) => first.get(k)!.gridColumn!)] };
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
    if (walks.size > 64 && !walks.has(id)) walks.clear();
    walks.set(id, walk);

    // Now: on the way from the cell of the step before to this one's, over the first Travel seconds of the interval.
    const k = Math.min(walk.step, target);
    const from = Math.max(0, k - 1);
    const travel = Math.max(0, p.travel);
    const local = time - (k - 1) * interval;
    const done = travel <= 0 ? 1 : ease(p.ease as Ease, Math.max(0, Math.min(1, local / travel)));
    const index = new Map(keys.map((key, i) => [key, i]));
    const shift = new Map<number, [number, number]>();
    for (const [key, i] of index) {
      const home = first.get(key)!;
      const rA = walk.rows[from]![i]!, cA = walk.cols[from]![i]!, rB = walk.rows[k]![i]!, cB = walk.cols[k]![i]!;
      const r = rA + (rB - rA) * done, c = cA + (cB - cA) * done;
      const dx = (c - home.gridColumn!) * px, dy = (r - home.gridRow!) * py;
      if (dx || dy) shift.set(key, [dx, dy]);
    }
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
