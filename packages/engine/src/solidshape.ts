// A whole solid as one shape: what the renderer needs to turn it, light it and see it through a camera itself (svertikGL),
// instead of a shape per face worked out here every frame.
import { parseColor } from './color';
import { type Geometry, type Shape, type SubPath, type Vec2 } from './geometry';
import type { Mat } from './matrix';
import { drawFaces, turned, type Face, type SolidCopies, type SolidModel, type SolidView, type Vec3 } from './modifiers/extrude';
import type { ResolvedLight } from './scene';
import { SOLID_BENDERS } from './in3d';
import type { SolidBend } from './solidbend';
import { asCards, cardsOf, flatModels, keepsFlat, type Asking } from './solidflat';
import { drawCards } from './modifiers/clone3d';
import { markBaked, modelCorners, settled } from './solidmesh';

/**
 * A Light object as the solids of its layer see it: in the camera's space (`Space`) in a 3D one, on the page otherwise.
 * `color`: 0–1, times its intensity. `range`: how far it reaches (px).
 */
export interface Lamp { x: number; y: number; z: number; range: number; color: [number, number, number] }
/** As many as light a layer. */
export const MOST_LAMPS = 8;

/**
 * `Shape.batch` of a solid left to the renderer. `body`: the same object while its faces' places are the same (whatever
 * paints them), and `uvs` while they lie the same way on their surface: what a mesh made of them is kept by. `view`: the
 * rows of the matrix that takes a point of it to where it is seen from `centre`, `distance` px away. `outline`: its box on
 * the page before its object is placed. `reach`: how near it gets (1 / distance), least and most.
 */
export interface SolidBatch {
  kind: 'solid'; /** Of a flat drawing (solidflat.ts). */ flat?: boolean; faces: Face[]; body: object; uvs: object; /** What the renderer still has to do to its points (absent: nothing). */ bends?: SolidBend[]; /** Copies of those faces (Clone 3D), each where its rows say. */ copies?: SolidCopies; middle?: Vec3; view: number[]; centre: Vec2; distance: number; seen: SolidView;
  light: ResolvedLight | undefined; /** The Light objects of its layer. */ lamps?: readonly Lamp[]; shade: number; /** How opaque its paint is (absent: all of it). */ alpha?: number; outline: SubPath[]; reach: [number, number];
}

export const solidBatchOf = (shape: Shape): SolidBatch | null => { const b = shape.batch as SolidBatch | undefined; return b?.kind === 'solid' ? b : null; };
/** Whether a drawing is one solid left to the renderer: what is done to it next may leave it so. */
export const isOneSolid = (geo: Geometry): boolean => geo.shapes.length === 1 && !!solidBatchOf(geo.shapes[0]!);

/** The rows (3 × 4) of a straight-lined move of space, from what it does to a few points. */
export function rowsOf(move: (q: Vec3) => Vec3): number[] {
  const o = move([0, 0, 0]), x = move([1, 0, 0]), y = move([0, 1, 0]), z = move([0, 0, 1]);
  return [0, 1, 2].flatMap((r) => [x[r]! - o[r]!, y[r]! - o[r]!, z[r]! - o[r]!, o[r]!]);
}

