import { ring, simplify } from './clip';
import type { SubPath } from './geometry';
import { orient } from './modifiers/metaball';
import type { Pair, Ring } from './polygon';

/** Field samples per call, at most: big or detailed shapes get a coarser grid. */
const MAX_SAMPLES = 90_000;

/**
 * Outlines parallel to a filled drawing (an offset), from the signed distance to its closed paths: for each
 * level, the outline `level` px outside it (negative: inside), with round corners where it grows. Holes are
 * respected (even-odd). One field serves every level, so several outlines cost little more than one. `quality`
 * is the grid's cells along the longer side. Open paths are ignored; a level that leaves nothing gives [].
 */
export function offsetOutlines(subpaths: SubPath[], levels: number[], quality = 100): SubPath[][] {
  const closed = subpaths.filter((sp) => sp.closed && sp.segs.length);
  if (!closed.length || !levels.length) return levels.map(() => []);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const sp of closed) for (const q of [sp.start, ...sp.segs.flatMap((g) => [g.c1, g.c2, g.p])]) {
    x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]);
  }
  const top = Math.max(0, ...levels);
  const width = Math.max(x1 - x0, 1), height = Math.max(y1 - y0, 1);
  const longest = Math.max(width, height);
  // The grid covers the drawing and the furthest outline outside it.
  const area = ((width + 2 * top) / longest) * ((height + 2 * top) / longest);
  const q = Math.max(16, Math.min(quality, Math.sqrt(MAX_SAMPLES / area)));
  const cell = longest / q;
  const rings: Ring[] = closed.map((sp) => {
    const pts = [sp.start, ...sp.segs.map((g) => g.p)];
    const w = Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0]));
    const h = Math.max(...pts.map((p) => p[1])) - Math.min(...pts.map((p) => p[1]));
    return ring(sp, Math.max(cell * 3, Math.min(w, h) / 12));
  }).filter((r) => r.length >= 4);
  if (!rings.length) return levels.map(() => []);
  const pad = top + 2 * cell;
  const gx0 = x0 - pad - cell, gy0 = y0 - pad - cell;
  const nx = Math.ceil((width + 2 * pad) / cell) + 3, ny = Math.ceil((height + 2 * pad) / cell) + 3;
  const field = distanceField(rings, gx0, gy0, nx, ny, cell, Math.max(top, -Math.min(0, ...levels)) + 3 * cell);
  return levels.map((level) => {
    const loops = contour(field, nx, ny, gx0, gy0, cell, level);
    const simple = simplify([loops.map((l) => [...l, l[0]!] as Ring)], cell * 0.25)[0] ?? [];
    // Straight segments through the simplified points: a curve through so few points would bulge where the
    // outline has corners (an inner offset keeps them sharp); a quarter of a cell is below what shows.
    return orient(simple.map((r) => r.slice(0, -1) as Pair[])).map(polyline);
  });
}

/**
 * The outlines where a field over a grid of texels (`values`, `width` × `height`, row by row, over `box`: x, y,
 * width, height) reaches each of `levels`: the parts at least that high, as smooth closed paths (curves through the
 * crossings, holes the other way round). For fields that rise inwards from a drawing's outline (its distance, an
 * Inflate membrane): the drawing cut at those heights. A level nothing reaches gives [].
 */
export function levelOutlines(values: ArrayLike<number>, width: number, height: number, box: [number, number, number, number], levels: number[]): SubPath[][] {
  const cw = box[2] / width, ch = box[3] / height;
  // (A border of texels all round, below every level, so every outline closes.)
  const nx = width + 2, ny = height + 2;
  return levels.map((level) => {
    const f = new Float64Array(nx * ny).fill(1);
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) f[(j + 1) * nx + i + 1] = level - values[j * width + i]!;
    const loops = contour(f, nx, ny, 0, 0, 1).map((loop) => loop.map(([x, y]) => [box[0] + (x - 0.5) * cw, box[1] + (y - 0.5) * ch] as Pair));
    const simple = simplify([loops.map((l) => [...l, l[0]!] as Ring)], Math.min(cw, ch) * 0.2)[0] ?? [];
    return orient(simple.map((r) => r.slice(0, -1) as Pair[]).filter((r) => r.length >= 3)).map(smoothLoop);
  });
}

