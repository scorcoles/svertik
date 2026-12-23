import { roughSolid } from '../solidmesh';
import * as CANNON from 'cannon-es';
import { apply, invert } from '../matrix';
import { bounds, insidePolygons, type Geometry, type Shape, type Vec2 } from '../geometry';
import type { ModifierContext } from '../modifier';
import { FIELD_CELLS, solidField, type SolidWall } from '../solidfield';
import { fromFraction } from '../modifier';
import { discsOf, type Discs } from '../discs';
import { solidOutlines } from './gravity-collisions';
import { cornersOf, inverseRows, isOneSolid, placedAt, rowsOf, showSolid, solidBatchOf } from '../solidshape';
import { grownBy, projected, turned, type Face, type SolidCopies, type SolidModel, type SolidView } from './extrude';

type Vec3 = [number, number, number];

/** What Gravity asks of a solid's fall: its own parameters, as they are now. */
export interface Fall3D { time: number; gravity: number; floorAt: string; floor: [number, number]; towards?: string; solids?: readonly string[]; collisions: boolean; friction: number; bounce: number; settle: number }

const STEP = 1 / 60;
/** A state kept every this many seconds, to go back to when the scene is sought backwards. */
const KEEP = 0.5;
/** The room's depth, in times its width. */
const DEPTH = 0.5;

/** Where they fall (px, the solids' space): the floor's level and, with walls, half its side about `middle` (absent: their pivot) and its ceiling. */
interface Room { floor: number; ceiling?: number; side?: number; middle?: number }

/** One body's state: place, turn (x, y, z, w), speed and spin. */
type Pose = number[];
interface Run {
  like: string;
  world: CANNON.World;
  bodies: CANNON.Body[];
  /** The scale of the world (px per unit). */
  unit: number;
  time: number;
  /** How long the world has been calm (Rest after), and since when it is slowing to a stop (−1: not yet). */
  calm: number; stopping: number;
  /** The pull of its last step: when it changes, whatever was at rest wakes. */
  pull?: number;
  kept: { time: number; poses: Pose[]; calm: number; stopping: number }[];
}
const runs = new Map<string, Run>();

/** The room each Gravity on solids last fell in, as seen (lines in the drawing's coordinates), by effect id: for the editor. */
const rooms = new Map<string, Vec2[][]>();
/** The floor (and, with Document → Walls, the walls and ceiling) a Gravity on solids last fell in, as seen. */
export function gravityRoom(effect: string): Vec2[][] | undefined { return rooms.get(effect); }
/** The room alone, before anything falls (time 0): for the editor to show where they will land. */
export function noteRoom3d(given: Geometry, asked: SolidModel | readonly SolidModel[], p: Fall3D, ctx: ModifierContext): void {
  if (!ctx.id) return;
  const [geo, models] = standing(given, asked, ctx);
  const first = Array.isArray(models) ? (models as readonly SolidModel[])[0]! : (models as SolidModel), v = first.seen ?? first.view;
  const seenBox = bounds(geo), size = Math.max(seenBox.width, seenBox.height) || 1;
  noteRoom(v, roomOf(v, p, ctx, first.held ? 0 : DEPTH), size, first.held, ctx);
}
/** …and, in a layer with a 3D camera, where that room is: its lines in the layer's space and the height of its floor. */
const placedRooms = new Map<string, { floor: number; lines: Vec3[][] }>();
export function gravityRoomInSpace(effect: string): { floor: number; lines: Vec3[][] } | undefined { return placedRooms.get(effect); }
function noteRoom(v: SolidView, room: Room | null, size: number, held: boolean | undefined, ctx: ModifierContext): void {
  if (!ctx.id) return;
  rooms.set(ctx.id, roomLines(v, room, size, held));
  const back = ctx.upright && !held && room && ctx.scene?.document ? invert(ctx.scene.document) : null;
  if (!back || !room) { placedRooms.delete(ctx.id); return; }
  const deep = Math.sqrt(Math.abs(back[0] * back[3] - back[1] * back[2])), at = ([x, y, z]: Vec3): Vec3 => [...(apply(back, [x, y]) as Vec2), z * deep];
  const lines = roomLines(v, room, size, held, (q) => q as unknown as Vec2) as unknown as Vec3[][];
  placedRooms.set(ctx.id, { floor: at([room.middle ?? v.pivot[0], room.floor, 0])[1], lines: lines.map((line) => line.map(at)) });
}

/** Solids turned by their own view, as copies turned so in a view that looks straight on: the same picture, with up and down its space's. */
const stood = new WeakMap<Geometry, { light: unknown; geo: Geometry }>();
export function standing(geo: Geometry, models: SolidModel | readonly SolidModel[], ctx: ModifierContext): [Geometry, SolidModel | readonly SolidModel[]] {
  const all = Array.isArray(models) ? (models as readonly SolidModel[]) : [models as SolidModel], of = (g: Geometry) => (g.solid3d ?? g.solids3d)!;
  if (!ctx.upright || all.some((one) => one.held || one.copies?.fall)) return [geo, models];
  const had = stood.get(geo);
  if (had && had.light === ctx.light) return [had.geo, of(had.geo)];
  const whole = geo.shapes.every((shape) => !!solidBatchOf(shape));
  const made = all.map((model) => {
    const { shapes: _s, ...rest } = model, v = model.seen ?? model.view, [px, py] = v.pivot;
    const m = rowsOf((q) => { const [x, y, z] = turned(v, q); return [x + px, y + py, z]; });
    const straight = (one: SolidView): SolidView => ({ pivot: one.pivot, rotateX: 0, rotateY: 0, rotateZ: 0, distance: one.distance });
    const copies = model.copies ?? { at: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], places: [{}] }, at: number[] = [];
    for (let o = 0; o < copies.at.length; o += 12) for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) at.push(m[r * 4]! * copies.at[o + c]! + m[r * 4 + 1]! * copies.at[o + 4 + c]! + m[r * 4 + 2]! * copies.at[o + 8 + c]! + (c === 3 ? m[r * 4 + 3]! : 0));
    return showSolid(geo.viewBox, { ...rest, view: straight(model.view), ...(model.seen ? { seen: straight(model.seen) } : {}), copies: { ...copies, at } }, ctx.light, whole);
  });
  const out: Geometry = made.length === 1 ? { ...geo, ...made[0]!, solids3d: undefined } : { ...geo, shapes: made.flatMap((one) => one.shapes), solid3d: undefined, solids3d: made.map((one) => one.solid3d!) };
  stood.set(geo, { light: ctx.light, geo: out });
  return [out, of(out)];
}