/** The move back of one given by its rows (null: it flattens space). */
export function inverseRows(m: readonly number[]): number[] | null {
  const [a, b, c, x, d, e, f, y, g, h, i, z] = m as [number, number, number, number, number, number, number, number, number, number, number, number];
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
  if (!(Math.abs(det) > 1e-12)) return null;
  const r = [[A, c * h - b * i, b * f - c * e], [B, a * i - c * g, c * d - a * f], [C, b * g - a * h, a * e - b * d]].map((row) => row.map((v) => v / det));
  return r.flatMap(([p, q, s]) => [p!, q!, s!, -(p! * x + q! * y + s! * z)]);
}
export const placedAt = (m: readonly number[], o: number, [x, y, z]: Vec3): Vec3 => [m[o]! * x + m[o + 1]! * y + m[o + 2]! * z + m[o + 3]!, m[o + 4]! * x + m[o + 5]! * y + m[o + 6]! * z + m[o + 7]!, m[o + 8]! * x + m[o + 9]! * y + m[o + 10]! * z + m[o + 11]!];
const copied = new WeakMap<Shape, Map<number, Shape>>();
/** What a face is painted with in copy `copy` of its solid. */
export function inCopy(base: Shape, copy: number): Shape {
  const { perCopy, ...rest } = base, most = perCopy?.fill?.length ?? perCopy?.stroke?.length;
  if (!perCopy || !most) return base;
  const k = copy % most;
  let own = copied.get(base);
  if (!own) copied.set(base, (own = new Map()));
  let made = own.get(k);
  if (!made) own.set(k, (made = { ...rest, style: { ...base.style, ...(perCopy.fill ? { fill: perCopy.fill[k]! } : {}), ...(perCopy.stroke ? { stroke: perCopy.stroke[k]! } : {}) } }));
  return made;
}
/** All the faces of a solid, those of each copy of it one after another. */
export function allFaces(solid: Pick<SolidModel, 'faces' | 'body' | 'bends' | 'copies'>): Face[] {
  const { copies } = solid, { faces } = settled(solid);
  if (!copies) return faces;
  return copies.places.flatMap(({ id, ...place }, copy) => {
    const at = (q: Vec3) => placedAt(copies.at, copy * 12, q);
    return faces.map((f): Face => ({ ...f, points: f.points.map(at), ...(f.holes ? { holes: f.holes.map((h) => h.map(at)) } : {}), base: inCopy(f.base, copy), copy: id ?? copy, ...place }));
  });
}

/** The corners of a solid (with its copies), each place once, and the box around them. */
export interface Corners { at: Float64Array; lo: Vec3; hi: Vec3; size: number }
/** More corners than this, and each copy counts as its box. */
const MOST_CORNERS = 12_000;
const cornersHeld = new WeakMap<object, Corners>();
function boxed(at: Float64Array): Corners {
  const lo: Vec3 = [Infinity, Infinity, Infinity], hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < at.length; i++) { const k = i % 3, v = at[i]!; if (v < lo[k]!) lo[k] = v; if (v > hi[k]!) hi[k] = v; }
  return { at, lo, hi, size: at.length ? Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) : 0 };
}
export function cornersOf(faces: readonly Face[], body: object = faces, copies?: SolidCopies): Corners {
  // (By the copies' places: a fall left to the renderer says when it is on another object every frame, about the same ones.)
  const had = cornersHeld.get(copies?.at ?? body);
  if (had) return had;
  let made: Corners;
  if (copies) {
    const { at: own, lo, hi } = cornersOf(faces, body), n = copies.places.length;
    const from = (own.length / 3) * n <= MOST_CORNERS ? own : Float64Array.from([0, 1, 2, 3, 4, 5, 6, 7].flatMap((k) => [k & 1 ? hi[0] : lo[0], k & 2 ? hi[1] : lo[1], k & 4 ? hi[2] : lo[2]]));
    const at = new Float64Array(from.length * n);
    for (let c = 0, o = 0; c < n; c++) for (let i = 0; i < from.length; i += 3, o += 3) at.set(placedAt(copies.at, c * 12, [from[i]!, from[i + 1]!, from[i + 2]!]), o);
    made = boxed(at);
  } else {
    const seen = new Set<string>(), out: number[] = [];
    for (const f of faces) for (const q of f.points) {
      const key = `${Math.round(q[0] * 100)},${Math.round(q[1] * 100)},${Math.round(q[2] * 100)}`;
      if (!seen.has(key)) { seen.add(key); out.push(q[0], q[1], q[2]); }
    }
    made = boxed(Float64Array.from(out));
  }
  cornersHeld.set(copies?.at ?? body, made);
  return made;
}
/** A solid cut out of another one takes up no more room than it: `body` is measured by the corners of that one, far fewer. */
export function cornersWithin(body: object, corners: Corners): void { if (!cornersHeld.has(body)) cornersHeld.set(body, corners); }

