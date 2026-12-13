// Points spread evenly along a drawing's outlines, each with the way out of the drawing there: what an emitter
// that is another object's outline (Particles › Emitter: Object) picks its birthplaces from.
import type { Geometry, Vec2 } from './geometry';
import { polylines } from './paths';
import { bounds } from './geometry';
import { rasterize } from './modifiers/flow';
import { rng } from './random';

/** How many points an outline is spread into. */
export const OUTLINE_SAMPLES = 4096;
const cache = new WeakMap<Geometry, Float32Array | null>();

/** Whether `p` is inside the closed polygon `pts` (crossings). */
function inside(pts: Vec2[], p: Vec2): boolean {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i]!, b = pts[j]!;
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}

/**
 * `n` points evenly along the outlines of `geo`, as x, y and the unit normal out of the drawing (nx, ny), in a
 * row. The way out is that of its largest contour, the others' by their own direction: a letter's counters face
 * into their hole, as fonts wind them. Null for a drawing with no length.
 */
export function outlineSamples(geo: Geometry, n = OUTLINE_SAMPLES): Float32Array | null {
  if (cache.has(geo)) return cache.get(geo)!;
  const lines = polylines(geo, 8).filter((l) => l.length > 0 && l.pts.length > 1);
  const total = lines.reduce((sum, l) => sum + l.length, 0);
  let out: Float32Array | null = null;
  if (total > 0) {
    // Which side is out: try the left normal at the middle of the largest contour.
    const area = (pts: Vec2[]) => { let a = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j]![0] - pts[i]![0]) * (pts[j]![1] + pts[i]![1]); return a; };
    const largest = lines.reduce((best, l) => (Math.abs(area(l.pts)) > Math.abs(area(best.pts)) ? l : best));
    let side = 1;
    {
      const k = Math.floor(largest.pts.length / 2), a = largest.pts[k - 1] ?? largest.pts[0]!, b = largest.pts[k]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (b[1] - a[1]) / len, ny = -(b[0] - a[0]) / len;
      const eps = Math.max(1e-3, largest.length * 1e-4);
      if (inside(largest.pts, [(a[0] + b[0]) / 2 + nx * eps, (a[1] + b[1]) / 2 + ny * eps])) side = -1;
    }
    out = new Float32Array(n * 4);
    let line = 0, seg = 1, before = 0;
    for (let i = 0; i < n; i++) {
      const at = ((i + 0.5) / n) * total;
      while (line < lines.length - 1 && at > before + lines[line]!.length) { before += lines[line]!.length; line++; seg = 1; }
      const l = lines[line]!, s = at - before;
      while (seg < l.pts.length - 1 && l.cum[seg]! < s) seg++;
      const a = l.pts[seg - 1]!, b = l.pts[seg]!, span = l.cum[seg]! - l.cum[seg - 1]!;
      const f = span > 0 ? Math.min(1, Math.max(0, (s - l.cum[seg - 1]!) / span)) : 0;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      out.set([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, ((b[1] - a[1]) / len) * side, (-(b[0] - a[0]) / len) * side], i * 4);
    }
  }
  cache.set(geo, out);
  return out;
}

const areas = new WeakMap<Geometry, Map<string, Float32Array | null>>();

/**
 * `n` points spread at random over what `geo` fills (non-zero winding), in the same layout as `outlineSamples`
 * with no way out (0, 0): the same every time for the same drawing. With `falloff` (px), densest on the side the
 * angle `toward` (degrees) points to, thinning out as e^(−distance / falloff) away from it. Null for a drawing
 * that fills nothing.
 */
export function areaSamples(geo: Geometry, n = OUTLINE_SAMPLES, toward = -90, falloff = 0): Float32Array | null {
  const key = falloff > 0 ? `${toward}|${falloff}` : '';
  let cached = areas.get(geo);
  if (cached?.has(key)) return cached.get(key)!;
  const b = bounds(geo);
  let out: Float32Array | null = null;
  if (b.width > 0 && b.height > 0) {
    // Cells of a grid about 256 across, those it covers; each point in one of them, anywhere in it.
    const cell = Math.max(b.width, b.height) / 256;
    const cols = Math.max(1, Math.ceil(b.width / cell)), rows = Math.max(1, Math.ceil(b.height / cell));
    const solid = rasterize([geo], [b.x, b.y, cols * cell, rows * cell], cols, rows);
    const filled: number[] = [];
    for (let k = 0; k < solid.length; k++) if (solid[k]) filled.push(k);
    if (filled.length) {
      // How much each cell is picked: evenly, or by its distance from the side it is densest on.
      const ax = Math.cos((toward * Math.PI) / 180), ay = Math.sin((toward * Math.PI) / 180);
      const along = (k: number) => ((k % cols) + 0.5) * cell * ax + (Math.floor(k / cols) + 0.5) * cell * ay;
      let edge = -Infinity;
      if (falloff > 0) for (const k of filled) edge = Math.max(edge, along(k));
      const sum: number[] = [];
      let total = 0;
      for (const k of filled) { total += falloff > 0 ? Math.exp(-(edge - along(k)) / falloff) : 1; sum.push(total); }
      const random = rng(7);
      out = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        const r = random() * total;
        let lo = 0, hi = sum.length - 1;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (sum[mid]! < r) lo = mid + 1; else hi = mid; }
        const k = filled[lo]!;
        out[i * 4] = b.x + ((k % cols) + random()) * cell;
        out[i * 4 + 1] = b.y + (Math.floor(k / cols) + random()) * cell;
      }
    }
  }
  if (!cached) areas.set(geo, (cached = new Map()));
  cached.set(key, out);
  return out;
}