/** Where a solid lies on its corners: the box of one copy, and the corners themselves (each place once). */
function cornersOfCopy(faces: readonly Face[]): Vec3[] {
  const seen = new Map<string, Vec3>();
  for (const f of faces) for (const q of f.points) seen.set(q.map((v) => v.toFixed(3)).join(','), q as Vec3);
  return [...seen.values()];
}

/** Whether a solid is a ball: every corner as far from the centre, and as wide each way (a prism's or a cylinder's corners are that far too). */
const isBall = (corners: number, far: readonly number[], r: number, half: Vec3) => corners > 12 && Math.min(...far) > r * 0.97 && Math.min(...half) > r * 0.9;

/** The collider of one copy, in units of the world (`unit` px), about its centre: a box, a ball, or its own hull when it is convex. */
function shapeOf(faces: readonly Face[], centre: Vec3, unit: number, half: Vec3): CANNON.Shape {
  const corners = cornersOfCopy(faces).map((q): Vec3 => [(q[0] - centre[0]) / unit, (q[1] - centre[1]) / unit, (q[2] - centre[2]) / unit]);
  const h: Vec3 = [half[0] / unit, half[1] / unit, half[2] / unit];
  // A ball: every corner as far from the centre.
  const far = corners.map((q) => Math.hypot(q[0], q[1], q[2])), r = Math.max(...far);
  if (isBall(corners.length, far, r, h)) return new CANNON.Sphere(r);
  // A box: every corner on a corner of its box.
  const onBox = corners.every((q) => q.every((v, k) => Math.abs(Math.abs(v) - h[k]!) < h[k]! * 0.02 + 1e-6));
  if (onBox) return new CANNON.Box(new CANNON.Vec3(...h));
  // Its own faces, when every corner lies behind each of them (convex) and there are not too many.
  if (corners.length <= 64 && faces.length <= 64) {
    const key = (q: Vec3) => q.map((v) => v.toFixed(3)).join(',');
    const index = new Map(cornersOfCopy(faces).map((q, i) => [key(q), i]));
    const polys: number[][] = [];
    let convex = true;
    for (const f of faces) {
      if (f.holes?.length || f.points.length < 3) { convex = false; break; }
      let ids = f.points.map((q) => index.get(key(q as Vec3))!);
      ids = ids.filter((id, i) => id !== ids[(i + 1) % ids.length]);
      if (ids.length < 3) continue;
      const [a, b, c] = [corners[ids[0]!]!, corners[ids[1]!]!, corners[ids[2]!]!];
      const n = cross(sub(b, a), sub(c, a));
      // Outward: away from the centre (0, 0, 0).
      if (dot(n, a) < 0) ids.reverse();
      const out = dot(n, a) < 0 ? [-n[0], -n[1], -n[2]] as Vec3 : n;
      if (corners.some((q) => dot(out, sub(q, a)) > 1e-3 * Math.hypot(...out))) { convex = false; break; }
      polys.push(ids);
    }
    if (convex && polys.length >= 4) return new CANNON.ConvexPolyhedron({ vertices: corners.map((q) => new CANNON.Vec3(...q)), faces: polys });
  }
  return new CANNON.Box(new CANNON.Vec3(...h));
}

/** Balls the GPU's fall gives a solid: most this many. */
export const MOST_SPHERES = 32;
/**
 * A solid as balls (x, y, z about its centre and radius, in units): one for a ball, otherwise those of a grid of
 * about three across its largest side whose middle lies inside it, each as large as its cell (a box: its exact faces).
 */
function spheresOf(faces: readonly Face[], centre: Vec3, half: Vec3, unit: number): Float32Array {
  const corners = cornersOfCopy(faces).map((q) => sub(q as Vec3, centre)), far = corners.map((q) => Math.hypot(...q)), r = Math.max(...far);
  if (isBall(corners.length, far, r, half)) return new Float32Array([0, 0, 0, r / unit]);
  // (A stick: one after another along it, up to eight, with no gaps for others to go through.)
  const most = Math.max(...half) * 2, across = [...half].sort((a, b) => b - a)[1]! * 2, stick = across < most / 4.5, cell = (stick ? Math.max(across, most / 8) : most / 3) || 1;
  const n = half.map((h) => Math.max(1, Math.min(stick ? 8 : 4, Math.round((h * 2) / cell)))) as Vec3;
  while (n[0] * n[1] * n[2] > MOST_SPHERES) { const k = n.indexOf(Math.max(...n)); n[k] = n[k]! - 1; }
  const size = half.map((h, k) => (h * 2) / n[k]!) as Vec3, radius = Math.max(Math.min(...size), most * 0.02) / 2;
  const all: number[] = [], kept: number[] = [];
  for (let i = 0; i < n[0]; i++) for (let j = 0; j < n[1]; j++) for (let k = 0; k < n[2]; k++) {
    const q: Vec3 = [-half[0] + size[0] * (i + 0.5), -half[1] + size[1] * (j + 0.5), -half[2] + size[2] * (k + 0.5)];
    const ball = [q[0] / unit, q[1] / unit, q[2] / unit, radius / unit];
    all.push(...ball);
    if (inside(faces, [q[0] + centre[0], q[1] + centre[1], q[2] + centre[2]])) kept.push(...ball);
  }
  return new Float32Array(kept.length ? kept : all);
}
const discsHeld = new WeakMap<readonly Face[], Discs | null>();
/** A flat drawing as the discs it falls as in its plane; null when it encloses nothing (lines). */
function discsOfFaces(faces: readonly Face[]): Discs | null {
  let made = discsHeld.get(faces);
  if (made !== undefined) return made;
  const drawing: Geometry = { viewBox: [0, 0, 0, 0], shapes: [...new Set(faces.map((f) => f.base))] }, b = bounds(drawing);
  const rings = solidOutlines(drawing, (Math.max(b.width, b.height) || 1) * 2e-3).flat().filter((ring) => ring.length > 2);
  made = discsOf(rings.map((ring) => { const at = ring.map(([x, y]): Vec2 => [x, y]); return { start: at[0]!, closed: true, segs: [...at.slice(1), at[0]!].map((q) => ({ c1: q, c2: q, p: q })) }; }));
  discsHeld.set(faces, made);
  return made;
}
/**
 * A flat drawing as balls: those of the finest grid that puts no more than MOST_SPHERES inside it, near enough one
 * another for none to go between them.
 */