/** A closed polygon as a smooth path: a curve through its points (Catmull-Rom as cubic Béziers). */
function smoothLoop(pts: Pair[]): SubPath {
  const n = pts.length, at = (i: number) => pts[((i % n) + n) % n]!;
  const segs = pts.map((_, i) => {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    return {
      c1: [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6] as [number, number],
      c2: [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6] as [number, number],
      p: [p2[0], p2[1]] as [number, number],
    };
  });
  return { start: [pts[0]![0], pts[0]![1]], segs, closed: true };
}

/** A closed polygon as a path of straight segments. */
function polyline(pts: Pair[]): SubPath {
  const segs = [...pts.slice(1), pts[0]!].map(([x, y]) => ({ c1: [x, y] as [number, number], c2: [x, y] as [number, number], p: [x, y] as [number, number] }));
  return { start: [pts[0]![0], pts[0]![1]], segs, closed: true };
}

/**
 * Marching squares: the loops where the field crosses 0 (as Metaball's, which it matches), with numeric edge ids
 * instead of text keys, since Feather runs it once per band. Edge ids: horizontal (i,j)–(i+1,j) is j·nx + i;
 * vertical (i,j)–(i,j+1) is nx·ny + j·nx + i.
 */
function contour(f: Float64Array, nx: number, ny: number, ox: number, oy: number, cell: number, level = 0): Pair[][] {
  const V = nx * ny;
  const a = new Int32Array(2 * V).fill(-1), b = new Int32Array(2 * V).fill(-1);
  const link = (x: number, y: number) => {
    if (a[x] === -1) a[x] = y; else b[x] = y;
    if (a[y] === -1) a[y] = x; else b[y] = x;
  };
  const point = (e: number): Pair => {
    const vertical = e >= V, k = vertical ? e - V : e, i = k % nx, j = (k - i) / nx;
    const p = f[k]! - level, q = (vertical ? f[k + nx]! : f[k + 1]!) - level;
    const t = p === q ? 0.5 : p / (p - q);
    return vertical ? [ox + i * cell, oy + (j + t) * cell] : [ox + (i + t) * cell, oy + j * cell];
  };
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const k = j * nx + i;
      const v0 = f[k]! - level, v1 = f[k + 1]! - level, v2 = f[k + nx + 1]! - level, v3 = f[k + nx]! - level;
      const c = (v0 < 0 ? 1 : 0) | (v1 < 0 ? 2 : 0) | (v2 < 0 ? 4 : 0) | (v3 < 0 ? 8 : 0);
      if (c === 0 || c === 15) continue;
      const top = k, bottom = k + nx, left = V + k, right = V + k + 1;
      const centre = (v0 + v1 + v2 + v3) / 4 < 0;
      switch (c) {
        case 1: case 14: link(left, top); break;
        case 2: case 13: link(top, right); break;
        case 3: case 12: link(left, right); break;
        case 4: case 11: link(right, bottom); break;
        case 6: case 9: link(top, bottom); break;
        case 7: case 8: link(left, bottom); break;
        case 5: if (centre) { link(left, bottom); link(top, right); } else { link(left, top); link(right, bottom); } break;
        case 10: if (centre) { link(left, top); link(right, bottom); } else { link(left, bottom); link(top, right); } break;
      }
    }
  }
  const used = new Uint8Array(2 * V);
  const loops: Pair[][] = [];
  for (let start = 0; start < 2 * V; start++) {
    if (a[start] === -1 || used[start]) continue;
    const loop: Pair[] = [];
    let prev = -1, cur = start;
    while (cur !== -1 && !used[cur]) {
      used[cur] = 1;
      loop.push(point(cur));
      const n1 = a[cur]!, n2 = b[cur]!;
      const next = n1 !== -1 && n1 !== prev && !used[n1] ? n1 : n2 !== -1 && n2 !== prev && !used[n2] ? n2 : -1;
      prev = cur;
      cur = next;
    }
    if (loop.length >= 3) loops.push(loop);
  }
  return loops;
}

