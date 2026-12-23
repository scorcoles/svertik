import { stillCorners } from '../solidmesh';
import type { ResolvedLight } from '../scene';
import type { Geometry, Shape, SubPath, Vec2 } from '../geometry';
import { parseColor } from '../color';
import { defineModifier, deg } from '../modifier';
import { bounds as boundsOf, mapPoints } from '../geometry';
import type { ElementValues } from '../expression';
import { rng } from '../random';
import { applyFor } from './each';
import { placesOn } from './onobject';
import { evaluateOwn } from '../expression';
import { fillGrid, fitInCell, GRID_DIRECTIONS, latticeCells, LATTICES, ownCell, packedCells } from './lattice';
import { cellOf, cellTags, grownBy, hasCell, type CopyCell, lighting, shadeGradient, projected, SOLID_VIEW_PARAMS, solidView, turned, type SolidCopies, type SolidModel, type SolidView } from './extrude';
import { isOneSolid, showSolid } from '../solidshape';
import { asCards, flatFaces, flatModels, isCloneLike } from '../solidflat';
import { handOver } from './clone';

type Vec3 = [number, number, number];
/** A 3×3 turn, by rows. */
export type Mat3 = number[];
const { pivot: _pivot, ...VIEW } = SOLID_VIEW_PARAMS;
/** The view, for what isn't Flat. */
const off = <T extends object>(spec: T) => ({ ...spec, showIf: { flat: ['false'] } });
const IN_SPACE = { rotateX: off(VIEW.rotateX), rotateY: off(VIEW.rotateY), rotateZ: off(VIEW.rotateZ), perspective: off(VIEW.perspective), shade: off(VIEW.shade) };

const I3: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
export const mul = (a: Mat3, b: Mat3): Mat3 => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3]! * b[c]! + a[r * 3 + 1]! * b[3 + c]! + a[r * 3 + 2]! * b[6 + c]!));
export const apply = (m: Mat3, q: Vec3): Vec3 => [m[0]! * q[0] + m[1]! * q[1] + m[2]! * q[2], m[3]! * q[0] + m[4]! * q[1] + m[5]! * q[2], m[6]! * q[0] + m[7]! * q[1] + m[8]! * q[2]];
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** A turn of `angle` radians about `axis` (the turn a ring places its copies by). */
function about(axis: 'x' | 'y' | 'z', angle: number): Mat3 {
  const c = Math.cos(angle), s = Math.sin(angle);
  if (axis === 'y') return [c, 0, s, 0, 1, 0, -s, 0, c];
  if (axis === 'x') return [1, 0, 0, 0, c, -s, 0, s, c];
  return [c, -s, 0, s, c, 0, 0, 0, 1];
}

/** The turn that takes the drawing's front (+z, towards the viewer) to `d`, its top staying up where it can. */
export function facing(d: Vec3): Mat3 {
  const z = unit(d);
  let x = cross([0, -1, 0], z);
  if (Math.hypot(x[0], x[1], x[2]) < 1e-6) x = [1, 0, 0];
  x = unit(x);
  const y = cross(z, x);
  // Columns: where x, y and z go.
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
}

/** The turn that takes the drawing's top (−y) to `d`: it points out along `d` (a strand, a spike). */
function pointing(d: Vec3): Mat3 {
  const y = unit([-d[0], -d[1], -d[2]]);
  let x = cross(y, [0, 0, 1]);
  if (Math.hypot(x[0], x[1], x[2]) < 1e-6) x = cross(y, [1, 0, 0]);
  x = unit(x);
  const z = cross(x, y);
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
}

/** A turn of `angle` radians about the unit axis `u` (Rodrigues). */
function axisTurn([x, y, z]: Vec3, angle: number): Mat3 {
  const c = Math.cos(angle), s = Math.sin(angle), t = 1 - c;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
}

/** A turn that also makes what it turns `by` times as large, and how much one does. */
const sized = (m: Mat3, by: number): Mat3 => (by === 1 ? m : m.map((v) => v * by));
export const scaleOf = (m: ArrayLike<number>): number => Math.hypot(m[0]!, m[1]!, m[2]!);
/** Half a turn in the drawing's plane (every other copy of a triangle lattice). */
const HALF_TURN: Mat3 = [-1, 0, 0, 0, -1, 0, 0, 0, 1];
/** The copies of a grid, all its layers together, at most. */
const MOST_COPIES = 65536;
let unknown = 0;
const fits = new WeakMap<Geometry, { like: string; geo: Geometry }>();
/** A flat drawing scaled about its middle to go in a cell (its strokes as wide as they were, as Clone's); a solid, or copies already placed, as they are. */
function fitted(geo: Geometry, [width, height]: Vec2, fit: string): Geometry {
  if (fit === 'none' || !geo.shapes.length || geo.solid3d || geo.solids3d || geo.cards3d) return geo;
  const like = `${width},${height},${fit}`, had = fits.get(geo);
  if (had?.like === like) return had.geo;
  const b = boundsOf(geo), x = b.x + b.width / 2, y = b.y + b.height / 2, [sx, sy] = fitInCell(b, width, height, fit);
  const made = mapPoints(geo, (q) => [x + (q[0] - x) * sx, y + (q[1] - y) * sy]);
  fits.set(geo, { like, geo: made });
  return made;
}

/** A copy: its turn about the middle and where it goes from there. */
/** `off`: how far Position jitter moved it. */
interface Copy extends CopyCell { m: Mat3; t: Vec3; off?: Vec3 }

/** Flat drawings laid as cards in space: each its drawing as it was, its turn and place about `mid`. */
export interface CardModel { shapes: Shape[]; cards: (CopyCell & { shape: Shape; m: Mat3; t: Vec3; copy: number })[]; mid: Vec2; view: SolidView; size: number; /** The view they are drawn with, and how much the light shades them. */ seen: SolidView; shade: number }