function flatSpheres(faces: readonly Face[], centre: Vec3, half: Vec3, unit: number): Float32Array {
  const most = Math.max(half[0], half[1]) * 2 || 1, polygons = faces.map((f) => [f.points, ...(f.holes ?? [])].map((ring) => ring.map(([x, y]): Vec2 => [x, y])));
  let best: number[] = [];
  for (let cell = most; cell > most / 24; cell *= 0.93) {
    const n = [0, 1].map((k) => Math.max(1, Math.round((half[k]! * 2) / cell))) as [number, number], size = [0, 1].map((k) => (half[k]! * 2) / n[k]!) as [number, number], balls: number[] = [];
    for (let i = 0; i < n[0]; i++) for (let j = 0; j < n[1]; j++) {
      const x = size[0] * (i + 0.5) - half[0], y = size[1] * (j + 0.5) - half[1];
      if (polygons.some((rings) => insidePolygons(rings, [x + centre[0], y + centre[1]]))) balls.push(x / unit, y / unit, 0, Math.max(Math.min(cell, Math.max(...size)) * 0.4, most * 0.02) / unit);
    }
    if (balls.length / 4 > MOST_SPHERES) break;
    if (balls.length >= best.length) best = balls;
  }
  if (best.length) return new Float32Array(best);
  // (Lines too thin for any grid: along them.)
  const by = Math.max(1, Math.ceil(faces.length / MOST_SPHERES));
  return new Float32Array(faces.filter((_, i) => i % by === 0).flatMap(({ points }) => { const mid = [0, 1].map((k) => points.reduce((sum, q) => sum + q[k]!, 0) / points.length - centre[k]!); return [mid[0]! / unit, mid[1]! / unit, 0, (most * 0.03) / unit]; }));
}
/** Whether a point is inside a closed solid: how many of its faces a ray along +x crosses. */
function inside(faces: readonly Face[], p: Vec3): boolean {
  let crossings = 0;
  for (const f of faces) {
    const rings = [f.points, ...(f.holes ?? [])] as Vec3[][], ring = rings[0]!;
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < ring.length; i++) { const a = ring[i]!, b = ring[(i + 1) % ring.length]!; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); }
    if (Math.abs(nx) < 1e-9) continue;
    const t = (nx * (ring[0]![0] - p[0]) + ny * (ring[0]![1] - p[1]) + nz * (ring[0]![2] - p[2])) / nx;
    if (t <= 0) continue;
    // (On the face's plane, seen along x: the point within its outline and outside its holes.)
    let within = false;
    for (const ring2 of rings) for (let i = 0, j = ring2.length - 1; i < ring2.length; j = i++) {
      const a = ring2[i]!, b = ring2[j]!;
      if (a[1] > p[1] !== b[1] > p[1] && p[2] < ((b[2] - a[2]) * (p[1] - a[1])) / (b[1] - a[1]) + a[2]) within = !within;
    }
    if (within) crossings++;
  }
  return crossings % 2 === 1;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * Where the room is, in the solid's own space: the floor (a level at which y), and with Document → Walls the
 * walls, a room about the middle, half as deep as it is wide, whose floor, seen by the solid's camera, stays within the document's
 * sides, its front edge on the document's bottom (or Floor position), and a ceiling at its top.
 */