const box = (x0: number, y0: number, x1: number, y1: number): SubPath[] => {
  const to = (x: number, y: number) => ({ c1: [x, y] as Vec2, c2: [x, y] as Vec2, p: [x, y] as Vec2 });
  return [{ start: [x0, y0], closed: true, segs: [to(x1, y0), to(x1, y1), to(x0, y1), to(x0, y0)] }];
};
/** Where a solid's corners are seen: their box on the page and how near they get. */
export function seenBox(corners: Corners, m: readonly number[], centre: Vec2, distance: number): { outline: SubPath[]; reach: [number, number] } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, least = Infinity, most = -Infinity;
  const { at } = corners;
  for (let i = 0; i < at.length; i += 3) {
    const a = at[i]!, b = at[i + 1]!, c = at[i + 2]!;
    const near = 1 / Math.max(distance - (m[8]! * a + m[9]! * b + m[10]! * c + m[11]!), distance * 0.05), by = near * distance;
    const x = centre[0] + (m[0]! * a + m[1]! * b + m[2]! * c + m[3]!) * by, y = centre[1] + (m[4]! * a + m[5]! * b + m[6]! * c + m[7]!) * by;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (near < least) least = near; if (near > most) most = near;
  }
  return { outline: box(x0, y0, x1, y1), reach: [least, most] };
}

/** How opaque a face is by its own paint. */
function alphaOf({ base: { style: s }, paint }: Face): number {
  const one = (v: unknown) => (v === undefined ? 1 : Math.min(1, Math.max(0, Number(v))));
  return one(s.opacity) * one(s[paint === 'stroke' ? 'stroke-opacity' : 'fill-opacity']) * (parseColor(s[paint])?.[3] ?? 1);
}

/** Whether the renderer can draw faces of this paint itself: in plain colour, a liquid or a Texture laid on it. */
export function plainPaint(base: Shape, laid: boolean): boolean {
  if ((base.style['mix-blend-mode'] ?? 'normal') !== 'normal') return false;
  if (base.image || base.imageFill?.mapping === 'world' || base.relief || base.deform?.length || base.batch || base.packed || base.marble || base.sand || base.wrap?.length) return false;
  const t = base.texture;
  if (t && (t.mapping !== 'local' || t.pattern === 'contours' || (t.pattern === 'custom' && t.formula?.includes('pixel.d')))) return false;
  return laid || t?.through !== undefined || (!t && !base.liquid && !base.imageFill);
}
/** How opaque faces the renderer can draw are, all of them alike; null when it can't. */
const fits = new WeakMap<readonly Face[], number | null>();
function drawable(faces: readonly Face[]): number | null {
  let ok = fits.get(faces);
  if (ok === undefined) {
    const known = new Set<string>(), ids = new Map<Shape, number>();
    const alpha = faces.length ? alphaOf(faces[0]!) : 1;
    ok = faces.length > 0 && faces.every((f) => {
      let id = ids.get(f.base);
      if (id === undefined) ids.set(f.base, (id = ids.size));
      const laid = f.uv?.length === f.points.length, key = `${id}${f.paint}${laid}`;
      return known.has(key) || (plainPaint(f.base, laid) && Math.abs(alphaOf(f) - alpha) < 1e-6 && !!known.add(key));
    }) ? alpha : null;
    fits.set(faces, ok);
  }
  return ok;
}

