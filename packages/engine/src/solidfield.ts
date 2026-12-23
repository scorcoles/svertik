// How far every place around a solid is from its surface (negative inside), worked out once in the solid's own
// space: whoever goes round it (Swarm › Avoid) reads a place instead of looking at all its faces, and the solid may
// turn and move, or have many copies, without working it out again.
import { inverseRows } from './solidshape';
import { solidTriangles } from './spacewalls';
import type { Face, Vec3 } from './modifiers/extrude';

/** Signed distances at the corners of cubic cells `cell` wide, `size` of them each way from `origin` (x first, then y, then z). */
export interface SolidField { origin: Vec3; cell: number; size: [number, number, number]; data: Float32Array }
/** A field where its solid stands: `into` takes the asker's places to the solid's own (3 × 4 rows), `scale` is how much larger the asker sees it. */
export interface SolidWall { field: SolidField; into: number[]; scale: number }
/** A field standing at a place (3 × 4 rows: the solid's own space to the asker's), as large as that place makes it: each copy of a solid has its own size. */
export function wallAt(field: SolidField, place: readonly number[]): SolidWall[] {
  const into = inverseRows(place);
  return into ? [{ field, into, scale: 1 / Math.max(1e-9, Math.hypot(into[0]!, into[4]!, into[8]!)) }] : [];
}

/** Corners of all the fields of a Swarm, at most, and triangles one is made from. */
export const FIELD_CELLS = 2 ** 18;
const FIELD_TRIANGLES = 8192;
/** How far past the solid its field reaches, as a share of its size: further out it goes on in a straight line. */
const FIELD_MARGIN = 0.12;

/** The nearest point of a triangle (nine numbers from `k`) to a place, into `out`; returns how far it is, squared. */
function nearestOn(f: ArrayLike<number>, k: number, x: number, y: number, z: number, out: number[]): number {
  const ax = f[k]!, ay = f[k + 1]!, az = f[k + 2]!, ux = f[k + 3]! - ax, uy = f[k + 4]! - ay, uz = f[k + 5]! - az, vx = f[k + 6]! - ax, vy = f[k + 7]! - ay, vz = f[k + 8]! - az;
  const px = x - ax, py = y - ay, pz = z - az;
  const uu = ux * ux + uy * uy + uz * uz, uv = ux * vx + uy * vy + uz * vz, vv = vx * vx + vy * vy + vz * vz, pu = px * ux + py * uy + pz * uz, pv = px * vx + py * vy + pz * vz;
  const det = uu * vv - uv * uv, s0 = det > 1e-18 ? (vv * pu - uv * pv) / det : -1, t0 = det > 1e-18 ? (uu * pv - uv * pu) / det : -1;
  let best = Infinity;
  const put = (s: number, t: number) => {
    const qx = ax + ux * s + vx * t, qy = ay + uy * s + vy * t, qz = az + uz * s + vz * t, d = (x - qx) ** 2 + (y - qy) ** 2 + (z - qz) ** 2;
    if (d < best) { best = d; out[0] = qx; out[1] = qy; out[2] = qz; }
  };
  if (s0 >= 0 && t0 >= 0 && s0 + t0 <= 1) { put(s0, t0); return best; }
  // (Outside it: the nearest of its three edges.)
  const unit = (v: number) => Math.min(1, Math.max(0, v));
  put(uu > 0 ? unit(pu / uu) : 0, 0);
  put(0, vv > 0 ? unit(pv / vv) : 0);
  const ww = uu - 2 * uv + vv, w = ww > 0 ? unit((uu - uv - pu + pv) / ww) : 0;
  put(1 - w, w);
  return best;
}

