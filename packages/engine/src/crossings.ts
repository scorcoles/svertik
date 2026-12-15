// Where paths cross: each other, themselves or another drawing's. For Intersection, which puts a point of the path
// on every crossing.
import { cubicAt, splitCubic, type Cubic, type Geometry, type SubPath, type Vec2 } from './geometry';

/** A crossing on a contour: on which segment, how far along it (0–1), and which of the points it is. */
export interface Cut { seg: number; t: number; point: number }
export interface Crossings {
  /** Where the crossings are, each place once however many lines meet there. */
  points: Vec2[];
  /** The crossings on each contour of the drawing, as `contoursOf` lists them. */
  cuts: Cut[][];
}

/** The most crossings looked for: past them the rest are left out (a scribble over a scribble). */
const MAX_CROSSINGS = 4000;

/** A drawing's contours, in order, the closed ones with their last side written out. */
export function contoursOf(geo: Geometry): SubPath[] {
  return geo.shapes.flatMap((shape) => shape.subpaths.map(sealed));
}
export function sealed(sp: SubPath): SubPath {
  const last = sp.segs.at(-1)?.p;
  if (!sp.closed || !last || Math.hypot(last[0] - sp.start[0], last[1] - sp.start[1]) < 1e-9) return sp;
  return { ...sp, segs: [...sp.segs, side(last, sp.start)] };
}
const side = (a: Vec2, b: Vec2): Cubic => ({ c1: [a[0] + (b[0] - a[0]) / 3, a[1] + (b[1] - a[1]) / 3], c2: [a[0] + ((b[0] - a[0]) * 2) / 3, a[1] + ((b[1] - a[1]) * 2) / 3], p: b });

/** How far a segment's controls stray from its chord. */
function bulge(p0: Vec2, s: Cubic): number {
  const dx = s.p[0] - p0[0], dy = s.p[1] - p0[1], len = Math.hypot(dx, dy);
  const off = (q: Vec2) => (len > 1e-12 ? Math.abs((q[0] - p0[0]) * dy - (q[1] - p0[1]) * dx) / len : Math.hypot(q[0] - p0[0], q[1] - p0[1]));
  return Math.max(off(s.c1), off(s.c2));
}
/** Whether a segment is a straight side. */
export const isStraight = (p0: Vec2, s: Cubic): boolean => bulge(p0, s) <= 1e-6 * (1 + Math.hypot(s.p[0] - p0[0], s.p[1] - p0[1]));

interface Piece { ax: number; ay: number; bx: number; by: number; contour: number; seg: number; t0: number; t1: number; n: number; last: boolean }

/** Contours cut into short straight pieces; `step`: how far from the curve they may be. */
function piecesOf(contours: readonly SubPath[], step: number, skip?: readonly boolean[]): Piece[] {
  const out: Piece[] = [];
  contours.forEach((sp, contour) => {
    if (skip?.[contour]) return;
    let p0 = sp.start, n = 0;
    const from = out.length;
    sp.segs.forEach((s, seg) => {
      // (A cubic's distance to its chord falls with the square of the pieces.)
      const count = isStraight(p0, s) ? 1 : Math.min(48, Math.max(4, Math.ceil(Math.sqrt(bulge(p0, s) / step))));
      let a = p0;
      for (let i = 1; i <= count; i++) {
        const b = i === count ? s.p : cubicAt(p0, s, i / count);
        if (a[0] !== b[0] || a[1] !== b[1]) out.push({ ax: a[0], ay: a[1], bx: b[0], by: b[1], contour, seg, t0: (i - 1) / count, t1: i / count, n: n++, last: false });
        a = b;
      }
      p0 = s.p;
    });
    if (out.length > from) out[out.length - 1]!.last = true;
  });
  return out;
}

