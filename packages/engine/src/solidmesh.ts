import earcut from 'earcut';
import type { Vec2 } from './geometry';
import type { Face, SolidModel, Vec3 } from './modifiers/extrude';
import { allFaces, cornersOf, type Corners } from './solidshape';
import { bendsMove, type SolidBend } from './solidbend';

/** A solid's surface as triangles small enough to bend. Points are shared, so no gap opens between two; `group`, which corners are lit as one (an edge stays an edge). */
interface FineMesh { at: Float64Array; tris: Uint32Array; from: Uint32Array; uv: Float64Array | null; group: Uint32Array; groups: number; /** What way each corner leans before any bend (nine numbers a triangle): between those of the face it was cut from. */ lean: Float64Array; /** The faces that are part of a closed surface, turned to face out of it: only seen from there. */ out: Set<number> }
/** That mesh with its points moved: its corners, the way each faces and what is laid on it, by triangle. */
interface Bent { mesh: FineMesh; points: Vec3[]; normals: Vec3[] }

/** The most triangles a solid is cut into. */
const MOST = 60000;
/**
 * How many a solid of this surface (px²) may be cut into: a small one fewer, of about 4 px² each and never under 8000. Smaller
 * than a few pixels they only make the GPU paint each pixel several times. The `pieces` of a broken solid share what one may
 * have, each with no fewer than it needs to look cut.
 */
const mostOf = (area: number, pieces = 1): number => (pieces > 1 ? Math.max(1500, Math.min(MOST / pieces, area / 4)) : Math.min(MOST, Math.max(8000, area / 4)));
const finests = new WeakMap<readonly Face[], number>();
/** How long the sides of a solid's triangles are when it is cut into as many as it may. */
function finest(faces: readonly Face[], pieces?: number): number {
  let least = finests.get(faces);
  if (least === undefined) {
    let area = 0;
    for (const f of faces) [f.points, ...(f.holes ?? [])].forEach((ring, h) => {
      let x = 0, y = 0, z = 0;
      ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length]!; x += a[1] * b[2] - a[2] * b[1]; y += a[2] * b[0] - a[0] * b[2]; z += a[0] * b[1] - a[1] * b[0]; });
      area += (Math.hypot(x, y, z) / 2) * (h ? -1 : 1);
    });
    area = Math.max(0, area);
    finests.set(faces, (least = Math.sqrt(area / 0.45 / mostOf(area, pieces))));
  }
  return least;
}
/** Sides that turn less than this from one another are one surface. */
const CREASE = Math.cos((40 * Math.PI) / 180);

const facing = (p: readonly Vec3[]): Vec3 | null => {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < p.length; i++) { const a = p[i]!, b = p[(i + 1) % p.length]!; x += (a[1] - b[1]) * (a[2] + b[2]); y += (a[2] - b[2]) * (a[0] + b[0]); z += (a[0] - b[0]) * (a[1] + b[1]); }
  const l = Math.hypot(x, y, z);
  return l > 1e-12 ? [x / l, y / l, z / l] : null;
};

