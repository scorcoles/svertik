// A solid broken into pieces, each a closed solid of its own (Crack in 3D): cut once, then only moved.
import earcut from 'earcut';
import type { Face, SolidModel, Vec3 } from './modifiers/extrude';
import { intersection, xor, type Pair } from './polygon';
import { rng } from './random';
import { bendsMove } from './solidbend';
import { bentSolid, cutStep, markBaked, pieceFaces, pieceMesh, settled } from './solidmesh';

/** A face of a piece: its corners and what it is painted as (`of`: which of the solid's faces it was). */
interface Cut { of: number; points: Vec3[]; normals: Vec3[]; uv?: [number, number][] }
interface Piece { /** What its mesh is kept by: made when it is first drawn, for a solid still to be bent. */ body: object; mesh?: object; site: Vec3; cuts: Cut[] }
/** How a solid breaks: its pieces and the middle of its box. */
interface Broken { pieces: Piece[]; middle: Vec3 }

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const between = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const apart = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const mean = (all: number[]): number => all.reduce((n, v) => n + v, 0) / (all.length || 1);

/** Cuts the convex polygon to where `far` (a number per corner) is not above 0; what each corner carries is mixed by `mix`. */
function clipped<T>(points: T[], far: (p: T) => number, mix: (a: T, b: T, t: number) => T): T[] {
  const out: T[] = [];
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length]!, p = far(a), q = far(b);
    if (p <= 0) out.push(a);
    if (p <= 0 !== q <= 0) out.push(mix(a, b, p / (p - q)));
  });
  return out;
}

