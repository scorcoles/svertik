// The edges of a solid rounded or cut flat (Bevel): each side drawn in from its sharp edges, a strip rolled over each of
// them and a piece of a ball on each corner.
import type { Vec2 } from './geometry';
import type { Face, Vec3 } from './modifiers/extrude';

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const unit = (a: Vec3): Vec3 | null => { const l = len(a); return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : null; };
const newell = (p: readonly Vec3[]): Vec3 => {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < p.length; i++) { const a = p[i]!, b = p[(i + 1) % p.length]!; x += (a[1] - b[1]) * (a[2] + b[2]); y += (a[2] - b[2]) * (a[0] + b[0]); z += (a[0] - b[0]) * (a[1] + b[1]); }
  return [x, y, z];
};
const keyOf = (p: Vec3) => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)},${Math.round(p[2] * 100)}`;

/** Sides that turn less than this from one another are one surface, as they are lit. */
const CREASE = Math.cos((40 * Math.PI) / 180);

export type BevelProfile = 'round' | 'flat';
/** A face of the result: `from`, the face whose paint and surface it carries on. */
interface Made { from: number; points: Vec3[]; holes?: Vec3[][]; uv?: Vec2[]; normals?: Vec3[]; before?: Vec3[][]; strip?: boolean }
export interface BevelPlan { faces: Made[] }

/** A face being worked on: its rings (outline, holes), where each corner lies on its surface, which corner of the solid it is. */
interface Work { from: number; rings: Vec3[][]; uvs: Vec2[][] | null; n: Vec3; ids: number[][]; patch: number }
interface Use { f: number; r: number; i: number }
interface Edge { a: number; b: number; uses: Use[]; sharp: boolean; /** How far it is cut in, per px of Size (0: left as it is). */ w: number; /** Into each of its two faces. */ into: Vec3[] }
interface Topology { points: Vec3[]; edges: Map<string, Edge>; at: Map<number, Edge[]>; patches: { faces: number[]; edges: Edge[]; flat: boolean }[] }

/** The flat frame of a face on its surface, from three of its corners. */
function onSurface(p: Vec3, a: Vec3, b: Vec3, c: Vec3, qa: Vec2, qb: Vec2, qc: Vec2): Vec2 | null {
  const e = sub(b, a), g = sub(c, a), d = sub(p, a), ee = dot(e, e), gg = dot(g, g), eg = dot(e, g), den = ee * gg - eg * eg;
  if (!(den > 1e-9 * ee * gg)) return null;
  const de = dot(d, e), dg = dot(d, g), s = (de * gg - dg * eg) / den, t = (dg * ee - de * eg) / den;
  return [qa[0] + s * (qb[0] - qa[0]) + t * (qc[0] - qa[0]), qa[1] + s * (qb[1] - qa[1]) + t * (qc[1] - qa[1])];
}
/** The three corners of a ring that make the widest triangle with its first. */
function widest(ring: readonly Vec3[]): [number, number, number] {
  let best: [number, number, number] = [0, 1, 2], most = -1;
  for (let i = 1; i + 1 < ring.length; i++) { const area = len(cross(sub(ring[i]!, ring[0]!), sub(ring[i + 1]!, ring[0]!))); if (area > most) { most = area; best = [0, i, i + 1]; } }
  return best;
}
/** Where a point near a corner of a face lies on its surface. (A ring's trapezoid is not flat on it: by that corner's two sides.) */
function uvNear(w: Work, r: number, i: number, p: Vec3): Vec2 | undefined {
  if (!w.uvs) return undefined;
  const ring = w.rings[r]!, uv = w.uvs[r]!, n = ring.length;
  if (w.rings.length === 1 && n <= 4) {
    const at = ring[i]!;
    let next = 1, back = 1;
    while (next < n && len(sub(ring[(i + next) % n]!, at)) < 1e-6) next++;
    while (back < n && len(sub(ring[(i - back + n) % n]!, at)) < 1e-6) back++;
    const j = (i + next) % n, k = (i - back + n) % n, made = j === k ? null : onSurface(p, at, ring[j]!, ring[k]!, uv[i]!, uv[j]!, uv[k]!);
    if (made) return made;
  }
  const [a, b, c] = widest(w.rings[0]!), o = w.rings[0]!, q = w.uvs[0]!;
  return onSurface(p, o[a]!, o[b]!, o[c]!, q[a]!, q[b]!, q[c]!) ?? uv[i]!;
}

function works(faces: readonly Face[]): Work[] {
  return faces.flatMap((f, from): Work[] => {
    const n = f.points.length >= 3 ? unit(newell(f.points)) : null;
    if (!n) return [];
    const rings = [f.points, ...(f.holes ?? [])];
    let uvs: Vec2[][] | null = null;
    if (f.uv?.length === f.points.length) {
      const [a, b, c] = widest(f.points), q = f.uv;
      uvs = rings.map((ring, r) => (r ? ring.map((p) => onSurface(p, f.points[a]!, f.points[b]!, f.points[c]!, q[a]!, q[b]!, q[c]!) ?? q[0]!) : [...q]));
    }
    return [{ from, rings, uvs, n, ids: [], patch: -1 }];
  });
}

const edgeKey = (a: number, b: number) => (a < b ? `${a}|${b}` : `${b}|${a}`);

function edgesOf(all: Work[]): { points: Vec3[]; edges: Map<string, Edge> } {
  const known = new Map<string, number>(), points: Vec3[] = [], edges = new Map<string, Edge>();
  all.forEach((w, f) => {
    w.ids = w.rings.map((ring) => ring.map((p) => { const k = keyOf(p); let id = known.get(k); if (id === undefined) { known.set(k, (id = points.length)); points.push(p); } return id; }));
    w.ids.forEach((ids, r) => ids.forEach((a, i) => {
      const b = ids[(i + 1) % ids.length]!;
      if (a === b) return;
      const key = edgeKey(a, b), had = edges.get(key);
      if (had) had.uses.push({ f, r, i }); else edges.set(key, { a: Math.min(a, b), b: Math.max(a, b), uses: [{ f, r, i }], sharp: false, w: 0, into: [] });
    }));
  });
  return { points, edges };
}

/** Surfaces seen from both sides (Revolve's) turned so that all of them look out of the solid. */
function faceOut(all: Work[], faces: readonly Face[]) {
  if (!faces.some((f) => f.twoSided)) return;
  const { edges } = edgesOf(all), beside = new Map<number, { g: number; same: boolean }[]>();
  const link = (f: number, g: number, same: boolean) => { const l = beside.get(f); if (l) l.push({ g, same }); else beside.set(f, [{ g, same }]); };
  for (const { uses } of edges.values()) if (uses.length === 2) {
    const [u, v] = uses as [Use, Use], same = all[u.f]!.ids[u.r]![u.i] !== all[v.f]!.ids[v.r]![v.i];
    link(u.f, v.f, same); link(v.f, u.f, same);
  }
  const way = new Int8Array(all.length);
  for (let first = 0; first < all.length; first++) {
    if (way[first]) continue;
    const part = [first], o = all[first]!.rings[0]![0]!;
    way[first] = 1;
    let volume = 0;
    for (let k = 0; k < part.length; k++) {
      const f = part[k]!, ring = all[f]!.rings[0]!, p0 = sub(ring[0]!, o);
      for (let i = 1; i + 1 < ring.length; i++) volume += way[f]! * dot(p0, cross(sub(ring[i]!, o), sub(ring[i + 1]!, o)));
      for (const { g, same } of beside.get(f) ?? []) if (!way[g]) { way[g] = same ? way[f]! : -way[f]!; part.push(g); }
    }
    for (const f of part) if (way[f]! * volume < 0 && faces[all[f]!.from]!.twoSided) {
      const w = all[f]!;
      w.rings = w.rings.map((ring) => [...ring].reverse());
      w.uvs = w.uvs && w.uvs.map((uv) => [...uv].reverse());
      w.n = [-w.n[0], -w.n[1], -w.n[2]];
    }
  }
}

/** `soft`: edges to leave as they are, their two sides taken as one. */
function topologyOf(all: Work[], soft?: ReadonlySet<string>): Topology {
  const { points, edges } = edgesOf(all);
  const parent = all.map((_, i) => i), root = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!; return i; };
  for (const [key, e] of edges) {
    const [u, v] = e.uses;
    if (e.uses.length === 2 && u!.f !== v!.f && (soft?.has(key) || dot(all[u!.f]!.n, all[v!.f]!.n) > CREASE)) parent[root(u!.f)] = root(v!.f);
    else e.sharp = true;
  }
  const ids = new Map<number, number>(), patches: Topology['patches'] = [];
  all.forEach((w, f) => { const r = root(f); let id = ids.get(r); if (id === undefined) { ids.set(r, (id = patches.length)); patches.push({ faces: [], edges: [], flat: true }); } w.patch = id; patches[id]!.faces.push(f); });
  for (const p of patches) { const n = all[p.faces[0]!]!.n; p.flat = p.faces.every((f) => dot(all[f]!.n, n) > 0.99999); }
  const at = new Map<number, Edge[]>();
  for (const e of edges.values()) {
    if (!e.sharp) continue;
    const a = points[e.a]!, along = unit(sub(points[e.b]!, a))!, sides = e.uses.map((u) => all[u.f]!);
    if (sides.length === 2) {
      const [P, Q] = sides as [Work, Work];
      if (P.patch === Q.patch) { e.sharp = false; continue; }
      const c = dot(P.n, Q.n);
      // Outwards when one lies behind the other's plane. (By the one with no holes, which is on one side of the edge alone.)
      const [plane, other] = P.rings.length > 1 || (Q.rings.length === 1 && P.rings[0]!.length > Q.rings[0]!.length) ? [P, Q] : [Q, P];
      const ring = other.rings[0]!, middle = ring.reduce((s, p) => add(s, p, 1 / ring.length), [0, 0, 0] as Vec3);
      const out = dot(plane.n, sub(middle, a)) < 0;
      const into = (n: Vec3, m: Vec3) => { const d = unit(add(m, n, -c)) ?? [0, 0, 0]; return (out ? [-d[0], -d[1], -d[2]] : d) as Vec3; };
      e.into = [into(P.n, Q.n), into(Q.n, P.n)];
      if (out && c > -0.97) e.w = Math.sqrt((1 - c) / (1 + c));
    } else e.into = sides.map((s) => cross(s.n, along));
    for (const p of new Set(sides.map((s) => s.patch))) patches[p]!.edges.push(e);
    for (const v of [e.a, e.b]) { const l = at.get(v); if (l) l.push(e); else at.set(v, [e]); }
  }
  return { points, edges, at, patches };
}

/** How near a point is to the edges a side is drawn in from, as each one is drawn in: the least, and the ways out of the nearest ones. */
function nearness(p: Vec3, edges: readonly Edge[], points: readonly Vec3[], more?: { within: number; out: Vec3[] }): number {
  let least = Infinity;
  const all: [number, Vec3][] = [];
  for (const e of edges) {
    if (!e.w) continue;
    const a = points[e.a]!, b = points[e.b]!, abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2], px = p[0] - a[0], py = p[1] - a[1], pz = p[2] - a[2];
    const t = Math.max(0, Math.min(1, (px * abx + py * aby + pz * abz) / (abx * abx + aby * aby + abz * abz)));
    const dx = px - abx * t, dy = py - aby * t, dz = pz - abz * t, d = Math.sqrt(dx * dx + dy * dy + dz * dz), k = d / e.w;
    if (k < least) least = k;
    if (more && d > 1e-9) all.push([k, [dx / d / e.w, dy / d / e.w, dz / d / e.w]]);
  }
  if (more) more.out = all.filter(([k]) => k <= least + more.within).map(([, g]) => g);
  return least;
}
/** The way that leaves all of them behind at once, as fast as it does (the nearest point to 0 of what they span). */
function wayOut(g: readonly Vec3[]): Vec3 {
  let x = g[0] ?? ([0, 0, 0] as Vec3);
  for (let k = 0; k < 24; k++) {
    let best = x, least = dot(x, x);
    for (const q of g) { const d = dot(x, q); if (d < least - 1e-9) { least = d; best = q; } }
    if (best === x) break;
    const d = sub(best, x), t = Math.max(0, Math.min(1, -dot(x, d) / (dot(d, d) || 1)));
    x = add(x, d, t);
  }
  return x;
}

/** The nearest place on a curved side. */
function onto(p: Vec3, tris: readonly { t: [Vec3, Vec3, Vec3]; c: Vec3; r: number }[]): Vec3 {
  let best = p, least = Infinity;
  for (const { t: [a, b, c], c: m, r } of tris) {
    if (len(sub(p, m)) - r >= least) continue;
    const e = sub(b, a), g = sub(c, a), d = sub(p, a), ee = dot(e, e), gg = dot(g, g), eg = dot(e, g), den = ee * gg - eg * eg;
    const s = (dot(d, e) * gg - dot(d, g) * eg) / den, t = (dot(d, g) * ee - dot(d, e) * eg) / den;
    const tries: Vec3[] = den > 1e-12 && s >= 0 && t >= 0 && s + t <= 1 ? [add(add(a, e, s), g, t)] : ([[a, b], [b, c], [c, a]] as [Vec3, Vec3][]).map(([u, v]) => { const w = sub(v, u); return add(u, w, Math.max(0, Math.min(1, dot(sub(p, u), w) / (dot(w, w) || 1)))); });
    for (const q of tries) { const l = len(sub(p, q)); if (l < least) { least = l; best = q; } }
  }
  return best;
}

interface Drawn { facing: (v: number, patch: number) => Vec3; meshes: ({ t: [Vec3, Vec3, Vec3]; c: Vec3; r: number }[] | null)[]; radius: Map<number, number>; moved: Map<string, Vec3>; sidesAt: Map<number, Set<number>> }
const cornerKey = (v: number, patch: number) => `${v}|${patch}`;
/** The corners on a solid's sharp edges, drawn in along each side that meets there. */
function drawIn(all: Work[], { points, at, patches }: Topology, size: number): Drawn {
  // What way each side faces at each of its corners.
  const normals = new Map<string, Vec3>(), around = new Map<string, Set<number>>();
  all.forEach((w, f) => w.ids.forEach((ids) => ids.forEach((v) => { const k = cornerKey(v, w.patch), s = around.get(k); if (s) s.add(f); else around.set(k, new Set([f])); })));
  for (const [k, fs] of around) { let sum: Vec3 = [0, 0, 0], first: Vec3 | null = null; for (const f of fs) { first ??= all[f]!.n; sum = add(sum, all[f]!.n); } normals.set(k, unit(sum) ?? first!); }
  const facing = (v: number, patch: number) => normals.get(cornerKey(v, patch))!;

  const meshes = patches.map((p) => (p.flat ? null : p.faces.flatMap((f) => { const ring = all[f]!.rings[0]!; return ring.slice(2).flatMap((c, i) => { const t = [ring[0]!, ring[i + 1]!, c] as [Vec3, Vec3, Vec3], m = t.reduce((s, q) => add(s, q, 1 / 3), [0, 0, 0] as Vec3); return len(cross(sub(t[1], t[0]), sub(t[2], t[0]))) > 1e-9 ? [{ t, c: m, r: Math.max(...t.map((q) => len(sub(q, m)))) }] : []; }); })));

  /** A corner of a side drawn in from the edges that meet there, by as much as fits of `by`. */
  const drawnIn = (v: number, patch: number, by: number): { p: Vec3; by: number } => {
    const o = points[v]!, n = facing(v, patch), { edges: own, flat } = patches[patch]!;
    const u = unit(Math.abs(n[0]) < 0.8 ? cross(n, [1, 0, 0]) : cross(n, [0, 1, 0]))!, t = cross(n, u);
    let xx = 0, xy = 0, yy = 0, bx = 0, by2 = 0;
    for (const e of at.get(v) ?? []) e.uses.forEach((use, s) => {
      if (all[use.f]!.patch !== patch) return;
      const m = e.into[s]!, x = dot(m, u), y = dot(m, t), l = Math.hypot(x, y) || 1, mx = x / l, my = y / l;
      xx += mx * mx; xy += mx * my; yy += my * my; bx += mx * e.w; by2 += my * e.w;
    });
    const det = xx * yy - xy * xy, sum = xx + yy;
    if (!sum || (!bx && !by2)) return { p: o, by };
    const [x, y] = det > 1e-3 * sum * sum ? [(bx * yy - by2 * xy) / det, (by2 * xx - bx * xy) / det] : [bx / sum, by2 / sum];
    const way = add([u[0] * x, u[1] * x, u[2] * x], t, y);
    // (Only the edges near enough to matter, about the corner and then about where it has got to.)
    const around = (at: Vec3, reach: number) => own.filter((e) => { if (!e.w) return false; const a = points[e.a]!, b = points[e.b]!; return len(sub(lerp(a, b, 0.5), at)) - len(sub(b, a)) / 2 < reach + by * e.w; });
    const close = around(o, len(way) * by), fits = (k: number) => nearness(add(o, way, k), close, points) >= k * 0.97;
    if (fits(by) && fits(by / 2) && fits(by / 4)) return { p: add(o, way, by), by };
    let lo = 0, hi = by;
    for (let i = 0; i < 12; i++) { const k = (lo + hi) / 2; if (fits(k)) lo = k; else hi = k; }
    lo *= 0.97;
    let p = add(o, way, lo), now = lo;
    const mesh = flat ? null : meshes[patch];
    // Where two edges have met (a small round corner, a stroke's end), on along the line between them while it gets wider.
    let step = by / 16;
    const most = by * 4;
    let from = p, near = around(p, by);
    for (let i = 0; i < 160 && by - now > by * 1e-4 && step > by / 4000; i++) {
      // (Between as many edges as are about as near: more of them when it gets no further between those.)
      if (len(sub(p, from)) > by * 0.8) { from = p; near = around(p, by); }
      let on: { q: Vec3; then: number } | null = null, steep = false;
      for (const reach of [0.7, 2, 5]) {
        const seen = { within: step * reach, out: [] as Vec3[] };
        now = nearness(p, near, points, seen);
        const g = wayOut(seen.out), slope = len(g);
        if (slope < 0.3) continue;
        steep = true;
        const to = add(p, g, Math.min(step, Math.max((by - now) / slope, by * 1e-4)) / slope), q = mesh ? onto(to, mesh) : to, then = nearness(q, near, points);
        if (then > now + step * 0.02 && len(sub(q, o)) <= most) { on = { q, then }; break; }
      }
      if (!on) { if (!steep) break; step /= 2; continue; }
      p = on.q; now = on.then;
    }
    if (now >= by * 0.999) return { p, by };
    // (Short of it, so that the two sides of a stroke leave a thin flat line between them and never cross.)
    return { p: lerp(p, o, 0.07), by: Math.max(0, now * 0.93) };
  };

  const radius = new Map<number, number>(), moved = new Map<string, Vec3>(), sidesAt = new Map<number, Set<number>>();
  for (const [v, list] of at) sidesAt.set(v, new Set(list.flatMap((e) => e.uses.map((u) => all[u.f]!.patch))));
  for (const [v, sides] of sidesAt) {
    let r = size;
    const first = new Map<number, { p: Vec3; by: number }>();
    for (const s of sides) { const got = drawnIn(v, s, size); first.set(s, got); r = Math.min(r, got.by); }
    for (const s of sides) { const got = first.get(s)!, p = got.by > r * 1.01 ? drawnIn(v, s, r).p : got.p, mesh = meshes[s]; moved.set(cornerKey(v, s), mesh && p !== points[v] ? onto(p, mesh) : p); }
    radius.set(v, r);
  }
  return { facing, meshes, radius, moved, sidesAt };
}

/** Where a solid's faces go with its edges drawn in by `size` px; null when it has none to draw in. */
function build(faces: readonly Face[], size: number, profile: BevelProfile): BevelPlan | null {
  const all = works(faces);
  faceOut(all, faces);
  let topo = topologyOf(all);
  if (![...topo.edges.values()].some((e) => e.w)) return null;

  let drawn = drawIn(all, topo, size);
  // A sliver of a side between two others (the cut tip of a letter) goes with the one it turns least from: it is too
  // narrow to be drawn in, and its corners would stand out as thorns.
  const soft = new Set<string>(), fit = Math.max(...drawn.radius.values());
  topo.patches.forEach((patch) => {
    if (patch.faces.some((f) => faces[all[f]!.from]!.cap)) return;
    let across = 0;
    const beside: [number, string][] = [];
    for (const e of patch.edges) {
      if (e.uses.length !== 2) return;
      const [P, Q] = e.uses.map((u) => all[u.f]!) as [Work, Work];
      if (faces[P.from]!.cap || faces[Q.from]!.cap) across += len(sub(topo.points[e.b]!, topo.points[e.a]!)) / 2; else beside.push([dot(P.n, Q.n), edgeKey(e.a, e.b)]);
    }
    if (!across || across > fit * 0.7 || !beside.length) return;
    const [turn, key] = beside.reduce((x, y) => (y[0] > x[0] ? y : x));
    if (turn > -0.2) soft.add(key);
  });
  if (soft.size) { topo = topologyOf(all, soft); drawn = drawIn(all, topo, size); }
  // A long edge with something nearer its middle than its ends (a notch across from it), or more room there, is cut in stretches, each drawn in as far as it can.
  const cuts = new Map<string, number>();
  for (const [key, e] of topo.edges) {
    if (!e.w) continue;
    const a = topo.points[e.a]!, b = topo.points[e.b]!, l = len(sub(b, a)), n = Math.min(24, Math.floor(l / Math.max(1, size * 0.6)));
    if (n < 2) continue;
    const [ra, rb] = [drawn.radius.get(e.a)!, drawn.radius.get(e.b)!];
    const bad = e.uses.some((u, s) => {
      const id = all[u.f]!.patch, own = topo.patches[id]!.edges, pa = drawn.moved.get(cornerKey(e.a, id))!, pb = drawn.moved.get(cornerKey(e.b, id))!;
      for (let k = 1; k < n; k++) {
        const t = k / n, by = ra + (rb - ra) * t;
        if (nearness(lerp(pa, pb, t), own, topo.points) < by * 0.9) return true;
        if (by < size * 0.8 && nearness(add(lerp(a, b, t), e.into[s]!, size * e.w), own, topo.points) >= size * 0.97) return true;
      }
      return false;
    });
    if (bad) cuts.set(key, n);
  }
  if (cuts.size) {
    for (const w of all) {
      const rings: Vec3[][] = [], uvs: Vec2[][] = [];
      w.rings.forEach((ring, r) => {
        const pts: Vec3[] = [], uv: Vec2[] = [], ids = w.ids[r]!, q = w.uvs?.[r];
        ring.forEach((p, i) => {
          const j = (i + 1) % ring.length, n = cuts.get(edgeKey(ids[i]!, ids[j]!)) ?? 1;
          for (let k = 0; k < n; k++) { pts.push(k ? lerp(p, ring[j]!, k / n) : p); if (q) uv.push([q[i]![0] + ((q[j]![0] - q[i]![0]) * k) / n, q[i]![1] + ((q[j]![1] - q[i]![1]) * k) / n]); }
        });
        rings.push(pts); uvs.push(uv);
      });
      w.rings = rings; if (w.uvs) w.uvs = uvs;
    }
    topo = topologyOf(all, soft);
    drawn = drawIn(all, topo, size);
  }
  const { points, edges, at, patches } = topo;
  const { facing, meshes, radius, moved, sidesAt } = drawn;

  // Those that end up together are one corner (a small round corner drawn in to a point).
  const tight = size * 0.04, cells = new Map<string, Vec3>();
  for (const [key, p] of moved) {
    const side = key.slice(key.indexOf('|')), [x, y, z] = p.map((q) => Math.floor(q / tight)) as Vec3;
    let same: Vec3 | undefined;
    for (let i = -1; i <= 1 && !same; i++) for (let j = -1; j <= 1 && !same; j++) for (let k = -1; k <= 1 && !same; k++) { const q = cells.get(`${x + i},${y + j},${z + k}${side}`); if (q && len(sub(p, q)) < tight) same = q; }
    if (same) moved.set(key, same); else cells.set(`${x},${y},${z}${side}`, p);
  }
  // The rest of a side's corners make room for those drawn in.
  patches.forEach((patch, id) => {
    const edged = patch.edges.filter((e) => e.w);
    if (!edged.length) return;
    const inner = new Set(patch.faces.flatMap((f) => all[f]!.ids.flat()).filter((v) => !sidesAt.get(v)?.has(id)));
    const near = [...inner].map((v) => {
      const p = points[v]!;
      let d = Infinity, from = p, by = 0;
      for (const e of edged) { const a = points[e.a]!, b = points[e.b]!, w = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(p, a), w) / dot(w, w))), c = add(a, w, t), l = len(sub(p, c)); if (l < d) { d = l; from = c; by = e.w * (radius.get(e.a)! * (1 - t) + radius.get(e.b)! * t); } }
      return { v, p, d, from, by };
    });
    const deepest = Math.max(0, ...near.map((x) => x.d));
    for (const { v, p, d, from, by } of near) {
      const room = Math.min(deepest, by * 2);
      if (d >= room || d < 1e-6) continue;
      const q = add(from, sub(p, from), (by + d * Math.max(0.02, 1 - by / room)) / d), mesh = meshes[id];
      moved.set(cornerKey(v, id), mesh ? onto(q, mesh) : q);
    }
  });
  const placed = (v: number, patch: number) => moved.get(cornerKey(v, patch)) ?? points[v]!;

  const out: Made[] = [];
  for (const w of all) {
    // (A face of many corners keeps them all, and where they were, to be cut into triangles by.)
    const many = w.rings.length > 1 || w.rings[0]!.length > 4;
    const smooth = faces[w.from]!.smooth, rings: Vec3[][] = [], uv: Vec2[] = [], ns: Vec3[] = [];
    w.ids.forEach((ids, r) => {
      const ring: Vec3[] = [], places: (Vec2 | undefined)[] = [], way: Vec3[] = [];
      ids.forEach((v, i) => {
        const p = placed(v, w.patch), last = ring[ring.length - 1];
        if (!many && last && len(sub(last, p)) < 0.02) return;
        ring.push(p); places.push(p === points[v] ? w.uvs?.[r]?.[i] : uvNear(w, r, i, p)); way.push(smooth ? facing(v, w.patch) : w.n);
      });
      if (!many && ring.length > 1 && len(sub(ring[0]!, ring[ring.length - 1]!)) < 0.02) { ring.pop(); places.pop(); way.pop(); }
      if (ring.length < 3) return;
      if (!rings.length) { uv.push(...(places.filter(Boolean) as Vec2[])); ns.push(...way); }
      rings.push(ring);
    });
    if (rings.length) out.push({ from: w.from, points: rings[0]!, ...(rings.length > 1 ? { holes: rings.slice(1) } : {}), ...(uv.length === rings[0]!.length ? { uv } : {}), normals: ns, ...(many ? { before: w.rings } : {}) });
  }

  // Half a strip on each side of where the edge was, each carrying on its own side's paint and surface up to it.
  const half = profile === 'flat' ? 1 : Math.max(2, Math.min(6, Math.ceil(Math.sqrt(size) / 1.5))), steps = half * 2;
  const rounded = (v: number) => (at.get(v) ?? []).filter((e) => e.w).length;
  interface Roll { p: Vec3[]; n: Vec3[]; /** Where each point lies on its side, laid flat: up to the edge on the first's, and from it on the second's. */ flat: Vec3[] }
  const rolls = new Map<string, Roll>();
  /** The strip of an edge at one of its ends, from its first side to its second. */
  const roll = (e: Edge, v: number): Roll => {
    const key = `${e.a}|${e.b}|${v}`, had = rolls.get(key);
    if (had) return had;
    const o = points[v]!, [P, Q] = e.uses.map((u) => all[u.f]!.patch) as [number, number], a = placed(v, P), b = placed(v, Q), na = facing(v, P), nb = facing(v, Q);
    const along = unit(sub(points[e.a === v ? e.b : e.a]!, o))!;
    const c = rounded(v) > 2 ? add(o, along, (dot(sub(a, o), along) + dot(sub(b, o), along)) / 2) : o;
    const angle = Math.acos(Math.max(-1, Math.min(1, dot(na, nb)))), k = Math.cos(angle / 2), made: Roll = { p: [], n: [], flat: [] };
    for (let j = 0; j <= steps; j++) {
      const u = j / steps, x = Math.sin(((1 - u) * angle) / 2), y = Math.sin((u * angle) / 2), A = x * x, C = 2 * k * x * y, B = y * y, all3 = A + B + C;
      made.p.push(j === 0 ? a : j === steps ? b : profile === 'flat' || !(all3 > 1e-12) ? lerp(a, b, u) : [(a[0] * A + c[0] * C + b[0] * B) / all3, (a[1] * A + c[1] * C + b[1] * B) / all3, (a[2] * A + c[2] * C + b[2] * B) / all3]);
      const s = Math.sin((1 - u) * angle), t = Math.sin(u * angle);
      made.n.push(unit([na[0] * s + nb[0] * t, na[1] * s + nb[1] * t, na[2] * s + nb[2] * t]) ?? na);
      made.flat.push(j <= half ? lerp(a, c, j / half) : lerp(c, b, (j - half) / half));
    }
    rolls.set(key, made);
    return made;
  };
  /** A face of a strip or a corner, as its side's, looking out. */
  const put = (use: Use, corner: number, pts: { p: Vec3; n: Vec3; flat: Vec3 }[], ends?: number[]) => {
    const kept = pts.map((x, i) => ({ ...x, at: ends?.[i] ?? corner })).filter((x, i, l) => len(sub(x.p, l[(i + 1) % l.length]!.p)) > 1e-3);
    if (kept.length < 3) return;
    let n = newell(kept.map((x) => x.p));
    if (!(len(n) > 1e-6)) return;
    if (dot(n, kept.reduce((s, x) => add(s, x.n), [0, 0, 0] as Vec3)) < 0) { kept.reverse(); n = [-n[0], -n[1], -n[2]]; }
    const w = all[use.f]!, uv = w.uvs ? kept.map((x) => uvNear(w, use.r, x.at, x.flat)!) : undefined, own = unit(n)!;
    out.push({ from: w.from, points: kept.map((x) => x.p), ...(uv ? { uv } : {}), normals: kept.map((x) => (profile === 'flat' ? own : x.n)), strip: true });
  };
  /** Which corner of a face an edge's end is. */
  const cornerAt = (use: Use, v: number) => { const ids = all[use.f]!.ids[use.r]!; return ids[use.i] === v ? use.i : (use.i + 1) % ids.length; };
  for (const e of edges.values()) {
    if (!e.sharp || e.uses.length !== 2) continue;
    const [f, g] = e.uses as [Use, Use];
    if (!e.w) {
      // (An edge left as it is whose two sides were drawn along it by different lengths.)
      const ends = [e.a, e.b].map((v) => [placed(v, all[f.f]!.patch), placed(v, all[g.f]!.patch)] as const);
      if (ends.some(([p, q]) => len(sub(p, q)) > 0.01)) { const n = all[f.f]!.n, at0 = cornerAt(f, e.a), at1 = cornerAt(f, e.b); put(f, at0, [ends[0]![0], ends[1]![0], ends[1]![1], ends[0]![1]].map((p) => ({ p, n, flat: p })), [at0, at1, at1, at0]); }
      continue;
    }
    const A = roll(e, e.a), B = roll(e, e.b);
    for (let j = 0; j < steps; j++) {
      const use = j < half ? f : g, a = cornerAt(use, e.a), b = cornerAt(use, e.b), of = (r: Roll, k: number) => ({ p: r.p[k]!, n: r.n[k]!, flat: r.flat[k]! });
      put(use, a, [of(A, j), of(A, j + 1), of(B, j + 1), of(B, j)], [a, a, b, b]);
    }
  }

  // Corners where three or more of them meet: a piece of the ball that touches all its sides.
  for (const [v, list] of at) {
    if (rounded(v) < 3) continue;
    const o = points[v]!, by = radius.get(v)!, sides = [...sidesAt.get(v)!], bySide = new Map<number, Edge[]>();
    if (!(by > 1e-3)) continue;
    const two = list.filter((e) => e.uses.length === 2);
    for (const e of two) for (const u of e.uses) { const p = all[u.f]!.patch, l = bySide.get(p); if (l) l.push(e); else bySide.set(p, [e]); }
    // Round it, from side to side.
    const loop: { a: Vec3; b: Vec3; fa: Vec3; fb: Vec3; use: Use; at: number }[] = [], done = new Set<Edge>();
    let side = all[two[0]!.uses[0]!.f]!.patch, e: Edge | undefined = two[0];
    while (e && !done.has(e)) {
      done.add(e);
      const forward = all[e.uses[0]!.f]!.patch === side, [f, g] = e.uses as [Use, Use], r = e.w ? roll(e, v) : null;
      if (r) for (let j = 0; j < steps; j++) { const k = forward ? j : steps - 1 - j, use = k < half ? f : g, [x, y] = forward ? [k, k + 1] : [k + 1, k]; loop.push({ a: r.p[x]!, b: r.p[y]!, fa: r.flat[x]!, fb: r.flat[y]!, use, at: cornerAt(use, v) }); }
      else { const use = forward ? f : g, a = placed(v, side), b = placed(v, all[(forward ? g : f).f]!.patch); if (len(sub(a, b)) > 1e-3) loop.push({ a, b, fa: a, fb: b, use, at: cornerAt(use, v) }); }
      side = all[(forward ? g : f).f]!.patch;
      e = bySide.get(side)?.find((x) => !done.has(x));
    }
    if (loop.length < 3) continue;
    const ways = sides.map((s) => facing(v, s)), mean = unit(ways.reduce((s, n) => add(s, n), [0, 0, 0] as Vec3));
    if (!mean) continue;
    if (profile === 'flat') {
      const c = sides.reduce((s, k) => add(s, placed(v, k), 1 / sides.length), [0, 0, 0] as Vec3);
      for (const x of loop) put(x.use, x.at, [{ p: x.a, n: mean, flat: x.fa }, { p: x.b, n: mean, flat: x.fb }, { p: c, n: mean, flat: o }]);
      continue;
    }
    const centre = sides.reduce((s, k, i) => add(s, add(placed(v, k), ways[i]!, -by), 1 / sides.length), [0, 0, 0] as Vec3);
    const deep = loop.reduce((s, x) => s + len(sub(x.a, centre)), 0) / loop.length;
    const point = (from: Vec3, flat: Vec3, i: number) => {
      const t = i / half, d = sub(from, centre), l = len(d), n = unit(d) ?? mean, angle = Math.acos(Math.max(-1, Math.min(1, dot(n, mean))));
      const s = Math.sin(angle), [x, y] = s > 1e-6 ? [Math.sin((1 - t) * angle) / s, Math.sin(t * angle) / s] : [1 - t, t];
      const way = unit([n[0] * x + mean[0] * y, n[1] * x + mean[1] * y, n[2] * x + mean[2] * y]) ?? mean;
      return { p: i ? add(centre, way, l + (deep - l) * t) : from, n: way, flat: lerp(flat, o, t) };
    };
    for (const x of loop) for (let i = 0; i < half; i++) put(x.use, x.at, i + 1 < half ? [point(x.a, x.fa, i), point(x.b, x.fb, i), point(x.b, x.fb, i + 1), point(x.a, x.fa, i + 1)] : [point(x.a, x.fa, i), point(x.b, x.fb, i), point(x.a, x.fa, half)]);
  }
  return { faces: out };
}

/** Worked out once for a solid's places, whatever paints it or turns it: the last few sizes. */
const plans = new WeakMap<object, Map<string, BevelPlan | null>>();
export function bevelPlan(faces: readonly Face[], body: object, size: number, profile: BevelProfile): BevelPlan | null {
  let held = plans.get(body);
  if (!held) plans.set(body, (held = new Map()));
  const key = `${size}|${profile}`;
  if (held.has(key)) return held.get(key)!;
  const plan = build(faces, size, profile);
  held.set(key, plan);
  if (held.size > 4) held.delete(held.keys().next().value!);
  return plan;
}

const painted = new WeakMap<readonly Face[], WeakMap<BevelPlan, Face[]>>();
/** The faces of a plan in the paint of those it was made from. */
export function bevelled(faces: readonly Face[], plan: BevelPlan): Face[] {
  let held = painted.get(faces);
  if (!held) painted.set(faces, (held = new WeakMap()));
  const had = held.get(plan);
  if (had) return had;
  const made = plan.faces.map(({ from, points, holes, uv, normals, before, strip }): Face => {
    const { holes: _h, uv: _u, ...rest } = faces[from]!;
    return { ...rest, points, ...(holes ? { holes } : {}), ...(uv ? { uv } : {}), ...(normals ? { normals } : {}), ...(before ? { before } : {}), ...(strip ? { smooth: true } : {}) };
  });
  held.set(plan, made);
  return made;
}