/** A face cut into triangles, turning the way it does: indices into its outline's points and then its holes'. */
function cut(f: Face, n: Vec3): number[] {
  const k = f.points.length;
  if (k === 3 && !f.holes?.length) return [0, 1, 2];
  if (k === 4 && !f.holes?.length && !f.cap) return [0, 1, 2, 0, 2, 3];
  const [a, b] = Math.abs(n[2]) >= Math.abs(n[0]) && Math.abs(n[2]) >= Math.abs(n[1]) ? [0, 1] : Math.abs(n[0]) >= Math.abs(n[1]) ? [1, 2] : [0, 2];
  // Even-odd: a ring inside an odd number of others is a hole in the innermost of them; any other, a piece of its own.
  const rings = [f.points, ...(f.holes ?? [])], starts: number[] = [];
  rings.reduce((at, ring) => (starts.push(at), at + ring.length), 0);
  const holds = (ring: Vec3[], q: Vec3) => {
    let within = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const u = ring[i]!, v = ring[j]!; if (u[b]! > q[b]! !== v[b]! > q[b]! && q[a]! < ((v[a]! - u[a]!) * (q[b]! - u[b]!)) / (v[b]! - u[b]!) + u[a]!) within = !within; }
    return within;
  };
  const inside = rings.map((ring, i) => rings.flatMap((other, j) => (j !== i && holds(other, ring[0]!) ? [j] : [])));
  const all = rings.flat(), out: number[] = [];
  rings.forEach((ring, i) => {
    if (inside[i]!.length % 2) return;
    const holes = rings.flatMap((_, j) => (inside[j]!.length === inside[i]!.length + 1 && inside[j]!.includes(i) ? [j] : []));
    const ids = [i, ...holes].flatMap((j) => rings[j]!.map((_, q) => starts[j]! + q)), at: number[] = [];
    holes.reduce((sum, j) => (at.push(sum), sum + rings[j]!.length), ring.length);
    for (const t of earcut(ids.flatMap((id) => [all[id]![a]!, all[id]![b]!]), at, 2)) out.push(ids[t]!);
  });
  for (let i = 0; i < out.length; i += 3) {
    const [p, q, r] = [all[out[i]!]!, all[out[i + 1]!]!, all[out[i + 2]!]!], own = facing([p, q, r]);
    if (own && own[0] * n[0] + own[1] * n[1] + own[2] * n[2] < 0) [out[i + 1], out[i + 2]] = [out[i + 2]!, out[i + 1]!];
  }
  return out;
}