const slope = (p0: Vec2, s: Cubic, t: number): Vec2 => {
  const u = 1 - t, a = 3 * u * u, b = 6 * u * t, c = 3 * t * t;
  return [a * (s.c1[0] - p0[0]) + b * (s.c2[0] - s.c1[0]) + c * (s.p[0] - s.c2[0]), a * (s.c1[1] - p0[1]) + b * (s.c2[1] - s.c1[1]) + c * (s.p[1] - s.c2[1])];
};

/**
 * Where the contours of a drawing cross `others` (another drawing's contours) and, with `itself`, one another and
 * themselves. Contours that lie one on the other (a drawing painted twice) don't cross, and lines that run along
 * each other don't either.
 */
export function crossingsOf(own: readonly SubPath[], others: readonly SubPath[], itself: boolean): Crossings {
  const cuts: Cut[][] = own.map(() => []), points: Vec2[] = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const sp of own) for (const q of [sp.start, ...sp.segs.map((s) => s.p)]) { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
  const size = Math.max(x1 - x0, y1 - y0);
  if (!(size > 0)) return { points, cuts };

  // The same contour twice: worked out once, its crossings given to both.
  const keys = own.map((sp) => JSON.stringify([sp.start, sp.segs]));
  const first = keys.map((key) => keys.indexOf(key)), twin = first.map((at, i) => at !== i);
  const step = size * 2e-4;
  const mine = piecesOf(own, step, twin);
  const theirs = others.length ? piecesOf(others, step) : [];

  // A place, given once: what falls within a hair of one already there is that one.
  const near = size * 1e-4, places = new Map<string, number>();
  const placeOf = (q: Vec2): number => {
    const i = Math.floor(q[0] / (2 * near)), j = Math.floor(q[1] / (2 * near));
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const at = places.get(`${i + a},${j + b}`);
      if (at !== undefined && Math.hypot(points[at]![0] - q[0], points[at]![1] - q[1]) <= near) return at;
    }
    points.push(q);
    places.set(`${i},${j}`, points.length - 1);
    return points.length - 1;
  };

  const startOf = (sp: SubPath, seg: number): Vec2 => (seg ? sp.segs[seg - 1]!.p : sp.start);
  const meet = (a: Piece, b: Piece, from: readonly SubPath[], both: boolean) => {
    const rx = a.bx - a.ax, ry = a.by - a.ay, sx = b.bx - b.ax, sy = b.by - b.ay;
    const cross = rx * sy - ry * sx;
    if (Math.abs(cross) <= 1e-9 * Math.hypot(rx, ry) * Math.hypot(sx, sy)) return;
    const qx = b.ax - a.ax, qy = b.ay - a.ay;
    const u = (qx * sy - qy * sx) / cross, v = (qx * ry - qy * rx) / cross;
    if (u < -1e-7 || u > 1 + 1e-7 || v < -1e-7 || v > 1 + 1e-7) return;
    let t = a.t0 + (a.t1 - a.t0) * Math.max(0, Math.min(1, u)), w = b.t0 + (b.t1 - b.t0) * Math.max(0, Math.min(1, v));
    const pa = startOf(own[a.contour]!, a.seg), sa = own[a.contour]!.segs[a.seg]!, pb = startOf(from[b.contour]!, b.seg), sb = from[b.contour]!.segs[b.seg]!;
    // From the pieces to the curves themselves (Newton's method, a few steps from very near).
    for (let k = 0; k < 4; k++) {
      const p = cubicAt(pa, sa, t), q = cubicAt(pb, sb, w), da = slope(pa, sa, t), db = slope(pb, sb, w);
      const det = da[0] * db[1] - da[1] * db[0], ex = q[0] - p[0], ey = q[1] - p[1];
      if (Math.abs(det) < 1e-12 || Math.hypot(ex, ey) < 1e-9 * size) break;
      const nt = t + (ex * db[1] - ey * db[0]) / det, nw = w + (ex * da[1] - ey * da[0]) / det;
      if (Math.abs(nt - t) > a.t1 - a.t0 || Math.abs(nw - w) > b.t1 - b.t0) break;
      t = Math.max(0, Math.min(1, nt)); w = Math.max(0, Math.min(1, nw));
    }
    const point = placeOf(cubicAt(pa, sa, t));
    cuts[a.contour]!.push({ seg: a.seg, t, point });
    if (both) cuts[b.contour]!.push({ seg: b.seg, t: w, point });
  };

  // Pieces by the squares of a grid they pass through, so each one only meets those around it.
  const sweep = (against: Piece[], from: readonly SubPath[], both: boolean) => {
    const cell = Math.max(size / Math.max(1, Math.min(256, Math.ceil(Math.sqrt(against.length)))), 1e-9);
    const span = (p: Piece) => [Math.floor((Math.max(x0, Math.min(p.ax, p.bx)) - x0) / cell - 1e-6), Math.floor((Math.max(y0, Math.min(p.ay, p.by)) - y0) / cell - 1e-6), Math.floor((Math.min(x1, Math.max(p.ax, p.bx)) - x0) / cell + 1e-6), Math.floor((Math.min(y1, Math.max(p.ay, p.by)) - y0) / cell + 1e-6)] as const;
    const grid = new Map<number, number[]>();
    against.forEach((p, i) => {
      const [i0, j0, i1, j1] = span(p);
      for (let i1_ = i0; i1_ <= i1; i1_++) for (let j = j0; j <= j1; j++) { const key = i1_ * 4096 + j, list = grid.get(key); if (list) list.push(i); else grid.set(key, [i]); }
    });
    const tried = new Int32Array(against.length).fill(-1);
    mine.forEach((a, n) => {
      const [i0, j0, i1, j1] = span(a);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const m of grid.get(i * 4096 + j) ?? []) {
        if (tried[m] === n || points.length >= MAX_CROSSINGS) continue;
        tried[m] = n;
        const b = against[m]!;
        // (Among its own: each pair once, and not a piece with the one that goes on from it.)
        if (both && (m <= n || (a.contour === b.contour && (Math.abs(a.n - b.n) <= 1 || (own[a.contour]!.closed && ((a.n === 0 && b.last) || (b.n === 0 && a.last))))))) continue;
        meet(a, b, from, both);
      }
    });
  };
  if (itself) sweep(mine, own, true);
  if (theirs.length) sweep(theirs, others, false);
  first.forEach((at, i) => { if (at !== i) cuts[i] = cuts[at]!; });
  return { points, cuts };
}

