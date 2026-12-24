import type { Geometry, Gradient, Shape, SubPath, Vec2 } from '../geometry';
import type { FallSpec } from './gravity3d';
import { flatten, insidePolygons } from '../geometry';
import { IDENTITY, multiply, type Mat } from '../matrix';
import { parseColor, toHex } from '../color';
import { defineModifier, deg, fromFraction } from '../modifier';
import { LIGHT_DEFAULTS, type ResolvedLight } from '../scene';
import type { SolidBend } from '../solidbend';
import { builtFaces, cornersOf, showSolid } from '../solidshape';

export type Vec3 = [number, number, number];

/** A solid seen in 3D (Extrude, Revolve): where it turns about, how it turns, and the camera's distance. */
/**
 * How a solid is seen. `after`: a turn applied once it is seen (a Transform 3D after it: a 3×3 matrix, row by row, its
 * Scale included, the same every way), and `shift` px across, down and towards the viewer after that.
 */
export interface SolidView { pivot: Vec2; rotateX: number; rotateY: number; rotateZ: number; distance: number; after?: number[]; shift?: Vec3 }
/** How much larger a view shows a solid than it is (Transform 3D's Scale). */
export const grownBy = (v: SolidView): number => (v.after ? Math.hypot(v.after[0]!, v.after[3]!, v.after[6]!) : 1);

/** The sines and cosines of the last turns asked for (every point of a solid asks for the same one or two). */
const turns: { x: number; y: number; z: number; sx: number; cx: number; sy: number; cy: number; sz: number; cz: number }[] = [];
let nextTurn = 0;
const turnOf = (x: number, y: number, z: number) => {
  for (const t of turns) if (t.x === x && t.y === y && t.z === z) return t;
  const made = { x, y, z, sx: Math.sin(deg(x)), cx: Math.cos(deg(x)), sy: Math.sin(deg(y)), cy: Math.cos(deg(y)), sz: Math.sin(deg(z)), cz: Math.cos(deg(z)) };
  turns[nextTurn] = made;
  nextTurn = (nextTurn + 1) % 3;
  return made;
};

/**
 * A point of the solid (x, y in the drawing, z towards the viewer) turned as `view` says: Z, then Y (about its own
 * upright axis), then X (leaning it towards the viewer), as a camera looks at it: its uprights stay upright.
 */
export function turned(v: SolidView, [x0, y0, z0]: Vec3): Vec3 {
  let x = x0 - v.pivot[0], y = y0 - v.pivot[1], z = z0;
  const { sx, cx, sy, cy, sz, cz } = turnOf(v.rotateX, v.rotateY, v.rotateZ);
  [x, y] = [x * cz - y * sz, x * sz + y * cz];
  [x, z] = [x * cy + z * sy, -x * sy + z * cy];
  [y, z] = [y * cx - z * sx, y * sx + z * cx];
  const m = v.after;
  if (m) [x, y, z] = [m[0]! * x + m[1]! * y + m[2]! * z, m[3]! * x + m[4]! * y + m[5]! * z, m[6]! * x + m[7]! * y + m[8]! * z];
  const by = v.shift;
  return by ? [x + by[0], y + by[1], z + by[2]] : [x, y, z];
}

