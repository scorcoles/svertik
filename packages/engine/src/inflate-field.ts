/**
 * The field of a drawing over a grid of texels: each one's signed distance from its outline (negative outside), and
 * the height of the drawing blown up as a membrane from it (Relief › Inflate's surface). svertikGL paints with it
 * (Texture's pixel.d and Contours, Relief › Inflate) and Layers cuts the drawing into layers at its levels.
 */
import type { SubPath, Vec2 } from './geometry';

/** Texels across the field's longer side when none is asked for: about one every two px of the drawing, within these. */
const MIN_SIZE = 32, MAX_SIZE = 256;

/**
 * The drawing's outline as straight edges: each cubic in steps of two texels (`texel`: px a
 * texel), from 1 to 16 (a Twist's hundreds of short pieces are a few edges each, not sixteen).
 */
export function edgesOf(subpaths: readonly SubPath[], texel: number): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (const sp of subpaths) {
    let p: Vec2 = sp.start;
    const first = sp.start;
    for (const s of sp.segs) {
      // (The control polygon's length: never shorter than the curve.)
      const reach = Math.hypot(s.c1[0] - p[0], s.c1[1] - p[1]) + Math.hypot(s.c2[0] - s.c1[0], s.c2[1] - s.c1[1]) + Math.hypot(s.p[0] - s.c2[0], s.p[1] - s.c2[1]);
      const steps = Math.max(1, Math.min(16, Math.ceil(reach / Math.max(2 * texel, 1e-9))));
      let ax = p[0], ay = p[1];
      for (let k = 1; k <= steps; k++) {
        const t = k / steps, m = 1 - t;
        const qx = m * m * m * p[0] + 3 * m * m * t * s.c1[0] + 3 * m * t * t * s.c2[0] + t * t * t * s.p[0];
        const qy = m * m * m * p[1] + 3 * m * m * t * s.c1[1] + 3 * m * t * t * s.c2[1] + t * t * t * s.p[1];
        out.push([ax, ay, qx, qy]);
        ax = qx; ay = qy;
      }
      p = s.p;
    }
    // A fill closes every outline.
    if (p[0] !== first[0] || p[1] !== first[1]) out.push([p[0], p[1], first[0], first[1]]);
  }
  return out;
}

/** The field of a drawing: each texel's distance from the outline, signed (negative outside) and as a fraction of the deepest point's. */
/**
 * `values`: the distance softened where it has ridges (along the middle of a stroke), as a fraction of the deepest
 * point's; `distance`: the exact signed distance (px); `swell`: the membrane's height squared as a fraction of its
 * top's (`top` px); `depth`: the deepest point's distance (px).
 */
/**
 * `swell`: whether to work out Inflate's membrane too (`swell`, `top`), the most costly part: without it they are
 * empty and 0, for what reads only the distance.
 */
