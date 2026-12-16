// Release › Into: drawings as vessels that the pieces let out fill up. Where each piece comes out is planned ahead,
// with no look at the simulation: a vessel's level rises by what has gone into it, as a liquid's would (in all its
// parts at once), and each piece comes out as high as it fits straight over a spot of that level, so it falls on the
// pile and never appears inside it. What doesn't fit any more doesn't come out.
import { bounds, line, type Geometry, type Shape, type SubPath } from '../geometry';
import { regionOf, toSubPath } from '../clip';
import { union } from '../polygon';
import { rasterize } from './flow';

/** Cells across a vessel's larger side. */
const CELLS = 180;
/**
 * How much of a vessel poured pieces cover once it is full. What lies loose leaves about a fifth in gaps, and more
 * along the walls: the wider the pieces are for it (`reach` of the usual one against its `deepest` place), the less goes in.
 */
const FILLS = 0.8, WALLS = 0.5;
const packedOf = (v: Vessel, reach: number) => FILLS * (1 - WALLS * Math.min(1, reach / Math.max(v.deepest, 1e-6)));
/** Spots tried for each piece, and how many of the pieces before it it keeps away from. */
const TRIES = 10;
const RECENT = 6;

export interface Vessel {
  x: number;
  y: number;
  cell: number;
  cols: number;
  rows: number;
  /** px from each cell's centre to the outline (0 outside). */
  depth: Float32Array;
  /** Its area, in px², and for each row how much of it lies in that row and below. */
  area: number;
  below: Float64Array;
  deepest: number;
}

export function vesselOf(geo: Geometry): Vessel | null {
  const b = bounds(geo), size = Math.max(b.width, b.height);
  if (!(b.width > 0 && b.height > 0)) return null;
  const cell = size / CELLS, cols = Math.ceil(b.width / cell) + 2, rows = Math.ceil(b.height / cell) + 2;
  const x = b.x - cell, y = b.y - cell;
  const filled = rasterize([{ ...geo, shapes: geo.shapes.filter((s) => s.style.fill !== 'none') }], [x, y, cols * cell, rows * cell], cols, rows);
  const depth = new Float32Array(cols * rows);
  for (let k = 0; k < depth.length; k++) depth[k] = filled[k] ? Infinity : 0;
  // Distances by two sweeps (chamfer: the steps to the eight cells around).
  const near = (k: number, from: number, by: number) => { const d = depth[from]! + by; if (d < depth[k]!) depth[k] = d; };
  for (let j = 1; j < rows - 1; j++) for (let i = 1; i < cols - 1; i++) { const k = j * cols + i; if (depth[k]) { near(k, k - 1, 1); near(k, k - cols, 1); near(k, k - cols - 1, Math.SQRT2); near(k, k - cols + 1, Math.SQRT2); } }
  for (let j = rows - 2; j > 0; j--) for (let i = cols - 2; i > 0; i--) { const k = j * cols + i; if (depth[k]) { near(k, k + 1, 1); near(k, k + cols, 1); near(k, k + cols + 1, Math.SQRT2); near(k, k + cols - 1, Math.SQRT2); } }
  const below = new Float64Array(rows + 1);
  let deepest = 0;
  for (let j = rows - 1; j >= 0; j--) {
    let inRow = 0;
    for (let i = 0; i < cols; i++) { const k = j * cols + i; if (!depth[k]) continue; inRow++; depth[k] = (depth[k]! - 0.5) * cell; deepest = Math.max(deepest, depth[k]!); }
    below[j] = below[j + 1]! + inRow * cell * cell;
  }
  return below[0]! > 0 ? { x, y, cell, cols, rows, depth, area: below[0]!, below, deepest } : null;
}

/** The walls of some drawings: a block around them all with their insides cut out, for a Physics to keep bodies in. */
export function wallsOf(drawings: Geometry[]): Geometry | null {
  const regions = drawings.map((g) => { const b = bounds(g); return regionOf(g.shapes.filter((s) => s.style.fill !== 'none'), Math.max(b.width, b.height) / 300); }).filter((r) => r.length);
  if (!regions.length) return null;
  const inner = regions.length > 1 ? union(regions[0]!, ...regions.slice(1)) : regions[0]!;
  const rings = inner.flat().map(toSubPath).filter((s): s is SubPath => !!s);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of rings) for (const { p: [x, y] } of s.segs) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const t = Math.max(x1 - x0, y1 - y0) * 0.15 + 20;
  const c: [number, number][] = [[x0 - t, y0 - t], [x1 + t, y0 - t], [x1 + t, y1 + t], [x0 - t, y1 + t]];
  const block: SubPath = { start: c[0]!, segs: c.map((p, i) => line(p, c[(i + 1) % 4]!)), closed: true };
  return { viewBox: [x0 - t, y0 - t, x1 - x0 + 2 * t, y1 - y0 + 2 * t], shapes: [{ subpaths: [block, ...rings], style: { 'fill-rule': 'evenodd' } }] };
}