/** A turned point on the page, with perspective (the camera at `distance`, looking at z = 0). */
export function projected(v: SolidView, [x, y, z]: Vec3): Vec2 {
  const f = v.distance / Math.max(v.distance - z, v.distance * 0.05);
  return [v.pivot[0] + x * f, v.pivot[1] + y * f];
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** A face of a solid: its corners turned (in order), and the paint it takes its colour from. */
/** `smooth`: lit by the normals at its corners (each the mean of the faces that meet there and turn less than
 * 40° from it), as a gradient across it: a round surface looks round, while a crease stays sharp. `cap`: an end of an extrusion; the one that shows is in front of all its sides (they lie behind its plane), so
 * it goes after every side of the same drawing, whatever their centres say. `twoSided`: seen from behind too (a surface with no inside, Revolve's), lit on the side it shows. */
export interface Face extends CopyCell { /** How much the light changes it, if not the solid's (faces of several solids drawn together). */ shade?: number; points: Vec3[]; holes?: Vec3[][]; base: Shape; paint: 'fill' | 'stroke'; twoSided?: boolean; /** Of those that lie in one plane, which is in front, whichever side is seen (0: the furthest). */ layer?: number; cap?: boolean; uv?: Vec2[]; smooth?: boolean; /** What way it faces at each of its corners, when it is known (Bevel), for a renderer that lights it at each pixel. */ normals?: Vec3[]; /** Where its corners were (its outline, its holes) before they were drawn in: what it is cut into triangles by when that made its sides cross. */ before?: Vec3[][]; /** Of a mesh (Inflate): which of its corners each one is, lit as one with all the faces that share it, each as much as its `angles` there. */ corners?: number[]; angles?: number[]; copy?: number; row?: number; column?: number }

/** The copies of a solid: for each one, the rows (3 × 4) that take the solid's own space to where it is, and its place in the grid. */
/** What a Clone 3D says of a copy: its cell in a grid, how many it spans (Pack), its ring (1 the innermost), how the stroke it is on was drawn there. */
export interface CopyCell { row?: number; column?: number; span?: number; ring?: number; gesture?: Shape['gesture'] }
export const cellOf = ({ row, column, span, ring, gesture }: CopyCell): CopyCell => ({ ...(row !== undefined ? { row } : {}), ...(column !== undefined ? { column } : {}), ...(span !== undefined ? { span } : {}), ...(ring !== undefined ? { ring } : {}), ...(gesture ? { gesture } : {}) });
export const hasCell = (c: CopyCell): boolean => c.row !== undefined || c.ring !== undefined || !!c.gesture;
/** The same, as its shapes say it. */
export const cellTags = ({ row, column, span, ring, gesture }: CopyCell): Partial<Shape> => ({ ...(row !== undefined ? { gridRow: row } : {}), ...(column !== undefined ? { gridColumn: column } : {}), ...(span !== undefined ? { gridSpan: span } : {}), ...(ring !== undefined ? { cloneRing: ring } : {}), ...(gesture ? { gesture } : {}) });
export interface SolidCopies { at: number[]; places: (CopyCell & { /** Its number among those of several solids (absent: its place in this list). */ id?: number })[]; /** They fall as bodies the renderer simulates (Gravity on the GPU), starting where `at` puts them. */ fall?: FallSpec; /** Only where a piece of a broken solid is (Crack): what is done to it next is done to the piece, wherever that goes. */ loose?: number }

/** A solid as built (its faces before they are turned), how it is seen and how much it is shaded. */
export interface SolidModel { shapes: Shape[]; faces: Face[]; /** A flat drawing: a solid with no thickness (solidflat.ts). */ flat?: boolean; /** …whose copies are all in its own plane (Clone 3D's Flat): what falls stays in it. */ held?: boolean; /** The same object while the faces' places are the same, whatever paints them, and the same while they lie the same way on their surface (the faces themselves when absent): what is worked out from them is kept by these. */ body?: object; uvs?: object; /** What is still to be done to the faces' points, in the solid's own space (see bentSolid in solidmesh.ts). */ bends?: SolidBend[]; /** Clone 3D: where each copy of those faces is (`faces` are one copy's; see allFaces). */ copies?: SolidCopies; /** What a pattern through it is measured from, if not the middle of its own box (the pieces of a Crack: the whole's). */ middle?: Vec3; view: SolidView; shade: number; size: number; /** Random Seed: what is added to the seeds of the effects after it, done to one copy of it. */ reseed?: number; /** The view it is drawn with, if not `view` (Clone 3D's camera stands further back). */ seen?: SolidView }

/** Faces built in the solid's own space, turned as `v` says, drawn (`one`: left to the renderer, if it can), and kept as a model (for Clone 3D). */
export function solidResult(faces: Face[], v: SolidView, light: ResolvedLight | undefined, shade: number, viewBox: Geometry['viewBox'], one = false): Geometry {
  return showSolid(viewBox, { faces, view: v, shade, size: cornersOf(faces).size }, light, one);
}

/** The largest extent of a set of points along x, y or z. */
export function extent(points: Vec3[]): number {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const q of points) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k]!, q[k]!); hi[k] = Math.max(hi[k]!, q[k]!); }
  return points.length ? Math.max(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!) : 0;
}

