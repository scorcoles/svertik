import { figureOf, type Figure } from '../figure-cut';
import type { Vec2 } from '../geometry';

/**
 * An orb web: straight spokes out of a centre (which may be outside the figure, or in a hole), each drawn wherever it
 * is inside, a spiral across them that runs along the outline, and a frame all round it: taut from spoke to spoke
 * where the outline bulges, along it where it bends inwards. Everything ends on the frame.
 */
export interface Orb {
  /** The frame, closed, to cut the rest by. */
  figure: Figure;
  /** Straight lines, whole. */
  spokes: [Vec2, Vec2][];
  /** Open lines along the outline: the frame where it isn't taut. */
  lines: Vec2[][];
  /** Taut threads: from, to and how far their middle is pulled. The frame's, whole, and the spiral's, to be cut. */
  frame: Thread[];
  spiral: Thread[];
}
export interface Thread { a: Vec2; b: Vec2; bow: Vec2 }

const minus = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
const apart = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mix = (a: Vec2, b: Vec2, t: number): Vec2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const cross = (o: Vec2, a: Vec2, b: Vec2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const areaOf = (poly: Vec2[]) => poly.reduce((sum, p, i) => { const q = poly[(i + 1) % poly.length]!; return sum + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
const holds = (poly: Vec2[], [x, y]: Vec2) => {
  let odd = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const p = poly[j]!, q = poly[i]!;
    if (q[1] > y !== p[1] > y && x < (p[0] - q[0]) * (y - q[1]) / (p[1] - q[1]) + q[0]) odd = !odd;
  }
  return odd;
};
const nearest = (p: Vec2, a: Vec2, b: Vec2): Vec2 => {
  const d = minus(b, a), own = d[0] * d[0] + d[1] * d[1];
  return mix(a, b, own > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / own)) : 0);
};

/** An outline with the points that don't tell left out (Douglas–Peucker), and no point twice. */
function simpler(poly: Vec2[], off: number): Vec2[] {
  const points = poly.filter((p, i) => apart(p, poly[(i + poly.length - 1) % poly.length]!) > off * 0.1);
  if (points.length < 4) return points;
  let far = 0;
  points.forEach((p, i) => { if (apart(p, points[0]!) > apart(points[far]!, points[0]!)) far = i; });
  const ring = [...points, points[0]!], keep = new Set([0, far]), todo: [number, number][] = [[0, far], [far, ring.length - 1]];
  while (todo.length) {
    const [i, j] = todo.pop()!;
    let worst = off, at = -1;
    for (let k = i + 1; k < j; k++) { const d = apart(ring[k]!, nearest(ring[k]!, ring[i]!, ring[j]!)); if (d > worst) { worst = d; at = k; } }
    if (at > 0) { keep.add(at); todo.push([i, at], [at, j]); }
  }
  return points.filter((_, i) => keep.has(i));
}

/** A closed outline by its length. Its figure lies to the left of it (in the sense of `cross` above 0). */
class Ring {
  readonly to: number[] = [0];
  readonly length: number;
  constructor(readonly points: Vec2[]) {
    points.forEach((p, i) => this.to.push(this.to[i]! + apart(p, points[(i + 1) % points.length]!)));
    this.length = this.to[points.length]!;
  }
  point(i: number): Vec2 { const n = this.points.length; return this.points[((i % n) + n) % n]!; }
  private side(s: number): number {
    let lo = 0, hi = this.points.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.to[mid]! <= s) lo = mid; else hi = mid - 1; }
    return lo;
  }
  /** The point at a length of it, and the same a hair inside the figure. */
  at(s: number, hair: number): { p: Vec2; inset: Vec2 } {
    const w = ((s % this.length) + this.length) % this.length, i = this.side(w), own = this.to[i + 1]! - this.to[i]!;
    const t = own > 0 ? (w - this.to[i]!) / own : 0, slack = Math.min(0.4, hair / Math.max(own, 1e-12));
    if (t < slack) return { p: this.point(i), inset: this.inset(i, hair) };
    if (t > 1 - slack) return { p: this.point(i + 1), inset: this.inset(i + 1, hair) };
    const a = this.point(i), b = this.point(i + 1), p = mix(a, b, t);
    return { p, inset: [p[0] - (b[1] - a[1]) / own * hair, p[1] + (b[0] - a[0]) / own * hair] };
  }
  /** A corner, a hair inside the figure. */
  inset(i: number, hair: number): Vec2 {
    const a = this.point(i - 1), p = this.point(i), b = this.point(i + 1), m = apart(a, p) || 1, n = apart(p, b) || 1;
    const x = -(p[1] - a[1]) / m - (b[1] - p[1]) / n, y = (p[0] - a[0]) / m + (b[0] - p[0]) / n, own = Math.hypot(x, y);
    // (Folded back on itself: along the fold.)
    if (own < 1e-6) return mix(p, a, Math.min(0.4, hair / m));
    // (As far as puts it a hair from both sides, but not far past a sharp tip's width.)
    const k = hair * Math.min(8, 2 / own) / own;
    return [p[0] + x * k, p[1] + y * k];
  }
  /** Its corners strictly between two lengths of it (`s1` may go past its end). */
  between(s0: number, s1: number, hair: number): Vec2[] {
    const out: Vec2[] = [];
    for (let lap = Math.floor(s0 / this.length); lap * this.length < s1; lap++) this.points.forEach((p, i) => {
      const s = this.to[i]! + lap * this.length;
      if (s > s0 + hair && s < s1 - hair) out.push(p);
    });
    return out;
  }
}