function fineMesh(faces: readonly Face[], edge: number, pieces?: number): FineMesh {
  const at: number[] = [], places = new Map<string, number>();
  const put = (p: Vec3) => {
    const key = `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)},${Math.round(p[2] * 100)}`;
    let id = places.get(key);
    if (id === undefined) { places.set(key, (id = at.length / 3)); at.push(p[0], p[1], p[2]); }
    return id;
  };
  const laid = faces.some((f) => f.uv?.length === f.points.length), ways = faces.map((f) => (f.points.length >= 3 ? facing(f.points) : null));
  let tris: number[] = [], from: number[] = [], uv: number[] = [], area = 0;
  faces.forEach((f, i) => {
    const n = ways[i];
    if (!n) return;
    const pts = [f.points, ...(f.holes ?? [])].flat(), ids = pts.map(put), own = f.uv?.length === f.points.length ? f.uv : null;
    const t = cut(f, n);
    for (let k = 0; k < t.length; k += 3) {
      const [a, b, c] = [t[k]!, t[k + 1]!, t[k + 2]!];
      if (ids[a] === ids[b] || ids[b] === ids[c] || ids[c] === ids[a]) continue;
      const [p, q, r] = [pts[a]!, pts[b]!, pts[c]!], u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]] as Vec3, v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]] as Vec3;
      area += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
      tris.push(ids[a]!, ids[b]!, ids[c]!);
      from.push(i);
      if (laid) for (const j of [a, b, c]) { const w = own?.[j] ?? own?.[0] ?? [0, 0]; uv.push(w[0], w[1]); }
    }
  });
  const out = facedOut(at, tris, from, uv, ways);
  // What way its corners lean: with the faces that meet there and turn little from its own, or as a mesh says.
  const pointOf = new Map<number, number>(), meeting = new Map<number, Set<number>>();
  faces.forEach((f, i) => { if (f.corners || f.normals) f.points.forEach((p, k) => pointOf.set(i * 2 ** 26 + put(p), k)); });
  tris.forEach((v, c) => { const all = meeting.get(v), i = from[Math.floor(c / 3)]!; if (all) all.add(i); else meeting.set(v, new Set([i])); });
  let lean = tris.flatMap((v, c): number[] => {
    const i = from[Math.floor(c / 3)]!, f = faces[i]!, n = ways[i]!, k = pointOf.size ? pointOf.get(i * 2 ** 26 + v) : undefined, said = k === undefined ? undefined : f.normals?.[k];
    if (said) { const way = said[0] * n[0] + said[1] * n[1] + said[2] * n[2] < 0 ? -1 : 1; return [said[0] * way, said[1] * way, said[2] * way]; }
    const id = k === undefined ? undefined : f.corners?.[k], sum: Vec3 = [0, 0, 0];
    for (const g of meeting.get(v)!) {
      const o = ways[g]!;
      if (g !== i && o[0] * n[0] + o[1] * n[1] + o[2] * n[2] <= CREASE && (id === undefined || faces[g]!.corners?.[pointOf.get(g * 2 ** 26 + v)!] !== id)) continue;
      sum[0] += o[0]; sum[1] += o[1]; sum[2] += o[2];
    }
    const l = Math.hypot(...sum);
    return l > 1e-9 ? [sum[0] / l, sum[1] / l, sum[2] / l] : [...n];
  });
  // Every side longer than `edge` is halved, over and over: what two triangles share is halved for both, so they still meet.
  // (No shorter than leaves too many triangles: a round that would is done with longer sides.)
  const limit = mostOf(area, pieces), most = Math.max(edge, Math.sqrt(area / 0.45 / limit));
  let far = most * most;
  const long = (a: number, b: number) => { const x = at[a * 3]! - at[b * 3]!, y = at[a * 3 + 1]! - at[b * 3 + 1]!, z = at[a * 3 + 2]! - at[b * 3 + 2]!; return x * x + y * y + z * z > far ? 1 : 0; };
  const ways6 = new Float64Array(18), uv6 = new Float64Array(12);
  for (let round = 0; round < 12; round++) {
    for (;;) {
      let count = from.length;
      for (let t = 0; t < tris.length; t += 3) count += long(tris[t]!, tris[t + 1]!) + long(tris[t + 1]!, tris[t + 2]!) + long(tris[t + 2]!, tris[t]!);
      if (count <= limit || count === from.length) break;
      far *= 1.3;
    }
    const middles = new Map<number, number>();
    const half = (a: number, b: number): number => {
      if (!long(a, b)) return -1;
      const key = a < b ? a * 2 ** 26 + b : b * 2 ** 26 + a;
      let m = middles.get(key);
      if (m === undefined) { middles.set(key, (m = at.length / 3)); for (let k = 0; k < 3; k++) at.push((at[a * 3 + k]! + at[b * 3 + k]!) / 2); }
      return m;
    };
    const next: number[] = [], nextFrom: number[] = [], nextUv: number[] = [], nextLean: number[] = [];
    for (let t = 0; t < from.length; t++) {
      const c = t * 3, a = tris[c]!, b = tris[c + 1]!, d = tris[c + 2]!, ab = half(a, b), bd = half(b, d), da = half(d, a), cuts = (ab >= 0 ? 1 : 0) + (bd >= 0 ? 1 : 0) + (da >= 0 ? 1 : 0);
      if (!cuts) {
        next.push(a, b, d); nextFrom.push(from[t]!);
        for (let k = 0; k < 9; k++) nextLean.push(lean[t * 9 + k]!);
        if (laid) for (let k = 0; k < 6; k++) nextUv.push(uv[t * 6 + k]!);
        continue;
      }
      // (Its corners, 0–2, and the middles of its sides, 3–5.)
      for (let k = 0; k < 3; k++) {
        const l = (k + 1) % 3, p = t * 9 + k * 3, q = t * 9 + l * 3;
        for (let e = 0; e < 3; e++) { ways6[k * 3 + e] = lean[p + e]!; ways6[9 + k * 3 + e] = lean[p + e]! + lean[q + e]!; }
        const o = 9 + k * 3, size = Math.hypot(ways6[o]!, ways6[o + 1]!, ways6[o + 2]!) || 1;
        for (let e = 0; e < 3; e++) ways6[o + e]! /= size;
        if (laid) for (let e = 0; e < 2; e++) { const x = uv[t * 6 + k * 2 + e]!; uv6[k * 2 + e] = x; uv6[6 + k * 2 + e] = (x + uv[t * 6 + l * 2 + e]!) / 2; }
      }
      const id = (k: number) => (k === 0 ? a : k === 1 ? b : k === 2 ? d : k === 3 ? ab : k === 4 ? bd : da);
      const corner = (k: number) => { next.push(id(k)); nextLean.push(ways6[k * 3]!, ways6[k * 3 + 1]!, ways6[k * 3 + 2]!); if (laid) nextUv.push(uv6[k * 2]!, uv6[k * 2 + 1]!); };
      const add = (x: number, y: number, z: number) => { corner(x); corner(y); corner(z); nextFrom.push(from[t]!); };
      if (cuts === 3) { add(0, 3, 5); add(3, 1, 4); add(5, 4, 2); add(3, 4, 5); }
      else {
        // (Turned so that side 0–1 is halved, and with two of them 1–2 too.)
        const s = cuts === 1 ? (ab >= 0 ? 0 : bd >= 0 ? 1 : 2) : ab < 0 ? 1 : bd < 0 ? 2 : 0, r = (k: number) => (k + s) % 3, o = (k: number) => 3 + ((k + s) % 3);
        if (cuts === 1) { add(r(0), o(0), r(2)); add(o(0), r(1), r(2)); }
        else { add(o(0), r(1), o(1)); add(r(0), o(0), o(1)); add(r(0), o(1), r(2)); }
      }
    }
    if (!middles.size) break;
    [tris, from, uv, lean] = [next, nextFrom, nextUv, nextLean];
  }
  // Which corners are lit as one: at each point, those of the faces that turned little from one another.
  const count = at.length / 3, first = new Int32Array(count).fill(-1), chain: { face: number; corner: number; id: number; next: number }[] = [], group = new Uint32Array(tris.length);
  // (A mesh's own corners know which they are; those of a side that was halved don't.)
  const corners = new Map<string, number>();
  faces.forEach((f, i) => f.corners?.forEach((id, k) => { const p = f.points[k]!; corners.set(`${i}|${places.get(`${Math.round(p[0] * 100)},${Math.round(p[1] * 100)},${Math.round(p[2] * 100)}`)}`, id); }));
  const idOf = (c: number) => (corners.size ? corners.get(`${from[Math.floor(c / 3)]}|${tris[c]}`) ?? -1 : -1);
  let groups = 0;
  for (let c = 0; c < tris.length; c++) {
    const v = tris[c]!, face = from[Math.floor(c / 3)]!, n = ways[face]!;
    let found = -1;
    for (let e = first[v]!; e >= 0; e = chain[e]!.next) {
      const other = chain[e]!, o = ways[other.face]!;
      if (other.face === face || o[0] * n[0] + o[1] * n[1] + o[2] * n[2] > CREASE || (idOf(c) >= 0 && idOf(c) === other.corner)) { found = other.id; break; }
    }
    if (found < 0) found = groups++;
    group[c] = found;
    chain.push({ face, corner: idOf(c), id: found, next: first[v]! });
    first[v] = chain.length - 1;
  }
  return { at: Float64Array.from(at), tris: Uint32Array.from(tris), from: Uint32Array.from(from), uv: laid ? Float64Array.from(uv) : null, group, groups, lean: Float64Array.from(lean), out };
}