/** The copies of a solid, while it and everything about them is the same (a Marble on it runs on by itself). */
const laid = new WeakMap<Geometry, { like: string; geo: Geometry }>();

/** Where the copies of a flat drawing are, by its faces: the same while only the view turns. */
const placedFlat = new WeakMap<object, { where: string; copies: SolidCopies }>();
/** How far the copies of a flat drawing stand from the middle of them all, as `cards` have it. */
function reachOf({ copies, view: { pivot: [x, y] } }: SolidModel): number {
  let most = 0;
  if (copies) for (let o = 0; o < copies.at.length; o += 12) {
    const a = copies.at, t = [0, 4, 8].map((r) => a[o + r]! * x + a[o + r + 1]! * y + a[o + r + 2 + 1]!);
    most = Math.max(most, Math.hypot(t[0]! - x, t[1]! - y, t[2]!));
  }
  return most;
}

/**
 * Clone 3D: copies of the drawing placed in space, seen with one camera: a grid of Columns × Rows × Layers (Spacing
 * along each axis, in sizes of the drawing), a ring of Count round an Axis (Radius in sizes, Phase turns the ring), a sphere of Count spread
 * evenly; Align: none, face (each turned with the ring, or facing out) or point (each pointing out from the middle,
 * its foot at Radius: strands, spikes) or a line of
 * Count, each Offset further. After a solid (Extrude, Revolve, Polyhedron, a 3D shape) it copies the solid, seen and
 * lit as it is, the faces of all copies drawn together from the furthest to the nearest; a flat drawing is laid as a
 * card in space, seen by its own View and lit by the document's light as it faces (Shade). Another Clone 3D after it
 * copies the whole arrangement. Flat: all of them in the drawing's plane, seen straight on. Each copy is an element.
 */