function roomOf(v: SolidView, p: Fall3D, ctx: ModifierContext, deep = DEPTH): Room | null {
  const scene = ctx.scene, frame = scene?.documentFrame ?? scene?.frame;
  const doc = (q: Vec2): Vec2 => (scene?.document ? apply(scene.document, q) as Vec2 : q);
  const bottom: Vec2 | null = p.floorAt === 'document' && scene?.document && frame ? doc([frame.x + frame.width / 2, frame.y + frame.height]) : null;
  const floorY = (bottom ?? fromFraction(ctx.bounds, p.floor))[1];
  const seen = (q: Vec3) => projected(v, turned(v, q));
  const [cx, cy] = v.pivot;
  // The level whose point at depth z is seen at height `y` on the page (lower on the page: lower in space).
  const levelAt = (y: number, z: number, x = 0) => solve((Y) => seen([cx + x, Y, z])[1] - y, cy, Math.max(ctx.bounds.width, ctx.bounds.height, 1));
  const walls = !!scene?.edges && !!frame;
  // (In a layer's 3D space: where the document's edges are in it, not where this solid's own camera would see them.)
  if (ctx.upright && deep) {
    if (!walls) return { floor: floorY };
    const [l, t] = doc([frame!.x, frame!.y]), [r] = doc([frame!.x + frame!.width, frame!.y + frame!.height]);
    return { floor: floorY, side: Math.abs(r - l) / 2, middle: (l + r) / 2, ...(t < floorY ? { ceiling: t } : {}) };
  }
  if (!walls) { const floor = levelAt(floorY, 0); return floor === null ? null : { floor }; }
  const left = doc([frame!.x, frame!.y + frame!.height / 2])[0], right = doc([frame!.x + frame!.width, frame!.y + frame!.height / 2])[0];
  const top = doc([frame!.x + frame!.width / 2, frame!.y])[1];
  // Its front is the side that looks at the viewer most, however far round the view has turned.
  const o = turned(v, [cx, cy, 0])[2], [fx, fz] = !deep ? [0, 0] : ([[0, 1], [1, 0], [-1, 0], [0, -1]] as const).reduce((best, side) => { const nearness = ([x, z]: readonly [number, number]) => turned(v, [cx + x, cy, z])[2] - o; return nearness(side) > nearness(best) + 1e-9 ? side : best; });
  // The room's half side and floor depend on each other: a few rounds settle them.
  let side = (right - left) / 2, floor = levelAt(floorY, 0) ?? cy;
  for (let round = 0; round < 6; round++) {
    const inside = (s: number) => [-1, 1].every((a) => [-1, 1].every((b) => { const x = seen([cx + a * s, floor, b * s * deep])[0]; return x >= left && x <= right; }));
    let lo = 0, hi = (right - left) * 4;
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (inside(mid)) lo = mid; else hi = mid; }
    side = lo;
    floor = levelAt(floorY, fz * side * deep, fx * side) ?? floor;
  }
  const ceiling = levelAt(top, -fz * side * deep, -fx * side) ?? undefined;
  return { floor, side, ...(ceiling !== undefined ? { ceiling } : {}) };
}

/** The room as seen: the floor's outline and across it, and with walls their upright edges up to the ceiling. */
function roomLines(v: SolidView, room: Room | null, size: number, held = false, seen = (q: Vec3): Vec2 => projected(v, turned(v, q)) as Vec2): Vec2[][] {
  if (!room) return [];
  const cx = room.middle ?? v.pivot[0], s = room.side ?? size, d = held ? 0 : s * DEPTH;
  const at = (x: number, y: number, z: number) => seen([cx + x, y, z]);
  const corners = [[-s, -d], [s, -d], [s, d], [-s, d]] as const;
  const floor = corners.map(([x, z]) => at(x, room.floor, z));
  const lines: Vec2[][] = [[...floor, floor[0]!], [at(-s, room.floor, 0), at(s, room.floor, 0)], [at(0, room.floor, -d), at(0, room.floor, d)]];
  if (room.side !== undefined && room.ceiling !== undefined) {
    const top = corners.map(([x, z]) => at(x, room.ceiling!, z));
    lines.push([...top, top[0]!], ...corners.map((_, i) => [floor[i]!, top[i]!]));
  }
  return lines;
}

