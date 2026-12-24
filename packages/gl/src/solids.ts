// A solid drawn whole (the engine's solidshape.ts): its mesh stays on the GPU, where it is turned, lit at each pixel and
// seen through its camera, so that turning one costs no more than writing a few numbers.
import { bendLook, bendValues, eachLamp, lampRow, bent, bentUpTo, cutNormal } from './bends';
import { LIGHT_DEFAULTS, parseColor, type Face, type FinishFill, type Shape, type SolidBatch } from '@svertik/engine';
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, LessEqualDepth, NoBlending, ShapeUtils, Texture, Vector2, Vector4, type MeshBasicMaterial } from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { Discard, Fn, Loop, abs, instanceIndex, asin, attribute, clamp, cos, cross as crossed, dFdx, dFdy, dot, float, fract, frontFacing, int, length, max, min, mix, normalize, positionGeometry, pow, screenCoordinate, screenUV, select, sign, sin, sqrt, step, tan, texture, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import { reliefUniforms, surface, type ReliefUniforms } from './texture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
type V3 = [number, number, number];
const deg = (a: number) => (a * Math.PI) / 180;
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dotOf = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** As long as 1; nothing when it has no length. */
const unit = (a: V3): V3 | null => { const l = Math.hypot(a[0], a[1], a[2]); return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : null; };
/** Which way a ring of points faces (Newell's). */
const faceOf = (p: readonly V3[]): V3 | null => {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < p.length; i++) { const a = p[i]!, b = p[(i + 1) % p.length]!; x += (a[1] - b[1]) * (a[2] + b[2]); y += (a[2] - b[2]) * (a[0] + b[0]); z += (a[0] - b[0]) * (a[1] + b[1]); }
  return unit([x, y, z]);
};

/** Whether a ring goes round a point. */
const holds = (ring: readonly Vector2[], p: Vector2): boolean => {
  let within = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i]!, b = ring[j]!; if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) within = !within; }
  return within;
};

/**
 * Of the triangles of a flat face whose sides were drawn in until they crossed, what is as far inside its outline before
 * (`rings`) as their corners are: the rest would lie over its bevel. One that is partly so is cut in four (`half`: a new
 * corner between two).
 */
function keptFlat(tris: readonly number[][], rings: readonly Vector2[][], wide: number, at: (k: number) => [number, number], half: (p: number, q: number) => number): number[][] {
  // (The sides by the squares of a grid they go through, each as wide as the bevel: further than that is inside enough.)
  const cells = new Map<string, [Vector2, Vector2][]>(), cell = (v: number) => Math.floor(v / wide);
  for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j]!, b = ring[i]!;
    for (let x = cell(Math.min(a.x, b.x)); x <= cell(Math.max(a.x, b.x)); x++) for (let y = cell(Math.min(a.y, b.y)); y <= cell(Math.max(a.y, b.y)); y++) { const key = `${x},${y}`, l = cells.get(key); if (l) l.push([a, b]); else cells.set(key, [[a, b]]); }
  }
  const deep = ([x, y]: readonly [number, number]) => {
    let least = wide * wide;
    const cx = cell(x), cy = cell(y);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [a, b] of cells.get(`${cx + i},${cy + j}`) ?? []) {
      const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1))), ex = x - a.x - dx * t, ey = y - a.y - dy * t, d = ex * ex + ey * ey;
      if (d < least) least = d;
    }
    return Math.sqrt(least);
  };
  const depth = new Map<number, number>(), depthOf = (k: number) => { let d = depth.get(k); if (d === undefined) depth.set(k, (d = deep(at(k)))); return d; };
  const middles = new Map<string, number>(), middle = (p: number, q: number) => { const key = p < q ? `${p}|${q}` : `${q}|${p}`; let m = middles.get(key); if (m === undefined) middles.set(key, (m = half(p, q))); return m; };
  const out: number[][] = [];
  const keep = (t: number[], need: number, left: number) => {
    const [p, q, r] = t as [number, number, number], [a, b, c] = [at(p), at(q), at(r)];
    const asked: [number, number][] = [[(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3], ...([[a, b], [b, c], [c, a]] as const).map(([u, v]): [number, number] => [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2])];
    const fits = [p, q, r].every((k) => depthOf(k) >= need) && asked.every((m) => deep(m) >= need);
    if (fits) { out.push(t); return; }
    if (!left || Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(b[0] - c[0], b[1] - c[1]), Math.hypot(c[0] - a[0], c[1] - a[1])) < need * 0.25) return;
    const x = middle(p, q), y = middle(q, r), z = middle(r, p);
    for (const s of [[p, x, z], [x, q, y], [z, y, r], [x, y, z]]) keep(s, need, left - 1);
  };
  for (const t of tris) keep(t, Math.min(...t.map(depthOf)) * 0.93, 4);
  return out;
}

/** The triangles of a solid's faces, those of each drawing they come from together (`parts`: `first` is one of its faces). */
export interface SolidMesh { count: number; position: BufferAttribute; normal: BufferAttribute; side: BufferAttribute; sheet: BufferAttribute; parts: { first: number; from: number; count: number; shade: number | undefined }[] }
const meshes = new WeakMap<object, WeakMap<object, SolidMesh>>();

export function solidMesh({ faces, body, uvs }: Pick<SolidBatch, 'faces' | 'body' | 'uvs'>): SolidMesh {
  let byUv = meshes.get(body);
  if (!byUv) meshes.set(body, (byUv = new WeakMap()));
  let mesh = byUv.get(uvs);
  if (!mesh) byUv.set(uvs, (mesh = meshOf(faces)));
  return mesh;
}

