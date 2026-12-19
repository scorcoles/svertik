import type { Geometry, Vec2 } from '../geometry';
import { insidePolygons } from '../geometry';
import { delaunay } from '../delaunay';
import { edgesOf } from '../inflate-field';
import { defineModifier } from '../modifier';
import { SOLID_VIEW_PARAMS, solidResult, solidView, type Face } from './extrude';
import { builtFaces } from '../solidshape';
import type { SubPath } from '../geometry';

/**
 * A filled drawing as triangles with points inside, and how far each point swells: `lift` 0 on the outline, and
 * inside as a film blown up from it (Δu = −1), in px² (a circle of radius R: R² − r²), so its root is a half ball.
 */
interface Film { at: Vec2[]; tris: [number, number, number][]; lift: number[]; most: number; /** How many of its points, the first ones, are the outline's. */ edge: number }

/** How large the triangles are: `most` px where the drawing is wide, `part` of half its width where it is narrow, never under `least`. */
interface Grain { most: number; least: number; part: number }

/** Each outline's corners and how far along it every point is, for points to be laid on it as far apart as asked. */
function rimsOf(subpaths: readonly SubPath[], fine: number): { runs: { pts: Vec2[]; far: number[] }[] }[] {
  return subpaths.flatMap((sp) => {
    // (A point drawn twice, at a corner, is one.)
    const pts = edgesOf([sp], fine).filter(([ax, ay, bx, by]) => Math.hypot(bx - ax, by - ay) > fine * 1e-3).map(([x, y]): Vec2 => [x, y]), n = pts.length;
    if (n < 3) return [];
    const turn = (i: number) => {
      const a = pts[(i + n - 1) % n]!, b = pts[i]!, c = pts[(i + 1) % n]!;
      const t = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
      return Math.abs(Math.atan2(Math.sin(t), Math.cos(t)));
    };
    const corners = pts.flatMap((_, i) => (turn(i) > 0.5 ? [i] : []));
    if (!corners.length) corners.push(0);
    return [{ runs: corners.map((from, k) => {
      const to = corners[(k + 1) % corners.length]! + (k + 1 === corners.length ? n : 0);
      const run = Array.from({ length: to - from + 1 }, (_, i) => pts[(from + i) % n]!), far = [0];
      for (let i = 1; i < run.length; i++) far.push(far[i - 1]! + Math.hypot(run[i]![0] - run[i - 1]![0], run[i]![1] - run[i - 1]![1]));
      return { pts: run, far };
    }) }];
  });
}
const along = ({ pts, far }: { pts: Vec2[]; far: number[] }, want: number): Vec2 => {
  let lo = 1, hi = far.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (far[mid]! < want) lo = mid + 1; else hi = mid; }
  const f = Math.min(1, Math.max(0, (want - far[lo - 1]!) / Math.max(1e-9, far[lo]! - far[lo - 1]!))), a = pts[lo - 1]!, b = pts[lo]!;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
};
/** How much larger the triangles may get for every px away from where they are small. */
const GROWTH = 0.45;