/** 3×3 matrices, row-major. */
const mul3 = (a: number[], b: number[]) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3]! * b[c]! + a[r * 3 + 1]! * b[3 + c]! + a[r * 3 + 2]! * b[6 + c]!));
function invert3(m: number[]): number[] | null {
  const [a, b, c, d, e, f, g, h, i] = m as [number, number, number, number, number, number, number, number, number];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (!(Math.abs(det) > 1e-12)) return null;
  return [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map((x) => x / det);
}
/**
 * The page → surface map of a flat face: its turned corners and their surface coordinates (`uv`, px) give the plane
 * P = O + s·U + t·V; projected with perspective, (s, t, 1) → page is projective, and its inverse is the map.
 */
function pagePlace(v: SolidView, pts: Vec3[], uv: Vec2[]): Mat | null {
  const [a, b] = uv as [Vec2, Vec2];
  let best = -1, det = 0;
  for (let k = 2; k < pts.length; k++) { const d = (b[0] - a[0]) * (uv[k]![1] - a[1]) - (b[1] - a[1]) * (uv[k]![0] - a[0]); if (Math.abs(d) > Math.abs(det)) { det = d; best = k; } }
  if (best < 0 || Math.abs(det) < 1e-9) return null;
  const c = uv[best]!, [p, q, r] = [pts[0]!, pts[1]!, pts[best]!].map((x) => projected(v, x)) as [Vec2, Vec2, Vec2];
  const along = (i: 0 | 1): [number, number] => {
    const e = q[i] - p[i], f = r[i] - p[i];
    return [(e * (c[1] - a[1]) - f * (b[1] - a[1])) / det, (f * (b[0] - a[0]) - e * (c[0] - a[0])) / det];
  };
  const [x, y] = [along(0), along(1)];
  return [x[0], y[0], x[1], y[1], p[0] - x[0] * a[0] - x[1] * a[1], p[1] - y[0] * a[0] - y[1] * a[1]];
}
function surfaceMap(v: SolidView, pts: Vec3[], uv: Vec2[]): number[] | null {
  // A four-cornered face (a ring's trapezoid): the whole quad on to its surface rectangle, so neighbours meet.
  if (pts.length === 4) {
    const quad = (q: Vec2[]) => {
      const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q as [Vec2, Vec2, Vec2, Vec2];
      const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
      const den = dx1 * dy2 - dx2 * dy1;
      const g = Math.abs(den) > 1e-12 ? (dx3 * dy2 - dx2 * dy3) / den : 0, h = Math.abs(den) > 1e-12 ? (dx1 * dy3 - dx3 * dy1) / den : 0;
      // Unit square (0,0) (1,0) (1,1) (0,1) → the quad, as (u, v, 1) → homogeneous page point.
      return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
    };
    const toPage = invert3(quad(pts.map((p) => projected(v, p))));
    if (toPage) return mul3(quad(uv), toPage);
  }
  const p0 = pts[0]!, q0 = uv[0]!;
  // The corner that makes the widest triangle with the first two (a face may have corners in a line).
  let best = -1, bestArea = 0;
  for (let k = 2; k < pts.length; k++) {
    const area = Math.abs((uv[1]![0] - q0[0]) * (uv[k]![1] - q0[1]) - (uv[1]![1] - q0[1]) * (uv[k]![0] - q0[0]));
    if (area > bestArea) { bestArea = area; best = k; }
  }
  if (best < 0 || !(bestArea > 1e-9)) return null;
  const p1 = pts[1]!, p2 = pts[best]!, q1 = uv[1]!, q2 = uv[best]!;
  const [s1, t1, s2, t2] = [q1[0] - q0[0], q1[1] - q0[1], q2[0] - q0[0], q2[1] - q0[1]];
  const det = s1 * t2 - s2 * t1;
  const d1 = sub(p1, p0), d2 = sub(p2, p0);
  const U: Vec3 = [0, 1, 2].map((k) => (d1[k]! * t2 - d2[k]! * t1) / det) as Vec3;
  const V: Vec3 = [0, 1, 2].map((k) => (d2[k]! * s1 - d1[k]! * s2) / det) as Vec3;
  const O: Vec3 = [0, 1, 2].map((k) => p0[k]! - q0[0] * U[k]! - q0[1] * V[k]!) as Vec3;
  const D = v.distance, [px, py] = v.pivot;
  const dir = (w: Vec3) => [w[0] * D - px * w[2], w[1] * D - py * w[2], -w[2]];
  const pos = (w: Vec3) => [px * (D - w[2]) + w[0] * D, py * (D - w[2]) + w[1] * D, D - w[2]];
  const cu = dir(U), cv = dir(V), co = pos(O);
  return invert3([cu[0]!, cv[0]!, co[0]!, cu[1]!, cv[1]!, co[1]!, cu[2]!, cv[2]!, co[2]!]);
}

/** The first corner of a face that is in the same place as the next (−1: none). */
const collapsed = (pts: Vec3[]): number => pts.findIndex((p, i) => { const q = pts[(i + 1) % pts.length]!; return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 1e-6; });

/**
 * How the document's light (its default when off) colours a surface: the colour a normal (facing the viewer) gives
 * `own` (rgba), and that light as a factor and a shine. Shade: how much the light changes it.
 */
export function lighting(light: ResolvedLight | undefined, shade: number, pivot: Vec2 = [0, 0]): (n: Vec3, own: number[], at?: Vec3) => { rgb: number[]; hex: string; shade: number; shine: number } {
  const l = light ?? LIGHT_DEFAULTS;
  const a = deg(l.angle), e = deg(l.elevation);
  const sun: Vec3 = [Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e)];
  const point = l.type === 'bulb';
  // (A bulb: its light as bright as the sun's on a face turned to the viewer when it shines on it from 45° at its Range.)
  const flat = l.ambient + (1 - l.ambient) * (point ? Math.SQRT1_2 : Math.max(0.05, sun[2]));
  const tint = parseColor(l.color) ?? [255, 255, 255, 1];
  return (n, own, at) => {
    // From the point lit (turned about `pivot`, the light's place in the document) to the bulb, and how far it reaches.
    let toLight = sun, reach = 1;
    if (point && at) {
      const d: Vec3 = [l.x - (pivot[0] + at[0]), l.y - (pivot[1] + at[1]), l.height - at[2]];
      const dist = Math.hypot(d[0], d[1], d[2]);
      toLight = unit(d);
      reach = l.range > 0 ? 1 / (1 + (dist / l.range) ** 2) * 2 : 1;
    }
    const half = unit([toLight[0], toLight[1], toLight[2] + 1]);
    const lit = (l.ambient + (1 - l.ambient) * Math.max(0, dot(n, toLight)) * reach) / flat;
    const shine = Math.max(0, Math.pow(Math.max(0, dot(n, half)), 32) - Math.pow(Math.max(0, half[2]), 32)) * l.shine;
    // Less light than a face turned to the viewer darkens the colour; more takes it towards the light's colour (so a
    // black solid shows its lit sides too, where multiplying would leave it black).
    const k = (Math.min(lit, 1.6) - 1) * shade;
    const channel = (c: number, t: number) => Math.round(Math.max(0, Math.min(255, ((k < 0 ? c * (1 + k) : c + (t - c) * k * 0.6) + t * shine * shade) * l.intensity)));
    const rgb = [channel(own[0]!, tint[0]!), channel(own[1]!, tint[1]!), channel(own[2]!, tint[2]!)];
    return { rgb, hex: toHex([rgb[0]!, rgb[1]!, rgb[2]!, own[3]!]), shade: (k < 0 ? 1 + k : 1 + k * 0.6) * l.intensity, shine: shine * shade * l.intensity };
  };
}