/** A piece to be let out: its centre, how far it reaches from it, and its area. */
export interface Piece { x: number; y: number; reach: number; area: number }
/** Where it comes out (its centre) and how much smaller it is made to fit; null: there is no room left. */
export type Spot = { x: number; y: number; scale: number } | null;

/** Where each piece comes out, in order. `fill`: how full the vessels get (1: as poured pieces fill them). */
export function plan(vessels: Vessel[], pieces: Piece[], fill: number, random: (n: number) => number): Spot[] {
  const usual = pieces.reduce((sum, p) => sum + p.reach, 0) / Math.max(1, pieces.length);
  const state = vessels.map((v) => ({ v, taken: 0, packed: packedOf(v, usual), room: v.area * packedOf(v, usual) * fill, level: v.rows - 1, recent: [] as [number, number][] }));
  let drawn = 0;
  return pieces.map((piece) => {
    // Into the one that is least full, so they all rise together.
    let best: (typeof state)[number] | null = null;
    for (const s of state) if (s.taken < s.room && (!best || s.taken / s.room < best.taken / best.room)) best = s;
    if (!best) return null;
    const { v } = best;
    // (Too large for it anywhere: made as large as goes in with some room to fall.)
    const scale = Math.min(1, (v.deepest * 0.85) / Math.max(piece.reach, 1e-6)), reach = piece.reach * scale, area = piece.area * scale * scale;
    if (best.taken + area > best.room) { best.taken = best.room; return null; }
    const covered = best.taken / best.packed;
    best.taken += area;
    while (best.level > 0 && v.below[best.level]! < covered) best.level--;
    const fits = (k: number) => v.depth[k]! >= reach;
    const rowOf = (j: number) => { const out: number[] = []; for (let i = 0; i < v.cols; i++) if (fits(j * v.cols + i)) out.push(i); return out; };
    // The row where it would lie on the level, or the nearest one it fits in (over it first).
    const first = Math.max(0, best.level - Math.ceil(reach / v.cell));
    let j = first, row: number[] = [];
    for (let off = 0; off < v.rows && !row.length; off++) for (const at of off ? [first - off, first + off] : [first]) if (at >= 0 && at < v.rows) { row = rowOf(at); if (row.length) { j = at; break; } }
    if (!row.length) return null;
    let spot: [number, number] = [0, 0], far = -1;
    for (let n = 0; n < TRIES; n++) {
      const i = row[Math.min(row.length - 1, Math.floor(random(drawn++) * row.length))]!;
      // Straight up from there, as high as it fits.
      let top = j;
      while (top > 0 && fits((top - 1) * v.cols + i)) top--;
      const at: [number, number] = [v.x + (i + 0.5) * v.cell, v.y + (top + 0.5) * v.cell];
      const away = best.recent.reduce((d, q) => Math.min(d, Math.hypot(q[0] - at[0], q[1] - at[1])), 1e9);
      if (away > far) { far = away; spot = at; }
    }
    best.recent.push(spot);
    if (best.recent.length > RECENT) best.recent.shift();
    return { x: spot[0], y: spot[1], scale };
  });
}

/** The area some shapes fill (px²), from their outlines' points: near enough to tell how much room they take. */
export function areaOf(shapes: Shape[]): number {
  let total = 0;
  for (const s of shapes) {
    let own = 0;
    for (const sp of s.subpaths) {
      let [x, y] = sp.start, sx = x, sy = y;
      for (const seg of sp.segs) for (const t of [0.25, 0.5, 0.75, 1]) {
        if (t === 0.25) { sx = x; sy = y; }
        const u = 1 - t;
        const nx = u * u * u * sx + 3 * u * u * t * seg.c1[0] + 3 * u * t * t * seg.c2[0] + t * t * t * seg.p[0];
        const ny = u * u * u * sy + 3 * u * u * t * seg.c1[1] + 3 * u * t * t * seg.c2[1] + t * t * t * seg.p[1];
        own += x * ny - nx * y; x = nx; y = ny;
      }
      own += x * sp.start[1] - sp.start[0] * y;
    }
    total = Math.max(total, Math.abs(own) / 2);
  }
  return total;
}