/** Turns the triangles of each closed part of a surface to face out of it (a Revolve's face either way), and says which faces those are. */
function facedOut(at: readonly number[], tris: number[], from: readonly number[], uv: number[], ways: (Vec3 | null)[]): Set<number> {
  const count = from.length, sides = new Map<number, number[]>(), part = new Int32Array(count).fill(-1), flip = new Uint8Array(count), out = new Set<number>();
  const side = (t: number, k: number) => { const a = tris[t * 3 + k]!, b = tris[t * 3 + ((k + 1) % 3)]!; return { key: a < b ? a * 2 ** 26 + b : b * 2 ** 26 + a, on: a < b }; };
  for (let t = 0; t < count; t++) for (let k = 0; k < 3; k++) { const { key } = side(t, k), list = sides.get(key); if (list) list.push(t * 3 + k); else sides.set(key, [t * 3 + k]); }
  for (let first = 0; first < count; first++) {
    if (part[first]! >= 0) continue;
    const all = [first];
    part[first] = first;
    let closed = true, volume = 0;
    for (let i = 0; i < all.length; i++) {
      const t = all[i]!, [a, b, c] = [tris[t * 3]! * 3, tris[t * 3 + 1]! * 3, tris[t * 3 + 2]! * 3];
      volume += (flip[t] ? -1 : 1) * (at[a]! * (at[b + 1]! * at[c + 2]! - at[b + 2]! * at[c + 1]!) + at[a + 1]! * (at[b + 2]! * at[c]! - at[b]! * at[c + 2]!) + at[a + 2]! * (at[b]! * at[c + 1]! - at[b + 1]! * at[c]!));
      for (let k = 0; k < 3; k++) {
        const { key, on } = side(t, k), met = sides.get(key)!;
        if (met.length !== 2) { closed = false; continue; }
        const other = met[0] === t * 3 + k ? met[1]! : met[0]!, u = Math.floor(other / 3), turned = (side(u, other % 3).on === on) !== !!flip[t];
        if (part[u]! < 0) { part[u] = first; flip[u] = turned ? 1 : 0; all.push(u); } else if (!!flip[u] !== turned) closed = false;
      }
    }
    if (!closed) continue;
    for (const t of all) {
      out.add(from[t]!);
      if (!!flip[t] === volume >= 0) {
        const c = t * 3;
        [tris[c + 1], tris[c + 2]] = [tris[c + 2]!, tris[c + 1]!];
        if (uv.length) for (const k of [0, 1]) [uv[t * 6 + 2 + k], uv[t * 6 + 4 + k]] = [uv[t * 6 + 4 + k]!, uv[t * 6 + 2 + k]!];
      }
    }
  }
  // (What way each face looks now, for which of its corners are lit as one.)
  const done = new Set<number>();
  for (let t = 0; t < count; t++) {
    const i = from[t]!, n = ways[i];
    if (!n || done.has(i)) continue;
    done.add(i);
    const now = facing([0, 1, 2].map((k): Vec3 => { const p = tris[t * 3 + k]! * 3; return [at[p]!, at[p + 1]!, at[p + 2]!]; }));
    if (now && now[0] * n[0] + now[1] * n[1] + now[2] * n[2] < 0) ways[i] = [-n[0], -n[1], -n[2]];
  }
  return out;
}