/**
 * The light's factor and shine across a face seen at `page` (their values at its corners), fitted along the way the
 * factor changes most: where along it a page point is (0–1) and both values at its two ends. Null when even.
 */
function lightRamp(page: Vec2[], shade: number[], shine: number[]): { axis: [number, number, number]; shade: number; shadeTo: number; shine: number; shineTo: number } | null {
  const m = page.length, cx = page.reduce((s, q) => s + q[0], 0) / m, cy = page.reduce((s, q) => s + q[1], 0) / m, cs = shade.reduce((s, x) => s + x, 0) / m;
  let sxx = 0, sxy = 0, syy = 0, sxs = 0, sys = 0;
  page.forEach((q, i) => { const dx = q[0] - cx, dy = q[1] - cy, ds = shade[i]! - cs; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; sxs += dx * ds; sys += dy * ds; });
  const det = sxx * syy - sxy * sxy;
  if (!(Math.abs(det) > 1e-12)) return null;
  const ga = (sxs * syy - sys * sxy) / det, gb = (sys * sxx - sxs * sxy) / det, len = Math.hypot(ga, gb);
  if (!(len > 1e-9)) return null;
  const d: Vec2 = [ga / len, gb / len];
  const t = page.map((q) => (q[0] - cx) * d[0] + (q[1] - cy) * d[1]);
  const t0 = Math.min(...t), t1 = Math.max(...t), span = t1 - t0;
  if (!(span > 1e-6)) return null;
  const tm = t.reduce((s, x) => s + x, 0) / m, stt = t.reduce((s, x) => s + (x - tm) ** 2, 0) || 1;
  const along = (vals: number[], x: number) => { const mean = vals.reduce((s, y) => s + y, 0) / m; return mean + (vals.reduce((s, y, i) => s + (y - mean) * (t[i]! - tm), 0) / stt) * (x - tm); };
  // t = ((x, y) − centre)·d, then 0 at t0 and 1 at t1.
  const axis: [number, number, number] = [d[0] / span, d[1] / span, -(cx * d[0] + cy * d[1] + t0) / span];
  return { axis, shade: along(shade, t0), shadeTo: along(shade, t1), shine: along(shine, t0), shineTo: along(shine, t1) };
}

/**
 * A linear gradient over a drawing seen at `flatPts` (page points) whose colours there are `corners` (rgb): the way the
 * light changes across it (the plane through their brightness, fitted by least squares) in its box as fractions,
 * each channel fitted along it. Null when it hardly changes.
 */
export function shadeGradient(flatPts: Vec2[], corners: number[][], alpha: number): Gradient | null {
  const luma = corners.map((c) => c[0]! * 0.3 + c[1]! * 0.59 + c[2]! * 0.11);
  if (!(Math.max(...luma) - Math.min(...luma) > 2)) return null;
  const xs = flatPts.map((q) => q[0]), ys = flatPts.map((q) => q[1]);
  const bx = Math.min(...xs) - 0.5, by = Math.min(...ys) - 0.5, bw = Math.max(...xs) + 0.5 - bx || 1, bh = Math.max(...ys) + 0.5 - by || 1;
  const uv = flatPts.map((q) => [(q[0] - bx) / bw, (q[1] - by) / bh] as Vec2);
  const m = uv.length, cu = uv.reduce((s, q) => s + q[0], 0) / m, cv = uv.reduce((s, q) => s + q[1], 0) / m, cl = luma.reduce((s, x) => s + x, 0) / m;
  let suu = 0, suv = 0, svv = 0, sul = 0, svl = 0;
  uv.forEach((q, i) => { const du = q[0] - cu, dv = q[1] - cv, dl = luma[i]! - cl; suu += du * du; suv += du * dv; svv += dv * dv; sul += du * dl; svl += dv * dl; });
  const det = suu * svv - suv * suv;
  const ga = Math.abs(det) > 1e-12 ? (sul * svv - svl * suv) / det : 0, gb = Math.abs(det) > 1e-12 ? (svl * suu - sul * suv) / det : 0;
  const len = Math.hypot(ga, gb);
  if (!(len > 1e-9)) return null;
  const d: Vec2 = [ga / len, gb / len];
  const t = uv.map((q) => (q[0] - cu) * d[0] + (q[1] - cv) * d[1]);
  const t0 = Math.min(...t), t1 = Math.max(...t);
  const tm = t.reduce((s, x) => s + x, 0) / m, stt = t.reduce((s, x) => s + (x - tm) ** 2, 0) || 1;
  const at = (ch: number, x: number) => {
    const mean = corners.reduce((s, c) => s + c[ch]!, 0) / m;
    const slope = corners.reduce((s, c, i) => s + (c[ch]! - mean) * (t[i]! - tm), 0) / stt;
    return Math.round(Math.max(0, Math.min(255, mean + slope * (x - tm))));
  };
  const end = (x: number) => toHex([at(0, x), at(1, x), at(2, x), alpha]);
  const r4 = (x: number) => Math.round(x * 10000) / 10000;
  const [c0, c1] = [end(t0), end(t1)];
  return {
    id: `svk-face-${hashFace(`${c0}|${c1}|${r4(cu)},${r4(cv)}|${r4(d[0])},${r4(d[1])}|${r4(t0)},${r4(t1)}`)}`,
    kind: 'linear',
    x1: r4(cu + d[0] * t0), y1: r4(cv + d[1] * t0), x2: r4(cu + d[0] * t1), y2: r4(cv + d[1] * t1),
    stops: [{ offset: 0, color: c0 }, { offset: 1, color: c1 }],
  };
}

