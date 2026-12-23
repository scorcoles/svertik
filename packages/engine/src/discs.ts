// A flat drawing as a body made of discs: what falls and piles up in the plane (Gravity on the GPU, a flat Clone 3D).
import { flatten, type SubPath } from './geometry';

type P = readonly [number, number];
/** Discs a drawing has at most. */
export const MOST_DISCS = 32;

/** A drawing as a body: its centre, its discs about it (x, y, 0, radius) its turning's inertia for a mass of 1 and the area it covers (px). */
export interface Discs { centre: P; discs: Float32Array; turning: number; area: number }

/** The discs of a closed drawing: a round one's own, otherwise a row inside its outline and the largest that fits in it. */
export function discsOf(paths: readonly SubPath[], most = MOST_DISCS): Discs | null {
  if (!paths.length || paths.some((path) => !path.closed)) return null;
  const rings = paths.map((path) => ringOf(flatten(path))).filter((ring) => ring.length > 2);
  if (!rings.length) return null;
  const all = rings.flat(), xs = all.map((q) => q[0]), ys = all.map((q) => q[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0, size = Math.max(w, h);
  if (!(w > 0 && h > 0)) return null;
  const inside = (x: number, y: number) => {
    let odd = false;
    for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i]!, b = ring[j]!; if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) odd = !odd; }
    return odd;
  };
  const clearance = (x: number, y: number) => {
    let least = Infinity;
    for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[j]!, b = ring[i]!, dx = b[0] - a[0], dy = b[1] - a[1], t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
      least = Math.min(least, Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y));
    }
    return least;
  };
  // Its middle, how hard it is to turn and the largest disc inside, from points all over it.
  const N = 32, within: [number, number][] = [];
  let widest = { x: x0 + w / 2, y: y0 + h / 2, r: 0 };
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const x = x0 + (w * (i + 0.5)) / N, y = y0 + (h * (j + 0.5)) / N;
    if (!inside(x, y)) continue;
    within.push([x, y]);
    const r = clearance(x, y);
    if (r > widest.r) widest = { x, y, r };
  }
  if (!within.length) return null;
  const cx = within.reduce((a, q) => a + q[0], 0) / within.length, cy = within.reduce((a, q) => a + q[1], 0) / within.length;
  const turning = within.reduce((a, q) => a + (q[0] - cx) ** 2 + (q[1] - cy) ** 2, 0) / within.length;
  // (A circle, by the area it fills and how far its points are.)
  if (rings.length === 1) {
    const far = rings[0]!.map((q) => Math.hypot(q[0] - x0 - w / 2, q[1] - y0 - h / 2)), r = Math.max(...far);
    if (rings[0]!.length > 10 && Math.min(...far) > r * 0.97) return { centre: [x0 + w / 2, y0 + h / 2], discs: new Float32Array([0, 0, 0, r]), turning: (r * r) / 2, area: Math.PI * r * r };
  }
  const discs: [number, number, number][] = [];
  const row = (spacing: number) => {
    discs.length = 0;
    discs.push([widest.x, widest.y, widest.r]);
    const target = Math.max(size / 8, spacing * 0.9);
    for (const ring of rings) for (const side of sidesOf(ring)) {
      const lengths = side.slice(1).map((q, i) => Math.hypot(q[0] - side[i]![0], q[1] - side[i]![1])), long = lengths.reduce((a, l) => a + l, 0);
      const inset = Math.min(target, widest.r, long / 2), steps = Math.max(0, Math.round((long - 2 * inset) / spacing));
      for (let k = 0; k <= steps; k++) {
        let along = steps ? inset + ((long - 2 * inset) * k) / steps : long / 2, i = 0;
        while (i < lengths.length - 1 && along > lengths[i]!) along -= lengths[i++]!;
        const a = side[i]!, b = side[i + 1]!, l = lengths[i]! || 1, nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
        const px = a[0] + ((b[0] - a[0]) * along) / l, py = a[1] + ((b[1] - a[1]) * along) / l;
        const way = inside(px + nx * size * 1e-3, py + ny * size * 1e-3) ? 1 : -1;
        // As large as fits touching the outline there.
        for (let r = Math.min(target, widest.r); r > size * 0.01; r *= 0.75) {
          const x = px + nx * way * r, y = py + ny * way * r;
          if (!inside(x, y) || clearance(x, y) < r * 0.97) continue;
          if (!discs.some((d) => Math.hypot(d[0] - x, d[1] - y) < r * 0.3 && d[2] >= r * 0.97)) discs.push([x, y, r]);
          break;
        }
      }
    }
    return discs.length;
  };
  const around = rings.reduce((a, ring) => a + ring.reduce((l, q, i) => { const n = ring[(i + 1) % ring.length]!; return l + Math.hypot(n[0] - q[0], n[1] - q[1]); }, 0), 0);
  let spacing = around / Math.max(1, most - 1);
  for (let k = 0; k < 12 && row(spacing) > most; k++) spacing *= 1.2;
  if (discs.length > most) discs.length = most;
  return { centre: [cx, cy], discs: new Float32Array(discs.flatMap(([x, y, r]) => [x - cx, y - cy, 0, r])), turning, area: (w * h * within.length) / (N * N) };
}
/** A closed outline's points, none twice in a row. */
function ringOf(points: readonly P[]): P[] {
  const out: P[] = [];
  for (const q of points) { const l = out[out.length - 1]; if (!l || Math.hypot(q[0] - l[0], q[1] - l[1]) > 1e-6) out.push(q); }
  while (out.length > 1 && Math.hypot(out[0]![0] - out[out.length - 1]![0], out[0]![1] - out[out.length - 1]![1]) <= 1e-6) out.pop();
  return out;
}
/** An outline cut at its corners (turns of over 30°), so that a disc sits in each. */
function sidesOf(ring: readonly P[]): P[][] {
  const n = ring.length, corner = (i: number) => {
    const a = ring[(i + n - 1) % n]!, b = ring[i]!, c = ring[(i + 1) % n]!;
    const turn = Math.atan2((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]));
    return Math.abs(turn) > Math.PI / 6;
  };
  const cuts = ring.map((_, i) => i).filter(corner);
  if (!cuts.length) cuts.push(0);
  return cuts.map((from, k) => {
    const to = cuts[(k + 1) % cuts.length]!, count = ((to - from + n) % n) || n;
    return Array.from({ length: count + 1 }, (_, i) => ring[(from + i) % n]!);
  });
}