function filmOf(subpaths: readonly SubPath[], grain: Grain): Film | null {
  const outline = rimsOf(subpaths, grain.least);
  if (!outline.length) return null;
  // How wide the drawing is all along its outline: straight in from each point to the other side.
  const step = grain.least * 1.5, probe = outline.map(({ runs }) => runs.flatMap((run) => { const long = run.far[run.far.length - 1]!, n = Math.max(1, Math.ceil(long / step)); return Array.from({ length: n }, (_, k) => along(run, (long * k) / n)); }));
  const sizes: [number, number, number][] = [];
  for (const ring of probe) ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length]!, l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (l < 1e-9) return;
    const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
    let nx = (p[1] - q[1]) / l, ny = (q[0] - p[0]) / l;
    if (!insidePolygons(probe, [mx + nx * l * 0.05, my + ny * l * 0.05])) { nx = -nx; ny = -ny; }
    let hit = Infinity;
    for (const other of probe) for (let a = 0, b = other.length - 1; a < other.length; b = a++) {
      if (other === ring && b === i) continue;
      const [x1, y1] = other[b]!, [x2, y2] = other[a]!, ex = x2 - x1, ey = y2 - y1, det = ex * ny - ey * nx;
      if (Math.abs(det) < 1e-12) continue;
      const t = (ex * (y1 - my) - ey * (x1 - mx)) / det, s = (nx * (y1 - my) - ny * (x1 - mx)) / det;
      if (t > 1e-6 && s >= 0 && s <= 1) hit = Math.min(hit, t);
    }
    sizes.push([mx, my, Math.max(grain.least, Math.min(grain.most, (hit / 2) * grain.part))]);
  });
  const sizeAt = (x: number, y: number) => { let best = grain.most; for (const [a, b, size] of sizes) if (size < best) best = Math.min(best, size + GROWTH * Math.hypot(a - x, b - y)); return best; };
  // The outline's points, closer together where they must be.
  let rims = outline.map(({ runs }) => runs.flatMap((run): Vec2[] => {
    const long = run.far[run.far.length - 1]!, n = Math.max(2, Math.ceil(long / step)), sum = [0];
    for (let k = 0; k < n; k++) { const [x, y] = along(run, (long * (k + 0.5)) / n); sum.push(sum[k]! + long / n / sizeAt(x, y)); }
    const steps = Math.max(1, Math.round(sum[n]!)), out: Vec2[] = [];
    for (let s = 0, k = 1; s < steps; s++) {
      const want = (sum[n]! * s) / steps;
      while (k < n && sum[k]! < want) k++;
      out.push(along(run, (long * (k - 1 + (want - sum[k - 1]!) / Math.max(1e-9, sum[k]! - sum[k - 1]!))) / n));
    }
    return out;
  })).filter((ring) => ring.length >= 3);
  if (!rims.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of rims.flat()) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const away = ([x, y]: Vec2) => {
    let best = Infinity;
    for (const ring of rims) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[j]!, b = ring[i]!, dx = b[0] - a[0], dy = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, (x - a[0] - dx * t) ** 2 + (y - a[1] - dy * t) ** 2);
    }
    return Math.sqrt(best);
  };
  const inner: Vec2[] = [];
  // Beside the outline, where the film climbs steepest, two rows closer together.
  for (const ring of rims) ring.forEach((p, i) => {
    const a = ring[(i + ring.length - 1) % ring.length]!, b = ring[(i + 1) % ring.length]!, h = sizeAt(p[0], p[1]);
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (a[1] - b[1]) / l, ny = (b[0] - a[0]) / l;
    for (const d of [0.12 * h, 0.45 * h]) for (const s of [1, -1]) {
      const q: Vec2 = [p[0] + nx * d * s, p[1] + ny * d * s];
      if (insidePolygons(rims, q) && away(q) > d * 0.75) inner.push(q);
    }
  });
  // The rest, in cells halved until they are as small as asked there; every other row a little aside, so that the
  // triangles have sides alike.
  const fill = (x: number, y: number, side: number, odd: boolean) => {
    const cx = x + side / 2, cy = y + side / 2, h = sizeAt(cx, cy);
    if (h < side * 0.72) {
      const s = side / 2;
      fill(x, y, s, false); fill(x + s, y, s, false); fill(x, y + s, s, true); fill(x + s, y + s, s, true);
      return;
    }
    const q: Vec2 = [cx + (odd ? 0.25 : -0.25) * side, cy];
    if (insidePolygons(rims, q) && away(q) > Math.min(h, side) * 0.85) inner.push(q);
  };
  for (let y = y0, odd = false; y < y1; y += grain.most, odd = !odd) for (let x = x0; x < x1; x += grain.most) fill(x, y, grain.most, odd);
  // The outline's stretches must all be sides of the triangles: where one isn't (a thin neck), it is halved. And a
  // side across the drawing from outline to outline would sew the two sheets together there: a point in its middle.
  let at: Vec2[] = [], tris: [number, number, number][] = [];
  for (let round = 0; round < 8; round++) {
    at = [...rims.flat(), ...inner];
    tris = delaunay(at.map((p) => p[0]), at.map((p) => p[1]));
    const sides = new Set<number>(), key = (a: number, b: number) => Math.min(a, b) * at.length + Math.max(a, b);
    for (const [a, b, c] of tris) { sides.add(key(a, b)); sides.add(key(b, c)); sides.add(key(c, a)); }
    const rim = new Set<number>();
    let start = 0, again = false;
    const next = rims.map((ring) => {
      const out: Vec2[] = [];
      ring.forEach((p, i) => {
        out.push(p);
        const j = (i + 1) % ring.length, q = ring[j]!, k = key(start + i, start + j);
        rim.add(k);
        if (!sides.has(k)) { again = true; out.push([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]); }
      });
      start += ring.length;
      return out;
    });
    for (const k of sides) {
      const a = Math.floor(k / at.length), b = k % at.length;
      if (a >= start || b >= start || rim.has(k)) continue;
      const mid: Vec2 = [(at[a]![0] + at[b]![0]) / 2, (at[a]![1] + at[b]![1]) / 2];
      if (insidePolygons(rims, mid) && away(mid) > 1e-6 * grain.least) { again = true; inner.push(mid); }
    }
    if (!again) break;
    rims = next;
  }
  const cross = (a: Vec2, b: Vec2, c: Vec2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  tris = tris.flatMap(([a, b, c]): [number, number, number][] => {
    const A = at[a]!, B = at[b]!, C = at[c]!, turn = cross(A, B, C);
    if (Math.abs(turn) < 1e-9 * grain.least * grain.least || !insidePolygons(rims, [(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3])) return [];
    return [turn > 0 ? [a, b, c] : [a, c, b]];
  });
  if (!tris.length) return null;
  // The film: each point at rest among those it is joined to (weighed by the angles across each side), pushed by the air.
  const edge = rims.reduce((n, r) => n + r.length, 0), joined: Map<number, number>[] = at.map(() => new Map()), room = at.map(() => 0);
  for (const t of tris) {
    const area = cross(at[t[0]]!, at[t[1]]!, at[t[2]]!) / 2;
    for (let k = 0; k < 3; k++) {
      const a = t[k]!, b = t[(k + 1) % 3]!, c = t[(k + 2) % 3]!, A = at[a]!, B = at[b]!, C = at[c]!;
      const w = ((A[0] - C[0]) * (B[0] - C[0]) + (A[1] - C[1]) * (B[1] - C[1])) / (4 * area);
      joined[a]!.set(b, (joined[a]!.get(b) ?? 0) + w); joined[b]!.set(a, (joined[b]!.get(a) ?? 0) + w);
      room[a]! += area / 3;
    }
  }
  const links = joined.map((m) => { const list = [...m].map(([i, w]) => [i, Math.max(w, 1e-4)] as const); return { list, sum: list.reduce((s, [, w]) => s + w, 0) }; });
  const u = new Float64Array(at.length);
  for (let pass = 0; pass < 600; pass++) {
    let moved = 0, high = 0;
    for (let i = edge; i < at.length; i++) {
      const { list, sum } = links[i]!;
      if (!(sum > 0)) continue;
      let s = room[i]!;
      for (const [j, w] of list) s += u[j]! * w;
      const d = (s / sum - u[i]!) * 1.85;
      u[i]! += d; moved = Math.max(moved, Math.abs(d)); high = Math.max(high, u[i]!);
    }
    if (moved < high * 1e-4) break;
  }
  const lift = Array.from(u, (v) => Math.max(0, v * 4));
  return { at, tris, lift, edge, most: lift.reduce((m, v) => Math.max(m, v), 0) };
}

/** Films by outline, while the drawing stays the same (it may turn, or be let down). */
const films = new WeakMap<readonly SubPath[], { key: string; film: Film | null }>();

/**
 * Inflate: the filled drawing as two sheets sewn together along its outline (holes too) and swollen with air into a
 * solid, higher where it is wide. Amount 100 % makes a circle a ball; Back is how much of it the sheet behind swells
 * (0 %: flat, a relief). Roundness: full, it rises straight up from the outline, as a balloon; 0, it slopes up, as a
 * cushion. Detail: triangles across it, smaller by themselves where it is narrow. Each shape of the drawing (a letter, a piece) swells on its own, in its
 * paint, lit by the document's light. Lines with no fill are left out.
 */
export const inflate = defineModifier({
  type: 'inflate',
  label: 'Inflate',
  kind: 'generator',
  params: {
    amount: { type: 'number', display: 'percent', default: 0.6, min: 0, max: 3, step: 0.01, label: 'Amount', random: [0.3, 1.2] },
    back: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Back' },
    roundness: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Roundness' },
    detail: { type: 'number', default: 32, min: 8, max: 80, step: 1, label: 'Detail', ramp: false, animatable: false, random: false },
    ...SOLID_VIEW_PARAMS,
  },
  apply(geo, p, ctx): Geometry {
    const v = solidView(p, ctx.bounds), long = Math.max(ctx.bounds.width, ctx.bounds.height);
    if (!(long > 0)) return geo;
    const all = builtFaces('inflate', geo, p, ctx.bounds, () => {
    const faces: Face[] = [];
    let first = 0;
    const round = p.roundness > 0.6 && p.amount > 0.25 && p.back > 0.25;
    const amount = Math.max(0, p.amount), power = 1 - Math.min(1, Math.max(0, p.roundness)) / 2, behind = Math.min(1, Math.max(0, p.back));
    for (const base of geo.shapes) {
      if ((base.style.fill ?? 'black') === 'none') continue;
      // (Counted on the whole drawing where it is wide, and on its own width where it is narrow: a thin letter takes more.)
      const most = long / p.detail, key = `${most}`;
      let held = films.get(base.subpaths);
      if (held?.key !== key) films.set(base.subpaths, (held = { key, film: filmOf(base.subpaths, { most, least: Math.max(most / 10, long / 1000), part: 20 / p.detail }) }));
      const film = held.film;
      if (!film || !(film.most > 0)) continue;
      const high = film.lift.map((l) => amount * Math.sqrt(film.most) * (l / film.most) ** power);
      for (const t of film.tris) {
        const uv = t.map((i) => film.at[i]!), sheet = (by: number) => t.map((i): [number, number, number] => [film.at[i]![0], film.at[i]![1], high[i]! * by]);
        // (The two sheets share the outline's corners where they leave it steeply, as one round surface; else it is an edge.)
        const front = t.map((i) => first + i), rear = t.map((i) => first + (round && i < film.edge ? i : i + film.at.length)).reverse();
        const angles = (q: [number, number, number][]) => q.map((c, k) => {
          const a = q[(k + 1) % 3]!, b = q[(k + 2) % 3]!, u = [a[0] - c[0], a[1] - c[1], a[2] - c[2]] as const, w = [b[0] - c[0], b[1] - c[1], b[2] - c[2]] as const;
          return Math.acos(Math.max(-1, Math.min(1, (u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) / (Math.hypot(...u) * Math.hypot(...w) || 1))));
        });
        const above = sheet(1), below = sheet(-behind).reverse();
        faces.push({ points: above, base, paint: 'fill', uv, smooth: true, corners: front, angles: angles(above) });
        faces.push({ points: below, base, paint: 'fill', uv: [...uv].reverse(), smooth: true, corners: rear, angles: angles(below) });
      }
      first += film.at.length * 2;
    }
    return faces;
    });
    return all.length ? solidResult(all, v, ctx.light, p.shade, geo.viewBox, ctx.solids) : geo;
  },
});