/**
 * The faces of a solid drawn as flat shapes: the ones turned away left out, the rest from the furthest to the nearest,
 * each one lit by `light` (the document's; its default when it has none): as bright as its own colour facing the
 * viewer straight, darker turned away from the light, brighter towards it, with its shine. Each face is an element.
 * `shade` (0–1): how much the light changes them.
 */
export function drawFaces(faces: Face[], v: SolidView, light: ResolvedLight | undefined, shade: number, viewBox: Geometry['viewBox']): Geometry {
  return { viewBox, shapes: faceItems(faces, v, light, shade).map((x) => x.shape) };
}

/**
 * The faces (turned) drawn, each with its depth (nearer: larger), from the furthest to the nearest: to draw them with
 * other things in space (a layer's shared 3D space).
 */
export function faceItems(faces: Face[], v: SolidView, light: ResolvedLight | undefined, shade: number): { depth: number; shape: Shape; face: Face }[] {
  const space = {};
  const lights = new Map<number, ReturnType<typeof lighting>>();
  const lightFor = (s: number) => { let l = lights.get(s); if (!l) lights.set(s, (l = lighting(light, s, v.pivot))); return l; };
  // (A bulb lights a flat face unevenly too: a gradient across it.)
  const bulb = light?.type === 'bulb';
  const seen: { depth: number; shape: Shape; base: Shape; cap: boolean; face: Face }[] = [];
  // Each face's own normal (Newell's method: any polygon, however many corners; out of the solid, as built), and
  // the smooth faces that meet at each corner.
  const newell = (pts: Vec3[]): Vec3 | null => {
    let n: Vec3 = [0, 0, 0];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]!, q = pts[(i + 1) % pts.length]!;
      n = [n[0] + (p[1] - q[1]) * (p[2] + q[2]), n[1] + (p[2] - q[2]) * (p[0] + q[0]), n[2] + (p[0] - q[0]) * (p[1] + q[1])];
    }
    return Math.hypot(n[0], n[1], n[2]) > 1e-9 ? unit(n) : null;
  };
  const normals = faces.map((f) => (f.points.length >= 3 ? newell(f.points) : null));
  const cornerKey = (p: Vec3) => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)},${Math.round(p[2] * 100)}`;
  // A mesh's corners know which they are: what way each one faces, then its light and where it is seen, once for all its faces.
  interface Corner { n: Vec3; light?: ReturnType<ReturnType<typeof lighting>> }
  const mesh = new Map<number, Corner>(), idOf = (f: Face, i: number) => (f.copy ?? 0) * 2 ** 24 + f.corners![i]!;
  faces.forEach((f, i) => {
    const m = f.corners ? normals[i] : null;
    if (m) f.corners!.forEach((_, j) => {
      const id = idOf(f, j), w = f.angles?.[j] ?? 1;
      let c = mesh.get(id);
      if (!c) mesh.set(id, (c = { n: [0, 0, 0] }));
      c.n[0] += m[0] * w; c.n[1] += m[1] * w; c.n[2] += m[2] * w;
    });
  });
  const paints = new Map<string, number[]>();
  const paintOf = (colour: string | undefined): number[] => { const k = colour ?? ''; let c = paints.get(k); if (!c) paints.set(k, (c = parseColor(colour) ?? [128, 128, 128, 1])); return c; };
  const meeting = new Map<string, number[]>();
  faces.forEach((f, i) => { if (f.smooth && !f.corners && normals[i]) for (const p of f.points) { const k = cornerKey(p); const list = meeting.get(k); if (list) list.push(i); else meeting.set(k, [i]); } });
  const CREASE = Math.cos((40 * Math.PI) / 180);

  faces.forEach((face, index) => {
    const pts = face.points;
    const own0 = pts.length >= 3 ? normals[index] : null;
    if (!own0) return;
    // Towards the viewer when it faces them.
    let n: Vec3 = own0;
    const centre: Vec3 = pts.reduce((s, p) => [s[0] + p[0] / pts.length, s[1] + p[1] / pts.length, s[2] + p[2] / pts.length], [0, 0, 0] as Vec3);
    // Seen from the camera (at z = distance): faces whose normal looks away are behind the solid.
    const eye = unit(sub([0, 0, v.distance], centre));
    let side = 1;
    if (dot(n, eye) <= 1e-4) {
      if (!face.twoSided) return;
      n = [-n[0], -n[1], -n[2]];
      side = -1;
    }
    const style = { ...face.base.style };
    const key = face.paint === 'fill' ? 'fill' : 'stroke';
    const own = paintOf(style[key]);
    const lightOf = lightFor(face.shade ?? shade);
    const lit = lightOf(n, own, centre);
    const colour = lit.hex;
    // (For a pattern laid on it: the same light as a factor, and the shine as light added.)
    const lightAs = { shade: lit.shade, shine: lit.shine };
    // (Exactly where its corners are: the faces beside it share them, and the GPU leaves no seam between.)
    const ring = (list: Vec3[]): SubPath => {
      const at = list.map((p) => projected(v, p));
      return { start: at[0]!, closed: true, segs: at.slice(1).concat([at[0]!]).map((p) => ({ c1: p, c2: p, p })) };
    };
    style.fill = colour;
    style.stroke = 'none';
    // Smooth: the light at each corner, and a gradient between the two that differ most (across the face).
    let gradient: Gradient | null = null;
    let ramp: { axis: [number, number, number]; shade: number; shadeTo: number; shine: number; shineTo: number } | null = null;
    let shading: number[] | undefined, cornerLight: number[] | undefined;
    if ((face.smooth || bulb) && !face.holes?.length) {
      const lights = pts.map((p, i) => {
        if (face.corners) { const c = mesh.get(idOf(face, i))!; return (c.light ??= lightOf(unit(c.n), own, p)); }
        if (!face.smooth) return lightOf(n, own, p);
        let sum: Vec3 = [0, 0, 0];
        for (const g of meeting.get(cornerKey(p)) ?? [index]) { const m = normals[g]!; if (dot(m, own0) > CREASE) sum = [sum[0] + m[0], sum[1] + m[1], sum[2] + m[2]]; }
        const m = unit(sum);
        return lightOf([m[0] * side, m[1] * side, m[2] * side], own, p);
      });
      // (A mesh's small triangles are a flat colour each where there is no GPU to blend their corners.)
      const page = face.corners ? null : pts.map((p) => projected(v, p));
      if (page) gradient = shadeGradient(page, lights.map((l) => l.rgb), own[3]!);
      if (gradient) style.fill = `url(#${gradient.id})`;
      // (For a pattern laid on it: the same change of light across it.)
      if (page && face.uv) ramp = lightRamp(page, lights.map((l) => l.shade), lights.map((l) => l.shine));
      shading = lights.flatMap((l) => [l.rgb[0]! / 255, l.rgb[1]! / 255, l.rgb[2]! / 255, own[3]!]);
      cornerLight = lights.flatMap((l) => [l.shade, l.shine]);
    }
    // A flat face: the same colour at every corner (for a renderer that draws the faces together).
    if (!shading && !face.holes?.length) shading = pts.flatMap(() => [lit.rgb[0]! / 255, lit.rgb[1]! / 255, lit.rgb[2]! / 255, own[3]!]);
    style['fill-rule'] = 'evenodd';
    delete style['stroke-dasharray'];
    const subpaths = [ring(pts), ...(face.holes ?? []).map(ring)];
    // Its surface, from the drawing's frame before motion (the pattern's) through the page to the face.
    const toSurface = face.uv && face.uv.length === pts.length ? surfaceMap(v, pts, face.uv) : null;
    const pt = face.base.patternTransform;
    // A picture on it: from its surface to the page, as straight as the face is flat.
    const picture = face.base.imageFill && face.base.imageFill.mapping !== 'world' && toSurface ? pagePlace(v, pts, face.uv!) : null;
    // A liquid on it: each corner's place on the sheet, with its perspective, so it stays as it is moved.
    let at: number[] | undefined;
    if ((face.base.liquid || face.base.texture) && face.uv?.length === pts.length) {
      const page = [pts, ...(face.holes ?? [])].flatMap((r) => r.map((p) => projected(v, p)));
      if (toSurface && !(pts.length === 4 && collapsed(pts) >= 0)) at = page.flatMap(([x, y]) => [0, 1, 2].map((r) => toSurface[r * 3]! * x + toSurface[r * 3 + 1]! * y + toSurface[r * 3 + 2]!));
      else {
        // (Two corners in one, at a ball's pole: halfway between their places, so the faces round it meet.)
        const uv = face.uv.slice(), k = collapsed(pts), l = (k + 1) % pts.length;
        if (k >= 0) uv[k] = uv[l] = [(uv[k]![0] + uv[l]![0]) / 2, (uv[k]![1] + uv[l]![1]) / 2];
        at = pts.flatMap((p, i) => { const w = v.distance / Math.max(v.distance - p[2], v.distance * 0.05); return [uv[i]![0] * w, uv[i]![1] * w, w]; });
      }
    }
    const surface = toSurface ? { map: pt ? mul3(toSurface, [pt[0], pt[2], pt[4], pt[1], pt[3], pt[5], 0, 0, 1]) : toSurface, ...(ramp ? { shade: ramp.shade, shine: ramp.shine, ramp: { axis: ramp.axis, shadeTo: ramp.shadeTo, shineTo: ramp.shineTo } } : lightAs) } : at ? { map: [1, 0, 0, 0, 1, 0, 0, 0, 1], ...lightAs } : undefined;
    seen.push({ depth: centre[2], shape: { ...face.base, ...(picture ? { patternTransform: multiply(picture, pt ?? IDENTITY) } : {}), style, subpaths, ...(surface ? { surface: { ...surface, ...(cornerLight ? { corners: cornerLight } : {}), ...(at ? { at } : {}) } } : {}), ...(shading ? { shading, shadingFill: style.fill, depths: { at: pts.map((q) => 1 / Math.max(v.distance - q[2], v.distance * 0.05)), space } } : {}), gradients: gradient ? [gradient] : undefined }, base: face.base, cap: !!face.cap, face });
  });
  // A cap no nearer than the nearest side of its own drawing (by centres, a near edge's sides could pass it).
  // (By drawing and copy: each copy of Clone 3D is a solid of its own.)
  const ids = new Map<Shape, number>();
  const keyOf = (f: { base: Shape; face: Face }) => { let id = ids.get(f.base); if (id === undefined) ids.set(f.base, (id = ids.size)); return `${id}:${f.face.copy ?? 0}`; };
  const nearest = new Map<string, number>();
  for (const f of seen) if (!f.cap) nearest.set(keyOf(f), Math.max(nearest.get(keyOf(f)) ?? -Infinity, f.depth));
  for (const f of seen) if (f.cap) f.depth = Math.max(f.depth, (nearest.get(keyOf(f)) ?? -Infinity) + 1e-6);
  seen.sort((x, y) => x.depth - y.depth);
  // Each face an element; copies of Clone 3D are the elements instead, their faces theirs.
  return seen.map((s, i) => ({ depth: s.depth, face: s.face, shape: { ...s.shape, clone: s.face.copy ?? i, ...cellTags(s.face) } }));
}