export function fieldValues(subpaths: readonly SubPath[], size?: number, swell = true): { values: Float32Array; distance: Float32Array; swell: Float32Array; width: number; height: number; box: [number, number, number, number]; depth: number; top: number } | null {
  // The box from the control points (it holds the curves): what the texels' size, and so the edges' steps, follow.
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const grow = (q: Vec2) => { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); };
  for (const sp of subpaths) { grow(sp.start); for (const s of sp.segs) { grow(s.c1); grow(s.c2); grow(s.p); } }
  if (!(x1 - x0 > 0 && y1 - y0 > 0)) return null;
  const guess = size ?? Math.round(Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.max(x1 - x0, y1 - y0) / 2)));
  const edges = edgesOf(subpaths, Math.max(x1 - x0, y1 - y0) / guess);
  if (!edges.length) return null;
  x0 = Infinity; y0 = Infinity; x1 = -Infinity; y1 = -Infinity;
  for (const [ax, ay, bx, by] of edges) { x0 = Math.min(x0, ax, bx); y0 = Math.min(y0, ay, by); x1 = Math.max(x1, ax, bx); y1 = Math.max(y1, ay, by); }
  const w = x1 - x0, h = y1 - y0;
  if (!(w > 0 && h > 0)) return null;
  size ??= Math.round(Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.max(w, h) / 2)));
  const inner = { w: w >= h ? size : Math.max(4, Math.round(size * w / h)), h: h >= w ? size : Math.max(4, Math.round(size * h / w)) };
  // How far the field is softened (texels), and a margin of that much and one more all round, so the softening
  // reaches as far near the box's edges as anywhere (no step where it would stop).
  const radius = Math.max(1, Math.round(Math.min(inner.w, inner.h) / 14)), margin = radius + 1;
  const width = inner.w + 2 * margin, height = inner.h + 2 * margin;
  const cw = w / inner.w, ch = h / inner.h;
  const box: [number, number, number, number] = [x0 - margin * cw, y0 - margin * ch, width * cw, height * ch];
  const { dist, deepest } = distances(edges, width, height, box);
  if (!(deepest > 0)) return null;
  // Softened, so the ridges a distance has along the middle of a stroke and from each corner of the outline round off:
  // the inside's distance only (outside counted as 0), so a narrow point keeps rising into the drawing. Held at
  // most at the exact distance, which near the outline is less: there the outline is where it really is (and
  // outside, the exact negative distance).
  const inside = new Float32Array(dist.length);
  for (let k = 0; k < inside.length; k++) inside[k] = dist[k]! > 0 ? dist[k]! : 0;
  const soft = blurred(inside, width, height, radius);
  const values = new Float32Array(width * height);
  for (let k = 0; k < values.length; k++) values[k] = Math.max(-1, Math.min(1, Math.min(dist[k]!, soft[k]!) / deepest));
  if (!swell) return { values, distance: dist, swell: new Float32Array(0), width, height, box, depth: deepest, top: 0 };
  const blown = membrane(dist, width, height, (cw + ch) / 2);
  return { values, distance: dist, swell: blown.swell, width, height, box, depth: deepest, top: blown.top };
}

/**
 * Each texel's signed distance from the outline (px, negative outside) and the deepest one's. Worked out exactly in
 * a band about each edge, which then hands its edge on from texel to texel (the nearest edge of a texel is nearly
 * always that of one beside it): the cost follows the texels, not the texels times the edges.
 */