function moved(mesh: FineMesh, move: (x: number, y: number, z: number) => Vec3): Bent {
  const { at, tris, group, groups } = mesh, points: Vec3[] = new Array(at.length / 3), sum = new Float64Array(groups * 3);
  for (let i = 0; i < points.length; i++) points[i] = move(at[i * 3]!, at[i * 3 + 1]!, at[i * 3 + 2]!);
  for (let t = 0; t < tris.length; t += 3) {
    // (As much as each triangle is large: the cross product as it comes.)
    const p = points[tris[t]!]!, q = points[tris[t + 1]!]!, r = points[tris[t + 2]!]!;
    const ax = q[0] - p[0], ay = q[1] - p[1], az = q[2] - p[2], bx = r[0] - p[0], by = r[1] - p[1], bz = r[2] - p[2];
    const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx;
    for (let k = 0; k < 3; k++) { const g = group[t + k]! * 3; sum[g]! += x; sum[g + 1]! += y; sum[g + 2]! += z; }
  }
  const normals: Vec3[] = new Array(groups);
  for (let g = 0; g < groups; g++) { const x = sum[g * 3]!, y = sum[g * 3 + 1]!, z = sum[g * 3 + 2]!, l = Math.hypot(x, y, z) || 1; normals[g] = [x / l, y / l, z / l]; }
  return { mesh, points, normals };
}