function hashFace(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

/** The view of a solid from Extrude's or Revolve's parameters, about the drawing's box. */
export function solidView(p: { rotateX: number; rotateY: number; rotateZ: number; perspective: number; pivot: [number, number] }, bounds: { x: number; y: number; width: number; height: number }): SolidView {
  return { pivot: fromFraction(bounds, p.pivot), rotateX: p.rotateX, rotateY: p.rotateY, rotateZ: p.rotateZ, distance: Math.max(1, p.perspective * Math.max(bounds.width, bounds.height)) };
}

const VIEW = {
  rotateX: { type: 'angle' as const, default: -25, label: 'Rotate X', group: 'View' },
  rotateY: { type: 'angle' as const, default: -30, label: 'Rotate Y', group: 'View' },
  rotateZ: { type: 'angle' as const, default: 0, label: 'Rotate Z', group: 'View' },
  perspective: { type: 'number' as const, display: 'lens' as const, default: 3, min: 0.3, max: 20, step: 1 / 36, unit: 'fraction', label: 'Focal length', group: 'View', ramp: false },
  pivot: { type: 'point' as const, default: [0.5, 0.5] as [number, number], unit: 'fraction' as const, label: 'Pivot', group: 'View' },
  shade: { type: 'number' as const, display: 'percent' as const, default: 1, min: 0, max: 1, step: 0.01, label: 'Shade', group: 'Light' },
};
export const SOLID_VIEW_PARAMS = VIEW;

/** Points along a subpath, finer the larger the drawing (straight segments stay two points). */
export function outlineOf(sp: SubPath, size: number): Vec2[] {
  const out: Vec2[] = [sp.start];
  let p0 = sp.start;
  for (const s of sp.segs) {
    const straight = s.c1[0] === p0[0] && s.c1[1] === p0[1] && s.c2[0] === s.p[0] && s.c2[1] === s.p[1];
    if (straight) out.push(s.p);
    else {
      // (As many as its own length asks for: a large arc looks round, a letter's small ones stay few.)
      const long = Math.hypot(s.c1[0] - p0[0], s.c1[1] - p0[1]) + Math.hypot(s.c2[0] - s.c1[0], s.c2[1] - s.c1[1]) + Math.hypot(s.p[0] - s.c2[0], s.p[1] - s.c2[1]);
      out.push(...flatten({ start: p0, segs: [s], closed: false }, Math.max(3, Math.min(24, Math.ceil(Math.sqrt(long))))).slice(1));
    }
    p0 = s.p;
  }
  if (sp.closed && out.length > 1) {
    const a = out[0]!, b = out[out.length - 1]!;
    if (Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9) out.pop();
  }
  // (Points in a straight line are one side, not several: no stripes along a flat side.)
  const kept: Vec2[] = [];
  for (let i = 0; i < out.length; i++) {
    const p = out[i]!, a = kept[kept.length - 1], b = out[i + 1] ?? (sp.closed ? kept[0] : undefined);
    if (a && b) {
      const ux = p[0] - a[0], uy = p[1] - a[1], wx = b[0] - p[0], wy = b[1] - p[1];
      const lu = Math.hypot(ux, uy), lw = Math.hypot(wx, wy);
      if (lu < 1e-9 || (lw > 1e-9 && Math.abs(ux * wy - uy * wx) / (lu * lw) < 1e-4 && ux * wx + uy * wy > 0)) continue;
    }
    kept.push(p);
  }
  return kept.length >= 2 ? kept : out;
}

/**
 * Extrude: the drawing pushed back Depth px into a solid and seen turned in 3D. Its fill is the front face (and the
 * back one, seen from behind), each stretch of its outline a side; an open line becomes a wall. Faces turned away
 * are left out and the rest drawn from the furthest to the nearest, each one an element, lit by the document's light
 * (Document › Lighting; its default when off).
 */
export const extrude = defineModifier({
  type: 'extrude',
  label: 'Extrude',
  kind: 'generator',
  params: {
    depth: { type: 'number', default: 60, min: 0, max: 2000, step: 1, unit: 'px', label: 'Depth', sliderCurve: 'quadratic', random: [20, 160] },
    ...VIEW,
  },
  apply(geo, p, ctx): Geometry {
    const v = solidView(p, ctx.bounds);
    const size = Math.max(ctx.bounds.width, ctx.bounds.height);
    const faces = builtFaces('extrude', geo, p, ctx.bounds, () => {
    const faces: Face[] = [];
    // (About the middle of its depth: the solid turns in place.)
    const t = (x: number, y: number, z: number): Vec3 => [x, y, z + p.depth / 2];
    for (const shape of geo.shapes) {
      const filled = (shape.style.fill ?? 'black') !== 'none';
      const stroked = !!shape.style.stroke && shape.style.stroke !== 'none';
      const rings = shape.subpaths.map((sp) => ({ pts: outlineOf(sp, size), closed: sp.closed && filled }));
      const closed = rings.filter((r) => r.closed && r.pts.length > 2);
      const areaOf = (pts: Vec2[]) => { let a = 0; for (let i = 0; i < pts.length; i++) { const u = pts[i]!, w = pts[(i + 1) % pts.length]!; a += u[0] * w[1] - w[0] * u[1]; } return a / 2; };
      if (closed.length) {
        // Front and back: the fill, every ring of it in one face (even-odd: holes stay holes), the first ring turned
        // so the face looks out of the solid.
        const first = areaOf(closed[0]!.pts) >= 0;
        const ring = (pts: Vec2[], z: number, front: boolean) => { const q = pts.map(([x, y]) => t(x, y, z)); return first === front ? q : q.reverse(); };
        // (A cap's surface is the drawing itself.)
        const flatUv = (pts: Vec2[], front: boolean) => (first === front ? [...pts] : [...pts].reverse());
        faces.push({ points: ring(closed[0]!.pts, 0, true), holes: closed.slice(1).map((r) => ring(r.pts, 0, true)), base: shape, paint: 'fill', cap: true, uv: flatUv(closed[0]!.pts, true) });
        faces.push({ points: ring(closed[0]!.pts, -p.depth, false), holes: closed.slice(1).map((r) => ring(r.pts, -p.depth, false)), base: shape, paint: 'fill', cap: true, uv: flatUv(closed[0]!.pts, false) });
      }
      if (!(p.depth > 0)) continue;
      for (const r of rings) {
        if (r.pts.length < 2 || (!r.closed && !stroked && !filled)) continue;
        const n = r.pts.length, edges = r.closed ? n : n - 1;
        // Which way the sides face: out of the fill. A ring inside an odd number of others is a hole, its sides face into it.
        const hole = r.closed && closed.filter((o) => o !== r && insidePolygons([o.pts], r.pts[0]!)).length % 2 === 1;
        const out = (areaOf(r.pts) >= 0) !== hole;
        const paint = r.closed ? 'fill' : 'stroke';
        // A side's surface: the outline unrolled (along it from where the ring starts) by the depth.
        let along = 0;
        for (let i = 0; i < edges; i++) {
          const a = r.pts[i]!, b = r.pts[(i + 1) % n]!;
          const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (length < 1e-6) continue;
          const quad = [t(a[0], a[1], 0), t(b[0], b[1], 0), t(b[0], b[1], -p.depth), t(a[0], a[1], -p.depth)];
          const flat: Vec2[] = [[along, 0], [along + length, 0], [along + length, p.depth], [along, p.depth]];
          along += length;
          const facing = out ? [...quad].reverse() : quad, uv = out ? [...flat].reverse() : flat;
          faces.push({ points: facing, base: shape, paint, uv, smooth: true });
          // An open wall is seen from both sides.
          if (!r.closed) faces.push({ points: [...facing].reverse(), base: shape, paint, uv: [...uv].reverse() });
        }
      }
    }
    return faces;
    });
    if (!faces.length) return geo;
    return solidResult(faces, v, ctx.light, p.shade, geo.viewBox, ctx.solids);
  },
});