const CREASE = Math.cos(deg(40));
/** How much nearer each drawing of those in one plane is than the one under it, in the frame's depths; and all of them together, of their slice. */
const LAYER = 1e-3;
export const OVER = 0.05;
const planesKept = new WeakMap<readonly number[], number>();
/** How far apart the planes of parallel copies are (Infinity: all in one; 0: they are not parallel). */
export function planeGap({ at, places }: NonNullable<SolidBatch['copies']>): number {
  let gap = planesKept.get(at);
  if (gap !== undefined) return gap;
  // (What way the first one's front looks, and how far along that each is.)
  const n = unit([at[2]!, at[6]!, at[10]!]) ?? [0, 0, 1], heights: number[] = [];
  gap = Infinity;
  for (let o = 0; o < places.length * 12 && gap; o += 12) {
    const own = unit([at[o + 2]!, at[o + 6]!, at[o + 10]!]);
    if (!own || dotOf(own, n) < 1 - 1e-9) gap = 0;
    heights.push(at[o + 3]! * n[0] + at[o + 7]! * n[1] + at[o + 11]! * n[2]);
  }
  if (gap) { heights.sort((a, b) => a - b); for (let i = 1; i < heights.length; i++) { const d = heights[i]! - heights[i - 1]!; if (d > 1e-3 && d < gap) gap = d; } }
  planesKept.set(at, gap);
  return gap;
}
/** How much nearer each drawing of a flat one is than the one under it, and each copy than the one before: only where they are parallel, and never past the next plane. */
function overlay(batch: SolidBatch, reach: readonly [number, number], slice: { by: number; span: number }): [number, number] {
  if (!batch.flat) return [0, 0];
  const { copies } = batch, layers = (batch.faces[batch.faces.length - 1]!.layer ?? 0) + 1, gap = copies && !copies.fall ? planeGap(copies) : 0;
  if (!gap) return [Math.min(LAYER / 3, (slice.span * OVER) / layers), 0];
  const steps = layers * copies!.places.length, step = Math.min(LAYER, (slice.span * OVER) / steps, (0.4 * gap * reach[0] ** 2 * slice.by) / steps);
  return [step, step * layers];
}
function meshOf(faces: readonly Face[]): SolidMesh {
  const facing = faces.map((f) => (f.points.length >= 3 ? faceOf(f.points) : null));
  // What way each corner faces: of a mesh, with all the faces that share it; of any other smooth one, with those that turn little from it.
  const idOf = (f: Face, i: number) => (f.copy ?? 0) * 2 ** 24 + f.corners![i]!;
  const keyOf = (p: V3) => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)},${Math.round(p[2] * 100)}`;
  const shared = new Map<number, V3>(), meeting = new Map<string, number[]>();
  faces.forEach((f, i) => {
    const n = facing[i];
    if (!n || !f.smooth) return;
    f.points.forEach((p, j) => {
      if (f.corners) {
        const id = idOf(f, j), w = f.angles?.[j] ?? 1, sum = shared.get(id);
        if (sum) { sum[0] += n[0] * w; sum[1] += n[1] * w; sum[2] += n[2] * w; } else shared.set(id, [n[0] * w, n[1] * w, n[2] * w]);
      } else { const key = keyOf(p), list = meeting.get(key); if (list) list.push(i); else meeting.set(key, [i]); }
    });
  });
  const cornerOf = (f: Face, i: number, own: V3): V3 => {
    if (f.normals) return f.normals[i]!;
    if (f.corners) return unit(shared.get(idOf(f, i)) ?? own) ?? own;
    if (!f.smooth) return own;
    let sum: V3 = [0, 0, 0];
    for (const g of meeting.get(keyOf(f.points[i]!)) ?? []) { const m = facing[g]!; if (dotOf(m, own) > CREASE) sum = [sum[0] + m[0], sum[1] + m[1], sum[2] + m[2]]; }
    return unit(sum) ?? own;
  };
  // By drawing and paint, each in the order it first comes.
  const groups = new Map<Shape, Map<string, number[]>>();
  faces.forEach((f, i) => {
    if (!facing[i]) return;
    let own = groups.get(f.base);
    if (!own) groups.set(f.base, (own = new Map()));
    const key = `${f.paint}|${f.shade ?? ''}`, list = own.get(key);
    if (list) list.push(i); else own.set(key, [i]);
  });
  const position: number[] = [], normal: number[] = [], side: number[] = [], sheet: number[] = [], parts: SolidMesh['parts'] = [];
  for (const own of groups.values()) for (const list of own.values()) {
    const from = position.length / 3;
    for (const i of list) {
      const f = faces[i]!, n = facing[i]!, pts = [f.points, ...(f.holes ?? [])].flat() as V3[], normals = pts.map((_, k) => (k < f.points.length ? cornerOf(f, k, n) : n));
      const places = placesOf(f, pts), tris: number[][] = [];
      if ((!f.cap || f.normals) && !f.holes?.length && f.points.length <= 4) for (let k = 1; k + 1 < pts.length; k++) tris.push([0, k, k + 1]);
      else {
        // (Cut into triangles as seen along the axis it faces most.)
        const [a, b] = Math.abs(n[2]) >= Math.abs(n[0]) && Math.abs(n[2]) >= Math.abs(n[1]) ? [0, 1] : Math.abs(n[0]) >= Math.abs(n[1]) ? [1, 2] : [0, 2];
        const flat = (list: readonly (readonly V3[])[]) => list.map((ring) => ring.map((p) => new Vector2(p[a]!, p[b]!)));
        const now = flat([f.points, ...(f.holes ?? [])]), was = f.before ? flat(f.before) : now;
        const starts: number[] = [];
        now.reduce((at, ring) => (starts.push(at), at + ring.length), 0);
        // (Even-odd: a ring inside an odd number of others is a hole in the innermost of them; any other, a piece of its own, as the dot of an i.)
        const inside = was.map((ring, i) => was.flatMap((other, j) => (j !== i && holds(other, ring[0]!) ? [j] : [])));
        let crossed: Vector2[][] | null = null;
        was.forEach((_, i) => {
          if (inside[i]!.length % 2) return;
          const holes = was.flatMap((_, j) => (inside[j]!.length === inside[i]!.length + 1 && inside[j]!.includes(i) ? [j] : []));
          const ids = [i, ...holes].flatMap((j) => now[j]!.map((_, k) => starts[j]! + k));
          const cut = (rings: Vector2[][]) => ShapeUtils.triangulateShape(rings[i]!.slice(), holes.map((j) => rings[j]!.slice()));
          let made = cut(now);
          if (f.before) {
            // Its triangles should cover as much as it does; when its sides cross they don't.
            const points = [i, ...holes].flatMap((j) => now[j]!), covered = made.reduce((sum, [p, q, r]) => sum + Math.abs(ShapeUtils.area([points[p!]!, points[q!]!, points[r!]!])), 0);
            const all = Math.abs(ShapeUtils.area(now[i]!)) - holes.reduce((sum, j) => sum + Math.abs(ShapeUtils.area(now[j]!)), 0);
            if (Math.abs(covered - all) > Math.abs(all) * 1e-3 + 1e-6) { crossed = was; made = [...made, ...cut(was)]; }
          }
          for (const t of made) tris.push(t.map((k) => ids[k]!));
        });
        if (crossed) tris.splice(0, tris.length, ...keptFlat(tris, crossed, Math.max(1e-3, ...f.before!.flat().map((o, k) => Math.hypot(...sub(pts[k]!, o)))), (k) => { const p = pts[k]!; return [p[a]!, p[b]!]; }, (p, q) => {
          const half = (list: V3[]) => list.push([0, 1, 2].map((c) => (list[p]![c]! + list[q]![c]!) / 2) as V3);
          half(pts); half(normals); half(places);
          return pts.length - 1;
        }));
        if (crossed) {
          // (A lip inwards from each side, so that no slit is left between two that nearly meet.)
          const before = f.before!.flat() as V3[], lip = before.map((o, k) => {
            const p = pts[k]!, d = sub(p, o), l = Math.hypot(...d) || 1, deep = 0.17 * l;
            pts.push([p[0] + (d[0] / l) * deep, p[1] + (d[1] / l) * deep, p[2] + (d[2] / l) * deep]); normals.push(normals[k]!); places.push(places[k]!);
            return pts.length - 1;
          });
          now.forEach((ring, r) => ring.forEach((_, i) => { const k = starts[r]! + i, l = starts[r]! + ((i + 1) % ring.length); tris.push([k, l, lip[l]!], [k, lip[l]!, lip[k]!]); }));
        }
      }
      for (const t of tris) {
        const [p, q, r] = t.map((k) => pts[k]!) as [V3, V3, V3], turn = cross(sub(q, p), sub(r, p)), own = unit(turn);
        if (!own) continue;
        const way = dotOf(own, n) < 0 ? -1 : 1;
        for (const k of t) {
          position.push(...pts[k]!); normal.push(...normals[k]!); sheet.push(...places[k]!);
          side.push(own[0] * way, own[1] * way, own[2] * way, f.twoSided ? 1 + (f.layer ?? 0) : 0);
        }
      }
    }
    const count = position.length / 3 - from;
    if (count) parts.push({ first: list[0]!, from, count, shade: faces[list[0]!]!.shade });
  }
  const held = (list: number[], size: number) => new BufferAttribute(Float32Array.from(list), size);
  return { count: position.length / 3, position: held(position, 3), normal: held(normal, 3), side: held(side, 4), sheet: held(sheet, 3), parts };
}

/** Where each corner is on the face's surface (u·w, v·w, w: a ring's trapezoid shows its rectangle whole, with no bend where it is cut in two). */
function placesOf(f: Face, pts: V3[]): V3[] {
  const uv = f.uv;
  if (!uv || uv.length !== f.points.length) return pts.map(() => [0, 0, 1]);
  const n = f.points.length, out = uv.map(([u, v]): V3 => [u, v, 1]);
  const same = f.points.findIndex((p, i) => { const q = f.points[(i + 1) % n]!; return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 1e-6; });
  if (same >= 0) {
    // (Two corners in one, at a ball's pole: halfway between their places, so the faces round it meet.)
    const next = (same + 1) % n;
    out[same] = out[next] = [(uv[same]![0] + uv[next]![0]) / 2, (uv[same]![1] + uv[next]![1]) / 2, 1];
  } else if (n === 4 && Math.hypot(uv[0]![0] + uv[2]![0] - uv[1]![0] - uv[3]![0], uv[0]![1] + uv[2]![1] - uv[1]![1] - uv[3]![1]) < 1e-6 * Math.hypot(uv[0]![0] - uv[2]![0], uv[0]![1] - uv[2]![1])) {
    const [a, b, c, d] = f.points as [V3, V3, V3, V3], u = sub(c, a), w = sub(d, b), o = sub(b, a);
    // Where its two diagonals cross, along each.
    const uu = dotOf(u, u), ww = dotOf(w, w), uw = dotOf(u, w), den = uu * ww - uw * uw;
    if (den > 1e-9) {
      const s = (dotOf(o, u) * ww - dotOf(o, w) * uw) / den, t = (dotOf(o, u) * uw - dotOf(o, w) * uu) / den;
      if (s > 0.01 && s < 0.99 && t > 0.01 && t < 0.99) [1 / (1 - s), 1 / (1 - t), 1 / s, 1 / t].forEach((by, i) => { out[i] = [uv[i]![0] * by, uv[i]![1] * by, by]; });
    }
  }
  if (pts.length > n) {
    // Its holes, on the same plane: from the widest triangle of its outline.
    const p0 = f.points[0]!, q0 = uv[0]!;
    let best: [number, number] = [1, 2], widest = 0;
    for (let i = 1; i + 1 < n; i++) { const c = cross(sub(f.points[i]!, p0), sub(f.points[i + 1]!, p0)), area = Math.hypot(...c); if (area > widest) { widest = area; best = [i, i + 1]; } }
    const e = sub(f.points[best[0]]!, p0), g = sub(f.points[best[1]]!, p0), ee = dotOf(e, e), gg = dotOf(g, g), eg = dotOf(e, g), den = ee * gg - eg * eg || 1;
    const qe = uv[best[0]]!, qg = uv[best[1]]!;
    for (const p of pts.slice(n)) {
      const d = sub(p, p0), de = dotOf(d, e), dg = dotOf(d, g), s = (de * gg - dg * eg) / den, t = (dg * ee - de * eg) / den;
      out.push([q0[0] + s * (qe[0] - q0[0]) + t * (qg[0] - q0[0]), q0[1] + s * (qe[1] - q0[1]) + t * (qg[1] - q0[1]), 1]);
    }
  }
  return out;
}

/** A part's own colour (0–1), as the engine's light takes it. */
const rgbOf = (colour: string | undefined): V3 => { const c = parseColor(colour) ?? [128, 128, 128, 1]; return [c[0] / 255, c[1] / 255, c[2] / 255]; };
export const partColour = (face: Face): V3 => rgbOf(face.base.style[face.paint]);
/** A colour for each copy there is `room` for (`list` again from its first after its last), for the shader of a `dye:` look. */
export function dyeCopies(geometry: BufferGeometry, list: readonly string[], room: number): void {
  let dye = geometry.getAttribute('dye') as InstancedBufferAttribute | undefined;
  if (!dye) geometry.setAttribute('dye', (dye = new InstancedBufferAttribute(new Float32Array(room * 3), 3).setUsage(DynamicDrawUsage)));
  const known = new Map<string, V3>(), out = dye.array as Float32Array;
  for (let i = 0; i < room; i++) {
    const colour = list[i % list.length]!;
    let rgb = known.get(colour);
    if (!rgb) known.set(colour, (rgb = rgbOf(colour)));
    out.set(rgb, i * 3);
  }
  dye.needsUpdate = true;
}

/** A mesh over a stretch of a solid's triangles, the buffers the solid's own; drawn `copies` times, each where `placeCopies` says. */
export function partGeometry(mesh: SolidMesh, from: number, count: number, copies?: number): BufferGeometry {
  const geometry = copies === undefined ? new BufferGeometry() : new InstancedBufferGeometry();
  for (const name of ['position', 'normal', 'side', 'sheet'] as const) geometry.setAttribute(name, mesh[name]);
  geometry.setDrawRange(from, count);
  if (copies !== undefined) for (const name of COPY_ROWS) geometry.setAttribute(name, new InstancedBufferAttribute(new Float32Array(copies * 4), 4).setUsage(DynamicDrawUsage));
  return geometry;
}
const COPY_ROWS = ['copy0', 'copy1', 'copy2'] as const;
export function placeCopies(geometry: BufferGeometry, { at, places }: NonNullable<SolidBatch['copies']>): void {
  COPY_ROWS.forEach((name, r) => {
    const row = geometry.getAttribute(name) as InstancedBufferAttribute, out = row.array as Float32Array;
    for (let c = 0; c < places.length; c++) for (let k = 0; k < 4; k++) out[c * 4 + k] = at[c * 12 + r * 4 + k]!;
    row.needsUpdate = true;
  });
  (geometry as InstancedBufferGeometry).instanceCount = places.length;
}

const middles = new WeakMap<SolidMesh, [number, number, number, number]>();
/** One copy's middle in its own space (the middle of its box) and half its largest side. */
export function middleOf(mesh: SolidMesh): [number, number, number, number] {
  let m = middles.get(mesh);
  if (m) return m;
  const a = mesh.position.array as ArrayLike<number>, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < a.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k]!, a[i + k]!); hi[k] = Math.max(hi[k]!, a[i + k]!); }
  m = lo[0]! <= hi[0]! ? [(lo[0]! + hi[0]!) / 2, (lo[1]! + hi[1]!) / 2, (lo[2]! + hi[2]!) / 2, Math.max(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!) / 2] : [0, 0, 0, 1];
  middles.set(mesh, m);
  return m;
}

/** What each solid's mesh tells the shader (`userData.solid`). */
const FIELDS = ['row0', 'row1', 'row2', 'turn0', 'turn1', 'turn2', 'height', 'camera', 'place', 'shift', 'slice', 'sun', 'tint', 'look', 'lamps', 'middle', 'bend0', 'bend1', 'bend2', 'bend3', 'bend4', 'bend5', 'bend6', 'bend7'] as const;
export type SolidValues = Record<(typeof FIELDS)[number], Vector4>;
export const solidValues = (): SolidValues => Object.fromEntries(FIELDS.map((name) => [name, new Vector4()])) as SolidValues;

/** `affine`: how its object is placed on the page. `slice`: where it stands among the frame's depths. */
export function writeSolid(v: SolidValues, shape: Shape, batch: SolidBatch, affine: readonly number[], slice: { lo: number; by: number; span: number }): void {
  const s = shape.space, m = s?.view ?? batch.view, centre = s?.centre ?? batch.centre, distance = s?.distance ?? batch.distance;
  [v.row0, v.row1, v.row2].forEach((row, r) => row.set(m[r * 4]!, m[r * 4 + 1]!, m[r * 4 + 2]!, m[r * 4 + 3]!));
  // (What way its faces look, whatever it is stretched: across the two other rows, and the right way round in a mirror.)
  const rows = [0, 1, 2].map((r) => [m[r * 4]!, m[r * 4 + 1]!, m[r * 4 + 2]!] as V3) as [V3, V3, V3];
  const turns = [cross(rows[1], rows[2]), cross(rows[2], rows[0]), cross(rows[0], rows[1])], way = dotOf(rows[0], turns[0]!) < 0 ? -1 : 1, by = way / (Math.cbrt(Math.abs(dotOf(rows[0], turns[0]!))) ** 2 || 1);
  [v.turn0, v.turn1, v.turn2].forEach((row, r) => row.set(turns[r]![0] * by, turns[r]![1] * by, turns[r]![2] * by, 0));
  [v.turn1.w, v.turn2.w] = overlay(batch, s?.reach ?? batch.reach, slice);
  if (s?.height) v.height.set(s.height[0]!, s.height[1]!, s.height[2]!, s.height[3]!);
  v.camera.set(centre[0], centre[1], distance, 0);
  const [a, b, c, d, x, y] = s ? [1, 0, 0, 1, 0, 0] : affine;
  v.place.set(a!, b!, c!, d!);
  // (Which way round its triangles turn on the page.)
  v.camera.w = way * (a! * d! - b! * c! < 0 ? -1 : 1);
  v.shift.set(x!, y!, shape.tone?.[0] ?? 0, shape.tone?.[1] ?? 0);
  v.slice.set(slice.lo, slice.by, Math.max(-1e9, s?.between?.[0] ?? -Infinity), Math.min(1e9, s?.between?.[1] ?? Infinity));
  batch.bends?.forEach((bend, i) => { const values = bendValues(bend); [0, 4].forEach((from, k) => v[`bend${i * 2 + k}` as 'bend0'].set(values[from]!, values[from + 1]!, values[from + 2]!, values[from + 3]!)); });
  // The light, as the engine's `lighting` has it.
  const l = batch.light ?? LIGHT_DEFAULTS, point = l.type === 'bulb', e = deg(l.elevation), up = Math.sin(e);
  if (point) v.sun.set(l.x - centre[0], l.y - centre[1], l.height, Math.max(0, l.range));
  else v.sun.set(Math.cos(deg(l.angle)) * Math.cos(e), Math.sin(deg(l.angle)) * Math.cos(e), up, 0);
  const tint = parseColor(l.color) ?? [255, 255, 255, 1];
  v.tint.set(tint[0] / 255, tint[1] / 255, tint[2] / 255, l.ambient);
  // (The Light objects: their row, how many, how much the page grows this object, and how bright the document's light is.)
  v.lamps.set(batch.lamps?.length ? lampRow(batch.lamps) : 0, batch.lamps?.length ?? 0, Math.sqrt(Math.abs(a! * d! - b! * c!)) || 1, l.intensity);
  v.look.set(l.shine, l.ambient + (1 - l.ambient) * (point ? Math.SQRT1_2 : Math.max(0.05, up)), batch.shade, solidAlpha(shape, batch));
}

/** How opaque a solid is drawn. */
export function solidAlpha(shape: Shape, batch: SolidBatch): number {
  const one = (v: unknown) => (v === undefined ? 1 : Math.min(1, Math.max(0, Number(v))));
  return shape.tone ? 1 : one(shape.style.opacity) * one(shape.style['fill-opacity']) * (batch.alpha ?? 1);
}

/** Which shader a solid takes: under a bulb, cut by the flat drawings it goes through, in a map of blur. */
export const solidLook = (shape: Shape, batch: SolidBatch, bumpy = false, through?: number): string => `${bumpy ? 'bump:' : ''}${through === undefined ? '' : `deep${through}:`}${shape.tone ? 'tone' : batch.light?.type === 'bulb' ? 'bulb' : 'sun'}${batch.lamps?.length && !shape.tone ? 'lamps' : ''}${batch.copies ? 'many' : ''}${shape.space?.between ? 'cut' : ''}${bendLook(batch.bends)}`;

/** A Material's values, and the picture its glass looks through: what is behind it, as large as what is painted (`px`: one unit of the page across and down it). */
export interface Finish { u: ReliefUniforms; glass: N; print: N; bend: N; back: N; px: N; set(fill: FinishFill): void }
export function createFinish(): Finish {
  const u = reliefUniforms(), glass = uniform(1) as N, print = uniform(1) as N, bend = uniform(new Vector4()) as N, back = texture(new Texture()) as N, px = uniform(new Vector2()) as N;
  return { u, glass, print, bend, back, px, set(f) {
    glass.value = f.glass;
    print.value = f.print;
    bend.value.set(f.refraction, f.body, f.tint, f.roughness);
    const rgb = (v: N, hex: string) => { const c = parseColor(hex); if (c) v.value.set(c[0] / 255, c[1] / 255, c[2] / 255); };
    rgb(u.sky, f.sky); rgb(u.ground, f.ground);
    u.shine.value = 4 + (1 - f.roughness) ** 2 * 240;
    u.specular.value = f.specular; u.reflection.value = f.reflection; u.metalness.value = f.metalness; u.iridescence.value = f.iridescence; u.thickness.value = f.film;
    u.horizon.value = Math.max(f.horizon, f.roughness); u.dispersion.value = f.dispersion; u.envTurn.value = deg(f.envRotation); u.spots.value = f.spots;
  } };
}
/** Looks through a glass it takes at each pixel: from red to blue, and round about as rough as it is. */
const GLASS_LOOKS = 12;

/**
 * How a solid is drawn: opaque; as glass, over a picture of what is behind it; or translucent as a whole, first only where
 * its nearest side stands (`ahead`) and then that side alone (`through`), so nothing of its own is seen through it.
 */
/** `copies`: no colour but, at each pixel, which copy is there: its middle on the page (document units), its radius there and its number + 1 (for filters that work copy by copy: Neon). */
export type SolidWay = 'solid' | 'glass' | 'ahead' | 'through' | 'copies';

/** The height (0–1) of what is laid on a solid at a place of its surface, for a Relief; `step`: how far apart it is worth reading, if not a pixel. */
export interface Laid { height(at: N, copy: N): N; step?: N }

/** The shader (`covers`: `colour` also says, in `w`, how much of the solid it covers): `colour` gives what is laid on its surface at a place of it (a liquid, a Texture); its own plain colour without it. */
export function solidMaterial(look: string, params: object, colour?: (at: N, copy: N) => N, finish?: Finish, way: SolidWay = 'solid', covers = false, bumps?: Laid): MeshBasicMaterial {
  const clear = way === 'glass';
  const u = Object.fromEntries(FIELDS.map((name) => [name, (uniform(new Vector4()) as N).onObjectUpdate(({ object }: { object: { userData: { solid?: SolidValues } } }, self: { value: Vector4 }) => object.userData.solid?.[name] ?? self.value)])) as Record<(typeof FIELDS)[number], N>;
  const bulb = look.includes('bulb'), toned = look.includes('tone'), many = look.includes('many'), lamps = look.includes('lamps'), cut = look.includes('cut'), bends = look.includes('~');
  // (A copy's place first: turned, moved and as large as it is, never stretched.)
  const rows: N[] = many ? COPY_ROWS.map((name) => attribute(name, 'vec4') as N) : [], values = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => u[`bend${i}` as 'bend0']), fold = bends ? bent(look, values, positionGeometry as N, attribute('normal', 'vec3') as N, u.middle.w) : null;
  const source: N = vec4(fold ? fold.at : (positionGeometry as N), 1), leaning: N = fold ? fold.normal : (attribute('normal', 'vec3') as N);
  const own = (n: N): N => (many ? vec3(...(rows.map((row) => dot(row.xyz, n)) as [N, N, N])) : n);
  const local: N = many ? vec4(...(rows.map((row) => dot(row, source)) as [N, N, N]), 1) : source, side: N = attribute('side', 'vec4'), distance: N = u.camera.z;
  const at: N = vec3(dot(u.row0, local), dot(u.row1, local), dot(u.row2, local));
  const turned = (n: N): N => vec3(dot(u.turn0.xyz, n), dot(u.turn1.xyz, n), dot(u.turn2.xyz, n));
  const near: N = float(1).div(max(distance.sub(at.z), distance.mul(0.05)));
  // Towards the viewer when it faces them; a face with two sides is lit on the one it shows.
  // (Bent, what way a triangle faces is only known once it is drawn: see `far`.)
  const shows: N = fold ? null : step(0, dot(turned(own(side.xyz)), vec3(0, 0, distance).sub(at)));
  const material = new MeshBasicNodeMaterial(params as never) as N;
  material.positionNode = Fn(() => {
    const page: N = at.xy.mul(near).mul(distance).add(u.camera.xy).toVar();
    // (Drawings in one plane: each a hair nearer than the one it lies on, whichever side is seen.)
    const over: N = max(side.w.sub(1), 0).mul(u.turn1.w).add(many ? float(instanceIndex).mul(u.turn2.w) : float(0));
    const placed: N = vec3(u.place.xy.mul(page.x).add(u.place.zw.mul(page.y)).add(u.shift.xy), u.slice.x.add(near.mul(u.slice.y)).add(over));
    // (The ones behind the solid are nowhere: all their corners in one place.)
    return fold ? placed : mix(vec3(0, 0, 0), placed, max(shows, min(side.w, 1)));
  })();
  // (Across a face seen in perspective, what runs straight on the page is each value times how near it is.)
  const nearness: N = varying(near);
  // (At the middle of what is covered of a pixel: past the edge of a small triangle it would be anything.)
  const seenNormal: N = varying((fold ? turned(own(leaning)) : turned(own(leaning)).mul(mix(-1, 1, shows))).mul(near)).setInterpolation('perspective', 'centroid');
  const seenAt: N = bulb || bumps || lamps ? varying(at.mul(near)) : null, seenHeight: N = cut ? varying(dot(u.height, local).mul(near)) : null;
  // (Which copy this is, for a paint that differs from copy to copy: one liquid each.)
  const copyIndex: N = many ? varying(float(instanceIndex)) : float(0);
  // (Through: what is laid on it is read in space, where the point is after the bends that come before.)
  const deep = /deep(\d+):/.exec(look), inside: N = deep && colour ? varying(bentUpTo(look, values, positionGeometry as N, Number(deep[1])).sub(u.middle.xyz).mul(near)) : null;
  const seenPlace: N = colour && !inside ? varying((attribute('sheet', 'vec3') as N).mul(near)) : null, laidAt = (): N => (inside ? inside.div(nearness) : seenPlace.xy.div(seenPlace.z)), paint: N = colour || toned ? null : varying(attribute(look.includes('dye:') ? 'dye' : 'paint', 'vec3') as N);
  if (way === 'copies') {
    // The copy's middle (`middle`: one copy's, in its own space, and half its size) where it is seen, and how large.
    const mid: N = vec4(u.middle.xyz, 1);
    const ownMid: N = many ? vec4(...(rows.map((row) => dot(row, mid)) as [N, N, N]), 1) : mid;
    const c: N = vec3(dot(u.row0, ownMid), dot(u.row1, ownMid), dot(u.row2, ownMid));
    const k: N = float(1).div(max(distance.sub(c.z), distance.mul(0.05)));
    const page: N = c.xy.mul(k).mul(distance).add(u.camera.xy);
    const placed: N = u.place.xy.mul(page.x).add(u.place.zw.mul(page.y)).add(u.shift.xy);
    const stretch: N = sqrt(abs(u.place.x.mul(u.place.w).sub(u.place.y.mul(u.place.z)))).mul(length(u.row0.xyz)).mul(many ? length(rows[0]!.xyz) : float(1));
    const id: N = many ? float(instanceIndex).add(1) : float(1);
    const out: N = varying(vec4(placed, u.middle.w.mul(stretch).mul(k).mul(distance), id));
    material.fragmentNode = out;
    material.blending = NoBlending;
    material.transparent = false;
    return material as unknown as MeshBasicMaterial;
  }
  const far: N = fold ? (frontFacing as N).equal(u.camera.w.greaterThan(0)) : null, both: N = fold ? varying(side.w) : null;
  // (Between the cuts of a Chisel the edge runs where its planes meet, whatever the triangles there.)
  const chisel = fold?.cut, seenCut: N[] | null = chisel ? [chisel.at, chisel.normal, chisel.after].map((n: N) => n && varying(n.mul(near))) : null;
  const shown = Fn(() => {
    // (The far side of a bent one, which would show through along its edges.)
    if (fold) Discard(far.and(both.lessThan(0.5)));
    if (cut) { const z: N = seenHeight.div(nearness); Discard(z.lessThan(u.slice.z).or(z.greaterThanEqual(u.slice.w))); }
    if (way === 'ahead') return vec3(0, 0, 0);
    if (toned) return vec3(1, 1, 1).mul(u.shift.z.add(nearness.mul(u.shift.w)).clamp(0, 1));
    const leans: N = chisel ? turned(own(cutNormal(chisel, seenCut![0]!.div(nearness), seenCut![1], seenCut![2] && seenCut![2].div(nearness)))) : seenNormal;
    const n: N = normalize(fold ? leans.mul(select(far, float(-1), float(1))) : seenNormal).toVar(), ambient: N = u.tint.w;
    let sun: N = u.sun.xyz, reach: N = float(1);
    if (bulb) {
      const way: N = u.sun.xyz.sub(seenAt.div(nearness)).toVar(), far: N = max(way.length(), 1e-6).toVar(), part: N = far.div(max(u.sun.w, 1e-6));
      sun = way.div(far).toVar();
      reach = select(u.sun.w.greaterThan(0), float(2).div(part.mul(part).add(1)), float(1));
    }
    if (bumps) {
      // (How its height changes a pixel across and a pixel down, whatever way the pattern lies there: Mikkelsen's bump mapping.)
      const p: N = seenAt.div(nearness).toVar(), q: N = laidAt().toVar(), dx: N = dFdx(q).toVar(), dy: N = dFdy(q).toVar();
      const far = (by: N): N => (bumps.step ? max(1, bumps.step.div(max(length(by), 1e-6))) : float(1)), reach: N = vec2(far(dx), far(dy)).toVar();
      // (Its height here, across and down, read in a loop: the pattern is in the shader once, which builds sooner.)
      const heights: N = vec3(0, 0, 0).toVar();
      Loop({ start: int(0), end: int(3), type: 'int', condition: '<' } as never, ({ i }: { i: N }) => {
        const which: N = max(0, abs(vec3(float(i)).sub(vec3(0, 1, 2))).oneMinus()).toVar();
        heights.addAssign(which.mul(bumps.height(q.add(dx.mul(reach.x).mul(which.y)).add(dy.mul(reach.y).mul(which.z)), copyIndex)));
      });
      const px: N = dFdx(p).toVar(), py: N = dFdy(p).toVar(), across: N = crossed(py, n).toVar(), det: N = dot(px, across).toVar();
      const slope: N = across.mul(heights.y.sub(heights.x).div(reach.x)).add((crossed(n, px) as N).mul(heights.z.sub(heights.x).div(reach.y))).mul(u.turn0.w).mul(sign(det)).toVar();
      n.assign(normalize(n.mul(max(abs(det), 1e-9)).sub(slope)));
    }
    // What the Light objects add: how much light falls here, and its shine (`power`: how sharp).
    const fallen: N = vec3(0, 0, 0).toVar(), glint: N = vec3(0, 0, 0).toVar(), gathered: N = vec3(0, 0, 0).toVar();
    const lampsAt = (power: N, through = false): void => {
      if (!lamps) return;
      const own: N = seenAt.div(nearness).toVar(), here: N = vec3(u.place.xy.mul(own.x.add(u.camera.x)).add(u.place.zw.mul(own.y.add(u.camera.y))).add(u.shift.xy), own.z.mul(u.lamps.z)).toVar();
      eachLamp(u.lamps.x, u.lamps.y, (from, range, colour) => {
        const way: N = from.sub(here).toVar(), far: N = max(length(way), 1e-4).toVar(), part: N = far.div(range).toVar(), end: N = max(0, part.mul(part).oneMinus()).toVar();
        // (As light falls off, down to nothing at its Range.)
        const falls: N = colour.mul(end.mul(end)).div(part.mul(part).mul(8).add(1)).toVar();
        // (From the page to how the object is turned on it.)
        const to: N = normalize(vec3(dot(u.place.xy, way.xy).div(u.lamps.z), dot(u.place.zw, way.xy).div(u.lamps.z), way.z)).toVar();
        fallen.addAssign(falls.mul(max(0, dot(n, to))));
        glint.addAssign(falls.mul(pow(max(0, dot(n, normalize(to.add(vec3(0, 0, 1))))), power)));
        // (Through glass: gathered on the far side, and what comes from behind it.)
        if (through) gathered.addAssign(falls.mul(pow(max(0, dot(normalize(vec3(n.xy.negate(), n.z)), to)), 6).add(max(0, dot(n, to).negate()))));
      });
    };
    if (finish) {
      const laid: N = (colour ? colour(laidAt(), copyIndex) : paint).toVar(), own: N = covers ? laid.xyz : laid, lamp: N = u.tint.xyz.mul(reach);
      // (Right at its edge a slope is as good as guessed, and everything there is stretched without end.)
      n.assign(normalize(vec3(n.xy, max(n.z, 0.16))));
      const made = surface(own, n, { ...finish.u, light: sun, tint: lamp, ambient }), { film, mirror, fresnel } = made, f = finish.u;
      // (A lamp is as large as it is near, not a point far away: its shine is wider than the sun's.)
      lampsAt(max(4, f.shine.mul(0.3)), clear);
      const base: N = made.base.mul(u.lamps.w).add(own.mul(fallen).mul(f.metalness.mul(f.reflection).oneMinus())).toVar();
      const highlight: N = made.highlight.mul(u.lamps.w).add(glint.mul(f.specular).mul(mix(vec3(1, 1, 1), own, f.metalness))).toVar();
      const solid: N = mix(base, base.mul(film).mul(1.6), f.iridescence.mul(0.45)).add(film.mul(f.iridescence.mul(0.12)));
      if (!clear) return solid.add(highlight).add(mirror).clamp(0, 1);
      // Through it, as through a ball of glass: bent going in and again coming out, the more the more it slopes.
      const ior: N = finish.bend.x, across: N = length(n.xy).clamp(0, 0.999).toVar(), out: N = n.xy.div(max(across, 1e-4)).toVar();
      const size: N = finish.bend.y.mul(length(u.row0.xyz)).mul(nearness).mul(distance).toVar(), rough: N = finish.bend.w.mul(finish.bend.w).mul(size).mul(0.5).toVar();
      const sum: N = vec4(0, 0, 0, 0).toVar(), weight: N = vec3(0, 0, 0).toVar();
      // (Each pixel's looks turned its own way, with no pattern to be seen: interleaved gradient noise.)
      const turn: N = fract(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715))).mul(52.9829189)).mul(6.2831853).toVar();
      Loop({ start: 0, end: GLASS_LOOKS, type: 'int', condition: '<' } as never, ({ i }: { i: N }) => {
        const t: N = float(i).add(0.5).div(GLASS_LOOKS).toVar();
        const index: N = max(float(1), ior.add(ior.sub(1).mul(f.dispersion).mul(t.sub(0.5)).mul(0.7))).toVar();
        const away: N = asin(across).sub(asin(across.div(index))).toVar();
        const by: N = sin(away).add(tan(min(away.mul(2), 1.25))).mul(size);
        const spin: N = float(i).mul(2.39996323).add(turn), at: N = out.mul(by.negate()).add(vec2(cos(spin), sin(spin)).mul(sqrt(t)).mul(rough));
        const seen: N = finish.back.sample(clamp(screenUV.add(at.mul(finish.px)), 0, 1)).level(0).toVar();
        // (Red from the first looks, green from the middle ones, blue from the last.)
        const part: N = mix(vec3(1, 1, 1), max(vec3(0, 0, 0), float(1).sub(abs(vec3(t, t.sub(0.5), t.sub(1))).mul(2))), min(1, f.dispersion.mul(20))).toVar();
        sum.addAssign(vec4(seen.xyz.mul(part), seen.w)); weight.addAssign(part);
      });
      const behind: N = sum.xyz.div(weight).toVar();
      // The light that goes in comes out gathered on the far side.
      const within: N = pow(max(0, dot(normalize(vec3(n.xy.negate(), n.z)), sun)), 6).mul(lamp).mul(u.lamps.w).mul(mix(vec3(1, 1, 1), own, 0.6)).mul(0.22).mul(f.specular).add(gathered.mul(own).mul(0.6)).mul(fresnel.oneMinus());
      const added: N = highlight.add(mirror).add(within).add(film.mul(f.iridescence).mul(fresnel.add(0.06))).add(own.mul(finish.bend.z).mul(ambient.add(0.1))).toVar();
      const rgb: N = behind.mul(mix(vec3(1, 1, 1), own, finish.bend.z)).mul(fresnel.oneMinus()).add(added);
      const alpha: N = max(sum.w.div(GLASS_LOOKS), max(added.x, max(added.y, added.z))).clamp(0, 1);
      const glass: N = mix(vec4(solid.add(highlight).add(mirror).clamp(0, 1), 1), vec4(min(rgb, vec3(alpha, alpha, alpha)), alpha), covers ? finish.glass.mul(laid.w.mul(finish.print).oneMinus()) : finish.glass);
      // (Less opaque, what is right behind it shows as it was.)
      return mix(finish.back.sample(screenUV).level(0), glass, u.look.w);
    }
    const half: N = normalize(sun.add(vec3(0, 0, 1))).toVar();
    const lit: N = ambient.add(ambient.oneMinus().mul(max(0, dot(n, sun))).mul(reach)).div(u.look.y);
    const shine: N = max(0, pow(max(0, dot(n, half)), 32).sub(pow(max(0, half.z), 32))).mul(u.look.x).mul(u.look.z);
    const k: N = min(lit, 1.6).sub(1).mul(u.look.z).toVar();
    lampsAt(float(32));
    const more = (own: N, lit: N): N => (lamps ? lit.mul(u.lamps.w).add(own.mul(fallen).mul(u.look.z)).add(glint.mul(u.look.x).mul(u.look.z)) : lit.mul(u.lamps.w));
    // (Less light darkens its colour; more takes it towards the light's.)
    if (colour) { const laid: N = (covers ? colour(laidAt(), copyIndex).xyz : colour(laidAt(), copyIndex)).toVar(); return more(laid, laid.mul(select(k.lessThan(0), k.add(1), k.mul(0.6).add(1))).add(shine)); }
    return more(paint, mix(paint.mul(k.add(1)), mix(paint, u.tint.xyz, k.mul(0.6)), step(0, k)).add(u.tint.xyz.mul(shine)).clamp(0, 1)).clamp(0, 1);
  })();
  if (clear) {
    // (What is behind it is in its own colour already, moved: it takes the place of what was painted there.)
    material.fragmentNode = shown; material.blending = NoBlending; material.transparent = true;
  } else { material.colorNode = shown; material.opacityNode = way === 'through' ? u.look.w : float(1); }
  if (way === 'ahead') material.colorWrite = false;
  if (way === 'through') material.depthFunc = LessEqualDepth;
  return material as unknown as MeshBasicMaterial;
}