/** The triangles, still where they were cut, in the paint of the faces they were cut from. */
function painted(mesh: FineMesh, faces: readonly Face[]): Face[] {
  const { at, tris, from, uv, group, lean } = mesh, points = Array.from({ length: at.length / 3 }, (_, i): Vec3 => [at[i * 3]!, at[i * 3 + 1]!, at[i * 3 + 2]!]);
  const plain = new Map<number, Omit<Face, 'points'>>(), out: Face[] = new Array(from.length);
  for (let t = 0; t < from.length; t++) {
    const i = from[t]!, c = t * 3;
    let own = plain.get(i);
    if (!own) { const { points: _p, holes: _h, cap: _c, before: _b, uv: _u, angles: _a, normals: _n, corners: _i, ...rest } = faces[i]!; if (mesh.out.has(i)) delete rest.twoSided; plain.set(i, (own = { ...rest, smooth: true })); }
    out[t] = {
      ...own, points: [points[tris[c]!]!, points[tris[c + 1]!]!, points[tris[c + 2]!]!],
      corners: [group[c]!, group[c + 1]!, group[c + 2]!], normals: [0, 3, 6].map((k): Vec3 => [lean[t * 9 + k]!, lean[t * 9 + k + 1]!, lean[t * 9 + k + 2]!]),
      ...(uv && faces[i]!.uv ? { uv: [[uv[t * 6]!, uv[t * 6 + 1]!], [uv[t * 6 + 2]!, uv[t * 6 + 3]!], [uv[t * 6 + 4]!, uv[t * 6 + 5]!]] as Vec2[] } : {}),
    };
  }
  return out;
}

/** The last few of something made of `key`, the oldest given up first. */
const lately = <T>(held: Map<string, T>, key: string, most: number, make: () => T): T => {
  let it = held.get(key);
  if (it === undefined) { held.set(key, (it = make())); if (held.size > most) held.delete(held.keys().next().value!); }
  return it;
};
const own = <K extends object, V>(map: WeakMap<K, V>, key: K, make: () => V): V => { let v = map.get(key); if (!v) map.set(key, (v = make())); return v; };
const meshes = new WeakMap<object, Map<string, FineMesh>>(), bents = new WeakMap<object, Map<string, Bent>>(), paints = new WeakMap<readonly Face[], WeakMap<object, Face[]>>();
/** What each mesh cut here (a bent solid's `body`) was cut from, and how finely. */
const cutOf = new WeakMap<object, { faces: readonly Face[]; laid: object; step: number }>();

/** The box a solid's effect works in, in its own space before it is turned: its least corner and its largest side. */
export interface SolidBox { lo: Vec3; hi: Vec3; size: number }
/** The most bends the renderer does by itself (see SolidBend). */
export const MOST_BENDS = 4;

/**
 * A solid with every point of its surface moved in its own space (so what is done to it turns with it). Its faces are
 * cut into triangles whose sides are `edge` at most, to follow the bend, and stay where they are: `bend` is added to what
 * the model says is still to be done to them, by the renderer on the GPU, or by `settled` for whoever needs the
 * faces themselves; it is given the solid's box and, if it asks, its corners as the bends before it leave them (`still`). The copies of a Clone 3D are bent as one drawing, but those that fall on the GPU, each alike, and the pieces of a Crack, each on its own.
 */
