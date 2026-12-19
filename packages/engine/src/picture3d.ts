// A picture on a solid (Image Fill on a 3D shape, Extrude, Inflate…): which stretch of its surface each face is part of.
import type { Geometry } from './geometry';
import type { Face, SolidModel } from './modifiers/extrude';
import { isOneSolid, showSolid } from './solidshape';
import type { ResolvedLight } from './scene';

type Vec3 = [number, number, number];
type Mat = [number, number, number, number, number, number];

/** A stretch of surface that shows one picture: how large it is, and the picture's own frame (right and down, from its top left corner) on the faces' coordinates. */
interface Frame { width: number; height: number; place: Mat }
/** `key`: what a mesh cut by these frames is kept by. */
interface Frames { of: (Frame | null)[]; key: object }

/** Flat sides that turn more than this from one another each show the picture whole. */
const CREASE = Math.cos((40 * Math.PI) / 180);
/** More stretches than this (a rough outline's sides) go as one band instead. */
const MOST = 24;

const r3 = (x: number) => Math.round(x * 1000);
const normalOf = (pts: Vec3[]): Vec3 | null => {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i]!, q = pts[(i + 1) % pts.length]!; x += (p[1] - q[1]) * (p[2] + q[2]); y += (p[2] - q[2]) * (p[0] + q[0]); z += (p[0] - q[0]) * (p[1] + q[1]); }
  const l = Math.hypot(x, y, z);
  return l > 1e-9 ? [x / l, y / l, z / l] : null;
};

const made = new WeakMap<object, Frames>();

/**
 * The frames of a solid's faces, kept by its surface: a turned surface is one, round it and along it; the front and back
 * of a drawing (Extrude, Inflate) the whole drawing, all its letters; its sides, and a polyhedron's, one for each flat one.
 */
export function pictureFrames(faces: readonly Face[], surface: object): Frames {
  const had = made.get(surface);
  if (had) return had;
  const normals = faces.map((f) => (f.uv?.length === f.points.length ? normalOf(f.points) : null));
  const group = (creased: boolean): (string | null)[] => {
    const parent = faces.map((_, i) => i), at = new Map<string, number[]>();
    const root = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!; return i; };
    faces.forEach((f, i) => {
      const n = normals[i];
      if (!n || f.cap || f.corners) return;
      f.points.forEach((p, k) => {
        const q = f.uv![k]!, key = `${f.copy ?? 0}|${r3(p[0])},${r3(p[1])},${r3(p[2])}|${r3(q[0])},${r3(q[1])}`, met = at.get(key);
        if (!met) { at.set(key, [i]); return; }
        for (const j of met) { const m = normals[j]!; if (!creased || f.twoSided || n[0] * m[0] + n[1] * m[1] + n[2] * m[2] > CREASE) parent[root(i)] = root(j); }
        met.push(i);
      });
    });
    return faces.map((f, i) => (!normals[i] ? null : f.corners ? 'skin' : f.cap ? (turnOf(f) < 0 ? 'back' : 'front') : String(root(i))));
  };
  let ids = group(true);
  if (new Set(ids).size > MOST) ids = group(false);
  const boxes = new Map<string, { b: [number, number, number, number]; turn: number; up: [number, number]; skin: boolean }>();
  faces.forEach((f, i) => {
    const id = ids[i];
    if (!id) return;
    let held = boxes.get(id);
    if (!held) boxes.set(id, (held = { b: [Infinity, Infinity, -Infinity, -Infinity], turn: 0, up: [0, 0], skin: !!f.corners }));
    held.turn += turnOf(f);
    if (!held.skin) { const g = upOn(f, normals[i]!); held.up[0] += g[0]; held.up[1] += g[1]; }
    const b = held.b;
    for (const [u, v] of f.uv!) { b[0] = Math.min(b[0], u); b[1] = Math.min(b[1], v); b[2] = Math.max(b[2], u); b[3] = Math.max(b[3], v); }
  });
  const frames = new Map<string, Frame>();
  for (const [id, { b, turn, up, skin }] of boxes) {
    // Upright, by quarter turns, and read from outside. (A skin is the drawing's, seen through from behind.)
    const w = b[2] - b[0], h = b[3] - b[1], most = Math.hypot(up[0], up[1]) > 1e-6 * (w * h + 1);
    const down: [number, number] = skin || !most ? [0, 1] : Math.abs(up[0]) > Math.abs(up[1]) * 1.001 ? [up[0] > 0 ? -1 : 1, 0] : [0, up[1] > 0 ? -1 : 1];
    const way = !skin && turn < 0 ? -1 : 1, right: [number, number] = [down[1] * way, -down[0] * way];
    const from = (i: 0 | 1) => (right[i] + down[i] < 0 ? b[i + 2]! : b[i]!);
    frames.set(id, { width: right[0] ? w : h, height: right[0] ? h : w, place: [right[0], right[1], down[0], down[1], from(0), from(1)] });
  }
  const out: Frames = { of: ids.map((id) => (id ? frames.get(id)! : null)), key: {} };
  made.set(surface, out);
  return out;
}