/** The field of a closed surface given as triangles, of `cells` corners at most. */
export function fieldOf(triangles: ArrayLike<number>, cells: number): SolidField {
  const lo: Vec3 = [Infinity, Infinity, Infinity], hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < triangles.length; i++) { const c = i % 3, v = triangles[i]!; if (v < lo[c]!) lo[c] = v; if (v > hi[c]!) hi[c] = v; }
  const wide = Math.max(1e-3, hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  let cell = wide / 256, size: [number, number, number], margin = 0;
  do {
    cell *= 1.02;
    margin = Math.max(wide * FIELD_MARGIN, cell * 2);
    size = [0, 1, 2].map((c) => Math.max(2, Math.ceil((hi[c]! - lo[c]! + margin * 2) / cell) + 1)) as [number, number, number];
  } while (size[0] * size[1] * size[2] > cells);
  const origin = [0, 1, 2].map((c) => (lo[c]! + hi[c]!) / 2 - ((size[c]! - 1) * cell) / 2) as Vec3;
  const [nx, ny, nz] = size, total = nx * ny * nz, step = [1, nx, nx * ny], far = new Float32Array(total).fill(Infinity), near = new Float32Array(total * 3), q = [0, 0, 0];
  // Next to the surface, its nearest point exactly; and where lines along each axis go in and out of it.
  const votes = new Uint8Array(total), turns = [new Int16Array(total), new Int16Array(total), new Int16Array(total)];
  for (let k = 0; k + 8 < triangles.length; k += 9) {
    const from = [0, 0, 0], to = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      const a = triangles[k + c]!, b = triangles[k + 3 + c]!, d = triangles[k + 6 + c]!;
      from[c] = Math.max(0, Math.floor((Math.min(a, b, d) - origin[c]!) / cell) - 1);
      to[c] = Math.min(size[c]! - 1, Math.ceil((Math.max(a, b, d) - origin[c]!) / cell) + 1);
    }
    for (let z = from[2]!; z <= to[2]!; z++) for (let y = from[1]!; y <= to[1]!; y++) for (let x = from[0]!; x <= to[0]!; x++) {
      const i = x + nx * (y + ny * z), d = nearestOn(triangles, k, origin[0] + x * cell, origin[1] + y * cell, origin[2] + z * cell, q);
      if (d < far[i]!) { far[i] = d; near[i * 3] = q[0]!; near[i * 3 + 1] = q[1]!; near[i * 3 + 2] = q[2]!; }
    }
    for (let c = 0; c < 3; c++) {
      // (The lines a hair off the corners, so none runs along an edge.)
      const u = (c + 1) % 3, v = (c + 2) % 3, at = (p: number, o: number, off: number) => (triangles[k + p * 3 + o]! - origin[o]!) / cell - off;
      const au = at(0, u, 1.37e-4), av = at(0, v, 2.71e-4), bu = at(1, u, 1.37e-4), bv = at(1, v, 2.71e-4), cu = at(2, u, 1.37e-4), cv = at(2, v, 2.71e-4);
      const area = (bu - au) * (cv - av) - (bv - av) * (cu - au);
      if (Math.abs(area) < 1e-12) continue;
      for (let j = from[v]!; j <= to[v]!; j++) for (let i = from[u]!; i <= to[u]!; i++) {
        const wa = ((bu - i) * (cv - j) - (bv - j) * (cu - i)) / area, wb = ((cu - i) * (av - j) - (cv - j) * (au - i)) / area, wc = 1 - wa - wb;
        if (wa < 0 || wb < 0 || wc < 0) continue;
        const where = Math.max(0, Math.ceil(wa * at(0, c, 0) + wb * at(1, c, 0) + wc * at(2, c, 0)));
        if (where < size[c]!) turns[c]![where * step[c]! + i * step[u]! + j * step[v]!]! += area > 0 ? 1 : -1;
      }
    }
  }
  for (let c = 0; c < 3; c++) {
    const into = turns[c]!, s = step[c]!;
    for (let i = 0; i < total; i++) {
      if (Math.floor(i / s) % size[c]! > 0) into[i]! += into[i - s]!;
      if (into[i] !== 0) votes[i]!++;
    }
  }
  // Everywhere else, the nearest of what its neighbours found, passed on from every corner of the box.
  const take = (i: number, j: number, x: number, y: number, z: number) => {
    if (far[j] === Infinity) return;
    const d = (x - near[j * 3]!) ** 2 + (y - near[j * 3 + 1]!) ** 2 + (z - near[j * 3 + 2]!) ** 2;
    if (d < far[i]!) { far[i] = d; near[i * 3] = near[j * 3]!; near[i * 3 + 1] = near[j * 3 + 1]!; near[i * 3 + 2] = near[j * 3 + 2]!; }
  };
  for (let round = 0; round < 8; round++) {
    const back = [round & 1, round & 2, round & 4];
    for (let c = 0; c < nz; c++) for (let b = 0; b < ny; b++) for (let a = 0; a < nx; a++) {
      const x = back[0] ? nx - 1 - a : a, y = back[1] ? ny - 1 - b : b, z = back[2] ? nz - 1 - c : c, i = x + nx * (y + ny * z);
      const px = origin[0] + x * cell, py = origin[1] + y * cell, pz = origin[2] + z * cell;
      if (a) take(i, i + (back[0] ? 1 : -1), px, py, pz);
      if (b) take(i, i + (back[1] ? nx : -nx), px, py, pz);
      if (c) take(i, i + (back[2] ? nx * ny : -nx * ny), px, py, pz);
    }
  }
  // (Inside where two of the three lines say so: a crack in the surface fools one.)
  for (let i = 0; i < total; i++) far[i] = Math.sqrt(far[i]!) * (votes[i]! > 1 ? -1 : 1);
  return { origin, cell, size, data: far };
}