/** A solid seen and lit: one shape for the renderer to draw (`one`, when it can), or a shape per face, from the furthest to the nearest. */
export function showSolid(viewBox: Geometry['viewBox'], model: Omit<SolidModel, 'shapes'>, light: ResolvedLight | undefined, one: boolean): Geometry {
  const v = model.seen ?? model.view, { faces, copies } = model;
  const alpha = one ? drawable(faces) : null;
  if (alpha !== null) {
    const body = model.body ?? faces, view = rowsOf((q) => turned(v, q)), { outline, reach } = seenBox(modelCorners(model), view, v.pivot, v.distance);
    const batch: SolidBatch = { kind: 'solid', ...(model.flat ? { flat: true } : {}), faces, body, uvs: model.uvs ?? body, ...(model.bends?.length ? { bends: model.bends } : {}), ...(copies ? { copies } : {}), ...(model.middle ? { middle: model.middle } : {}), view, centre: v.pivot, distance: v.distance, seen: v, light, shade: model.shade, ...(alpha < 1 ? { alpha } : {}), outline, reach };
    const first = faces[0]!, shapes: Shape[] = [{ subpaths: outline, style: { fill: first.base.style[first.paint] ?? '#808080', stroke: 'none' }, clone: 0, batch }];
    return { viewBox, shapes, solid3d: { ...model, shapes } };
  }
  if (model.flat) {
    const { cards, mid, seen, shade } = cardsOf([{ ...model, shapes: [] }]), shapes = drawCards(cards, mid, seen, light, shade, viewBox);
    return { viewBox, shapes, solid3d: { ...model, shapes } };
  }
  const turn = (q: Vec3[]) => q.map((x) => turned(v, x));
  const out = drawFaces(allFaces(model).map((f) => ({ ...f, points: turn(f.points), ...(f.holes ? { holes: f.holes.map(turn) } : {}) })), v, light, model.shade, viewBox);
  return { ...out, solid3d: { ...model, shapes: out.shapes } };
}

/** How a box drawn as `from` was moved to `to`. */
function movedBox(from: readonly SubPath[], to: readonly SubPath[]): Mat {
  const a = from[0]!, b = to[0]!, [x, y] = a.start, w = a.segs[0]!.p[0] - x, h = a.segs[2]!.p[1] - y;
  const p0 = b.start, p1 = b.segs[0]!.p, p3 = b.segs[2]!.p;
  const ax = w ? (p1[0] - p0[0]) / w : 1, ay = w ? (p1[1] - p0[1]) / w : 0, cx = h ? (p3[0] - p0[0]) / h : 0, cy = h ? (p3[1] - p0[1]) / h : 1;
  return [ax, ay, cx, cy, p0[0] - ax * x - cx * y, p0[1] - ay * x - cy * y];
}

let held = 0;
/** Runs an effect with no way to a solid's faces: one left whole to the renderer stays whole for it, whatever it asks. */
export function keepingWhole<T>(run: () => T): T { held++; try { return run(); } finally { held--; } }
/** The faces of the solids a drawing holds as one shape each, as shapes, where those are now (for what works on outlines). */
export function solidsApart(geo: Geometry, move: (geo: Geometry, m: Mat) => Geometry): Geometry {
  if (held || !geo.shapes.some(solidBatchOf)) return geo;
  const shapes = geo.shapes.flatMap((shape): Shape[] => {
    const b = solidBatchOf(shape);
    if (!b) return [shape];
    const made = showSolid(geo.viewBox, { ...(b.flat ? { flat: true } : {}), faces: b.faces, body: b.body, uvs: b.uvs, bends: b.bends, copies: b.copies, middle: b.middle, view: b.seen, shade: b.shade, size: 0 }, b.light, false);
    const { subpaths: _s, style, batch: _b, local: _l, clone: _c, ...rest } = shape;
    return move(made, movedBox(b.outline, shape.subpaths)).shapes.map((face) => ({ ...face, ...rest, style: { ...face.style, ...(style.opacity !== undefined ? { opacity: style.opacity } : {}), ...(style['mix-blend-mode'] ? { 'mix-blend-mode': style['mix-blend-mode'] } : {}) } }));
  });
  return { viewBox: geo.viewBox, shapes };
}

/** A drawing as its effect takes it: a solid left to the renderer as its faces, where it was made. */
export const asFaces = (geo: Geometry): Geometry => solidsApart(geo, (g) => g);

