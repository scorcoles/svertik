/**
 * Relief › Inflate: a drawing's outline made a rounded surface. A field of how high each point of the drawing stands,
 * from how far it is from the outline (a circular profile: a circle becomes a sphere, a letter a puffed-up letter),
 * worked out once per drawing on the CPU and read by the shader as a texture over the drawing's box. The texture
 * holds the distance itself, signed (negative outside) and as a fraction of the deepest: across the outline it
 * changes evenly, so read between texels it still puts the outline where it is, and the shader makes the profile
 * from it (`inflateHeight`). (Heights, which rise straight up at the outline, would put it on the texels' grid,
 * and the light would draw that grid as steps along it.)
 */
import type { SubPath, Vec2 } from '@svertik/engine';
import { paintAgain } from './image';
import { ClampToEdgeWrapping, DataTexture, DataUtils, HalfFloatType, LinearFilter, RedFormat } from 'three';

/** Texels across the field's longer side: about one every two px of the drawing, within these. */
const MIN_SIZE = 32, MAX_SIZE = 256;

export interface InflateField {
  texture: DataTexture;
  /** The box the texture spans, in the drawing's own coordinates: x, y, width, height. */
  box: [number, number, number, number];
  /** How far the deepest point is from the outline (px in the drawing): the height at the top, at Inflate 100 %. */
  depth: number;
}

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
export function fieldValues(subpaths: readonly SubPath[], size?: number): { values: Float32Array; width: number; height: number; box: [number, number, number, number]; depth: number } | null {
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
  return { values, width, height, box, depth: deepest };
}

/** Two passes of a box blur `radius` texels wide, across and down (a near-Gaussian). */
function blurred(src: Float32Array<ArrayBuffer>, width: number, height: number, radius: number): Float32Array<ArrayBuffer> {
  let a: Float32Array<ArrayBuffer> = src, b: Float32Array<ArrayBuffer> = new Float32Array(src.length);
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
      let sum = 0, n = 0;
      for (let k = -radius; k <= radius; k++) { const x = i + k; if (x >= 0 && x < width) sum += a[j * width + x]!; n++; }
      b[j * width + i] = sum / n;
    }
    [a, b] = [b, a === src ? new Float32Array(src.length) : a];
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
      let sum = 0, n = 0;
      for (let k = -radius; k <= radius; k++) { const y = j + k; if (y >= 0 && y < height) sum += a[y * width + i]!; n++; }
      b[j * width + i] = sum / n;
    }
    [a, b] = [b, a];
  }
  return a;
}

/** A field as found for a drawing: where it is, the key of its full field, and whether this one is coarser. */
interface Found { placed: InflateField | null; key: string; coarse: boolean; k: number; o: Vec2 }
const byDrawing = new WeakMap<readonly SubPath[], Found>();
const byKey = new Map<string, InflateField | null>();

/** A cheap key for a drawing (its outline's points, rounded): the same drawing on another frame finds its field. */
function keyOf(subpaths: readonly SubPath[]): string {
  let out = `${subpaths.length}`;
  for (const sp of subpaths) {
    out += `|${sp.start[0].toFixed(1)},${sp.start[1].toFixed(1)}`;
    for (const s of sp.segs) out += `;${s.c1[0].toFixed(1)},${s.c1[1].toFixed(1)},${s.c2[0].toFixed(1)},${s.c2[1].toFixed(1)},${s.p[0].toFixed(1)},${s.p[1].toFixed(1)}`;
  }
  return out;
}

function made(moved: readonly SubPath[], size: number): InflateField | null {
  const values = fieldValues(moved, size);
  if (!values) return null;
  const half = new Uint16Array(values.values.length);
  for (let n = 0; n < half.length; n++) half[n] = DataUtils.toHalfFloat(values.values[n]!);
  const texture = new DataTexture(half, values.width, values.height, RedFormat, HalfFloatType);
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return { texture, box: values.box, depth: values.depth };
}

function keep(key: string, field: InflateField | null) {
  if (byKey.size > 256) byKey.clear();
  byKey.set(key, field);
}

/**
 * While the drawing changes frame after frame (its shape being edited: each frame a new outline), its fields are
 * made at half the detail, four times sooner; once it has been still for `SETTLE` ms, the last one is made in full
 * and painted again.
 */