/** Where f crosses 0, searched outwards from `from` in steps of `reach` (f growing with its argument). */
function solve(f: (x: number) => number, from: number, reach: number): number | null {
  let lo = from, hi = from;
  const at = f(from);
  if (at === 0) return from;
  for (let k = 0; k < 40; k++) { if (at < 0) hi += reach * 2 ** k; else lo -= reach * 2 ** k; if (Math.sign(f(at < 0 ? hi : lo)) !== Math.sign(at)) break; }
  if (Math.sign(f(lo)) === Math.sign(f(hi))) return null;
  for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (f(mid) < 0) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

/**
 * Gravity on a solid or a Clone 3D's copies: each copy a rigid body in the solid's own space, falling along its
 * down (+y) onto a floor and, with Document → Walls, held in a room whose floor stays inside the document; they
 * tumble in depth and hit one another (Body collisions). It steps on from the frame before, as Physics' live world.
 */
/** What a fall starts from: its solids (`kinds`), its bodies, the world's unit and size, the room, and a key of all that. */
function setupOf(geo: Geometry, models: SolidModel | readonly SolidModel[], p: Fall3D, ctx: ModifierContext, afloat = false) {
  // Several solids (a Random Instance's under a Clone 3D) fall in one world, each copy a body of its own solid.
  const all = Array.isArray(models) ? (models as readonly SolidModel[]) : [models as SolidModel];
  const v = all[0]!.seen ?? all[0]!.view;
  const kinds = all.map((model) => {
    const body = roughSolid(model), { lo, hi } = cornersOf(body.faces, body.body ?? body.faces);
    // (Held in the plane: discs along its outline, about the middle of what it covers.)
    const discs = model.held ? discsOfFaces(body.faces) : null;
    const centre: Vec3 = discs ? [...discs.centre, 0] : [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
    const half: Vec3 = [(hi[0] - lo[0]) / 2, (hi[1] - lo[1]) / 2, (hi[2] - lo[2]) / 2];
    // (A flat drawing lies on others as a sheet of card, not through them.)
    if (model.flat) half[2] = Math.max(half[0], half[1]) * 0.05;
    const copies = model.copies ?? { at: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], places: [{}] };
    return { model, body, centre, half, copies, discs };
  });
  // The world's unit: the largest of them.
  const unit = Math.max(...kinds.map(({ half }) => Math.max(half[0], half[1], half[2]) * 2)) || 1;
  // Each body: which solid, which of its copies, and where it starts (its turn, and its centre placed).
  const starts = kinds.flatMap(({ centre, copies }, kind) => copies.places.map((_, k) => {
    const o = k * 12, m = copies.at;
    // (How large this copy is, and its turn without that.)
    const by = Math.hypot(m[o]!, m[o + 1]!, m[o + 2]!) || 1;
    const R = [m[o]!, m[o + 1]!, m[o + 2]!, m[o + 4]!, m[o + 5]!, m[o + 6]!, m[o + 8]!, m[o + 9]!, m[o + 10]!].map((v) => v / by);
    const at: Vec3 = [m[o]! * centre[0] + m[o + 1]! * centre[1] + m[o + 2]! * centre[2] + m[o + 3]!, m[o + 4]! * centre[0] + m[o + 5]! * centre[1] + m[o + 6]! * centre[2] + m[o + 7]!, m[o + 8]! * centre[0] + m[o + 9]! * centre[1] + m[o + 10]! * centre[2] + m[o + 11]!];
    return { kind, R, at, by: Math.abs(by - 1) < 1e-6 ? 1 : by };
  }));
  // Each one's weight, next to the first solid as drawn: what its box holds, or a flat one's area (its own, held in the plane).
  const sheets = all.every((model) => model.flat), drawn = kinds.every(({ discs }) => discs), holds = kinds.map(({ half, discs }) => (drawn ? discs!.area : half[0] * half[1] * (sheets ? 1 : half[2])) || 1);
  const masses = starts.map(({ kind, by }) => Math.min(1e3, Math.max(1e-3, (holds[kind]! / holds[0]!) * by ** (sheets ? 2 : 3))));
  // Gravity × the drawing's larger side per s², as on a flat drawing: the whole arrangement as seen.
  const seenBox = bounds(geo), size = Math.max(seenBox.width, seenBox.height) || 1;
  const held = all.every((model) => model.held), drawnRoom = afloat ? null : roomOf(v, p, ctx, held ? 0 : DEPTH);
  noteRoom(v, drawnRoom, size, held, ctx);
  // (What starts above the ceiling, or in it, falls as the rest: the ceiling is over them all, or it would throw those down.)
  const room = drawnRoom && drawnRoom.ceiling !== undefined ? { ...drawnRoom, ceiling: starts.reduce((top, { kind, at, by }) => Math.min(top, at[1] - Math.hypot(...kinds[kind]!.half) * by), drawnRoom.ceiling) } : drawnRoom;
  // (The room to a hundredth of a px: it is searched for from the drawing's size, which a moving Noise changes.)
  const like = JSON.stringify([kinds.map(({ copies, centre, half }) => [copies.at, centre, half]), room && Object.values(room).map((n) => Math.round(Number(n) * 100)), p.collisions, p.friction, p.bounce, p.settle, v, held]);
  return { all, v, held, kinds, unit, starts, masses, size, room, like };
}

/**
 * The same fall left to the GPU (svertikGL): nothing is simulated here; each solid carries the world it falls in
 * (`SolidBatch.fall`), built once, and the renderer steps it and places the copies where their bodies are.
 */
export interface FallWorld {
  like: string;
  /** px per unit of the world; the drawing's larger side (px). */
  unit: number; size: number;
  /** Each solid: its centre and half its box (px, its own space), how many copies and the first of its bodies. */
  kinds: { centre: Vec3; half: Vec3; count: number; offset: number; /** Its collider: balls (x, y, z about its centre and radius, in units). */ spheres: Float32Array; /** A flat drawing's inertia about its centre, for a mass of 1. */ turning?: number }[];
  /** Per body: its solid, then its turn (9 numbers, rows) and its centre placed (3, in units). */
  kindOf: Uint32Array; starts: Float32Array;
  /** In units: the floor's level and, with walls, the room's half side about `middle`, its half depth and its ceiling. */
  room: { floor: number; side?: number; depth?: number; ceiling?: number; middle: number } | null;
  collisions: boolean; friction: number; bounce: number; settle: number;
  /** They all stay in one plane (a flat Clone 3D). */
  held?: boolean;
  /** Flat drawings, held in the plane: each copy's own size and turn (a, b, c, d of its matrix, on its discs), and what they fall onto and between (facing in, then how far along that), instead of `room`. */
  linear?: Float32Array; /** Solids: how large each copy is (absent: all as drawn). */ scales?: Float32Array; /** Per body: how heavy (absent: all alike, 1). */ masses?: Float32Array; planes?: [number, number, number, number][];
}
export interface FallSpec { key: string; kind: number; world: FallWorld; time: number; /** Units per s², downwards (+y). */ gravity: number; /** Flat drawings: the pull itself (units per s²). */ pull?: [number, number]; /** Flat drawings: the outlines of the Solids now, four numbers a stretch (from, to; units), solid on the same side all along. */ walls?: Float32Array; /** What pulls them from every side instead (units): its centre, and how wide a ball it is to them (0: only its pull). */ core?: { at: Vec3; radius: number }; /** Solids in the way of solids, by their real surface (places in units); the first `pull` of them pull in place of `core`, each body to the nearest place of their surface. */ solids?: { walls: SolidWall[]; pull: number }; /** Flat drawings, several in one world: this one's copies are its bodies from this one on. */ from?: number }
const worlds = new Map<string, FallWorld>();

/** The object they are pulled towards: its centre (`z` px towards the viewer) and half its shorter side, in px; null without one. */
export function coreOf(id: string | undefined, ctx: ModifierContext): { at: Vec3; radius: number } | null {
  const target = id ? ctx.target?.(id) : null;
  if (!target?.shapes.length) return null;
  const b = bounds(target);
  return { at: [b.x + b.width / 2, b.y + b.height / 2, ctx.target?.space?.(id!)?.z ?? 0], radius: Math.min(b.width, b.height) / 2 };
}
/** A point of the page (and how near it is) in the solid's own space, before its view turns it. */
function unturned(v: SolidView, [x, y, z]: Vec3): Vec3 {
  const [px, py] = v.pivot, o = turned(v, [px, py, 0]), grown = grownBy(v) ** 2 || 1;
  const axes = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec3[]).map((a) => sub(turned(v, [px + a[0], py + a[1], a[2]]), o));
  const d = sub([x, y, z], o).map((n) => n / grown) as Vec3;
  return [px + dot(axes[0]!, d), py + dot(axes[1]!, d), dot(axes[2]!, d)];
}