export const clone3d = defineModifier({
  type: 'clone3d',
  label: 'Clone 3D',
  kind: 'generator',
  params: {
    mode: { type: 'enum', default: 'grid', options: ['grid', 'radial', 'sphere', 'line', 'spiral', 'object'] as const, label: 'Mode', animatable: false },
    // Flat: all in the drawing's plane, seen straight on in its own colours, spaced by its width and its height.
    flat: { type: 'boolean', default: false, label: 'Flat', animatable: false, random: false, showIf: { mode: ['grid', 'radial', 'line', 'spiral', 'object'] } },
    columns: { type: 'number', default: 3, min: 1, max: 256, step: 1, label: 'Columns', ramp: false, sliderCurve: 'quadratic', random: [2, 8], showIf: { mode: ['grid'] } },
    rows: { type: 'number', default: 1, min: 1, max: 256, step: 1, label: 'Rows', ramp: false, sliderCurve: 'quadratic', random: [1, 8], showIf: { mode: ['grid'] } },
    layers: { type: 'number', default: 3, min: 1, max: 40, step: 1, label: 'Layers', ramp: false, showIf: { mode: ['grid'], flat: ['false'] } },
    spacing: { type: 'point', default: [1.4, 1.4, 1.4], min: 0, step: 0.05, unit: 'fraction', handle: false, linkable: true, linked: true, label: 'Spacing', showIf: { mode: ['grid'] } },
    // Which way the columns and rows grow from the drawing, and how they are laid (as Clone's).
    direction: { type: 'enum', default: 'center', options: GRID_DIRECTIONS, label: 'Direction', animatable: false, showIf: { mode: ['grid'] } },
    lattice: { type: 'enum', default: 'square', options: LATTICES, label: 'Lattice', animatable: false, showIf: { mode: ['grid'] } },
    // Flat: some copies two cells wide and tall, Gap px apart (as Clone's, but never stretched).
    packLarge: { type: 'enum', default: 'off', options: ['off', '2x2'] as const, label: 'Pack large copies', animatable: false, showIf: { mode: ['grid'], flat: ['true'] } },
    largeRatio: { type: 'number', default: 0.16, min: 0, max: 0.5, step: 0.01, label: 'Big / normal', ramp: false, showIf: { mode: ['grid'], flat: ['true'], packLarge: ['2x2'] } },
    gap: { type: 'number', default: 12, min: 0, max: 500, step: 1, unit: 'px', label: 'Gap', showIf: { mode: ['grid'], flat: ['true'], packLarge: ['2x2'] } },
    gridSeed: { type: 'seed', default: 1, label: 'Pack seed', showIf: { mode: ['grid'], flat: ['true'], packLarge: ['2x2'] } },
    // Partial grids: a share of the cells, at random or growing from one side.
    fill: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Fill', ramp: false, random: [0.4, 0.9], showIf: { mode: ['grid'] } },
    fillDirection: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Fill direction', ramp: false, random: [0, 1], showIf: { mode: ['grid'] } },
    fillAngle: { type: 'angle', default: 90, label: 'Fill angle', ramp: false, random: false, showIf: { mode: ['grid'] } },
    fillSeed: { type: 'seed', default: 1, label: 'Fill seed', showIf: { mode: ['grid'] } },
    // Flat: cells of a size of their own, each drawing fitted into its cell by its own box (as Clone's).
    cell: { type: 'enum', default: 'drawing', options: ['drawing', 'fixed'] as const, label: 'Cell', animatable: false, showIf: { mode: ['grid'], flat: ['true'] } },
    cellSize: { type: 'point', default: [100, 100], unit: 'px', step: 1, min: 1, label: 'Cell size', handle: false, linkable: true, showIf: { mode: ['grid'], flat: ['true'], cell: ['fixed'] } },
    cellFit: { type: 'enum', default: 'contain', options: ['contain', 'cover', 'stretch', 'none'] as const, label: 'Fit in cell', animatable: false, showIf: { mode: ['grid'], flat: ['true'], cell: ['fixed'] } },
    count: { type: 'number', default: 8, min: 1, max: 4096, step: 1, label: 'Count', ramp: false, sliderCurve: 'quadratic', random: [3, 60], showIf: { mode: ['radial', 'sphere', 'line', 'spiral', 'object'] } },
    axis: { type: 'enum', default: 'y', options: ['x', 'y', 'z'] as const, label: 'Axis', animatable: false, showIf: { mode: ['radial', 'spiral', 'line'], flat: ['false'] } },
    radius: { type: 'number', default: 1.5, min: 0, max: 60, step: 0.05, sliderCurve: 'quadratic', unit: 'fraction', label: 'Radius', showIf: { mode: ['radial', 'sphere', 'spiral'] } },
    // Rings one round another, Per ring copies more in each outwards (Count in the innermost).
    rings: { type: 'number', default: 1, min: 1, max: 64, step: 1, label: 'Rings', ramp: false, sliderCurve: 'quadratic', random: [1, 5], showIf: { mode: ['radial'] } },
    ringSpacing: { type: 'number', default: 1.1, min: 0, max: 10, step: 0.01, unit: 'fraction', label: 'Ring spacing', ramp: false, showIf: { mode: ['radial'] } },
    ringAdd: { type: 'number', default: 0, min: -64, max: 64, step: 1, label: 'Per ring', ramp: false, random: false, showIf: { mode: ['radial'] } },
    phase: { type: 'angle', default: 0, rate: 90, label: 'Phase', showIf: { mode: ['radial', 'sphere', 'spiral'] } },
    // Spiral: round the Axis, each copy Angle further round and Step further out than the one before (Even: by the
    // square root of its number, a sunflower's disc; Linear: Step sizes a turn, arms), and Rise further along the
    // axis (a helix with Step 0; a cone or a shell with both), from Radius out.
    spiralAngle: { type: 'angle', default: 137.508, label: 'Angle', showIf: { mode: ['spiral'] } },
    spiralStep: { type: 'number', default: 0.3, min: 0, max: 10, step: 0.01, unit: 'fraction', label: 'Step', showIf: { mode: ['spiral'] } },
    spiralGrowth: { type: 'enum', default: 'even', options: ['even', 'linear'] as const, label: 'Growth', animatable: false, showIf: { mode: ['spiral'] } },
    rise: { type: 'number', default: 0, min: -5, max: 5, step: 0.005, unit: 'fraction', label: 'Rise', showIf: { mode: ['spiral'], flat: ['false'] } },
    align: { type: 'enum', default: 'face', options: ['none', 'face', 'point'] as const, label: 'Align', animatable: false, showIf: { mode: ['radial', 'sphere', 'spiral', 'object'] } },
    // On another object, in the drawing's plane (as Clone's): along its outline (Align: turned with it, or standing on
    // it), on its vertices, or inside it, at random or one per piece.
    target: { type: 'node', default: '', label: 'Object', showIf: { mode: ['object'] } },
    place: { type: 'enum', default: 'contour', options: ['contour', 'vertices', 'inside'] as const, label: 'Place', animatable: false, showIf: { mode: ['object'] } },
    placeSeed: { type: 'seed', default: 1, label: 'Place seed', showIf: { mode: ['object'], place: ['inside'] } },
    perPiece: { type: 'boolean', default: false, label: 'Per piece', animatable: false, showIf: { mode: ['object'], place: ['inside'] } },
    anchor: { type: 'enum', default: 'center', options: ['center', 'edge'] as const, label: 'Anchor', animatable: false, showIf: { mode: ['object'], place: ['inside'], perPiece: ['true'] } },
    orient: { type: 'enum', default: 'upright', options: ['upright', 'random', 'side'] as const, label: 'Orient', animatable: false, showIf: { mode: ['object'], place: ['inside'], anchor: ['center'] } },
    fit: { type: 'boolean', default: false, label: 'Fit', animatable: false, showIf: { mode: ['object'], place: ['inside'] } },
    margin: { type: 'number', default: 12, min: 0, max: 400, step: 0.5, unit: 'px', label: 'Margin', ramp: false, showIf: { mode: ['object'], place: ['inside'] } },
    share: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Share', ramp: false, showIf: { mode: ['object'], place: ['inside'], perPiece: ['true'] } },
    offsetX: { type: 'number', default: 1.2, min: -10, max: 10, step: 0.05, unit: 'fraction', label: 'Offset X', showIf: { mode: ['line'] } },
    offsetY: { type: 'number', default: 0, min: -10, max: 10, step: 0.05, unit: 'fraction', label: 'Offset Y', showIf: { mode: ['line'] } },
    offsetZ: { type: 'number', default: -1.2, min: -10, max: 10, step: 0.05, unit: 'fraction', label: 'Offset Z', showIf: { mode: ['line'], flat: ['false'] } },
    // On from the drawing, or around it; each copy larger or smaller than the one before, and turned further round the
    // Axis (a flight of stairs round a post); Even gaps: the same room between copies of different sizes.
    lineDirection: { type: 'enum', default: 'forward', options: ['forward', 'both'] as const, label: 'Direction', animatable: false, showIf: { mode: ['line'] } },
    scaleStep: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Scale step', showIf: { mode: ['line'] } },
    rotateStep: { type: 'angle', default: 0, label: 'Rotate step', showIf: { mode: ['line'] } },
    even: { type: 'boolean', default: false, label: 'Even gaps', animatable: false, showIf: { mode: ['line'] } },
    // Each copy moved a random amount up to Position jitter (sizes of the drawing) and of a random size, about Pivot
    // (a fraction of its box; pointing out, about its foot).
    jitter: { type: 'point', default: [0, 0, 0], step: 0.05, unit: 'fraction', group: 'Variation', label: 'Position jitter', handle: false, linkable: true, random: false },
    scaleMin: { type: 'number', default: 1, min: 0.05, max: 4, step: 0.01, group: 'Variation', label: 'Scale min', ramp: false, neutral: 1, random: [0.5, 1] },
    scaleMax: { type: 'number', default: 1, min: 0.05, max: 4, step: 0.01, group: 'Variation', label: 'Scale max', ramp: false, neutral: 1, random: [1, 1.8] },
    // Each copy turned a random amount up to Rotation jitter about an axis of its own (Seed): a grid not quite in
    // line, which a Gravity after it lets tumble as it falls.
    rotateJitter: { type: 'angle', default: 0, group: 'Variation', label: 'Rotation jitter', ramp: false, random: false },
    pivot: { type: 'point', default: [0.5, 0.5], unit: 'fraction', group: 'Variation', label: 'Pivot', handle: false },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, group: 'Variation', label: 'Seed', ramp: false },
    ...IN_SPACE,
  },
  apply(given, asked, ctx): Geometry {
    if (!given.shapes.length) return given;
    const flatly = asked.flat && asked.mode !== 'sphere';
    const p = flatly ? { ...asked, layers: 1, axis: 'z' as const, rise: 0, offsetZ: 0, rotateX: 0, rotateY: 0, rotateZ: 0, shade: 0 } : asked;
    // (A Random Instance's: each target its own drawing.)
    const drawn = ctx.copySource && flatModels(given) ? asCards(given, ctx.light) : given;
    const fixed: Vec2 | null = flatly && p.mode === 'grid' && p.cell === 'fixed' ? [Math.max(1, p.cellSize[0]), Math.max(1, p.cellSize[1])] : null;
    const inCell = (one: Geometry): Geometry => (fixed ? fitted(one, fixed, p.cellFit) : one), geo = inCell(drawn), box = geo === drawn ? ctx.bounds : boundsOf(geo);
    const model: SolidModel | undefined = geo.solid3d && geo.solid3d.shapes === geo.shapes ? geo.solid3d : undefined;
    const cards: CardModel | undefined = !model && geo.cards3d && geo.cards3d.shapes === geo.shapes ? geo.cards3d : undefined;
    const target = p.mode === 'object' ? (p.target ? ctx.target?.(p.target) : null) : undefined;
    if (target === null) return given;
    // (What it looks like now: the places on it are kept while it stays so.)
    const seenTarget = target ? ctx.target?.fingerprint?.(p.target) ?? (unknown += 1) : 0;
    // (Copies of a Random Instance's targets, each its own: not kept, the choice is the instance's.)
    const like = model ? JSON.stringify([p, seenTarget, ctx.light ?? null, ctx.bounds]) : '', had = model && !ctx.copySource ? laid.get(geo) : undefined;
    if (had?.like === like) return had.geo;
    // Its size: what it copies, as large as it is in space (a solid, cards already placed, or the drawing).
    const base = model?.size ?? cards?.size ?? Math.max(box.width, box.height);
    let size = base;
    if (model?.flat) size = base + 2 * reachOf(model);
    else if (model) size = stillCorners(model).size;
    else if (cards) size = base + 2 * Math.max(0, ...cards.cards.map((c) => Math.hypot(c.t[0], c.t[1], c.t[2])));
    if (!(size > 0)) return geo;
    // Flat: a cell as wide and as tall as the drawing.
    const cell: Vec2 = fixed ?? (!flatly ? [size, size] : model && !model.flat ? (({ lo, hi }) => [hi[0] - lo[0], hi[1] - lo[1]] as Vec2)(stillCorners(model)) : [ctx.bounds.width, ctx.bounds.height]);
    const inPlane = flatly && !model && !cards && !geo.solids3d && isCloneLike({ type: 'clone3d', params: asked, inSpace: ctx.inSpace, children: ctx.children.map((c) => ({ type: c.def.type, enabled: c.enabled })) }, ctx.following ?? []);
    // How wide, tall and deep one of them is.
    const dims: Vec3 = model && !model.flat ? (({ lo, hi }) => [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]] as Vec3)(stillCorners(model)) : model || cards ? [size, size, size] : [box.width, box.height, 0];
    // Pointing out, each copy stands on its foot (the bottom of the drawing) at Radius from the middle.
    let half = ctx.bounds.height / 2;
    if (model && !model.flat) { const { lo: [, lo], hi: [, hi] } = stillCorners(model); half = Math.max(hi - model.view.pivot[1], model.view.pivot[1] - lo, 0); }
    // (A line lying flat has no top: it points out along itself, standing on its left end.)
    const lying = !model && !cards && ctx.bounds.height < ctx.bounds.width * 0.02;
    let out = (d: Vec3, r: number): Copy => {
      if (p.align === 'point') { const m = lying ? mul(pointing(d), [0, 1, 0, -1, 0, 0, 0, 0, 1]) : pointing(d), foot = apply(m, lying ? [-ctx.bounds.width / 2, 0, 0] : [0, half, 0]); return { m, t: [d[0] * r - foot[0], d[1] * r - foot[1], d[2] * r - foot[2]] }; }
      return { m: p.align === 'face' ? facing(d) : I3, t: [d[0] * r, d[1] * r, d[2] * r] };
    };
    const pivot: Vec3 = [(p.pivot[0] - 0.5) * dims[0], (p.pivot[1] - 0.5) * dims[1], 0], foot: Vec3 = lying ? [-ctx.bounds.width / 2, 0, 0] : [0, half, 0];
    let copies: Copy[] = [];
    // (Pointing out: where each one's foot is.)
    const dirs: (Vec3 | null)[] = [];
    out = ((f) => (d: Vec3, r: number) => { dirs[copies.length] = p.align === 'point' ? [d[0] * r, d[1] * r, d[2] * r] : null; return f(d, r); })(out);
    const n = Math.max(1, Math.round(p.count));
    if (p.mode === 'radial') {
      const axis = p.axis as 'x' | 'y' | 'z';
      // From the one nearest the viewer (the ring about Z: from the top) round.
      const start: Vec3 = axis === 'z' ? [0, -1, 0] : [0, 0, 1];
      for (let ring = 1, rings = Math.max(1, Math.min(64, Math.round(p.rings))); ring <= rings; ring++) {
        // Count, or its formula worked out for this ring (this.ring: 1 the innermost), plus Per ring.
        const r = (p.radius + (ring - 1) * p.ringSpacing) * size, own = ctx.perElement?.count, base = own !== undefined ? Number(evaluateOwn({ count: own, ring }, ctx.expressions).count) : p.count;
        const n = Math.max(1, Math.min(4096, MOST_COPIES - copies.length, Math.round((Number.isFinite(base) ? base : p.count) + (ring - 1) * p.ringAdd)));
        for (let k = 0; k < n; k++) {
          const turn = about(axis, deg(p.phase) + (2 * Math.PI * k) / n);
          // (Face: turned as the ring turns it, its front out round the axis.)
          copies.push({ ...(p.align === 'face' ? { m: turn, t: apply(turn, start).map((x) => x * r) as Vec3 } : out(apply(turn, start), r)), ring });
        }
      }
    } else if (p.mode === 'sphere') {
      // Spread evenly (a Fibonacci spiral from top to bottom), turned about the upright axis by Phase.
      const r = p.radius * size, golden = Math.PI * (3 - Math.sqrt(5)), spin = about('y', deg(p.phase));
      for (let k = 0; k < n; k++) {
        const y = n === 1 ? 0 : 1 - (2 * k) / (n - 1), ring = Math.sqrt(Math.max(0, 1 - y * y)), a = golden * k;
        copies.push(out(apply(spin, [Math.sin(a) * ring, -y, Math.cos(a) * ring]), r));
      }
    } else if (p.mode === 'spiral') {
      const axis = p.axis as 'x' | 'y' | 'z', step = Math.max(0, p.spiralStep) * size;
      const start: Vec3 = axis === 'z' ? [0, -1, 0] : [0, 0, 1];
      const along: Vec3 = axis === 'x' ? [1, 0, 0] : axis === 'y' ? [0, -1, 0] : [0, 0, 1];
      for (let k = 0; k < n; k++) {
        const turn = about(axis, deg(p.phase) + k * deg(p.spiralAngle));
        const r = p.radius * size + (p.spiralGrowth === 'linear' ? step * k * Math.abs(p.spiralAngle) / 360 : step * Math.sqrt(k));
        // Rise: along the axis (upwards for Y), the whole spiral centred on the drawing's place.
        const h = p.rise * size * (k - (n - 1) / 2), d = apply(turn, start);
        const c = p.align === 'face' ? { m: turn, t: d.map((x) => x * r) as Vec3 } : out(d, r);
        copies.push({ ...c, t: [c.t[0] + along[0] * h, c.t[1] + along[1] * h, c.t[2] + along[2] * h] });
      }
    } else if (p.mode === 'object') {
      // Point: standing on its foot, its top (or, a line lying flat, its far end) away along the turn of the outline.
      const contour = p.place === 'contour', stands = contour && p.align === 'point', [mx, my] = model?.view.pivot ?? [ctx.bounds.x + ctx.bounds.width / 2, ctx.bounds.y + ctx.bounds.height / 2];
      for (const { at, rot, scale, gesture } of placesOn(target!, { ...p, align: contour && p.align !== 'none', seed: p.placeSeed }, (k) => (ctx.copySource ? inCell(ctx.copySource(k)) : geo))) {
        const m = sized(rot || (stands && lying) ? about('z', rot - (stands && lying ? Math.PI / 2 : 0)) : I3, scale), base: Vec3 = [at[0] - mx, at[1] - my, 0];
        const held = p.place === 'inside' ? null : apply(m, stands ? foot : pivot);
        if (stands) dirs[copies.length] = base;
        copies.push({ m, t: held ? [base[0] - held[0], base[1] - held[1], base[2] - held[2]] : base, ...(gesture ? { gesture } : {}) });
      }
      if (!copies.length) return { viewBox: geo.viewBox, shapes: [] };
    } else if (p.mode === 'line') {
      const step: Vec3 = [p.offsetX * cell[0], p.offsetY * cell[1], p.offsetZ * size], d = Math.hypot(...step), axis = p.axis as 'x' | 'y' | 'z';
      const scales = Array.from({ length: n }, (_, k) => Math.max(1e-3, p.scaleStep ** k)), at = scales.map((_, k) => k);
      if (p.even && d > 0) {
        // (The gap there is between two copies as drawn, plus half of each at its size; in steps.)
        const extent = step.reduce((sum, v, i) => sum + (Math.abs(v) / d) * dims[i]!, 0) / d;
        for (let k = 1; k < n; k++) at[k] = at[k - 1]! + 1 - extent + (extent * (scales[k - 1]! + scales[k]!)) / 2;
      }
      const from = p.lineDirection === 'both' ? at[n - 1]! / 2 : 0;
      for (let k = 0; k < n; k++) copies.push({ m: sized(p.rotateStep ? about(axis, deg(p.rotateStep) * k) : I3, scales[k]!), t: step.map((v) => v * (at[k]! - from)) as Vec3 });
    } else {
      const C = Math.max(1, Math.round(p.columns)), R = Math.max(1, Math.round(p.rows)), L = Math.max(1, Math.min(Math.round(p.layers), Math.floor(MOST_COPIES / (C * R)))), cells = latticeCells(C, R, p.direction, p.lattice);
      if (flatly && p.packLarge === '2x2') {
        // (As large as it can be in the cells it spans, with the gaps between them, unstretched.)
        const own = ownCell(C, R, p.direction);
        for (const { column, row, span } of packedCells(C, R, p.largeRatio, p.gridSeed)) {
          const middle = (span - 1) / 2, by = span + ((span - 1) * p.gap) / Math.max(cell[0], cell[1], 1e-9);
          copies.push({ m: sized(I3, by), t: [(column + middle - own.across) * (cell[0] + p.gap), (row + middle - own.down) * (cell[1] + p.gap), 0], row, column, span });
        }
      } else for (let l = 0; l < L; l++) for (const { x, y, turned: half, row, column } of cells) {
        copies.push({ m: half ? HALF_TURN : I3, t: [x * (p.spacing[0] ?? 1.4) * cell[0], y * (p.spacing[1] ?? 1.4) * cell[1], ((L - 1) / 2 - l) * (p.spacing[2] ?? 1.4) * size], row, column });
      }
      if (p.fill < 1) copies = fillGrid(copies, ({ t, span = 1 }) => ({ x: t[0], y: t[1], area: span * span }), p.fill, p.fillDirection, p.fillAngle, p.fillSeed);
      if (!copies.length) return { viewBox: geo.viewBox, shapes: [] };
    }
    const least = Math.min(p.scaleMin, p.scaleMax), most = Math.max(p.scaleMin, p.scaleMax), moved = p.jitter.some((v) => v);
    if (p.rotateJitter || moved || least !== 1 || most !== 1) copies.forEach((c, k) => {
      const r = rng(Math.round(p.seed) * 7919 + k + 1);
      // An axis evenly over the sphere, and an angle up to the jitter either way.
      const z = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - z * z), angle = (r() * 2 - 1) * deg(p.rotateJitter);
      const was = apply(c.m, pivot);
      if (p.rotateJitter) c.m = mul(axisTurn(flatly ? [0, 0, 1] : [s * Math.cos(a), s * Math.sin(a), z], angle), c.m);
      const by = least + (most - least) * r(), off = [cell[0], cell[1], flatly ? 0 : size].map((v, i) => (r() * 2 - 1) * (p.jitter[i] ?? 0) * v) as Vec3;
      const now = apply(c.m, pivot), stays = dirs[k] ? apply(c.m, foot) : now;
      c.m = sized(c.m, by);
      c.t = c.t.map((v, i) => v + was[i]! - now[i]! + stays[i]! * (1 - by) + off[i]!) as Vec3;
      if (moved) c.off = off;
    });
    // A Random Instance's: what each copy is (its own solid or drawing, as the stack before this one leaves it).
    const sources = ctx.copySource ? copies.map((_, index) => inCell(ctx.copySource!(index))) : null;
    if (sources && !fixed) {
      // Spaced by the smallest of them, so none overlaps another (every place grows with the size).
      const sizeOf = (s: Geometry) => { const m3 = s.solid3d && s.solid3d.shapes === s.shapes ? s.solid3d : undefined; if (m3) return stillCorners(m3).size; const b = boundsOf(s); return Math.max(b.width, b.height); };
      const smallest = Math.min(...[...new Set(sources)].map(sizeOf).filter((v) => v > 0));
      const k = Number.isFinite(smallest) ? smallest / size : 1;
      if (k !== 1) for (const c of copies) c.t = [c.t[0] * k, c.t[1] * k, c.t[2] * k];
    }
    if (inPlane) {
      // All in the drawing's plane, and nothing after it that takes them out of it: a Clone's copies.
      const placed = copies.map(({ m, t, off: _off, ...cell }) => ({ dx: t[0], dy: t[1], rot: Math.atan2(m[3]!, m[0]!), scale: scaleOf(m), ...cell }));
      return handOver(geo, placed, { packed: ctx.packed, following: ctx.following, ...(sources ? { copySource: (index: number) => sources[index]! } : {}) });
    }
    // The camera stands back as far for the whole arrangement as it does for one copy.
    const reach = copies.reduce((far, c) => Math.max(far, Math.hypot(c.t[0], c.t[1], c.t[2])), 0);
    const across = copies.reduce((far, c) => Math.max(far, 2 * Math.hypot(c.t[0], c.t[1], c.t[2]) + size * scaleOf(c.m)), size + 2 * reach) / base;
    if (model) {
      // The solid's copies, in its own space about its middle, then all seen and drawn together.
      const v: SolidView = { ...model.view, distance: model.view.distance * across }, mid: Vec3 = [v.pivot[0], v.pivot[1], 0];
      if (sources && sources.some((s) => s !== geo)) {
        // Several targets: all seen by this Clone 3D's own turn (not the first one's), as one camera, so a Gravity
        // after it pulls them all down the picture.
        Object.assign(v, { rotateX: p.rotateX, rotateY: p.rotateY, rotateZ: p.rotateZ });
        // One solid for each target chosen, its copies where theirs are: its middle on this one's.
        const groups = new Map<Geometry, number[]>();
        sources.forEach((s, k) => { const own = s.solid3d && s.solid3d.shapes === s.shapes ? s : geo; groups.set(own, [...(groups.get(own) ?? []), k]); });
        const shapes: Shape[] = [], models: SolidModel[] = [];
        let first: Geometry | null = null;
        for (const [source, ks] of groups) {
          const m3 = source.solid3d!, from = m3.view.pivot, at: number[] = [], places: SolidCopies['places'] = [];
          for (const k of ks) {
            const c = copies[k]!, back = apply(c.m, [from[0], from[1], 0]), m = c.m, t = [mid[0] + c.t[0] - back[0], mid[1] + c.t[1] - back[1], c.t[2] - back[2]];
            for (const r of [0, 1, 2]) at.push(m[r * 3]!, m[r * 3 + 1]!, m[r * 3 + 2]!, t[r]!);
            places.push({ id: k, ...cellOf(c) });
          }
          const made = showSolid(geo.viewBox, { faces: m3.faces, body: m3.body, uvs: m3.uvs, bends: m3.bends, copies: { at, places }, view: m3.view, shade: m3.shade, size: m3.size, seen: v }, ctx.light, isOneSolid(geo) || !!ctx.solids);
          for (const shape of made.shapes) shapes.push(shape);
          models.push(made.solid3d!);
          first ??= made;
        }
        return groups.size === 1 ? first! : { ...geo, shapes, solid3d: undefined, solids3d: models };
      }
      // Each copy's place, and within it those of a Clone 3D before it: the faces stay one copy's.
      const inner = model.copies, at: number[] = [], places: SolidCopies['places'] = [];
      for (const c of copies) {
        const back = apply(c.m, [mid[0], mid[1], 0]), m = c.m, t = [mid[0] + c.t[0] - back[0], mid[1] + c.t[1] - back[1], c.t[2] - back[2]];
        const rows = [0, 1, 2].flatMap((r) => [m[r * 3]!, m[r * 3 + 1]!, m[r * 3 + 2]!, t[r]!]), own = hasCell(c) ? cellOf(c) : null;
        if (!inner) { for (const v of rows) at.push(v); places.push(own ?? {}); continue; }
        for (let k = 0; k < inner.places.length; k++) {
          const n = inner.at, o = k * 12;
          for (let r = 0; r < 12; r += 4) for (let j = 0; j < 4; j++) at.push(rows[r]! * n[o + j]! + rows[r + 1]! * n[o + 4 + j]! + rows[r + 2]! * n[o + 8 + j]! + (j === 3 ? rows[r + 3]! : 0));
          places.push(own ?? cellOf(inner.places[k]!));
        }
      }
      const made = showSolid(geo.viewBox, { ...(model.flat ? { flat: true, ...(model.held && flatly ? { held: true } : {}) } : {}), faces: model.faces, body: model.body, uvs: model.uvs, bends: model.bends, copies: { at, places }, view: model.view, shade: model.shade, size: model.size, seen: v }, ctx.light, isOneSolid(geo));
      laid.set(geo, { like, geo: made });
      return made;
    }
    // Flat drawings: each copy a card in space (the cards of a Clone 3D before it, copied as they are placed).
    const own = cards?.view ?? solidView({ ...p, pivot: [0.5, 0.5] }, ctx.bounds);
    const mid: Vec2 = cards?.mid ?? own.pivot;
    // The effects it holds change each copy of a drawing on its own, in the drawing's plane, before it is placed
    // (formulas of element.*: a Transform scale of 0.5 + element.random makes strands of all lengths).
    const nested = cards ? [] : ctx.children.filter((c) => c.enabled);
    // (A Random Instance's targets: each drawing with its middle on this one's.)
    const drawingOf = (index: number): Shape[] => {
      const s = sources?.[index];
      if (!s || s === geo || !s.shapes.length) return geo.shapes;
      const b = boundsOf(s), dx = mid[0] - (b.x + b.width / 2), dy = mid[1] - (b.y + b.height / 2);
      const at = (q: Vec2): Vec2 => [q[0] + dx, q[1] + dy];
      return s.shapes.map((shape) => ({ ...shape, subpaths: shape.subpaths.map((sp) => ({ ...sp, start: at(sp.start), segs: sp.segs.map((g) => ({ ...g, c1: at(g.c1), c2: at(g.c2), p: at(g.p) })) })) }));
    };
    const parts: Shape[][] | null = nested.length || (sources && !cards) ? copies.map((c, index) => {
      const t = c.t, far = Math.max(1e-9, reach);
      const element: ElementValues = {
        index, count: copies.length, row: c.row ?? 0, column: c.column ?? 0,
        u: copies.length > 1 ? index / (copies.length - 1) : 0.5, v: copies.length > 1 ? index / (copies.length - 1) : 0.5,
        distance: Math.hypot(t[0], t[1], t[2]) / far, random: rng(7919 + index + 1)(), span: c.span ?? 1, ring: c.ring ?? 0,
        x: mid[0] + t[0], y: mid[1] + t[1], alive: 0, age: 0, species: 0, state: 0, speed: 0, pressure: 0, time: 0,
      };
      let part: Geometry = { ...geo, shapes: drawingOf(index) };
      const local = { ...ctx, children: [], element: { index, count: copies.length } };
      for (const child of nested) part = applyFor(child, part, element, local, ctx.expressions);
      // Pointing out: its own foot (the bottom of the copy as changed) on the sphere.
      const dir = dirs[index];
      if (dir && part.shapes.length) {
        const b = boundsOf(part), m = c.m, foot = apply(m, lying ? [b.x - mid[0], 0, 0] : [0, b.y + b.height - mid[1], 0]);
        c.t = [0, 1, 2].map((i) => dir[i]! - foot[i]! + (c.off?.[i] ?? 0)) as Vec3;
      }
      return part.shapes;
    }) : null;
    const v: SolidView = { ...own, pivot: mid, distance: own.distance * across };
    // One drawing alike in every copy, or a Random Instance's for the renderer: a solid with no thickness, whole.
    if (!cards && !nested.length) {
      const drawings = new Map<Geometry, number[]>();
      copies.forEach((_, k) => { const s = sources?.[k] ?? geo, own = s.shapes.length ? s : geo; drawings.set(own, [...(drawings.get(own) ?? []), k]); });
      const flat = drawings.size === 1 || ctx.solids ? [...drawings].map(([drawing, ks]) => ({ drawing, ks, faces: drawing.solid3d || drawing.cards3d ? null : flatFaces(drawing) })) : [];
      if (flat.length && flat.every((one) => one.faces)) {
        const { rotateX: _x, rotateY: _y, rotateZ: _z, perspective: _p, shade: _s, ...placing } = p;
        const where = JSON.stringify([placing, seenTarget, ctx.perElement ? copies.map((c) => c.ring).join() : 0, ctx.bounds]);
        const models = flat.map(({ drawing, ks, faces }) => {
          const kept = sources ? undefined : placedFlat.get(faces!);
          let placed = kept?.where === where ? kept.copies : undefined;
          if (!placed) {
            const b = drawing === geo ? null : boundsOf(drawing), from: Vec2 = b ? [b.x + b.width / 2, b.y + b.height / 2] : mid, at: number[] = [];
            const places = ks.map((k) => {
              const { m, t } = copies[k]!, back = apply(m, [from[0], from[1], 0]);
              for (const r of [0, 1, 2]) at.push(m[r * 3]!, m[r * 3 + 1]!, m[r * 3 + 2]!, t[r]! + (r < 2 ? mid[r as 0 | 1] : 0) - back[r]!);
              return { ...(flat.length > 1 ? { id: k } : {}), ...cellOf(copies[k]!) };
            });
            placed = { at, places };
            if (!sources) placedFlat.set(faces!, { where, copies: placed });
          }
          return showSolid(geo.viewBox, { flat: true, ...(flatly ? { held: true } : {}), faces: faces!, copies: placed, view: own, seen: v, shade: p.shade, size: base }, ctx.light, !!ctx.solids);
        });
        if (models.length === 1) return { ...geo, ...models[0]! };
        if (models.every((one) => isOneSolid(one))) return { ...geo, shapes: models.flatMap((one) => one.shapes), solid3d: undefined, solids3d: models.map((one) => one.solid3d!) };
      }
    }
    const before = cards ? Math.max(0, ...cards.cards.map((c) => c.copy)) + 1 : 1;
    const placedCards: CardModel['cards'] = copies.flatMap((c, index) =>
      (cards?.cards ?? (parts?.[index] ?? geo.shapes).map((shape): CardModel['cards'][number] => ({ shape, m: I3, t: [0, 0, 0], copy: 0 }))).map((k) => {
        const t = apply(c.m, k.t);
        return { shape: k.shape, m: mul(c.m, k.m), t: [t[0] + c.t[0], t[1] + c.t[1], t[2] + c.t[2]] as Vec3, copy: index * before + k.copy, ...cellOf(hasCell(c) ? c : k) };
      }));
    const shapes = drawCards(placedCards, mid, v, ctx.light, p.shade, geo.viewBox);
    return { ...geo, shapes, cards3d: { shapes, cards: placedCards, mid, view: own, size: base, seen: v, shade: p.shade } };
  },
});

