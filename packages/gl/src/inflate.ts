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

/** The drawing's outline as straight edges (each cubic in a few steps). */
function edgesOf(subpaths: readonly SubPath[]): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (const sp of subpaths) {
    let p: Vec2 = sp.start;
    const first = sp.start;
    for (const s of sp.segs) {
      const steps = 16;
      for (let k = 1; k <= steps; k++) {
        const t = k / steps, m = 1 - t;
        const q: Vec2 = [
          m * m * m * p[0] + 3 * m * m * t * s.c1[0] + 3 * m * t * t * s.c2[0] + t * t * t * s.p[0],
          m * m * m * p[1] + 3 * m * m * t * s.c1[1] + 3 * m * t * t * s.c2[1] + t * t * t * s.p[1],
        ];
        out.push([k === 1 ? p[0] : out[out.length - 1]![2], k === 1 ? p[1] : out[out.length - 1]![3], q[0], q[1]]);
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
  const edges = edgesOf(subpaths);
  if (!edges.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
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
  const dist = new Float32Array(width * height);
  let deepest = 0;
  for (let j = 0; j < height; j++) {
    const y = box[1] + (j + 0.5) * box[3] / height;
    for (let i = 0; i < width; i++) {
      const x = box[0] + (i + 0.5) * box[2] / width;
      let winding = 0, best = Infinity;
      for (const [ax, ay, bx, by] of edges) {
        // Inside: non-zero winding of a ray to the right.
        if (ay <= y ? by > y : by <= y) {
          const cross = (bx - ax) * (y - ay) - (x - ax) * (by - ay);
          if (ay <= y) { if (cross > 0) winding++; } else if (cross < 0) winding--;
        }
        const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
        const t = len > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
        const ex = ax + t * dx - x, ey = ay + t * dy - y;
        best = Math.min(best, ex * ex + ey * ey);
      }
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

const byDrawing = new WeakMap<readonly SubPath[], InflateField | null>();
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

/**
 * The field of a drawing (its outline in its own coordinates), made once and kept; the same outline elsewhere
 * (moved, not resized) shares it: its box is then where it is.
 */
export function inflateField(subpaths: readonly SubPath[]): InflateField | null {
  if (byDrawing.has(subpaths)) return byDrawing.get(subpaths)!;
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
  if (field === undefined) {
    const made = fieldValues(moved, size);
    if (made) {
      const half = new Uint16Array(made.values.length);
      for (let n = 0; n < half.length; n++) half[n] = DataUtils.toHalfFloat(made.values[n]!);
      const texture = new DataTexture(half, made.width, made.height, RedFormat, HalfFloatType);
      texture.magFilter = texture.minFilter = LinearFilter;
      texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
      texture.needsUpdate = true;
      field = { texture, box: made.box, depth: made.depth };
    } else field = null;
    if (byKey.size > 256) byKey.clear();
    byKey.set(key, field);
  }
  const placed = field ? { ...field, depth: field.depth / k, box: [field.box[0] / k + o[0], field.box[1] / k + o[1], field.box[2] / k, field.box[3] / k] as [number, number, number, number] } : null;
  byDrawing.set(subpaths, placed);
  return placed;
}

/**
 * The height (0–1) at a signed distance `s` from the outline (as a fraction of the deepest point's): a circular
 * profile, as high as a sphere of that radius there; 0 outside.
 */
export function inflateHeight(s: number): number {
  const t = Math.min(1, s);
  return t > 0 ? Math.sqrt(t * (2 - t)) : 0;
}