/** Solids (and copies of them) in the way of a fall, at most. */
export const FALL_SOLIDS = 64;
/** The solids what falls comes to rest on, where they are now in its own space: what pulls it first, then its Solids (flat drawings aren't: they have no inside to keep out of). */
function solidsOf(p: Fall3D, v: SolidView, unit: number, ctx: ModifierContext): FallSpec['solids'] {
  const seen = [...new Set([p.towards ?? '', ...(p.solids ?? [])])].flatMap((id) => { const solid = id ? ctx.target?.space?.(id)?.solid : undefined; return solid ? [{ id, solid }] : []; });
  if (!seen.length) return undefined;
  // (The room there is, shared out among the different ones.)
  const cells = Math.floor(FIELD_CELLS / new Set(seen.map(({ solid }) => solid.body)).size);
  let pull = 0;
  const walls = seen.flatMap(({ id, solid: { faces, body, places, scale } }) => {
    const field = solidField(faces, body, cells);
    const stand = places.flatMap((m): SolidWall[] => {
      const into = inverseRows(rowsOf((q) => { const [x, y, z] = unturned(v, placedAt(m, 0, q)); return [x / unit, y / unit, z / unit]; }));
      return into ? [{ field, into, scale: scale / unit }] : [];
    });
    if (id === p.towards) pull = Math.min(FALL_SOLIDS, stand.length);
    return stand;
  }).slice(0, FALL_SOLIDS);
  return walls.length ? { walls, pull } : undefined;
}

export function fallOnGPU(geo: Geometry, models: SolidModel | readonly SolidModel[], p: Fall3D, ctx: ModifierContext): Geometry {
  const { all, v, held, kinds, unit, starts, masses, size, room, like } = setupOf(geo, models, p, ctx, !!p.towards), pulling = coreOf(p.towards, ctx);
  const inUnits = (q: Vec3): Vec3 => [q[0] / unit, q[1] / unit, q[2] / unit];
  if (held && pulling) pulling.at[2] = 0;
  const core = pulling ? { at: inUnits(unturned(v, pulling.at)), radius: pulling.radius / unit / (grownBy(v) || 1) } : undefined;
  // (Held in the plane there is no going round a solid: a ball as wide as it, as ever.)
  const solids = held ? undefined : solidsOf(p, v, unit, ctx);
  const key = ctx.history?.scope ?? `gravity3d|${ctx.id ?? ''}`;
  let world = worlds.get(key);
  if (!world || world.like !== like) {
    const kindOf = new Uint32Array(starts.length), at = new Float32Array(starts.length * 12);
    starts.forEach(({ kind, R, at: c }, i) => { kindOf[i] = kind; at.set(R, i * 12); at.set([c[0] / unit, c[1] / unit, c[2] / unit], i * 12 + 9); });
    let offset = 0;
    world = {
      like, unit, size, kindOf, starts: at,
      kinds: kinds.map(({ model, body, centre, half, copies, discs }) => { const one = { centre, half, count: copies.places.length, offset, spheres: discs ? discs.discs.map((n) => n / unit) : (model.flat ? flatSpheres : spheresOf)(body.faces, centre, half, unit), ...(discs ? { turning: discs.turning / (unit * unit) } : {}) }; offset += one.count; return one; }),
      room: room ? { floor: room.floor / unit, middle: (room.middle ?? v.pivot[0]) / unit, ...(room.side !== undefined ? { side: room.side / unit, depth: (room.side * (held ? 1 : DEPTH)) / unit } : {}), ...(room.ceiling !== undefined ? { ceiling: room.ceiling / unit } : {}) } : null,
      collisions: p.collisions, friction: p.friction, bounce: p.bounce, settle: p.settle, ...(held ? { held } : {}),
      ...(starts.some(({ by }) => by !== 1) ? { scales: Float32Array.from(starts, ({ by }) => by) } : {}),
      ...(masses.some((m) => Math.abs(m - 1) > 1e-6) ? { masses: Float32Array.from(masses) } : {}),
    };
    worlds.set(key, world);
    if (worlds.size > 32) worlds.delete(worlds.keys().next().value!);
  }
  const gravity = (Math.max(0, p.gravity) * size) / unit, time = Math.max(0, p.time);
  // (On its copies, which whatever rebuilds the solid after it keeps.)
  const one = { at: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], places: [{}] };
  const carried = all.map((model, kind) => { const copies = { ...(model.copies ?? one), fall: { key, kind, world: world!, time, gravity: p.towards && !core ? 0 : gravity, ...(core ? { core } : {}), ...(solids ? { solids } : {}) } }; return { model: { ...model, copies }, copies }; });
  const shapesOf = (shapes: readonly Shape[], copies: SolidCopies) => shapes.map((shape) => { const b = solidBatchOf(shape); return b ? { ...shape, batch: { ...b, copies } } : shape; });
  if (all.length === 1) { const shapes = shapesOf(geo.shapes, carried[0]!.copies); return { ...geo, shapes, solid3d: { ...carried[0]!.model, shapes } }; }
  const each = carried.map(({ model, copies }) => shapesOf(model.shapes, copies));
  return { ...geo, shapes: each.flat(), solid3d: undefined, solids3d: carried.map(({ model }, kind) => ({ ...model, shapes: each[kind]! })) };
}