/** Cards in space (`CardModel`'s) seen by `v`, lit as they face, drawn from the furthest to the nearest. */
export function drawCards(placedCards: CardModel['cards'], mid: Vec2, v: SolidView, light: ResolvedLight | undefined, shade: number, viewBox: Geometry['viewBox']): Shape[] {
  return cardItems(placedCards, mid, v, light, shade, viewBox).map((x) => x.shape);
}

/**
 * The cards drawn, each with its depth (nearer: larger), from the furthest to the nearest (see `faceItems`), and its
 * middle before it is seen, and `plane` three points of its plane as seen. `grown`: how much larger its view shows it (its strokes too). `place`: where a point of theirs is in front of the camera, if `v` doesn't say it.
 */
export function cardItems(placedCards: CardModel['cards'], mid: Vec2, v: SolidView, light: ResolvedLight | undefined, shade: number, viewBox: Geometry['viewBox'], place: (q: Vec3) => Vec3 = (q) => turned(v, q), grown = grownBy(v)): { depth: number; shape: Shape; centre: Vec3; plane: Vec3[] }[] {
  const lightOf = lighting(light, shade, v.pivot);
  const bulb = light?.type === 'bulb';
  const placed: { depth: number; shape: Shape; centre: Vec3; plane: Vec3[] }[] = placedCards.map((card) => {
    const at = (q: Vec2): Vec3 => {
      const s = apply(card.m, [q[0] - mid[0], q[1] - mid[1], 0]);
      return place([s[0] + mid[0] + card.t[0], s[1] + mid[1] + card.t[1], s[2] + card.t[2]]);
    };
    const centre = at(mid);
    const scale = v.distance / Math.max(v.distance - centre[2], v.distance * 0.05);
    const seen = (q: Vec2) => projected(v, at(q));
    const shape = card.shape;
    const subpaths: SubPath[] = shape.subpaths.map((sp) => ({ ...sp, start: seen(sp.start), segs: sp.segs.map((s) => ({ ...s, c1: seen(s.c1), c2: seen(s.c2), p: seen(s.p) })) }));
    const style = { ...shape.style };
    const w = Number(style['stroke-width']);
    if (style['stroke-width'] !== undefined && Number.isFinite(w)) style['stroke-width'] = String(w * scale * grown * scaleOf(card.m));
    // Lit as it faces (seen from behind, its back: the same drawing, lit from that side).
    const o = place([mid[0], mid[1], 0]), f = place(apply(card.m, [0, 0, 1]).map((x, i) => x + [mid[0], mid[1], 0][i]!) as Vec3);
    let normal = unit([f[0] - o[0], f[1] - o[1], f[2] - o[2]]);
    if (normal[2] < 0) normal = [-normal[0], -normal[1], -normal[2]];
    let gradients = shape.gradients;
    for (const key of ['fill', 'stroke'] as const) {
      const own = style[key] && style[key] !== 'none' ? parseColor(style[key]!) : null;
      if (!own) continue;
      style[key] = lightOf(normal, own, centre).hex;
      // A bulb lights the card unevenly: its corners' light, as a gradient across it.
      if (bulb && key === 'fill') {
        const b = boundsOf({ viewBox, shapes: [shape] });
        const corners: Vec2[] = [[b.x, b.y], [b.x + b.width, b.y], [b.x + b.width, b.y + b.height], [b.x, b.y + b.height]];
        const g = shadeGradient(corners.map(seen), corners.map((q) => lightOf(normal, own, at(q)).rgb), own[3]!);
        if (g) { style.fill = `url(#${g.id})`; gradients = [...(gradients ?? []), g]; }
      }
    }
    const r = v.distance * 0.1;
    return { depth: centre[2], plane: [centre, at([mid[0] + r, mid[1]]), at([mid[0], mid[1] + r])], centre: [mid[0] + card.t[0], mid[1] + card.t[1], card.t[2]], shape: { ...shape, subpaths, style, ...(gradients ? { gradients } : {}), clone: card.copy, ...cellTags(card) } };
  });
  // (Stable: a copy's own shapes keep their order.)
  placed.sort((a, b) => a.depth - b.depth);
  return placed;
}