/** The outline of a solid left to the renderer, as it is seen now: its faces' own, all turned the same way round (filled nonzero, all of it). */
export function solidOutline(shape: Shape): SubPath[] {
  const b = solidBatchOf(shape)!, s = shape.space, m = s?.view ?? b.view, centre = s?.centre ?? b.centre, distance = s?.distance ?? b.distance;
  const [a, e, c, d, x0, y0] = s ? [1, 0, 0, 1, 0, 0] : movedBox(b.outline, shape.subpaths);
  return allFaces(b).map((f): SubPath => {
    const pts = f.points.map(([x, y, z]): Vec2 => {
      const by = distance / Math.max(distance - (m[8]! * x + m[9]! * y + m[10]! * z + m[11]!), distance * 0.05);
      const px = centre[0] + (m[0]! * x + m[1]! * y + m[2]! * z + m[3]!) * by, py = centre[1] + (m[4]! * x + m[5]! * y + m[6]! * z + m[7]!) * by;
      return [a! * px + c! * py + x0!, e! * px + d! * py + y0!];
    });
    let area = 0;
    pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]!; area += p[0] * q[1] - q[0] * p[1]; });
    if (area < 0) pts.reverse();
    return { start: pts[0]!, closed: true, segs: [...pts.slice(1), pts[0]!].map((p) => ({ c1: p, c2: p, p })) };
  });
}

/** Faces made by an effect, kept while it makes them of the same drawing with the same values (it only turns): the last few of each small drawing made again every frame, as a 3D shape's profile is, and those of each drawing that stays. */
const builtOf = new WeakMap<Geometry, { key: string; faces: Face[] }>();
const builtLately = new Map<string, Face[]>();
const VIEWED = new Set(['rotateX', 'rotateY', 'rotateZ', 'perspective', 'pivot', 'shade']);
export function builtFaces(type: string, geo: Geometry, params: object, at: object, make: () => Face[]): Face[] {
  const key = JSON.stringify([type, Object.entries(params).filter(([k]) => !VIEWED.has(k)), at]), had = builtOf.get(geo);
  if (had?.key === key) return had.faces;
  let points = 0;
  for (const s of geo.shapes) for (const sp of s.subpaths) points += sp.segs.length;
  const plainly = points <= 400 && geo.shapes.every((s) => !s.batch && !s.image && !s.liquid && !s.marble && !s.sand && !s.local);
  const whole = plainly ? `${key}${JSON.stringify(geo.shapes)}` : '';
  let faces = whole ? builtLately.get(whole) : undefined;
  if (faces) builtLately.delete(whole); else faces = make();
  if (whole) { builtLately.set(whole, faces); if (builtLately.size > 64) builtLately.delete(builtLately.keys().next().value!); }
  builtOf.set(geo, { key, faces });
  return faces;
}

/** The effects that repaint or finish a solid and leave it one (see `solids3d`): applied to each of several apart. */
const ON_EACH_SOLID = new Set(['texture', 'relief', 'imagefill', 'marble', 'material', 'opacity', 'bevel', ...SOLID_BENDERS]);

/** Several solids in one space as one: what a Clone 3D copies and a Transform 3D turns. */
function joined(geo: Geometry, all: readonly SolidModel[]): Geometry {
  const { copies: _c, bends: _b, shapes: _s, reseed: _r, ...rest } = all[0]!, faces = all.flatMap(allFaces), body = {};
  markBaked(body);
  return { ...geo, solids3d: undefined, ...showSolid(geo.viewBox, { ...rest, faces, body, uvs: body, size: cornersOf(faces).size }, solidBatchOf(geo.shapes[0]!)?.light, true) };
}
const AS_ONE = new Set(['clone3d', 'rotate3d']);