export function fall3d(geo: Geometry, models: SolidModel | readonly SolidModel[], p: Fall3D, ctx: ModifierContext): Geometry {
  const { kinds, unit, starts, masses, size, room, like, v, held } = setupOf(geo, models, p, ctx);
  const key = ctx.history?.scope ?? `gravity3d|${ctx.id ?? ''}`;
  const now = Math.max(0, p.time);

  let run = runs.get(key);
  if (!run || run.like !== like) {
    const world = new CANNON.World();
    world.broadphase = new CANNON.SAPBroadphase(world);
    world.defaultContactMaterial.friction = p.friction;
    world.defaultContactMaterial.restitution = p.bounce;
    (world.solver as CANNON.GSSolver).iterations = 10;
    const shapes = new Map<string, CANNON.Shape>();
    const shapeFor = (kind: number, by: number) => {
      const key = `${kind}|${by}`, { body, centre, half } = kinds[kind]!;
      return shapes.get(key) ?? shapes.set(key, shapeOf(body.faces, centre, unit / by, half)).get(key)!;
    };
    const bodies: CANNON.Body[] = [];
    for (const [i, { kind, R, at, by }] of starts.entries()) {
      const body = new CANNON.Body({ mass: masses[i]!, position: new CANNON.Vec3(at[0] / unit, at[1] / unit, at[2] / unit) });
      const discs = held ? kinds[kind]!.discs?.discs : undefined;
      if (discs) for (let i = 0; i < discs.length; i += 4) body.addShape(new CANNON.Sphere((discs[i + 3]! * by) / unit), new CANNON.Vec3((discs[i]! * by) / unit, (discs[i + 1]! * by) / unit, 0));
      else body.addShape(shapeFor(kind, by));
      if (held) { body.linearFactor.set(1, 1, 0); body.angularFactor.set(0, 0, 1); }
      setTurn(body.quaternion, R);
      // Bodies of one Gravity don't hit each other without Body collisions: each its own group.
      if (!p.collisions) { body.collisionFilterGroup = 2; body.collisionFilterMask = 1; }
      world.addBody(body);
      bodies.push(body);
    }
    // The floor, and the room's walls and ceiling (planes face +z by default: turned to face in).
    const plane = (normal: Vec3, point: Vec3) => {
      const body = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
      body.quaternion.setFromVectors(new CANNON.Vec3(0, 0, 1), new CANNON.Vec3(...normal));
      body.position.set(point[0] / unit, point[1] / unit, point[2] / unit);
      world.addBody(body);
    };
    if (room) {
      plane([0, -1, 0], [0, room.floor, 0]);
      if (room.side !== undefined) {
        const cx = room.middle ?? v.pivot[0], s = room.side;
        plane([1, 0, 0], [cx - s, 0, 0]);
        plane([-1, 0, 0], [cx + s, 0, 0]);
        if (!held) { plane([0, 0, 1], [0, 0, -s * DEPTH]); plane([0, 0, -1], [0, 0, s * DEPTH]); }
        if (room.ceiling !== undefined) plane([0, 1, 0], [0, room.ceiling, 0]);
      }
    }
    apartFromStart(world, bodies);
    run = { like, world, bodies, unit, time: 0, calm: 0, stopping: -1, kept: [] };
    runs.set(key, run);
    if (runs.size > 32) runs.delete(runs.keys().next().value!);
  }

  // Sought backwards: from the last state kept before then (or the start).
  if (now < run.time - 1e-9) {
    while (run.kept.length && run.kept[run.kept.length - 1]!.time > now) run.kept.pop();
    const back = run.kept[run.kept.length - 1];
    restore(run, back?.poses ?? null, starts, unit);
    run.time = back?.time ?? 0;
    run.calm = back?.calm ?? 0;
    run.stopping = back?.stopping ?? -1;
    run.pull = undefined;
  }
  // On to now: its pull as it is then (read from the history when it jumps far: a fall that starts later).
  const far = now - run.time > 0.25 && ctx.history, fromTime = run.time;
  // (Each look at the past evaluates the scene then, which costs most under a 3D camera: once every quarter of a second.)
  let g = p.gravity, read = -Infinity, steady = false;
  while (run.time + STEP <= now + 1e-9) {
    if (far && !steady && run.time - read >= 0.25 - 1e-9) { read = run.time; const then = ctx.history!.at(run.time); const value = Number(then?.params.gravity); g = Number.isFinite(value) ? value : p.gravity; if (read === run.time && g === p.gravity && run.time === fromTime) steady = true; }
    run.world.gravity.set(0, Math.max(0, g) * size / unit, 0);
    // (Rest after counts from the last change of the pull: what floats still until it starts to fall must fall.)
    if (run.pull !== undefined && Math.abs(g - run.pull) > 1e-9) { run.calm = 0; run.stopping = -1; for (const b of run.bodies) b.wakeUp(); }
    run.pull = g;
    if (run.stopping < 0 || run.time - run.stopping < 1) run.world.step(STEP);
    run.time += STEP;
    if (p.settle > 0) settle(run, p.settle, size / unit);
    const last = run.kept[run.kept.length - 1];
    if (run.time - (last?.time ?? 0) >= KEEP - 1e-9) run.kept.push({ time: run.time, poses: run.bodies.map(poseOf), calm: run.calm, stopping: run.stopping });
  }

  // Each copy where its body is: its turn, and its place less its centre turned.
  const ats: number[][] = kinds.map(() => []);
  run.bodies.forEach((body, i) => {
    const { kind, by } = starts[i]!, centre = kinds[kind]!.centre, at = ats[kind]!;
    const q = body.quaternion, P = body.position;
    const R = quatRows(q.x, q.y, q.z, q.w).map((v) => v * by);
    const rc = [R[0]! * centre[0] + R[1]! * centre[1] + R[2]! * centre[2], R[3]! * centre[0] + R[4]! * centre[1] + R[5]! * centre[2], R[6]! * centre[0] + R[7]! * centre[1] + R[8]! * centre[2]];
    for (let r = 0; r < 3; r++) at.push(R[r * 3]!, R[r * 3 + 1]!, R[r * 3 + 2]!, [P.x, P.y, P.z][r]! * unit - rc[r]!);
  });
  const made = kinds.map(({ model, copies }, kind) => showSolid(geo.viewBox, { ...model, copies: { at: ats[kind]!, places: copies.places } }, ctx.light, kinds.length > 1 ? geo.shapes.every((shape) => !!solidBatchOf(shape)) : isOneSolid(geo)));
  if (made.length === 1) return made[0]!;
  const shapes = made.flatMap((one) => one.shapes);
  return { ...geo, shapes, solid3d: undefined, solids3d: made.map((one) => one.solid3d!) };
}

