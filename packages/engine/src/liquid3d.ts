// A solid's surface laid out flat, for a liquid that runs over it (Marble on a 3D shape, svertikGL).
import type { Geometry } from './geometry';
import type { Face, SolidModel } from './modifiers/extrude';
import { isOneSolid, showSolid } from './solidshape';
import type { ResolvedLight } from './scene';

type Vec2 = [number, number];
type Vec3 = [number, number, number];

/**
 * The faces' surfaces side by side on one sheet: those that touch on the solid and on its surface stay together (a
 * turned surface is one piece, a cube six). `wrap`: the sheet's sides that meet on the solid (round a ball's axis, both
 * ways on a ring), so that what runs out of one comes in by the other.
 */
export interface Sheet { uv: Vec2[][]; width: number; height: number; wrap: [boolean, boolean] }

const r3 = (x: number) => Math.round(x * 1000);
const empty = (pts: Vec3[]): boolean => {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i]!, q = pts[(i + 1) % pts.length]!; x += (p[1] - q[1]) * (p[2] + q[2]); y += (p[2] - q[2]) * (p[0] + q[0]); z += (p[0] - q[0]) * (p[1] + q[1]); }
  return Math.hypot(x, y, z) < 1e-9;
};

/** The sheet of a solid's faces; the copies of a Clone 3D all show the first one's. Null when a face has no surface. */
export function solidSheet(faces: readonly Face[]): Sheet | null {
  const first = faces[0]?.copy ?? 0, own = faces.filter((f) => (f.copy ?? 0) === first);
  if (!own.length || own.some((f) => f.uv?.length !== f.points.length)) return null;
  // (A face with no area is never drawn: it neither joins others nor takes room.)
  const live = own.map((f) => !empty(f.points));
  const parent = own.map((_, i) => i);
  const root = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!; return i; };
  const at = new Map<string, number>();
  own.forEach((f, i) => {
    if (live[i]) f.points.forEach((p, k) => {
      const q = f.uv![k]!, key = `${r3(p[0])},${r3(p[1])},${r3(p[2])}|${r3(q[0])},${r3(q[1])}`, met = at.get(key);
      if (met === undefined) at.set(key, i); else parent[root(i)] = root(met);
    });
  });
  const pieces = new Map<number, { box: [number, number, number, number]; x: number; y: number }>();
  own.forEach((f, i) => {
    if (!live[i]) return;
    let piece = pieces.get(root(i));
    if (!piece) pieces.set(root(i), (piece = { box: [Infinity, Infinity, -Infinity, -Infinity], x: 0, y: 0 }));
    const b = piece.box;
    for (const [u, v] of f.uv!) { b[0] = Math.min(b[0], u); b[1] = Math.min(b[1], v); b[2] = Math.max(b[2], u); b[3] = Math.max(b[3], v); }
  });
  if (!pieces.size) return null;
  // In rows, the tallest first, on a sheet about as wide as it is high.
  const list = [...pieces.values()].sort((a, b) => b.box[3] - b.box[1] - (a.box[3] - a.box[1]));
  const widest = Math.max(...list.map((p) => p.box[2] - p.box[0])), area = list.reduce((s, p) => s + (p.box[2] - p.box[0]) * (p.box[3] - p.box[1]), 0);
  const limit = Math.max(widest, Math.sqrt(area) * 1.15) + 1e-6;
  let x = 0, y = 0, row = 0, width = 0;
  for (const p of list) {
    const w = p.box[2] - p.box[0], h = p.box[3] - p.box[1];
    if (x > 0 && x + w > limit) { x = 0; y += row; row = 0; }
    p.x = x; p.y = y; x += w; row = Math.max(row, h); width = Math.max(width, x);
  }
  const height = y + row;
  if (!(width > 0 && height > 0)) return null;
  const laid = own.map((f, i) => { const p = live[i] ? pieces.get(root(i))! : null; return f.uv!.map(([u, v]): Vec2 => (p ? [u - p.box[0] + p.x, v - p.box[1] + p.y] : [0, 0])); });
  // Its two sides meet where every corner of one is also a corner of the other. (One on the axis of a turn is all of
  // its places round it at once, and says nothing.)
  const meets = (axis: 0 | 1): boolean => {
    if (pieces.size > 1) return false;
    const end = r3(axis ? height : width), places = new Map<string, Set<number>>();
    own.forEach((f, i) => { if (live[i]) f.points.forEach((p, k) => { const key = `${r3(p[0])},${r3(p[1])},${r3(p[2])}`; let s = places.get(key); if (!s) places.set(key, (s = new Set())); s.add(r3(laid[i]![k]![axis])); }); });
    let met = 0;
    for (const s of places.values()) {
      if (s.size > 2) continue;
      const low = [...s].some((v) => Math.abs(v) <= 1), high = [...s].some((v) => Math.abs(v - end) <= 1);
      if (low !== high) return false;
      if (low) met++;
    }
    return met > 0;
  };
  const wrap: [boolean, boolean] = [meets(0), meets(1)];
  // (A Clone 3D's copies list their faces in the same order.)
  const seen = new Map<number, number>();
  const uv = faces.map((f) => { const copy = f.copy ?? 0, n = seen.get(copy) ?? 0; seen.set(copy, n + 1); return laid[n % laid.length]!; });
  return { uv, width, height, wrap };
}

/** The faces of a solid as `key` last painted them: while it only turns they are the same. */
const repaints = new WeakMap<readonly Face[], { key: string; faces: Face[] }>();
/** A solid with what its faces are painted with changed by `paint` (once for each drawing they come from); still a solid for what follows. */
export function repaintedSolid(geo: Geometry, model: SolidModel, light: ResolvedLight | undefined, paint: (base: Face['base']) => Face['base'], uv?: Vec2[][], key?: string): Geometry {
  const show = (faces: Face[]) => ({ ...geo, ...showSolid(geo.viewBox, { ...model, faces, body: model.body ?? model.faces, uvs: uv ?? model.uvs ?? model.body ?? model.faces }, light, isOneSolid(geo)) });
  const had = key === undefined ? undefined : repaints.get(model.faces);
  if (had && had.key === key) return show(had.faces);
  const bases = new Map<Face['base'], Face['base']>();
  const baseOf = (base: Face['base']) => { let own = bases.get(base); if (!own) bases.set(base, (own = paint(base))); return own; };
  const faces = model.faces.map((f, i): Face => ({ ...f, base: baseOf(f.base), ...(uv ? { uv: uv[i]! } : {}) }));
  if (key !== undefined) repaints.set(model.faces, { key, faces });
  return show(faces);
}

/** A solid with its faces in `fill` and, on the GPU, showing `liquid` where `uv` says; still a solid for what follows. */
export function pouredSolid(geo: Geometry, model: SolidModel, fill: string, light: ResolvedLight | undefined, liquid?: { uv: Vec2[][]; of: unknown }): Geometry {
  return repaintedSolid(geo, model, light, (base) => ({
    ...base, texture: undefined, perCopy: undefined, liquid: liquid?.of,
    style: { ...base.style, fill, ...((base.style.stroke ?? 'none') !== 'none' ? { stroke: fill } : {}) },
  }), liquid?.uv);
}