/**
 * A contour with a point of its own at each cut, and which crossing each of its points is (the start, then every
 * segment's end; -1: none). A cut at a point it already had uses that one.
 */
export function cutContour(sp: SubPath, cuts: readonly Cut[]): { path: SubPath; at: number[] } {
  const segs: Cubic[] = [], at: number[] = [-1];
  let p0 = sp.start;
  sp.segs.forEach((s, i) => {
    const here = cuts.filter((c) => c.seg === i).sort((a, b) => a.t - b.t);
    let rest = s, done = 0;
    let end = -1;
    for (const c of here) {
      if (c.t <= 1e-4) { if (at[at.length - 1]! < 0) at[at.length - 1] = c.point; continue; }
      if (c.t >= 1 - 1e-4) { end = c.point; continue; }
      if (c.t - done < 1e-5) continue;
      const [a, b] = splitCubic(p0, rest, (c.t - done) / (1 - done));
      segs.push(a); at.push(c.point);
      p0 = a.p; rest = b; done = c.t;
    }
    segs.push(rest); at.push(end);
    p0 = s.p;
  });
  // A closed contour ends where it starts: one point.
  if (sp.closed && segs.length) {
    const one = at[0]! >= 0 ? at[0]! : at[at.length - 1]!;
    at[0] = one; at[at.length - 1] = one;
  }
  return { path: { start: sp.start, segs, closed: sp.closed }, at };
}