/**
 * Rest after: once hardly anything has moved (each body slower than 2 % of the drawing's size a second, and turning
 * slower than a tenth of a turn a second) for that long, the world slows to a stop over a second and stays.
 */
function settle(run: Run, after: number, size: number) {
  if (run.stopping >= 0) {
    const left = Math.max(0, 1 - (run.time - run.stopping));
    for (const b of run.bodies) {
      if (left <= 0) { b.velocity.set(0, 0, 0); b.angularVelocity.set(0, 0, 0); b.sleep(); continue; }
      b.velocity.scale(0.9, b.velocity); b.angularVelocity.scale(0.9, b.angularVelocity);
    }
    return;
  }
  const quiet = run.bodies.every((b) => b.velocity.length() < size * 0.02 && b.angularVelocity.length() < 0.6);
  run.calm = quiet ? run.calm + STEP : 0;
  if (run.calm >= after) run.stopping = run.time;
}

/**
 * Bodies drawn overlapping (copies closer than their size, or turned into each other): they share that space without
 * pushing each other out, which would throw them apart, until they no longer overlap; then they hit as any others.
 */
function apartFromStart(world: CANNON.World, bodies: CANNON.Body[]) {
  // A step with nothing pulling, to find the pairs that are already into each other; then everything as it was.
  const kept = bodies.map((b) => [b.position.clone(), b.quaternion.clone()] as const);
  const g = world.gravity.clone();
  world.gravity.set(0, 0, 0);
  world.step(STEP);
  const shared = new Set<string>();
  const pair = (a: CANNON.Body, b: CANNON.Body) => (a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`);
  for (const c of world.contacts) {
    if (c.bi.mass === 0 || c.bj.mass === 0) continue;
    const ai = c.bi.position.vadd(c.ri), aj = c.bj.position.vadd(c.rj), depth = aj.vsub(ai).dot(c.ni);
    // (Further in than a hundredth of their size: drawn overlapping, not just touching.)
    if (depth < -0.01) shared.add(pair(c.bi, c.bj));
  }
  bodies.forEach((b, k) => {
    b.position.copy(kept[k]![0]); b.quaternion.copy(kept[k]![1]); b.velocity.set(0, 0, 0); b.angularVelocity.set(0, 0, 0);
    b.previousPosition.copy(b.position); b.interpolatedPosition.copy(b.position); b.previousQuaternion.copy(b.quaternion); b.interpolatedQuaternion.copy(b.quaternion);
  });
  world.gravity.copy(g);
  world.time = 0;
  if (!shared.size) return;
  const broad = world.broadphase, find = broad.collisionPairs.bind(broad);
  broad.collisionPairs = (w: CANNON.World, p1: CANNON.Body[], p2: CANNON.Body[]) => {
    find(w, p1, p2);
    for (let i = p1.length - 1; i >= 0; i--) {
      const key = pair(p1[i]!, p2[i]!);
      if (!shared.has(key)) continue;
      // (Still overlapping: no contact. Their boxes apart: from now on they hit.)
      if (p1[i]!.aabb.overlaps(p2[i]!.aabb)) { p1.splice(i, 1); p2.splice(i, 1); } else shared.delete(key);
    }
  };
}

const poseOf = (b: CANNON.Body): Pose => [b.position.x, b.position.y, b.position.z, b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w, b.velocity.x, b.velocity.y, b.velocity.z, b.angularVelocity.x, b.angularVelocity.y, b.angularVelocity.z, b.sleepState];

function restore(run: Run, poses: Pose[] | null, starts: readonly { R: number[]; at: Vec3 }[], unit: number) {
  run.bodies.forEach((b, k) => {
    if (poses) {
      const s = poses[k]!;
      b.position.set(s[0]!, s[1]!, s[2]!); b.quaternion.set(s[3]!, s[4]!, s[5]!, s[6]!);
      b.velocity.set(s[7]!, s[8]!, s[9]!); b.angularVelocity.set(s[10]!, s[11]!, s[12]!);
      if (s[13] === CANNON.Body.SLEEPING) b.sleep(); else b.wakeUp();
    } else {
      const { R, at } = starts[k]!;
      setTurn(b.quaternion, R);
      b.position.set(at[0] / unit, at[1] / unit, at[2] / unit);
      b.velocity.set(0, 0, 0); b.angularVelocity.set(0, 0, 0); b.wakeUp();
    }
    b.previousPosition.copy(b.position); b.interpolatedPosition.copy(b.position);
    b.previousQuaternion.copy(b.quaternion); b.interpolatedQuaternion.copy(b.quaternion);
  });
}

/** A turn (quaternion) as the rows of its matrix. */
function quatRows(x: number, y: number, z: number, w: number): number[] {
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
  ];
}

/** Sets a quaternion to the turn of a rotation matrix (rows). */
function setTurn(q: CANNON.Quaternion, m: number[]) {
  const [a, b, c, d, e, f, g, h, i] = m as [number, number, number, number, number, number, number, number, number];
  const t = a + e + i;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; q.set((h - f) / s, (c - g) / s, (d - b) / s, s / 4); }
  else if (a > e && a > i) { const s = Math.sqrt(1 + a - e - i) * 2; q.set(s / 4, (b + d) / s, (c + g) / s, (h - f) / s); }
  else if (e > i) { const s = Math.sqrt(1 + e - a - i) * 2; q.set((b + d) / s, s / 4, (f + h) / s, (c - g) / s); }
  else { const s = Math.sqrt(1 + i - a - e) * 2; q.set((c + g) / s, (f + h) / s, s / 4, (d - b) / s); }
  q.normalize();
}