export function bentSolid(model: SolidModel, edge: (box: SolidBox) => number, bend: (box: SolidBox, still: () => Corners) => SolidBend): Omit<SolidModel, 'shapes'> {
  const { shapes: _s, ...full } = model, whole = !!model.copies && !model.copies.fall && !model.copies.loose;
  let from: Omit<SolidModel, 'shapes'> = full;
  if (whole) { const { copies: _c, seen, body: _b, uvs: _u, bends: _d, ...rest } = full; from = { ...rest, faces: wholeOf(model), view: seen ?? model.view }; baked.set(from.faces, bakedOf(model.body ?? model.faces) + (model.bends?.length ?? 0)); }
  else if ((full.bends?.length ?? 0) >= MOST_BENDS) from = settled(full);
  // Bent already: the faces it had before it was cut, unless they have been painted since.
  const had = from.body ? cutOf.get(from.body) : undefined, again = had && paints.get(had.faces)?.get(from.body!) === from.faces ? had : undefined;
  const base = again ? again.faces : from.faces, laid = again ? again.laid : from.uvs ?? from.body ?? from.faces;
  const { lo, hi, size } = had ? cornersOf(had.faces, had.laid) : cornersOf(from.faces, from.body ?? from.faces), box = { lo, hi, size };
  if (!(size > 0)) return from;
  const more = bend(box, () => stillCorners({ ...from, copies: undefined, shapes: [] }));
  // (Steps of a fifth: a value that moves slowly doesn't cut it anew every frame. And no finer than there may be triangles.)
  const pieces = model.copies?.loose, step = Math.max(finest(had ? had.faces : from.faces, pieces), 1.2 ** Math.floor(Math.log(Math.max(size / 400, edge(box))) / Math.log(1.2)));
  if (had && had.step <= step * 1.001 && from.uvs === from.body) return { ...from, bends: [...(from.bends ?? []), more] };
  const mesh = lately(own(meshes, laid, () => new Map()), step.toFixed(4), 3, () => fineMesh(base, step, pieces));
  baked.set(mesh, bakedOf(from.body ?? from.faces));
  if (!cutOf.has(mesh)) cutOf.set(mesh, { faces: base, laid, step });
  uncut.set(mesh, uncut.get(from.body ?? from.faces) ?? from.faces);
  const faces = own(own(paints, base, () => new WeakMap()), mesh, () => painted(mesh, base));
  return { ...from, faces, body: mesh, uvs: mesh, bends: [...(from.bends ?? []), more] };
}

/** The faces a solid was cut from to be bent, and which of them each of its triangles comes from (absent: it wasn't). */
export const cutFrom = (body: object): { faces: readonly Face[]; from: ArrayLike<number> & Iterable<number> } | undefined => { const cut = cutOf.get(body); return cut && { faces: cut.faces, from: (body as FineMesh).from }; };
/** How finely a solid still to be bent by the renderer was cut (absent: it isn't). */
export const cutStep = (model: Pick<SolidModel, 'body' | 'bends'>): number | undefined => (model.bends?.length && model.body ? cutOf.get(model.body)?.step : undefined);
/** A piece of such a solid, its insides cut as finely, to be bent as it is: `faces` where they are before that, `of` the solid's own `body`. */
export function pieceMesh(faces: readonly Face[], step: number, of: object, pieces: number): object {
  const mesh = fineMesh(faces, step, pieces);
  baked.set(mesh, bakedOf(of));
  cutOf.set(mesh, { faces, laid: faces, step });
  uncut.set(mesh, faces);
  return mesh;
}
/** The faces of that mesh in the paint of `faces`, those it was cut from. */
export const pieceFaces = (mesh: object, faces: readonly Face[]): Face[] => own(own(paints, faces, () => new WeakMap()), mesh, () => painted(mesh as FineMesh, faces));
const wholes = new WeakMap<readonly Face[], { at: object; key: string; faces: Face[] }>();
const wholeOf = (model: SolidModel): Face[] => {
  const key = JSON.stringify(model.bends ?? 0), had = wholes.get(model.faces);
  if (had && had.at === model.copies!.at && had.key === key) return had.faces;
  const faces = allFaces(model);
  wholes.set(model.faces, { at: model.copies!.at, key, faces });
  return faces;
};

/** How many bends are in a solid's points already, done by the CPU: those that say when they come count from the first of all. */
const baked = new WeakMap<object, number>();
/** Says every bend there was before it is in the points of `body`. */
export const markBaked = (body: object): void => { baked.set(body, 1e6); };
export const bakedOf = (body: object): number => baked.get(body) ?? 0;