/**
 * The signed distance to the rings (negative inside, even-odd) on a grid, clamped to ±`reach`: beyond it no
 * outline asked for passes, so only its side matters. Inside or outside comes from each row's crossings (once per
 * row, not per sample); the distance, from the segments in the buckets around the sample (buckets of `reach`).
 */
function distanceField(rings: Ring[], ox: number, oy: number, nx: number, ny: number, cell: number, reach: number): Float64Array {
  const ax: number[] = [], ay: number[] = [], bx: number[] = [], by: number[] = [];
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    ax.push(r[j]![0]); ay.push(r[j]![1]); bx.push(r[i]![0]); by.push(r[i]![1]);
  }
  const n = ax.length;
  // Buckets of segments, each listed in every bucket its box touches.
  const size = Math.max(reach, cell * 4);
  const bw = Math.ceil((nx * cell) / size) + 1, bh = Math.ceil((ny * cell) / size) + 1;
  const buckets: number[][] = Array.from({ length: bw * bh }, () => []);
  for (let k = 0; k < n; k++) {
    const i0 = Math.max(0, Math.floor((Math.min(ax[k]!, bx[k]!) - ox) / size)), i1 = Math.min(bw - 1, Math.floor((Math.max(ax[k]!, bx[k]!) - ox) / size));
    const j0 = Math.max(0, Math.floor((Math.min(ay[k]!, by[k]!) - oy) / size)), j1 = Math.min(bh - 1, Math.floor((Math.max(ay[k]!, by[k]!) - oy) / size));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) buckets[j * bw + i]!.push(k);
  }
  const field = new Float64Array(nx * ny);
  const xs: number[] = [];
  const seen = new Int32Array(n).fill(-1);
  for (let row = 0; row < ny; row++) {
    const y = oy + row * cell;
    xs.length = 0;
    for (let k = 0; k < n; k++) {
      const y0 = ay[k]!, y1 = by[k]!;
      if (y0 > y !== y1 > y) xs.push(ax[k]! + ((bx[k]! - ax[k]!) * (y - y0)) / (y1 - y0));
    }
    xs.sort((a, b) => a - b);
    let crossed = 0;
    for (let col = 0; col < nx; col++) {
      const x = ox + col * cell;
      while (crossed < xs.length && xs[crossed]! < x) crossed++;
      const inside = crossed % 2 === 1;
      const bi = Math.floor((x - ox) / size), bj = Math.floor((y - oy) / size);
      let best = reach * reach;
      const stamp = row * nx + col;
      for (let j = Math.max(0, bj - 1); j <= Math.min(bh - 1, bj + 1); j++) {
        for (let i = Math.max(0, bi - 1); i <= Math.min(bw - 1, bi + 1); i++) {
          for (const k of buckets[j * bw + i]!) {
            if (seen[k] === stamp) continue;
            seen[k] = stamp;
            const sx = ax[k]!, sy = ay[k]!, ex = bx[k]! - sx, ey = by[k]! - sy;
            const len2 = ex * ex + ey * ey;
            const t = len2 ? Math.max(0, Math.min(1, ((x - sx) * ex + (y - sy) * ey) / len2)) : 0;
            const dx = x - sx - t * ex, dy = y - sy - t * ey;
            const d = dx * dx + dy * dy;
            if (d < best) best = d;
          }
        }
      }
      const d = Math.sqrt(best);
      field[stamp] = inside ? -d : d;
    }
  }
  return field;
}