function distances(edges: readonly [number, number, number, number][], width: number, height: number, box: readonly [number, number, number, number]): { dist: Float32Array<ArrayBuffer>; deepest: number } {
  const n = width * height, cw = box[2] / width, ch = box[3] / height, x0 = box[0] + cw / 2, y0 = box[1] + ch / 2;
  // (Flat: each edge's start, its run and 1 / its squared length, five numbers.)
  const flat = new Float64Array(edges.length * 5);
  const best = new Float64Array(n).fill(Infinity), near = new Int32Array(n).fill(-1);
  /** The crossings of each row with the outline, at the first texel past each (non-zero winding, a ray to the right). */
  const turns = new Int32Array((width + 1) * height);
  for (let e = 0; e < edges.length; e++) {
    const [ax, ay, bx, by] = edges[e]!, dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy, inv = len > 0 ? 1 / len : 0, o = e * 5;
    flat[o] = ax; flat[o + 1] = ay; flat[o + 2] = dx; flat[o + 3] = dy; flat[o + 4] = inv;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - x0) / cw) - 1), i1 = Math.min(width - 1, Math.ceil((Math.max(ax, bx) - x0) / cw) + 1);
    const j0 = Math.max(0, Math.floor((Math.min(ay, by) - y0) / ch) - 1), j1 = Math.min(height - 1, Math.ceil((Math.max(ay, by) - y0) / ch) + 1);
    for (let j = j0; j <= j1; j++) {
      const y = y0 + j * ch, py = y - ay;
      if (ay <= y ? by > y : by <= y) {
        const past = Math.max(0, Math.min(width, Math.ceil((ax + (dx * (y - ay)) / dy - x0) / cw)));
        turns[j * (width + 1) + past]! += ay <= y ? 1 : -1;
      }
      for (let i = i0; i <= i1; i++) {
        const px = x0 + i * cw - ax;
        let t = (px * dx + py * dy) * inv;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = t * dx - px, ey = t * dy - py, d2 = ex * ex + ey * ey, k = j * width + i;
        if (d2 < best[k]!) { best[k] = d2; near[k] = e; }
      }
    }
  }
  /** Texel k (at i, j) tries the edge of the texel `from`. */
  const take = (k: number, i: number, j: number, from: number) => {
    const e = near[from]!;
    if (e < 0 || e === near[k]) return;
    const o = e * 5, dx = flat[o + 2]!, dy = flat[o + 3]!, px = x0 + i * cw - flat[o]!, py = y0 + j * ch - flat[o + 1]!;
    let t = (px * dx + py * dy) * flat[o + 4]!;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = t * dx - px, ey = t * dy - py, d2 = ex * ex + ey * ey;
    if (d2 < best[k]!) { best[k] = d2; near[k] = e; }
  };
  // Down and back up: each row from the one before it, then along it both ways.
  const last = width - 1;
  const row = (j: number, before: number) => {
    const o = j * width;
    if (before >= 0 && before < height) {
      const b = before * width;
      for (let i = 0; i < width; i++) {
        take(o + i, i, j, b + i);
        if (i > 0) take(o + i, i, j, b + i - 1);
        if (i < last) take(o + i, i, j, b + i + 1);
      }
    }
    for (let i = 1; i < width; i++) take(o + i, i, j, o + i - 1);
    for (let i = last - 1; i >= 0; i--) take(o + i, i, j, o + i + 1);
  };
  for (let j = 0; j < height; j++) row(j, j - 1);
  for (let j = height - 1; j >= 0; j--) row(j, j + 1);
  const dist = new Float32Array(n);
  let deepest = 0;
  for (let j = 0; j < height; j++) {
    let winding = 0;
    for (let i = width - 1; i >= 0; i--) {
      winding += turns[j * (width + 1) + i + 1]!;
      const k = j * width + i, d = Math.sqrt(best[k]!);
      dist[k] = winding !== 0 ? d : -d;
      if (winding !== 0 && d > deepest) deepest = d;
    }
  }
  return { dist, deepest };
}

/**
 * Inflate's surface: the drawing as a membrane blown up from below, held at its outline (a soap film: the pressure
 * equation, Δh = −1 inside, h = 0 outside), whose square root is the height. Smooth everywhere, with no ridge along
 * the middle of a stroke nor creases from the corners as a distance has: a circle gives a sphere exactly, a stroke a
 * rounded tube, a letter a puffed-up letter. Solved coarse to fine (each level starting from the one below), with
 * over-relaxed sweeps. Returns, per texel, the height squared as a fraction of the top's (negative outside, carried
 * on from the outline at its slope there, so read between texels it still puts the outline where it is) and the
 * top's height (px). `dist`: the signed distance per texel, `step` px a texel.
 */