/** A solid whose bends are done: its faces where they are seen. */
export function settled<M extends Pick<SolidModel, 'faces' | 'body' | 'uvs' | 'bends'>>(model: M): M {
  const { bends, body } = model;
  if (!bends?.length || !body || !cutOf.has(body)) return model;
  const mesh = body as FineMesh, bent = lately(own(bents, mesh, () => new Map()), JSON.stringify(bends), 3, () => moved(mesh, bendsMove(bends)));
  baked.set(bent, bakedOf(mesh) + bends.length);
  const { tris, group } = mesh, { points, normals } = bent;
  const faces = own(own(paints, model.faces, () => new WeakMap()), bent, () => model.faces.map((f, t): Face => {
    const c = t * 3;
    return { ...f, points: [points[tris[c]!]!, points[tris[c + 1]!]!, points[tris[c + 2]!]!], normals: [normals[group[c]!]!, normals[group[c + 1]!]!, normals[group[c + 2]!]!] };
  }));
  return { ...model, faces, body: bent, uvs: model.uvs === body ? bent : model.uvs, bends: undefined };
}

/** The faces a mesh was cut from. */
const uncut = new WeakMap<object, readonly Face[]>(), rough = new WeakMap<readonly Face[], Map<string, { faces: Face[]; body: object }>>();
/** Ways one mesh may be bent at once: a Random Seed's variants (64 at most), and some more. */
const WAYS = 80;
/**
 * A bent solid as something to bump into: the few faces it had before it was cut, bent. The noise as it is at Evolution
 * 0, so that one that moves is always the same body.
 */
export function roughSolid(model: SolidModel): SolidModel {
  const faces = model.bends?.length && model.body ? uncut.get(model.body) : undefined;
  if (!faces) return model;
  const still = model.bends!.map((b): SolidBend => ({ ...b, values: b.values.map((v, i) => (b.type === 'noise' && i === 5 ? 0 : v)) })), key = JSON.stringify(still);
  const had = lately(own(rough, faces, () => new Map()), key, WAYS, () => {
    const move = bendsMove(still), at = (p: Vec3) => move(...p);
    return { body: {}, faces: faces.map((f): Face => ({ ...f, points: f.points.map(at), ...(f.holes ? { holes: f.holes.map((h) => h.map(at)) } : {}) })) };
  });
  return { ...model, faces: had.faces, body: had.body, uvs: had.body, bends: undefined };
}

/** How large a solid is for what is placed by its size (a Clone 3D's copies): the same while its noise moves. */
export const stillCorners = (model: SolidModel): Corners => { const { faces, body, copies } = roughSolid(model); return cornersOf(faces, body, copies); };

/** How many of a solid's points say how large it is once bent. */
const MEASURED = 500;
const measured = new WeakMap<object, Map<string, Corners>>();
/** A solid's corners as they are seen, its bends done, with those of its copies. */
export function modelCorners(model: Pick<SolidModel, 'faces' | 'body' | 'copies' | 'bends'>): Corners {
  const { faces, body, copies, bends } = model;
  if (!bends?.length || !body || !cutOf.has(body)) return cornersOf(faces, body, copies);
  const had = lately(own(measured, body, () => new Map()), JSON.stringify(bends), WAYS, () => {
    const { at } = body as FineMesh, by = Math.max(1, Math.ceil(at.length / 3 / MEASURED)), move = bendsMove(bends), out: number[] = [];
    for (let i = 0; i < at.length; i += by * 3) out.push(...move(at[i]!, at[i + 1]!, at[i + 2]!));
    const lo: Vec3 = [Infinity, Infinity, Infinity], hi: Vec3 = [-Infinity, -Infinity, -Infinity];
    out.forEach((v, i) => { const k = i % 3; lo[k] = Math.min(lo[k]!, v); hi[k] = Math.max(hi[k]!, v); });
    // (A little more than those points, for the ones between them.)
    const points = Float64Array.from(out, (v, i) => { const mid = (lo[i % 3]! + hi[i % 3]!) / 2; return mid + (v - mid) * 1.03; });
    return { at: points, lo, hi, size: Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) };
  });
  if (!copies) return had;
  // (Copies are measured by where they are, which stays while the bend moves: by a key of its own.)
  const { lo, hi } = had, corner = [0, 1, 2, 3, 4, 5, 6, 7].map((k): Vec3 => [k & 1 ? hi[0] : lo[0], k & 2 ? hi[1] : lo[1], k & 4 ? hi[2] : lo[2]]);
  return cornersOf([{ points: corner } as Face], {}, { ...copies, at: copies.at.slice() });
}