/** After a Random Seed: an effect done to one copy of each of its variants, with that one's seed, and seen in all of them. */
function seededApart(geo: Geometry, type: string, light: ResolvedLight | undefined, apply: (geo: Geometry, reseed?: number) => Geometry): Geometry | null {
  const all = geo.solid3d?.shapes === geo.shapes ? [geo.solid3d] : geo.solids3d;
  if (!all?.length || all.some((one) => one.reseed === undefined || one.copies?.fall)) return null;
  const drawn = all.flatMap((one) => one.shapes);
  if (drawn.length !== geo.shapes.length || drawn.some((shape, i) => shape !== geo.shapes[i])) return null;
  const whole = geo.shapes.every((shape) => !!solidBatchOf(shape)), out: Geometry[] = [];
  let pieces = 0;
  for (const model of all) {
    const { copies } = model;
    // (A piece of a broken solid is bent where it is; it isn't broken again.)
    if (copies?.loose && type === 'crack') return geo;
    const one: SolidModel = copies?.loose ? model : { ...model, copies: undefined };
    const made = apply({ ...geo, shapes: one.shapes, solid3d: one, solids3d: undefined }, model.reseed);
    const parts = made.solid3d?.shapes === made.shapes ? [made.solid3d] : made.solids3d ?? [];
    if (!parts.length) return geo;
    for (const { shapes: _s, ...part } of parts) {
      const own = part.copies, at = !copies || copies.loose ? own?.at : own ? copies.places.flatMap((_, i) => within(copies.at, i * 12, own.at)) : copies.at;
      const places = !own?.loose || copies?.loose ? (copies ?? own)?.places : (copies?.places ?? [{}]).map((place) => ({ ...place, id: pieces++ }));
      out.push(showSolid(geo.viewBox, { ...part, reseed: model.reseed!, copies: at && places ? { ...own, at, places } : undefined }, light, whole));
    }
  }
  if (out.length === 1) return { ...geo, ...out[0]!, solids3d: undefined };
  return { ...geo, shapes: out.flatMap((one) => one.shapes), solid3d: undefined, solids3d: out.map((one) => one.solid3d!) };
}
/** A place (rows, 3 × 4) inside the one at `o` of a list. */
const within = (a: readonly number[], o: number, b: readonly number[]): number[] => [0, 1, 2].flatMap((r) => [0, 1, 2, 3].map((c) => a[o + r * 4]! * b[c]! + a[o + r * 4 + 1]! * b[4 + c]! + a[o + r * 4 + 2]! * b[8 + c]! + (c === 3 ? a[o + r * 4 + 3]! : 0)));

/**
 * `apply` on a drawing, or, when it is several solids in one space (a Random Instance's under a Clone 3D) and the
 * effect works on a solid, on each of them, put back together as several solids. Copies of a flat drawing are cards for
 * what doesn't work on solids.
 */
export function perSolid(given: Geometry, inst: Asking, following: readonly string[], light: ResolvedLight | undefined, apply: (geo: Geometry, reseed?: number) => Geometry): Geometry {
  const { type } = inst, flat = flatModels(given);
  if (type === 'randomseed') return apply(given);
  const geo = flat && !keepsFlat(inst, following, flat.length > 1) ? asCards(given, light) : given;
  const apart = SOLID_BENDERS.has(type) || type === 'crack' ? seededApart(geo, type, light, apply) : null;
  if (apart) return apart;
  const all = geo.solids3d;
  // (Seen by the same camera, each is turned as they all are: still themselves, their copies and what falls included.)
  const together = !!all && type === 'rotate3d' && all.every((one) => JSON.stringify(one.seen ?? one.view) === JSON.stringify(all[0]!.seen ?? all[0]!.view));
  if (all && !together && AS_ONE.has(type) && geo.shapes.length && geo.shapes.every(solidBatchOf) && all.flatMap((one) => one.shapes).every((shape, i) => shape === geo.shapes[i])) return apply(joined(geo, all));
  if (!all || !(together || ON_EACH_SOLID.has(type)) || all.reduce((n, one) => n + one.shapes.length, 0) !== geo.shapes.length || !all.flatMap((one) => one.shapes).every((shape, i) => shape === geo.shapes[i])) return apply(geo);
  const made = all.map((solid) => apply({ ...geo, shapes: solid.shapes, solid3d: solid, solids3d: undefined }));
  if (!made.every((one) => one.solid3d && one.solid3d.shapes === one.shapes)) return apply(geo);
  return { ...geo, shapes: made.flatMap((one) => one.shapes), solid3d: undefined, solids3d: made.map((one) => one.solid3d!) };
}

/**
 * Solids taken apart into their faces for an effect that needs them, by effect type: how many faces, since it was
 * last read. On the GPU a solid is drawn whole; this is what costs (the debug panel shows it).
 */
const facesFor = new Map<string, number>();
export function noteSolidFaces(type: string, faces: number): void { facesFor.set(type, (facesFor.get(type) ?? 0) + faces); }
export function takeSolidFaces(): Map<string, number> { const out = new Map(facesFor); facesFor.clear(); return out; }