/** How fast the spiral may move away from the centre as it goes round (0.8: some 39° from a circle). */
const SLOPE = 0.8;

export function orbOf(polys: Vec2[][], center: Vec2, size: number, spokes: number, turns: number, sag: number, uneven: number, rand: () => number): Orb | null {
  const hair = size * 1e-4;
  // Each outline with the figure on its left: the holes the other way round.
  const outlines = polys.map((poly) => simpler(poly, size * 4e-4)).filter((poly) => poly.length > 2 && Math.abs(areaOf(poly)) > hair * size);
  const rings = outlines.map((poly, i) => {
    const hole = outlines.filter((other, j) => j !== i && holds(other, poly[0]!)).length % 2 === 1;
    return new Ring(areaOf(poly) > 0 === hole ? [...poly].reverse() : poly);
  });
  if (!rings.length) return null;
  const walls = rings.flatMap(({ points }) => points.map((p, i): [Vec2, Vec2] => [p, points[(i + 1) % points.length]!]));
  const cut = (a: Vec2, b: Vec2) => {
    const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
    for (const [p, q] of walls) {
      if (p[0] < x0 && q[0] < x0 || p[0] > x1 && q[0] > x1 || p[1] < y0 && q[1] < y0 || p[1] > y1 && q[1] > y1) continue;
      if (cross(a, b, p) > 0 !== cross(a, b, q) > 0 && cross(p, q, a) > 0 !== cross(p, q, b) > 0) return true;
    }
    return false;
  };

  // The spokes, and where they meet each outline (by its length).
  const turn = (Math.PI * 2) / spokes;
  const rays = Array.from({ length: spokes }, (_, i) => {
    const angle = -Math.PI / 2 + (i + (rand() - 0.5) * 0.8 * uneven) * turn;
    return { angle, d: [Math.cos(angle), Math.sin(angle)] as Vec2, reach: 0, hits: [] as number[] };
  });
  const stops: number[][] = rings.map(() => []);
  for (const ray of rays) rings.forEach((ring, r) => ring.points.forEach((p, i) => {
    const q = ring.point(i + 1), u = (p[0] - center[0]) * ray.d[1] - (p[1] - center[1]) * ray.d[0], v = (q[0] - center[0]) * ray.d[1] - (q[1] - center[1]) * ray.d[0];
    if (u > 0 === v > 0) return;
    const k = u / (u - v), far = (p[0] + (q[0] - p[0]) * k - center[0]) * ray.d[0] + (p[1] + (q[1] - p[1]) * k - center[1]) * ray.d[1];
    if (far <= 0) return;
    ray.hits.push(far);
    ray.reach = Math.max(ray.reach, far);
    stops[r]!.push(ring.to[i]! + (ring.to[i + 1]! - ring.to[i]!) * k);
  }));

  const out: Orb = { figure: undefined as unknown as Figure, spokes: [], lines: [], frame: [], spiral: [] };
  // The frame: from one spoke to the next along each outline, by its sharp corners. Straight where that stays inside
  // and near it (in halves where it doesn't), along the outline where it bends inwards.
  const closed = rings.map((ring, r) => {
    const n = ring.points.length, at = stops[r]!;
    for (let i = 0; i < n; i++) {
      const u = minus(ring.point(i), ring.point(i - 1)), v = minus(ring.point(i + 1), ring.point(i));
      if (Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]) > 0.7) at.push(ring.to[i]!);
    }
    for (let k = 0; at.length < 3; k++) at.push(ring.length * (k + 0.5) / 3);
    at.sort((m, k) => m - k);
    const poly: Vec2[] = [];
    const span = (s0: number, s1: number, depth: number) => {
      const a = ring.at(s0, hair), b = ring.at(s1, hair), between = ring.between(s0, s1, hair), length = apart(a.p, b.p);
      const off = between.reduce((far, p) => Math.max(far, -cross(a.p, b.p, p)), 0) / Math.max(length, hair);
      const clear = !cut(a.inset, b.inset);
      if (clear && (!depth || off < length * 0.16)) {
        // (It bows only where there is room for it.)
        const deep = length * sag * 0.5, bow: Vec2 = length > 0 ? [-(b.p[1] - a.p[1]) / length * deep, (b.p[0] - a.p[0]) / length * deep] : [0, 0];
        const m = mix(a.p, b.p, 0.5), room: Vec2 = [m[0] + bow[0] * 3, m[1] + bow[1] * 3], thread: Thread = { a: a.p, b: b.p, bow: deep < hair || cut(a.inset, room) || cut(room, b.inset) ? [0, 0] : bow };
        if (length > hair) out.frame.push(thread);
        for (let i = 0; i < 8; i++) { const t = i / 8, k = 4 * t * (1 - t), p = mix(a.p, b.p, t); if (!i || thread.bow[0] || thread.bow[1]) poly.push([p[0] + thread.bow[0] * k, p[1] + thread.bow[1] * k]); }
      } else if (depth && s1 - s0 > hair * 40 && off > hair) {
        span(s0, (s0 + s1) / 2, depth - 1);
        span((s0 + s1) / 2, s1, depth - 1);
      } else {
        poly.push(a.p, ...between);
        out.lines.push([a.p, ...between, b.p]);
      }
    };
    at.forEach((s, i) => { const to = i + 1 < at.length ? at[i + 1]! : at[0]! + ring.length; if (to - s > hair) span(s, to, 5); });
    return poly;
  });
  const figure = figureOf(closed);
  if (!figure) return null;
  out.figure = figure;

  // Each spoke, wherever it is inside.
  const on = (ray: { d: Vec2 }, far: number): Vec2 => [center[0] + ray.d[0] * far, center[1] + ray.d[1] * far];
  for (const ray of rays) {
    const hits = ray.hits.sort((m, k) => m - k), from = hits.length % 2 ? [0, ...hits] : hits;
    for (let i = 0; i + 1 < from.length; i += 2) if (from[i + 1]! - from[i]! > size * 2e-3) out.spokes.push([on(ray, from[i]!), on(ray, from[i + 1]!)]);
  }

  // How far the figure goes between each spoke and the next.
  const sector = rays.map((ray, i) => Math.max(ray.reach, rays[(i + 1) % spokes]!.reach));
  for (const { points } of rings) for (const p of points) {
    const angle = Math.atan2(p[1] - center[1], p[0] - center[0]), i = Math.floor((angle + Math.PI / 2) / turn);
    for (const j of [i - 1, i, i + 1]) {
      const k = ((j % spokes) + spokes) % spokes, a = rays[k]!.angle, b = k + 1 < spokes ? rays[k + 1]!.angle : rays[0]!.angle + Math.PI * 2;
      if (((angle - a) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) <= b - a) sector[k] = Math.max(sector[k]!, apart(p, center));
    }
  }
  // The spiral goes along the outline, but never so steeply that it would run along the spokes.
  const radius = Math.sqrt(Math.abs(rings.reduce((sum, ring) => sum + areaOf(ring.points), 0)) / Math.PI);
  const wide = rays.map((_, i) => {
    let least = Infinity;
    rays.forEach((other, j) => {
      const steps = Math.min(Math.abs(i - j), spokes - Math.abs(i - j)), reach = other.reach || Infinity;
      least = Math.min(least, Math.max(reach, radius * 0.6) * Math.exp(SLOPE * steps * turn));
    });
    return Number.isFinite(least) ? least : radius;
  });
  const pitch = 0.88 / turns, laps = Math.min(400, Math.ceil(Math.max(...wide.map((w, i) => Math.max(sector[i]!, sector[(i + spokes - 1) % spokes]!) / w)) / pitch) + 1);
  // Each crossing a little off its place, the same for both its threads.
  const levels = rays.map((_, i) => Array.from({ length: laps + 1 }, (_, lap) => Math.max(0.02, 0.06 + pitch * (lap + i / spokes + (rand() - 0.5) * 0.8 * uneven))));
  for (let i = 0; i < spokes; i++) {
    const j = (i + 1) % spokes;
    for (let lap = 0; lap < laps; lap++) {
      const r1 = levels[i]![lap]! * wide[i]!, r2 = (j ? levels[j]![lap]! : levels[0]![lap + 1]!) * wide[j]!;
      if (Math.min(r1, r2) > sector[i]! * 1.02) break;
      const a = on(rays[i]!, r1), b = on(rays[j]!, r2), mx = (a[0] + b[0]) / 2 - center[0], my = (a[1] + b[1]) / 2 - center[1], far = Math.hypot(mx, my), deep = Math.min(far * 0.8, apart(a, b) * sag);
      out.spiral.push({ a, b, bow: far > 1e-9 ? [-mx / far * deep, -my / far * deep] : [0, 0] });
    }
  }
  return out;
}