function broken(faces: readonly Face[], count: number, seed: number): Broken {
  // Its corners, each once (triangles that meet share them).
  const ids = new Map<Vec3, number>(), at: Vec3[] = [], tris = new Int32Array(faces.length * 3);
  faces.forEach((f, t) => { for (let k = 0; k < 3; k++) { const p = f.points[k]!; let id = ids.get(p); if (id === undefined) { ids.set(p, (id = at.length)); at.push(p); } tris[t * 3 + k] = id; } });
  const lo: Vec3 = [Infinity, Infinity, Infinity], hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of at) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k]!, p[k]!); hi[k] = Math.max(hi[k]!, p[k]!); }
  const middle: Vec3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2], size = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);

  // A site for each piece, on the way from one point of the surface to another, away from those before it.
  const rand = rng(seed), sites: Vec3[] = [];
  while (sites.length < count) {
    let best: Vec3 = middle, most = -1;
    for (let k = 0; k < 5; k++) {
      const a = at[Math.floor(rand() * at.length)]!, b = at[Math.floor(rand() * at.length)]!, p = between(a, b, 0.15 + 0.7 * rand()), least = sites.reduce((n, s) => Math.min(n, apart(s, p)), Infinity);
      if (least > most) { most = least; best = p; }
    }
    // (Never quite where another is: there would be no plane between them.)
    sites.push(most > size * 1e-4 ? best : [best[0] + rand() * size * 0.01, best[1] + rand() * size * 0.01, best[2] + size * 0.005]);
  }
  // How much nearer a point is to a site than to where it is measured from: the difference of two is 0 on the plane between them.
  const lean = sites.map((s) => dot(s, s)), score = (p: Vec3, i: number) => lean[i]! - 2 * dot(p, sites[i]!);
  const scores = sites.map((_, i) => Float64Array.from(at, (p) => score(p, i))), home = Int32Array.from(at, (_, v) => { let best = 0; for (let i = 1; i < sites.length; i++) if (scores[i]![v]! < scores[best]![v]!) best = i; return best; });
  const cuts: Cut[][] = sites.map(() => []);

  // Its surface: a cell is convex, so a triangle with its corners in one is all in it; the others are shared out.
  type Corner = { p: Vec3; n: Vec3; w: [number, number] };
  const mix = (a: Corner, b: Corner, t: number): Corner => ({ p: between(a.p, b.p, t), n: unit(between(a.n, b.n, t)), w: [a.w[0] + (b.w[0] - a.w[0]) * t, a.w[1] + (b.w[1] - a.w[1]) * t] });
  let volume = 0;
  faces.forEach((f, t) => {
    const [a, b, c] = f.points as [Vec3, Vec3, Vec3], laid = f.uv?.length === 3;
    volume += dot(a, cross(b, c));
    const flat = unit(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]])), normals = f.normals ?? [flat, flat, flat];
    const own = [0, 1, 2].map((k) => home[tris[t * 3 + k]!]!);
    if (own[0] === own[1] && own[1] === own[2]) { cuts[own[0]!]!.push({ of: t, points: f.points, normals, ...(laid ? { uv: f.uv as [number, number][] } : {}) }); return; }
    const whole = f.points.map((p, k): Corner => ({ p, n: normals[k]!, w: laid ? (f.uv![k] as [number, number]) : [0, 0] }));
    sites.forEach((_, i) => {
      let part = whole;
      for (let j = 0; j < sites.length && part.length; j++) if (j !== i) part = clipped(part, ({ p }) => score(p, i) - score(p, j), mix);
      for (let k = 2; k < part.length; k++) { const fan = [part[0]!, part[k - 1]!, part[k]!]; cuts[i]!.push({ of: t, points: fan.map((q) => q.p), normals: fan.map((q) => q.n), ...(laid ? { uv: fan.map((q) => q.w) } : {}) }); }
    });
  });

  // Its insides: between two pieces, what the plane between them cuts of the solid, no further than where a third begins.
  const out = Math.sign(volume) || 1;
  for (let i = 0; i < sites.length; i++) for (let j = i + 1; j < sites.length; j++) {
    const n = unit([sites[j]![0] - sites[i]![0], sites[j]![1] - sites[i]![1], sites[j]![2] - sites[i]![2]]), o = between(sites[i]!, sites[j]!, 0.5);
    const u = unit(cross(Math.abs(n[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0], n)), v = cross(n, u), reach = size * 3;
    const point = ([x, y]: Pair): Vec3 => [o[0] + u[0] * x + v[0] * y, o[1] + u[1] * x + v[1] * y, o[2] + u[2] * x + v[2] * y];
    let facet: Pair[] = [[-reach, -reach], [reach, -reach], [reach, reach], [-reach, reach]];
    for (let k = 0; k < sites.length && facet.length; k++) if (k !== i && k !== j) facet = clipped(facet, (q) => { const p = point(q); return score(p, i) - score(p, k); }, (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    if (facet.length < 3) continue;
    // Each triangle it goes through gives a stretch from one of its sides to another; followed from side to side they close.
    const A = scores[i]!, B = scores[j]!, side = (w: number) => A[w]! - B[w]! > 0, next = new Map<number, { to: number; of: number; q: Pair }>();
    for (let t = 0; t < tris.length; t += 3) {
      const s0 = side(tris[t]!), s1 = side(tris[t + 1]!), s2 = side(tris[t + 2]!);
      if (s0 === s1 && s1 === s2) continue;
      let from = -1, to = -1, q: Pair = [0, 0];
      for (let k = 0; k < 3; k++) {
        const a = tris[t + k]!, b = tris[t + ((k + 1) % 3)]!;
        if (side(a) === side(b)) continue;
        const key = a < b ? a * 2 ** 26 + b : b * 2 ** 26 + a;
        if (side(a)) { to = key; continue; }
        from = key;
        const da = A[a]! - B[a]!, p = between(at[a]!, at[b]!, da / (da - (A[b]! - B[b]!))), d: Vec3 = [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
        q = [dot(d, u), dot(d, v)];
      }
      next.set(from, { to, of: t / 3, q });
    }
    const rings: Pair[][] = [];
    let of = 0;
    while (next.size) {
      const [start] = next.keys(), ring: Pair[] = [];
      let key = start!, step = next.get(key);
      while (step) { ring.push(step.q); of = step.of; next.delete(key); key = step.to; step = next.get(key); }
      // (One that doesn't come back round is of a surface with a hole in it: nothing to close there.)
      if (key === start && ring.length > 2) rings.push([...ring, ring[0]!]);
    }
    if (!rings.length) continue;
    const [first, ...rest] = rings.map((ring) => [ring]);
    const section = rest.length ? xor(first!, ...rest) : [first!], laid = faces[of]!.uv?.length === 3;
    for (const poly of intersection(section, [[...facet, facet[0]!]])) {
      const open = poly.map((ring) => ring.slice(0, -1)).filter((ring) => ring.length > 2), flat = open.flat();
      if (!flat.length) continue;
      const holes: number[] = [];
      open.slice(0, -1).reduce((from, ring) => { holes.push(from + ring.length); return from + ring.length; }, 0);
      const cut = earcut(flat.flat(), holes), points = flat.map(point);
      for (let k = 0; k < cut.length; k += 3) {
        const [a, b, c] = [cut[k]!, cut[k + 1]!, cut[k + 2]!], P = flat[a]!, Q = flat[b]!, R = flat[c]!, turn = (Q[0] - P[0]) * (R[1] - P[1]) - (Q[1] - P[1]) * (R[0] - P[0]);
        if (Math.abs(turn) < 1e-9) continue;
        const ahead = turn > 0 === out > 0 ? [a, b, c] : [a, c, b];
        for (const [piece, order, way] of [[i, ahead, out], [j, [...ahead].reverse(), -out]] as const) {
          const normal: Vec3 = [n[0] * way, n[1] * way, n[2] * way];
          cuts[piece]!.push({ of, points: order.map((w) => points[w]!), normals: [normal, normal, normal], ...(laid ? { uv: order.map((w): [number, number] => [middle[0] + flat[w]![0], middle[1] + flat[w]![1]]) } : {}) });
        }
      }
    }
  }
  const pieces = sites.flatMap((site, i): Piece[] => {
    if (!cuts[i]!.length) return [];
    // (What came before the crack is in its points already, for a Texture that goes through it.)
    const body = {};
    markBaked(body);
    return [{ body, site, cuts: cuts[i]! }];
  });
  return { pieces, middle };
}

const breaks = new WeakMap<object, { key: string; uvs: unknown; made: Broken }>(), painted = new WeakMap<object, { faces: readonly Face[]; out: Face[] }>();

/**
 * The pieces of a solid: cells round `count` points of it, closed where they were joined. `gap` px between them, thrown
 * `far` px from its middle, `variation` of it by chance, turning a little with it. Null: nothing to break.
 */
export function crackedSolid(model: SolidModel, count: number, seed: number, gap: number, far: number, variation: number): Omit<SolidModel, 'shapes'>[] | null {
  // One the renderer still has to bend is cut as it is before that, and its pieces are bent as it would be: what moves in a
  // Noise or a Twist before the crack doesn't cut it again. Any other, as triangles that share their corners (a bend that does nothing).
  const step = model.copies ? undefined : cutStep(model);
  const whole = step !== undefined ? model as Omit<SolidModel, 'shapes'> & { shapes?: unknown } : settled(bentSolid(model, ({ size }) => size, () => ({ type: 'wave', values: [0, 1, 0, 0, 1, 0, 0, 1] })));
  const { faces, body, uvs, copies: _c, bends, shapes: _s, ...rest } = whole as SolidModel;
  if (!faces.length || !body || faces.some((f) => f.points.length !== 3)) return null;
  const key = `${count}|${seed}`;
  let had = breaks.get(body);
  if (had?.key !== key || had.uvs !== uvs) breaks.set(body, (had = { key, uvs, made: broken(faces, count, seed) }));
  const { pieces } = had.made, rand = rng(seed + 7919), move = bends?.length ? bendsMove(bends) : null;
  // How far from one piece to the nearest and from the middle to one, on average, where the bends take them.
  const sites = pieces.map(({ site }) => (move ? move(...site) : site)), middle = move ? move(...had.made.middle) : had.made.middle;
  const near = mean(sites.map((s, i) => sites.reduce((n, o, k) => (k === i ? n : Math.min(n, apart(s, o))), Infinity)).filter(Number.isFinite)), out = mean(sites.map((s) => apart(s, middle))) || 1;
  return pieces.map((piece, i) => {
    const { body: own, cuts } = piece, site = sites[i]!;
    let paint = painted.get(own);
    if (paint?.faces !== faces) {
      const made = cuts.map(({ of, points, normals, uv }): Face => { const { uv: _u, corners: _k, angles: _a, holes: _h, before: _f, ...f } = faces[of]!; return { ...f, points, normals, ...(uv ? { uv } : {}) }; });
      if (step !== undefined) piece.mesh ??= pieceMesh(made, step, body, pieces.length);
      painted.set(own, (paint = { faces, out: step !== undefined ? pieceFaces(piece.mesh!, made) : made }));
    }
    const mesh = piece.mesh ?? own;
    // (Each as far as its site is from the middle: grown apart like that, no two ever meet.)
    const thrown = (far / out) * (1 + variation * (rand() * 2 - 1)), k = gap / (near || 1) + thrown, d: Vec3 = [(site[0] - middle[0]) * k, (site[1] - middle[1]) * k, (site[2] - middle[2]) * k];
    const axis = unit([rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1]), angle = variation * thrown * (rand() * 2 - 1) * 1.5, c = Math.cos(angle), s = Math.sin(angle), [x, y, z] = axis, e = 1 - c;
    const m = [c + x * x * e, x * y * e - z * s, x * z * e + y * s, y * x * e + z * s, c + y * y * e, y * z * e - x * s, z * x * e - y * s, z * y * e + x * s, c + z * z * e];
    const place = [0, 1, 2].flatMap((r) => [m[r * 3]!, m[r * 3 + 1]!, m[r * 3 + 2]!, site[r]! + d[r]! - (m[r * 3]! * site[0] + m[r * 3 + 1]! * site[1] + m[r * 3 + 2]! * site[2])]);
    return { ...rest, faces: paint!.out, body: mesh, uvs: mesh, ...(bends?.length ? { bends } : {}), middle: had!.made.middle, copies: { at: place, places: [{ id: i }], loose: pieces.length } };
  });
}
