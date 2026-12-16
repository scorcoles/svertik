import type { Vec2 } from './geometry';

/** Cells along the longer side of the grid that tells where a figure's outline is. */
const CELLS = 96;

/**
 * A figure (its outline and holes as polygons, even-odd) to cut lines by, for String Art and Spider Web. Most lines go
 * nowhere near its outline, or cross little of it: a grid knows which cells the outline crosses (any other is wholly
 * inside or outside), and each row of it the sides that reach it, so a line is only compared with those.
 */
export interface Figure {
  x: number; y: number; width: number; height: number;
  /** Whether a box is clear of the outline: 1 inside, 0 outside, −1 not clear. */
  side(x0: number, y0: number, x1: number, y1: number): number;
  /** The parts of the line a–b inside it; those shorter than `least` are left out, and a gap that short doesn't cut it. */
  parts(a: Vec2, b: Vec2, least: number): [Vec2, Vec2][];
}

/** Null when the polygons take up no room. */
export function figureOf(polys: Vec2[][]): Figure | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const poly of polys) for (const [x, y] of poly) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const size = Math.max(x1 - x0, y1 - y0);
  if (!(size > 0)) return null;
  const cell = size / CELLS, columns = Math.floor((x1 - x0) / cell) + 1, rows = Math.floor((y1 - y0) / cell) + 1;
  const column = (x: number) => Math.max(0, Math.min(columns - 1, Math.floor((x - x0) / cell))), row = (y: number) => Math.max(0, Math.min(rows - 1, Math.floor((y - y0) / cell)));
  // Per cell: 3 the outline may cross it, 0 not known yet, 1 outside, 2 inside. Per row: the sides that reach it.
  const cells = new Uint8Array(columns * rows);
  const sides: { p: Vec2; q: Vec2; first: number }[][] = Array.from({ length: rows }, () => []);
  for (const poly of polys) for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const p = poly[j]!, q = poly[i]!, first = row(Math.min(p[1], q[1])), last = row(Math.max(p[1], q[1])), side = { p, q, first };
    for (let r = first; r <= last; r++) sides[r]!.push(side);
    // (A long side, in steps no longer than a cell, so that its box doesn't take the whole grid.)
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])) / cell));
    for (let s = 0; s < steps; s++) {
      const ax = p[0] + (q[0] - p[0]) * s / steps, ay = p[1] + (q[1] - p[1]) * s / steps, bx = p[0] + (q[0] - p[0]) * (s + 1) / steps, by = p[1] + (q[1] - p[1]) * (s + 1) / steps;
      for (let r = row(Math.min(ay, by)), r1 = row(Math.max(ay, by)); r <= r1; r++) for (let c = column(Math.min(ax, bx)), c1 = column(Math.max(ax, bx)); c <= c1; c++) cells[r * columns + c] = 3;
    }
  }
  const inside = (x: number, y: number) => {
    if (y < y0 || y > y1) return false;
    let odd = false;
    for (const { p, q } of sides[row(y)]!) if (q[1] > y !== p[1] > y && x < (p[0] - q[0]) * (y - q[1]) / (p[1] - q[1]) + q[0]) odd = !odd;
    return odd;
  };
  return {
    x: x0, y: y0, width: x1 - x0, height: y1 - y0,
    side(ax, ay, bx, by) {
      if (ax < x0 || ay < y0 || bx > x1 || by > y1) return -1;
      const c0 = column(ax), c1 = column(bx), r0 = row(ay), r1 = row(by);
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (cells[r * columns + c] === 3) return -1;
      const at = r0 * columns + c0;
      if (!cells[at]) cells[at] = inside(x0 + (c0 + 0.5) * cell, y0 + (r0 + 0.5) * cell) ? 2 : 1;
      return cells[at]! - 1;
    },
    parts(a, b, least) {
      const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy), cuts: number[] = [];
      const r0 = row(Math.min(a[1], b[1])), r1 = row(Math.max(a[1], b[1]));
      for (let r = r0; r <= r1; r++) for (const { p, q, first } of sides[r]!) {
        // (A side that reaches several of these rows: once.)
        if (r !== Math.max(r0, first)) continue;
        // Which side of the line each end of this side of the outline is on.
        const u = (p[0] - a[0]) * dy - (p[1] - a[1]) * dx, v = (q[0] - a[0]) * dy - (q[1] - a[1]) * dx;
        if (u > 0 === v > 0) continue;
        const k = u / (u - v), x = p[0] + (q[0] - p[0]) * k, y = p[1] + (q[1] - p[1]) * k;
        const t = ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy);
        if (t > 0 && t < 1) cuts.push(t);
      }
      cuts.sort((m, n) => m - n);
      cuts.push(1);
      const at = (t: number): Vec2 => (t === 0 ? a : t === 1 ? b : [a[0] + dx * t, a[1] + dy * t]);
      const out: [Vec2, Vec2][] = [];
      // In or out at its widest stretch, where that is surest, and the other way past each crossing.
      let widest = 0, before = 0;
      for (let i = 0, t0 = 0; i < cuts.length; t0 = cuts[i++]!) if (cuts[i]! - t0 > widest) { widest = cuts[i]! - t0; before = i; }
      const t0 = before ? cuts[before - 1]! : 0, middle = (t0 + cuts[before]!) / 2;
      let within = inside(a[0] + dx * middle, a[1] + dy * middle) !== (before % 2 === 1), from = -1;
      for (let i = 0, start = 0; i < cuts.length; start = cuts[i++]!, within = !within) {
        const end = cuts[i]!;
        if (within && from < 0) from = start;
        // (A hair outside, where the polygon leaves its curve, doesn't cut the line in two.)
        if (from >= 0 && ((!within && (end - start) * length > least) || i === cuts.length - 1)) {
          const to = within ? end : start;
          if ((to - from) * length > least) out.push([at(from), at(to)]);
          from = -1;
        }
      }
      return out;
    },
  };
}