const SETTLE = 250;
let lastMade = -Infinity, settling: ReturnType<typeof setTimeout> | null = null;
/** The full fields owed, by key: made when the drawings are still. */
const owed = new Map<string, { moved: SubPath[]; size: number; at: number }>();
function settle() {
  settling = null;
  // (Still changing: later.)
  if (now() - lastMade < SETTLE - 10) { settling = setTimeout(settle, SETTLE); return; }
  const list = [...owed];
  owed.clear();
  let any = false;
  // Only those of the last frame (made within a moment of the last one): the outlines passed by are drawn no more.
  for (const [key, { moved, size, at }] of list) if (at >= lastMade - 50 && !byKey.has(key)) { keep(key, made(moved, size)); any = true; }
  if (any) paintAgain();
}
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/**
 * The field of a drawing (its outline in its own coordinates), made once and kept; the same outline elsewhere
 * (moved, not resized) shares it: its box is then where it is.
 */
export function inflateField(subpaths: readonly SubPath[]): InflateField | null {
  const known = byDrawing.get(subpaths);
  if (known && !known.coarse) return known.placed;
  // (A coarse one stands until its full field is made.)
  if (known) {
    const full = byKey.get(known.key);
    if (full === undefined) return known.placed;
    const placed = place(full, known.k, known.o);
    byDrawing.set(subpaths, { ...known, placed, coarse: false });
    return placed;
  }
  // Kept apart from where it is and how big: moved to its first point and scaled to a size of 100, so the same
  // drawing at other places and sizes (a Clone's copies made into shapes, an Each that sizes them) shares one field.
  const o: Vec2 = subpaths[0]?.start ?? [0, 0];
  let reach = 0;
  for (const sp of subpaths) for (const p of [sp.start, ...sp.segs.flatMap((g) => [g.c1, g.c2, g.p])]) reach = Math.max(reach, Math.abs(p[0] - o[0]), Math.abs(p[1] - o[1]));
  const k = reach > 0 ? 100 / reach : 1;
  const at = (p: Vec2): Vec2 => [(p[0] - o[0]) * k, (p[1] - o[1]) * k];
  const moved: SubPath[] = subpaths.map((sp) => ({ start: at(sp.start), closed: sp.closed, segs: sp.segs.map((g) => ({ c1: at(g.c1), c2: at(g.c2), p: at(g.p) })) }));
  // Its detail still follows its real size, in steps (a big letter keeps a fine field; balls of near sizes share one).
  const size = Math.min(MAX_SIZE, Math.max(MIN_SIZE, 2 ** Math.round(Math.log2(Math.max(reach, 1)))));
  const key = `${size}:${keyOf(moved)}`;
  let field = byKey.get(key);
  let coarse = false;
  if (field === undefined) {
    const t = now(), busy = t - lastMade < SETTLE && size > MIN_SIZE;
    lastMade = t;
    if (busy) {
      // Changing: half the detail now, the full field once it stops.
      const small = Math.max(MIN_SIZE, size / 2), smallKey = `${small}:${keyOf(moved)}`;
      field = byKey.get(smallKey);
      if (field === undefined) keep(smallKey, (field = made(moved, small)));
      coarse = true;
      if (owed.size > 256) owed.clear();
      owed.set(key, { moved, size, at: t });
      settling ??= setTimeout(settle, SETTLE);
    } else keep(key, (field = made(moved, size)));
  }
  const placed = place(field, k, o);
  byDrawing.set(subpaths, { placed, key, coarse, k, o });
  return placed;
}

const place = (field: InflateField | null, k: number, o: Vec2): InflateField | null =>
  field ? { ...field, depth: field.depth / k, box: [field.box[0] / k + o[0], field.box[1] / k + o[1], field.box[2] / k, field.box[3] / k] } : null;

/**
 * The height (0–1) at a signed distance `s` from the outline (as a fraction of the deepest point's): a circular
 * profile, as high as a sphere of that radius there; 0 outside.
 */
export function inflateHeight(s: number): number {
  const t = Math.min(1, s);
  return t > 0 ? Math.sqrt(t * (2 - t)) : 0;
}