const OMEGA = 1.85, SETTLED = 2e-4;
function membrane(dist: Float32Array, width: number, height: number, step: number): { swell: Float32Array; top: number } {
  // Levels: halving until the grid is a few texels across.
  const levels: { w: number; h: number; f: number }[] = [];
  for (let f = 1; ; f *= 2) {
    const w = Math.ceil(width / f), h = Math.ceil(height / f);
    levels.push({ w, h, f });
    if (Math.min(w, h) <= 12) break;
  }
  // (Each level with an empty cell all round, so a cell's neighbours need no checking.)
  let h: Float64Array = new Float64Array(0), prev: { w: number; h: number } | null = null;
  for (let l = levels.length - 1; l >= 0; l--) {
    const { w, h: hh, f } = levels[l]!, across = w + 2;
    const next = new Float64Array(across * (hh + 2)), cells = new Int32Array(w * hh);
    let count = 0;
    for (let j = 0; j < hh; j++) {
      const y = Math.min(height - 1, Math.floor((j + 0.5) * f)) * width;
      for (let i = 0; i < w; i++) {
        // Inside where the texel nearest each cell's middle is; from the level below, its parent's value softened with those beside it.
        if (!(dist[y + Math.min(width - 1, Math.floor((i + 0.5) * f))]! > 0)) continue;
        const k = (j + 1) * across + i + 1;
        cells[count++] = k;
        if (prev) {
          const up = prev.w + 2, q = (Math.min(prev.h - 1, j >> 1) + 1) * up + Math.min(prev.w - 1, i >> 1) + 1, di = i & 1 ? 1 : -1, dj = j & 1 ? up : -up;
          next[k] = (h[q]! * 9 + (h[q + di]! + h[q + dj]!) * 3 + h[q + di + dj]!) / 16;
        }
      }
    }
    h = next;
    const c2 = (step * f) ** 2, sweeps = l === levels.length - 1 ? 400 : 60;
    // Until a sweep changes nothing that shows (a small part of the top), or as many as there may be.
    for (let n = 0; n < sweeps; n++) {
      // (The cell just done comes in last: the rest is worked out without waiting for it, several times faster.)
      let left = 0, at = -1;
      for (let c = 0; c < count; c++) {
        const k = cells[c]!, rest = h[k]! * (1 - OMEGA) + (h[k + 1]! + h[k - across]! + h[k + across]! + c2) * (OMEGA / 4);
        left = rest + (k === at + 1 ? left : 0) * (OMEGA / 4);
        h[k] = left;
        at = k;
      }
      if (n % 4 !== 3) continue;
      let change = 0, most = 0;
      for (let c = 0; c < count; c++) {
        const k = cells[c]!, d = Math.abs((h[k - 1]! + h[k + 1]! + h[k - across]! + h[k + across]! + c2) * 0.25 - h[k]!);
        if (d > change) change = d;
        if (h[k]! > most) most = h[k]!;
      }
      if (change <= most * SETTLED) break;
    }
    prev = { w, h: hh };
  }
  // (Without that border.)
  const solved = new Float64Array(width * height);
  for (let j = 0; j < height; j++) solved.set(h.subarray((j + 1) * (width + 2) + 1, (j + 1) * (width + 2) + 1 + width), j * width);
  h = solved;
  // Height = √(4h): a disc of radius R gives √(R² − r²), a sphere.
  let most = 0;
  for (let k = 0; k < h.length; k++) most = Math.max(most, h[k]!);
  if (!(most > 0)) return { swell: new Float32Array(width * height), top: 0 };
  // Near the outline, and wherever the drawing is only a few texels across, the grid can't hold the membrane (it
  // is held at 0 on whole texels: a staircase, which the square root shows as a saw, and a thin point gets nothing).
  // There it is taken from the exact distance d and the drawing's local half width a (the deepest distance nearby):
  // a stroke's membrane, d (2a − d) / 2, scaled to match the solved one where both hold (a few texels in, softened
  // along the outline), and the solved one from there in.
  const NEAR = 2, FAR = 4;
  const wide = blurred(widest(dist, width, height, 8), width, height, 2);
  const stroke = (k: number) => { const d = Math.max(0, dist[k]!), a = Math.max(wide[k]!, d); return (d * (2 * a - d)) / 2; };
  const ratio = new Float32Array(width * height), weight = new Float32Array(width * height);
  let fit = 0, count = 0;
  for (let k = 0; k < ratio.length; k++) {
    const d = dist[k]! / step, s = stroke(k);
    if (d >= NEAR && d <= FAR && s > 0 && wide[k]! >= (FAR + 2) * step) { ratio[k] = h[k]! / s; weight[k] = 1; fit += ratio[k]!; count++; }
  }
  fit = count ? fit / count : 0.75;
  const radius = FAR + 2, spread = blurred(ratio, width, height, radius), share = blurred(weight, width, height, radius);
  const swell = new Float32Array(width * height);
  // The slope at the outline, to carry the surface on outside (so the outline falls where it is between texels).
  for (let k = 0; k < swell.length; k++) {
    const d = dist[k]! / step;
    const scale = share[k]! > 1e-3 ? spread[k]! / share[k]! : fit;
    const near = scale * (d > 0 ? stroke(k) : dist[k]! * Math.max(wide[k]!, step));
    // (From the stroke's alone up to Near texels in, to the solved one at Far, where the drawing is wide enough
    // for the grid to hold it.)
    const smooth = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
    const blend = smooth((d - NEAR) / (FAR - NEAR)) * smooth((wide[k]! / step - FAR) / 4);
    swell[k] = d > 0 ? near + (h[k]! - near) * blend : near;
  }
  let top = 0;
  for (let k = 0; k < swell.length; k++) top = Math.max(top, swell[k]!);
  if (!(top > 0)) return { swell: new Float32Array(width * height), top: 0 };
  for (let k = 0; k < swell.length; k++) swell[k] = swell[k]! / top;
  return { swell, top: Math.sqrt(4 * top) };
}

