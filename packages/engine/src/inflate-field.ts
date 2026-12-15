/**
 * The field of a drawing over a grid of texels: each one's signed distance from its outline (negative outside), and
 * the height of the drawing blown up as a membrane from it (Relief › Inflate's surface). svertikGL paints with it
 * (Texture's pixel.d and Contours, Relief › Inflate) and Layers cuts the drawing into layers at its levels.
 */
import type { SubPath, Vec2 } from './geometry';

/** Texels across the field's longer side when none is asked for: about one every two px of the drawing, within these. */
const MIN_SIZE = 32, MAX_SIZE = 256;

/**
 * The drawing's outline as straight edges: each cubic in as many steps as its size in texels asks (`texel`: px a
 * texel), from 1 to 16 (a Twist's hundreds of short pieces are a few edges each, not sixteen).
 */
function edgesOf(subpaths: readonly SubPath[], texel: number): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (const sp of subpaths) {
    let p: Vec2 = sp.start;
    const first = sp.start;
    for (const s of sp.segs) {
      // (The control polygon's length: never shorter than the curve.)
      const reach = Math.hypot(s.c1[0] - p[0], s.c1[1] - p[1]) + Math.hypot(s.c2[0] - s.c1[0], s.c2[1] - s.c1[1]) + Math.hypot(s.p[0] - s.c2[0], s.p[1] - s.c2[1]);
      const steps = Math.max(1, Math.min(16, Math.ceil(reach / Math.max(texel, 1e-9))));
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
  // The edges in a grid of cells over the box, each in every cell its own box touches. Each cell then keeps the
  // edges that can be the nearest to any of its texels: those within its centre's distance from the outline plus
  // twice its half diagonal (no texel of the cell is further than that from its nearest edge, nor that edge
  // further from the centre); its texels look only at those.
  const CELL = 16;
  const gw = Math.ceil(width / CELL), gh = Math.ceil(height / CELL), sx = box[2] / gw, sy = box[3] / gh;
  const cells: number[][] = Array.from({ length: gw * gh }, () => []);
  const col = (x: number) => Math.max(0, Math.min(gw - 1, Math.floor((x - box[0]) / sx)));
  const row = (y: number) => Math.max(0, Math.min(gh - 1, Math.floor((y - box[1]) / sy)));
  edges.forEach(([ax, ay, bx, by], e) => {
    for (let cj = row(Math.min(ay, by)); cj <= row(Math.max(ay, by)); cj++) for (let ci = col(Math.min(ax, bx)); ci <= col(Math.max(ax, bx)); ci++) cells[cj * gw + ci]!.push(e);
  });
  // (Flat: each edge's start, its run and 1 / its squared length, five numbers.)
  const flat = new Float64Array(edges.length * 5);
  edges.forEach(([ax, ay, bx, by], e) => {
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    flat.set([ax, ay, dx, dy, len > 0 ? 1 / len : 0], e * 5);
  });
  const toEdge = (e: number, x: number, y: number) => {
    const o = e * 5, px = x - flat[o]!, py = y - flat[o + 1]!, dx = flat[o + 2]!, dy = flat[o + 3]!;
    let t = (px * dx + py * dy) * flat[o + 4]!;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = t * dx - px, ey = t * dy - py;
    return ex * ex + ey * ey;
  };
  const ring = Math.min(sx, sy), all = Math.max(gw, gh);
  /** The edges in the cells of rings `from` to `to` around (ci, cj), each once (`seen` marks them with `mark`). */
  const around = (ci: number, cj: number, from: number, to: number, visit: (e: number) => void) => {
    for (let r = from; r <= to; r++) for (let jj = cj - r; jj <= cj + r; jj++) {
      if (jj < 0 || jj >= gh) continue;
      const rim = jj === cj - r || jj === cj + r;
      for (let ii = ci - r; ii <= ci + r; ii += rim || r === 0 ? 1 : 2 * r) {
        if (ii >= 0 && ii < gw) for (const e of cells[jj * gw + ii]!) visit(e);
      }
    }
  };
  const seen = new Int32Array(edges.length).fill(-1);
  const half = Math.hypot(sx, sy) / 2;
  const nearby: number[][] = [];
  for (let cj = 0; cj < gh; cj++) for (let ci = 0; ci < gw; ci++) {
    const cx = box[0] + (ci + 0.5) * sx, cy = box[1] + (cj + 0.5) * sy;
    // The centre's distance from the outline: ring after ring, until no edge further out can be nearer.
    let best = Infinity;
    for (let r = 0; r <= all; r++) {
      around(ci, cj, r, r, (e) => { best = Math.min(best, toEdge(e, cx, cy)); });
      if (best <= (r * ring) ** 2) break;
    }
    const reach = Math.sqrt(best) + 2 * half, mark = cj * gw + ci, list: number[] = [];
    around(ci, cj, 0, Math.min(all, Math.ceil(reach / ring) + 1), (e) => {
      if (seen[e] === mark) return;
      seen[e] = mark;
      if (toEdge(e, cx, cy) <= reach * reach) list.push(e);
    });
    nearby.push(list);
  }
  // Then finer cells (a quarter of a coarse one across), each from its coarse cell's edges: the edges nearest to its
  // texels are among those, and fewer of them can be.
  const FINE = 4;
  const fw = gw * FINE, fh = gh * FINE, fx = sx / FINE, fy = sy / FINE, fineHalf = half / FINE;
  const fine: number[][] = new Array(fw * fh);
  for (let fj = 0; fj < fh; fj++) for (let fi = 0; fi < fw; fi++) {
    const cx = box[0] + (fi + 0.5) * fx, cy = box[1] + (fj + 0.5) * fy;
    const from = nearby[Math.floor(fj / FINE) * gw + Math.floor(fi / FINE)]!;
    let best = Infinity;
    for (let n = 0; n < from.length; n++) { const d2 = toEdge(from[n]!, cx, cy); if (d2 < best) best = d2; }
    const reach = Math.sqrt(best) + 2 * fineHalf, list: number[] = [];
    for (let n = 0; n < from.length; n++) if (toEdge(from[n]!, cx, cy) <= reach * reach) list.push(from[n]!);
    fine[fj * fw + fi] = list;
  }
  const dist = new Float32Array(width * height);
  const crossings: [number, number][] = [];
  let deepest = 0;
  for (let j = 0; j < height; j++) {
    const y = box[1] + (j + 0.5) * box[3] / height;
    // Inside: the non-zero winding of a ray to the right, from where the row crosses the outline (each crossing
    // counts for the texels left of it: up +1, down −1).
    crossings.length = 0;
    for (const [ax, ay, bx, by] of edges) {
      if (ay <= y ? by > y : by <= y) crossings.push([ax + (bx - ax) * (y - ay) / (by - ay), ay <= y ? 1 : -1]);
    }
    crossings.sort((p, q) => p[0] - q[0]);
    let next = 0, winding = 0;
    for (const [, d] of crossings) winding += d;
    const fj = Math.max(0, Math.min(fh - 1, Math.floor((y - box[1]) / fy)));
    for (let i = 0; i < width; i++) {
      const x = box[0] + (i + 0.5) * box[2] / width;
      while (next < crossings.length && crossings[next]![0] <= x) winding -= crossings[next++]![1];
      let best = Infinity;
      const list = fine[fj * fw + Math.max(0, Math.min(fw - 1, Math.floor((x - box[0]) / fx)))]!;
      for (let n = 0; n < list.length; n++) { const d2 = toEdge(list[n]!, x, y); if (d2 < best) best = d2; }
      const d = Math.sqrt(best) * (winding !== 0 ? 1 : -1);
      dist[j * width + i] = d;
      deepest = Math.max(deepest, d);
    }
  }
  if (!(deepest > 0)) return null;
  // Softened, so the ridges a distance has along the middle of a stroke and from each corner of the outline round off:
  // the inside's distance only (outside counted as 0), so a narrow point keeps rising into the drawing. Held at
  // most at the exact distance, which near the outline is less: there the outline is where it really is (and
  // outside, the exact negative distance).
  const inside = dist.map((d) => Math.max(0, d));
  const soft = blurred(inside, width, height, radius);
  const values = new Float32Array(width * height);
  for (let k = 0; k < values.length; k++) values[k] = Math.max(-1, Math.min(1, Math.min(dist[k]!, soft[k]!) / deepest));
  if (!swell) return { values, distance: dist, swell: new Float32Array(0), width, height, box, depth: deepest, top: 0 };
  const blown = membrane(dist, width, height, (cw + ch) / 2);
  return { values, distance: dist, swell: blown.swell, width, height, box, depth: deepest, top: blown.top };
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
function membrane(dist: Float32Array, width: number, height: number, step: number): { swell: Float32Array; top: number } {
  // Levels: halving until the grid is a few texels across.
  const levels: { w: number; h: number; f: number }[] = [];
  for (let f = 1; ; f *= 2) {
    const w = Math.ceil(width / f), h = Math.ceil(height / f);
    levels.push({ w, h, f });
    if (Math.min(w, h) <= 12) break;
  }
  let h: Float64Array = new Float64Array(0), prev: { w: number; h: number } | null = null;
  for (let l = levels.length - 1; l >= 0; l--) {
    const { w, h: hh, f } = levels[l]!;
    // Inside where the texel nearest each cell's middle is.
    const inside = new Uint8Array(w * hh);
    for (let j = 0; j < hh; j++) for (let i = 0; i < w; i++) {
      const x = Math.min(width - 1, Math.floor((i + 0.5) * f)), y = Math.min(height - 1, Math.floor((j + 0.5) * f));
      inside[j * w + i] = dist[y * width + x]! > 0 ? 1 : 0;
    }
    const next = new Float64Array(w * hh);
    // From the level below, each cell its parent's value.
    if (prev) for (let j = 0; j < hh; j++) for (let i = 0; i < w; i++) {
      if (inside[j * w + i]) next[j * w + i] = h[Math.min(prev.h - 1, j >> 1) * prev.w + Math.min(prev.w - 1, i >> 1)]!;
    }
    h = next;
    const c2 = (step * f) ** 2, omega = 1.85;
    const sweeps = l === levels.length - 1 ? 400 : 60;
    for (let n = 0; n < sweeps; n++) for (let j = 0; j < hh; j++) for (let i = 0; i < w; i++) {
      const k = j * w + i;
      if (!inside[k]) continue;
      const sum = (i > 0 ? h[k - 1]! : 0) + (i < w - 1 ? h[k + 1]! : 0) + (j > 0 ? h[k - w]! : 0) + (j < hh - 1 ? h[k + w]! : 0);
      h[k] = h[k]! + omega * ((sum + c2) / 4 - h[k]!);
    }
    prev = { w, h: hh };
  }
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

/** The largest of `src` within `radius` texels (a square around each), across then down. */
function widest(src: Float32Array, width: number, height: number, radius: number): Float32Array<ArrayBuffer> {
  const a = new Float32Array(src.length), b = new Float32Array(src.length);
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
    let m = -Infinity;
    for (let x = Math.max(0, i - radius); x <= Math.min(width - 1, i + radius); x++) m = Math.max(m, src[j * width + x]!);
    a[j * width + i] = m;
  }
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
    let m = -Infinity;
    for (let y = Math.max(0, j - radius); y <= Math.min(height - 1, j + radius); y++) m = Math.max(m, a[y * width + i]!);
    b[j * width + i] = Math.max(0, m);
  }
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