/** Which way round a face's corners go on its surface (positive: as they are read from outside). */
function turnOf(f: Face): number {
  let a = 0;
  const uv = f.uv!;
  for (let i = 0; i < uv.length; i++) { const p = uv[i]!, q = uv[(i + 1) % uv.length]!; a += p[0] * q[1] - q[0] * p[1]; }
  return a;
}

/** Which way on a face's surface is up, by its area: the drawing's up, or on a face that looks up or down, away from or towards the viewer. */
function upOn(f: Face, n: Vec3): [number, number] {
  const uv = f.uv!, [p, a] = [f.points[0]!, uv[0]!], z = (n[1] < 0 ? -1 : 1) * 0.25;
  const value = (q: Vec3) => -(q[1] - p[1]) + z * (q[2] - p[2]);
  let gx = 0, gy = 0;
  for (let i = 1; i + 1 < uv.length; i++) {
    const b = uv[i]!, c = uv[i + 1]!, bx = b[0] - a[0], by = b[1] - a[1], cx = c[0] - a[0], cy = c[1] - a[1], s = Math.sign(bx * cy - by * cx);
    const vb = value(f.points[i]!), vc = value(f.points[i + 1]!);
    gx += s * (vb * cy - vc * by); gy += s * (vc * bx - vb * cx);
  }
  return [gx, gy];
}

const pictured = new WeakMap<readonly Face[], { key: string; frames: Frames; faces: Face[] }>();
/** A solid with a picture laid on its surface; still a solid for what follows. */
export function picturedSolid(geo: Geometry, model: SolidModel, light: ResolvedLight | undefined, fill: Omit<NonNullable<Face['base']['imageFill']>, 'x' | 'y' | 'width' | 'height' | 'background'>): Geometry {
  const surface = model.uvs ?? model.body ?? model.faces, frames = pictureFrames(model.faces, surface);
  const key = JSON.stringify(fill), had = pictured.get(model.faces);
  const show = (faces: Face[]) => ({ ...geo, ...showSolid(geo.viewBox, { ...model, faces, body: model.body ?? model.faces, uvs: frames.key }, light, isOneSolid(geo)) });
  if (had?.key === key && had.frames === frames) return show(had.faces);
  const bases = new Map<Face['base'], Map<Frame, Face['base']>>();
  const faces = model.faces.map((f, i): Face => {
    const frame = frames.of[i];
    if (!frame || f.paint !== 'fill' || (f.base.style.fill ?? 'black') === 'none') return f;
    let own = bases.get(f.base);
    if (!own) bases.set(f.base, (own = new Map()));
    let base = own.get(frame);
    if (!base) {
      const { texture: _t, liquid: _l, patternTransform: _p, ...rest } = f.base, { width, height, place } = frame;
      own.set(frame, (base = { ...rest, patternTransform: place, imageFill: { ...fill, x: 0, y: 0, width, height, background: f.base.style.fill ?? '#000000' } }));
    }
    return { ...f, base };
  });
  pictured.set(model.faces, { key, frames, faces });
  return show(faces);
}