/** The largest of `src` (0 at least) within `radius` texels (a square around each), across then down. */
function widest(src: Float32Array, width: number, height: number, radius: number): Float32Array<ArrayBuffer> {
  const a = new Float32Array(src.length), b = new Float32Array(src.length), span = 2 * radius + 1;
  const longest = Math.max(width, height) + 2 * radius, before = new Float32Array(longest), after = new Float32Array(longest);
  // (The largest so far from each end of blocks as long as the window: any window is the end of one and the start of the next.)
  const pass = (from: Float32Array, to: Float32Array, count: number, stride: number, n: number, step: number) => {
    const all = n + 2 * radius;
    for (let c = 0; c < count; c++) {
      const o = c * stride;
      const at = (q: number) => { const i = q - radius; return i >= 0 && i < n ? Math.max(0, from[o + i * step]!) : 0; };
      for (let q = 0; q < all; q++) before[q] = q % span === 0 ? at(q) : Math.max(before[q - 1]!, at(q));
      for (let q = all - 1; q >= 0; q--) after[q] = q === all - 1 || (q + 1) % span === 0 ? at(q) : Math.max(after[q + 1]!, at(q));
      for (let i = 0; i < n; i++) to[o + i * step] = Math.max(after[i]!, before[i + span - 1]!);
    }
  };
  pass(src, a, height, width, width, 1);
  pass(a, b, width, 1, height, width);
  return b;
}

/**
 * Two passes of a box blur `radius` texels wide, across and down (a near-Gaussian), what lies past the edges counted
 * as 0. Each row and column with a running sum: the same cost whatever the radius.
 */
function blurred(src: Float32Array<ArrayBuffer>, width: number, height: number, radius: number): Float32Array<ArrayBuffer> {
  const span = 2 * radius + 1;
  let a: Float32Array<ArrayBuffer> = src, b: Float32Array<ArrayBuffer> = new Float32Array(src.length);
  /** One pass along `n` values `step` apart, from `count` starts `stride` apart. */
  const pass = (from: Float32Array, to: Float32Array, count: number, stride: number, n: number, step: number) => {
    for (let c = 0; c < count; c++) {
      const o = c * stride;
      let sum = 0;
      for (let k = 0; k < Math.min(radius, n); k++) sum += from[o + k * step]!;
      for (let i = 0; i < n; i++) {
        if (i + radius < n) sum += from[o + (i + radius) * step]!;
        if (i - radius - 1 >= 0) sum -= from[o + (i - radius - 1) * step]!;
        to[o + i * step] = sum / span;
      }
    }
  };
  for (let k = 0; k < 2; k++) {
    pass(a, b, height, width, width, 1);
    [a, b] = [b, a === src ? new Float32Array(src.length) : a];
    pass(a, b, width, 1, height, width);
    [a, b] = [b, a];
  }
  return a;
}