const held = new WeakMap<object, Map<number, SolidField>>();
/** The field of a solid, kept while its faces' places (`body`) are the same. */
export function solidField(faces: Face[], body: object, cells: number): SolidField {
  let known = held.get(body);
  if (!known) held.set(body, (known = new Map()));
  let field = known.get(cells);
  if (!field) known.set(cells, (field = fieldOf(solidTriangles(faces, FIELD_TRIANGLES), cells)));
  return field;
}

/** Where a place is from the nearest of a solid's surface, into `out`; returns how far (negative inside it). */
export function fromSolid({ field: { origin, cell, size, data }, into, scale }: SolidWall, x: number, y: number, z: number, out: Float64Array): number {
  const [nx, ny] = size, own = [0, 0, 0], past = [0, 0, 0], at = [0, 0, 0], f = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    own[c] = (into[c * 4]! * x + into[c * 4 + 1]! * y + into[c * 4 + 2]! * z + into[c * 4 + 3]! - origin[c]!) / cell;
    const held = Math.min(size[c]! - 1.001, Math.max(0, own[c]!));
    past[c] = (own[c]! - held) * cell; at[c] = Math.floor(held); f[c] = held - at[c]!;
  }
  const i = at[0]! + nx * (at[1]! + ny * at[2]!), [fx, fy, fz] = f as [number, number, number], up = nx * ny, mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const low = [data[i]!, data[i + 1]!, data[i + nx]!, data[i + nx + 1]!] as const, high = [data[i + up]!, data[i + up + 1]!, data[i + up + nx]!, data[i + up + nx + 1]!] as const;
  const [a, b, c, d] = low.map((v, k) => mix(v, high[k]!, fz)) as [number, number, number, number], e = high.map((v, k) => v - low[k]!) as [number, number, number, number];
  const far = mix(mix(a, b, fx), mix(c, d, fx), fy);
  let gx = mix(b - a, d - c, fy), gy = mix(c - a, d - b, fx), gz = mix(mix(e[0], e[1], fx), mix(e[2], e[3], fx), fy);
  const l = Math.max(1e-9, Math.hypot(gx, gy, gz));
  gx = (gx / l) * far + past[0]!; gy = (gy / l) * far + past[1]!; gz = (gz / l) * far + past[2]!;
  for (let k = 0; k < 3; k++) out[k] = scale * scale * (into[k]! * gx + into[4 + k]! * gy + into[8 + k]! * gz);
  return scale * (far < 0 ? far : Math.hypot(gx, gy, gz));
}
