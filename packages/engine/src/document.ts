import { isOneSolid, MOST_LAMPS, solidBatchOf, type Lamp } from './solidshape';
import { parseColor } from './color';
import { resolveParams } from './modifier';
import { cardsOf } from './solidflat';
import { SOLID_BENDERS } from './in3d';
// Scene: several objects and groups, each with its own effect stack and placement.

import { targetSpace, type TargetSpace } from './spacewalls';
import { rng } from './random';
import { interaction } from './interaction';
import { transformForce, transformPins, transformWinds, bounds, centroid, heightKey, isPendingCopy, mapPoints, movePlacedCopy, placeInstance, withTags, type Bounds, type FilterDef, type FilterStep, type Geometry, type Shape, type ShapeLocal, type Vec2 } from './geometry';
import { hasPercent } from './units';
import { importSVG } from './importer';
import { fontsOf, fontsVersion, hasFont, loadFont } from './fonts';
import { picturesVersion } from './brightness';
import { buildShape, shapeRegistry } from './shapes';
import { apply, IDENTITY, invert, multiply, rotateScale, translate, type Mat } from './matrix';
import { findModifier, orientAngles, sampleScene, trackValue } from './animation';
import type { FilterChain, ModifierInstance, StackRefs, StepMemo } from './engine';
import type { HistoryLookup, InputLookup, SceneSpace, TrailLookup } from './modifier';
import { hidesSelf, withNeighbours } from './neighbours';
import { filterRef, gradientDefs, styleAttrs, toPathData, toSVG } from './render';
import { mapHref } from './modifiers/filters';
import { blurMap, flatAt, floorGrid, horizonOf, type FloorGrid, inSpace, seenIn, spaceOf, throughSpace, type Space, type Standing } from './space3d';
import { resolveLight } from './expression';
import {
  type BlendMode,
  type GroupNode,
  type NodeBase,
  type Placement,
  type Scene,
  type SceneNode,
  type CameraNode,
  type SceneV1,
} from './scene';

// The shape of a scene lives in its own module (scene.ts), with nothing of the engine: whoever only
// reads a scene doesn't need to bring the motor along.
/** Objects a filter reads as a map, painted for it (Displace › Map › Object; Reaction's zones). */
function mapSourcesOf(type: string, q: Record<string, unknown> | undefined): string[] {
  if (!q) return [];
  if (type === 'displace') return q.from === 'object' && typeof q.source === 'string' && q.source ? [q.source] : [];
  if (type === 'relief') return q.height === 'object' && typeof q.source === 'string' && q.source ? [q.source] : [];
  if (type === 'lift') return q.from === 'object' && typeof q.source === 'string' && q.source ? [q.source] : [];
  if (type === 'reaction') return Array.isArray(q.zones) ? q.zones.filter((id): id is string => typeof id === 'string' && !!id) : [];
  return [];
}

export * from './scene';

export const DEFAULT_PLACEMENT: Placement = { x: 0, y: 0, scale: 1, rotation: 0 };


/** Walks the tree: each node with its parent. */
export function* walkNodes(nodes: SceneNode[], parent: SceneNode | null = null): Generator<{ node: SceneNode; parent: SceneNode | null }> {
  for (const node of nodes) {
    yield { node, parent };
    if (node.children?.length) yield* walkNodes(node.children, node);
  }
}

export interface NodeInfo {
  id: string;
  kind: 'object' | 'shape' | 'group' | 'instance' | 'effector' | 'camera';
  /** Reference box of the node's effects (fractions), in its local coordinates. */
  bounds: Bounds;
  /**
   * The box each effect of its stack measures on (by id), if not `bounds`: after a Clone or a
   * Mirror, the ones below measure on what those generate.
   */
  refs?: StackRefs;
  /** From the node's local coordinates to document coordinates. */
  matrix: Mat;
  /** Box of the node's result, already in the document (to select it). */
  box: Bounds;
  /** In a layer with a 3D camera: both as they are in the layer, before the camera. */
  placed?: { matrix: Mat; box: Bounds };
  /** Objects and shapes: the local point placed at (x, y) and the transform centre the engine used (local). */
  origin?: Vec2;
  pivot?: Vec2;
}

export interface DocumentResult {
  geometry: Geometry;
  diagnostics?: { code: string; effectId?: string; message: string; count?: number }[];
  /** The result of a node (with its effects), in the document; without its opacity or blend. */
  geometryOf(id: string): Geometry | null;
  /** What a node's stack produced, in the node's own coordinates (before its placement). */
  resultOf(id: string): Geometry | null;
  /** The source of each object, placed in the document (to show it as a ghost). */
  sources: Geometry;
  nodes: Map<string, NodeInfo>;
  /** The effects' guides (Bones' chain), in document coordinates; computed when first asked. */
  guides?(): import('./guides').EffectGuide[];
}

/**
 * Containers that do nothing with nothing in them: off until they hold an effect, so they take no solid or batch of
 * copies apart. (An empty Field passes its weight on, and an empty Range marks the letters it selects.)
 */
const IDLE_EMPTY = new Set(['each', 'step', 'stagger', 'event', 'oscillate', 'wiggle', 'pulse', 'shake', 'keepbounds']);
const idle = (inst: ModifierInstance): boolean => inst.enabled !== false && IDLE_EMPTY.has(inst.type) && !inst.children?.some((c) => c.enabled !== false);
const idled = (stack: ModifierInstance[]): ModifierInstance[] => (stack.some(idle) ? stack.map((inst) => (idle(inst) ? { ...inst, enabled: false } : inst)) : stack);

/** Effects that only move a drawing and can run apart, after the rest of its stack (see the tail in evalNode). */
const TAIL_TYPES = new Set(['transform', 'rotate3d']);

/**
 * A stack split at its trailing run of Transform / Transform 3D: `tail` is that run (empty if it doesn't end in
 * one), `head` the rest. Effects that don't touch the geometry (`passive`: filters and masks, which apply after
 * everything wherever they are) don't break the run: a Transform followed by a Shadow is still a tail.
 */
export function splitTail(stack: ModifierInstance[], passive: (inst: ModifierInstance) => boolean = () => false): { head: ModifierInstance[]; tail: ModifierInstance[] } {
  let i = stack.length;
  while (i > 0 && (passive(stack[i - 1]!) || (TAIL_TYPES.has(stack[i - 1]!.type) && !stack[i - 1]!.children?.length))) i--;
  const tail = stack.slice(i).filter((inst) => !passive(inst));
  if (!tail.length) return { head: stack, tail };
  return { head: [...stack.slice(0, i), ...stack.slice(i).filter(passive)], tail };
}

/** The effects that make a solid, and those after which it is still one. */
const SOLID_MAKERS = new Set(['extrude', 'revolve', 'polyhedron', 'inflate', 'mesh']), SOLID_KEEPERS = new Set(['bevel', 'texture', 'relief', 'imagefill', 'marble', 'material', 'opacity', 'color', 'crack', 'clone3d', 'randomseed', 'rotate3d', 'gravity', ...SOLID_BENDERS]);
/** …and those that move, size or colour each copy of it whole, and what holds them. */
const SOLID_MOVERS = new Set(['transform', 'tint', 'arrange', 'each', 'step', 'range', 'field', 'stagger']);

export const placementOf = (n: NodeBase): Placement => ({ ...DEFAULT_PLACEMENT, ...n.transform });

/**
 * A node's matrix: rotates and scales around its pivot, and its origin (by default, the centre of its box)
 * ends up at (x, y) + `anchor`.
 */
function placementMatrix(p: Placement, ref: Bounds, anchor: [number, number], origin: Vec2 = centerOf(ref)): Mat {
  // With the pivot off-centre, the anchor moves the same: with no rotation or scale, the node doesn't move.
  const c = origin;
  const pv = pivotPoint(ref, p.pivot);
  const a: [number, number] = [anchor[0] + pv[0] - c[0], anchor[1] + pv[1] - c[1]];
  return multiply(translate(a[0] + p.x, a[1] + p.y), multiply(linearOf(p), translate(-pv[0], -pv[1])));
}

/** The linear part of the placement: rotation, scale, stretch and flip. */
export const linearOf = (p: Placement): Mat => multiply(rotateScale(p.rotation, p.scale), [(p.flipX ? -1 : 1) * (p.stretch?.[0] ?? 1), 0, 0, (p.flipY ? -1 : 1) * (p.stretch?.[1] ?? 1), 0, 0]);

/** The pivot in the node's local coordinates. */
export const pivotPoint = (ref: Bounds, pivot: [number, number] | undefined): [number, number] => {
  const [fx, fy] = pivot ?? [0.5, 0.5];
  return [ref.x + fx * ref.width, ref.y + fy * ref.height];
};

/**
 * A child's element key in its group: the element times 10000 plus the key inside it (a copy of a Clone).
 * A key that already comes from a nested group (≥ 10000) would collide with a sibling's that way (child 0's
 * second grandchild with child 1), so it is mixed into a range of its own instead.
 */
const elementKey = (element: number, inner: number): number => {
  if (inner < 10000) return element * 10000 + inner;
  let h = Math.imul(element + 1, 0x9e3779b1) ^ 0x85ebca6b;
  h = Math.imul(h ^ (inner >>> 0), 0xc2b2ae35) ^ Math.floor(inner / 4294967296);
  h = Math.imul(h ^ (h >>> 15), 0x27d4eb2f);
  return 1e10 + ((h ^ (h >>> 13)) >>> 0) * 1000 + (Math.floor(inner) % 1000);
};

/** A shape with its object and where it comes from (ShapeLocal) said; a placed copy said the same as last time is the same one. */
const taggedCopies = new WeakMap<Shape, Shape>();
const tagCopy = (shape: Shape, node: string, local: ShapeLocal | undefined): Shape => {
  const had = taggedCopies.get(shape), was = had?.local;
  if (had && had.node === node && isPendingCopy(shape) && (local ? was && was.shape === local.shape && (was.tail === local.tail || (!was.tail.length && !local.tail.length)) && was.matrix.every((v, i) => v === local.matrix[i]) && was.bounds.x === local.bounds.x && was.bounds.y === local.bounds.y && was.bounds.width === local.bounds.width && was.bounds.height === local.bounds.height : !was)) return had;
  const out = withTags(shape, { node, local });
  if (isPendingCopy(out)) taggedCopies.set(shape, out);
  return out;
};

/** A shape object's drawings with other values of its own (Shape in Each, Field…), by the object's and those. */
const rebuilds = new Map<string, Map<string, Geometry>>();

/** What a drawing became under a matrix the last time: the same drawing moved the same way is not moved again. */
const movedGeos = new WeakMap<Geometry, { shapes: Shape[]; m: Mat; out: Geometry }>();
export const transformGeo = (geo: Geometry, m: Mat): Geometry => {
  if (m.every((v, i) => v === IDENTITY[i])) return geo;
  const kept = movedGeos.get(geo);
  if (kept && kept.shapes === geo.shapes && kept.m.every((v, i) => v === m[i])) return kept.out;
  const out = transformGeoNow(geo, m);
  movedGeos.set(geo, { shapes: geo.shapes, m: [...m] as Mat, out });
  return out;
};
/**
 * The same per copy, for drawings of thousands where a few change each frame (a lens passing over a grid): a placed
 * copy that comes in as it was gives the very same one, its box too.
 */
const movedCopies = new WeakMap<Shape, { m: Mat; out: Shape }>(), copyBoxes = new WeakMap<Shape, { m: Mat; box: Bounds }>();
const sameMat = (a: Mat, b: Mat) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3] && a[4] === b[4] && a[5] === b[5];
const transformGeoNow = (geo: Geometry, m: Mat): Geometry => {
  // (Placed copies whose points nobody has read stay so: only their matrix moves.)
  const known = geo.shapes.map((shape) => { const had = movedCopies.get(shape); return had && isPendingCopy(shape) && sameMat(had.m, m) ? had.out : null; });
  const placedCopies = geo.shapes.map((shape, i) => known[i] ?? movePlacedCopy(shape, m));
  const moved = placedCopies.some(Boolean)
    ? { ...geo, shapes: geo.shapes.map((shape, i) => placedCopies[i] ?? mapPoints({ ...geo, shapes: [shape] }, ([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]).shapes[0]!) }
    : mapPoints(geo, ([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
  const fixed = [...m] as Mat;
  moved.shapes = moved.shapes.map((shape, i) => {
    if (known[i]) return known[i]!;
    let out = placedCopies[i] ?? placeInstance(shape, m);
    if (shape.imageFill || shape.texture || shape.relief) out = withTags(out, { patternTransform: multiply(m, shape.patternTransform ?? IDENTITY) });
    else if (shape.materialTransform) out = withTags(out, { materialTransform: multiply(m, shape.materialTransform) });
    if (shape.local) out = withTags(out, { local: { ...shape.local, matrix: multiply(m, shape.local.matrix) } });
    if (shape.force) out = withTags(out, { force: transformForce(shape.force, m) });
    if (shape.walls) out = withTags(out, { walls: transformGeo(shape.walls, m) });
    if (shape.pins) out = withTags(out, { pins: transformPins(shape.pins, m) });
    if (shape.wind) out = withTags(out, { wind: transformWinds(shape.wind, m) });
    if (shape.impulse) {
      const [x, y] = shape.impulse.velocity;
      const pin = shape.impulse.pin;
      out = withTags(out, { impulse: { ...shape.impulse, velocity: [m[0] * x + m[2] * y, m[1] * x + m[3] * y], spin: shape.impulse.spin * (m[0] * m[3] - m[1] * m[2] < 0 ? -1 : 1), ...(pin ? { pin: [m[0] * pin[0] + m[2] * pin[1] + m[4], m[1] * pin[0] + m[3] * pin[1] + m[5]] as Vec2 } : {}) } });
    }
    if (placedCopies[i]) movedCopies.set(geo.shapes[i]!, { m: fixed, out });
    return out;
  });
  return moved;
};

/** The box of the drawing with `m` applied: the same as `bounds(transformGeo(geo, m))`, without
 *  building the transformed drawing (this runs per node and per pass, and the drawing can be big). */
const movedBoxes = new WeakMap<Geometry, { shapes: Shape[]; m: Mat; box: Bounds }>();
const boundsOf = (geo: Geometry, m: Mat): Bounds => {
  if (m.every((v, i) => v === IDENTITY[i])) return bounds(geo);
  // (The same drawing under the same matrix as the last time: measured already.)
  const kept = movedBoxes.get(geo);
  if (kept && kept.shapes === geo.shapes && kept.m.every((v, i) => v === m[i])) return { ...kept.box };
  const box = boundsOfNow(geo, m);
  movedBoxes.set(geo, { shapes: geo.shapes, m: [...m] as Mat, box });
  return { ...box };
};
const boundsOfNow = (geo: Geometry, m: Mat): Bounds => {
  const fixed = [...m] as Mat;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x: number, y: number) => {
    const tx = m[0] * x + m[2] * y + m[4];
    const ty = m[1] * x + m[3] * y + m[5];
    if (tx < x0) x0 = tx;
    if (ty < y0) y0 = ty;
    if (tx > x1) x1 = tx;
    if (ty > y1) y1 = ty;
  };
  for (const shape of geo.shapes) {
    // (A placed copy whose points nobody has read: the box of its drawing under its matrix, kept per drawing.)
    const had = copyBoxes.get(shape), same = had && isPendingCopy(shape) && sameMat(had.m, m) ? had.box : null;
    const placed = same ? null : movePlacedCopy(shape, m);
    if (same || placed) {
      const b = same ?? bounds({ viewBox: geo.viewBox, shapes: [placed!] });
      if (!same) copyBoxes.set(shape, { m: fixed, box: b });
      if (b.width > 0 || b.height > 0) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.width); y1 = Math.max(y1, b.y + b.height); }
      continue;
    }
    for (const sp of shape.subpaths) {
      add(sp.start[0], sp.start[1]);
      for (const s of sp.segs) {
        add(s.c1[0], s.c1[1]);
        add(s.c2[0], s.c2[1]);
        add(s.p[0], s.p[1]);
      }
    }
  }
  if (x0 === Infinity) return { x: 0, y: 0, width: 0, height: 0 };
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
};

/** The node's blend on its shapes; one a shape already has (from a child) wins. */
const withBlend = (shapes: Shape[], blend: BlendMode | undefined): Shape[] =>
  !blend || blend === 'normal' ? shapes : shapes.map((s) => (s.style['mix-blend-mode'] ? s : { ...s, style: { ...s.style, 'mix-blend-mode': blend } }));

const withOpacity = (shapes: Shape[], opacity: number | undefined): Shape[] => {
  if (opacity === undefined || opacity >= 1) return shapes;
  return shapes.map((s) => ({ ...s, style: { ...s.style, opacity: String(Number(s.style.opacity ?? 1) * Math.max(0, opacity)) } }));
};

const centerOf = (b: Bounds): [number, number] => [b.x + b.width / 2, b.y + b.height / 2];

const union = (boxes: Bounds[]): Bounds => {
  const real = boxes.filter((b) => b.width > 0 || b.height > 0);
  if (!real.length) return { x: 0, y: 0, width: 0, height: 0 };
  const x0 = Math.min(...real.map((b) => b.x));
  const y0 = Math.min(...real.map((b) => b.y));
  const x1 = Math.max(...real.map((b) => b.x + b.width));
  const y1 = Math.max(...real.map((b) => b.y + b.height));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
};

export interface DocumentEvaluator {
  evaluate(scene: SceneV1, past?: PastScenes): DocumentResult;
}

/**
 * The scene at other times, for effects that read their past (`history`): `at(t)` evaluates it at scene time
 * `t` (with their stacks cut before them) and gives the result and the scene as evaluated; `key`, the scene
 * apart from the time.
 */
export interface PastScenes {
  key(): string;
  /** The key apart from nodes born at runtime (`since`): what a running simulation lives under. */
  scope(): string;
  at(t: number): { doc: DocumentResult; scene: SceneV1 } | null;
}

/** Geometry of another node, already in the coordinates of the stack asking for it (or null if not known yet). */
/** Marks a reference that sees the other object's paint as well as its drawing (see TargetLookup). */
const PAINTED = '\u0001';
/** An object's drawing as it comes into one of its effects, as a reference (`TargetLookup.input`). */
export const inputRef = (id: string, effect: string): string => `${id}\u0002${effect}`;

/**
 * `paint`: the one asking copies the other's paint (Object Fill), so a change of colour alone counts as a change
 * (for the others, only the drawing and where it is count).
 */
export type TargetLookup = ((id: string, paint?: boolean) => Geometry | null) & {
  /**
   * A fingerprint of what the lookup would give for `id`, without building it, registered as a dependency the
   * same as a lookup: a stack step that looked at other objects is reused while their fingerprints don't change.
   */
  fingerprint?: (id: string, paint?: boolean) => number;
  /**
   * The object `id` made again with every Seed of its effects moved by `salt` (one per copy, each its own:
   * Color › Random, Noise…), in the same coordinates as the lookup; null if its effects have no seed (then it is
   * the same as the lookup's).
   */
  variant?: (id: string, salt: number) => Geometry | null;
  /** The object `id` as it comes into its effect `effect` (an Intersection's, linked): see InputLookup. */
  input?: InputLookup;
  /** How near the object `id` stands, and its faces when it is a solid (see spacewalls.ts). */
  space?: (id: string) => TargetSpace | null;
};

/**
 * Evaluates the tree. `runStack` applies a stack to a geometry with its reference box;
 * objects cache their imported source and the result of their stack.
 *
 * Effects that use another object (Clone on an object, Path Wrap…): a first pass without them
 * and, if any asked, another one with what came out of the first. Those nodes are not cached.
 */
export function createDocumentEvaluator(
  runStack: (geo: Geometry, stack: ModifierInstance[], ref: Bounds, resolution: number, target?: TargetLookup, memo?: StepMemo, refs?: StackRefs, trail?: TrailLookup, history?: (inst: ModifierInstance) => HistoryLookup | undefined, rebuild?: (params: Record<string, number>, weight?: number, from?: Record<string, number>) => Geometry | null, alternatives?: { sources: Geometry[]; seed: number }) => Geometry,
  filtersOf: (stack: ModifierInstance[]) => FilterChain | null = () => null,
  options: {
    trails?: boolean;
    maskOf?: (stack: ModifierInstance[]) => { source: string; mode: string; invert: boolean; whole?: boolean } | null;
    /** Shortens every stack (to evaluate the past of effects with `history`: up to right before them). */
    cut?: (stack: ModifierInstance[]) => ModifierInstance[];
    /** Gives each shape its `local` (see ShapeLocal): for renderers that place shapes themselves. */
    locals?: boolean;
    /** Effects that leave the geometry as it is (filters, masks): see splitTail. */
    passive?: (inst: ModifierInstance) => boolean;
    /** A stack with every Seed moved by `salt`, or null if it has none (see TargetLookup.variant). */
    reseed?: (stack: ModifierInstance[], salt: number) => ModifierInstance[] | null;
    /** The values of an effect's parameters that name other objects (its `node` and `nodes` parameters). */
    references?: (inst: ModifierInstance) => unknown[];
  } = {},
): DocumentEvaluator {
  const maskOf = options.maskOf ?? (() => null);
  // Trails (Trace): the scene evaluated at earlier times, with another evaluator (without trails, so it
  // doesn't loop). Results are kept per time (on a fixed grid of times): while playing, each frame only
  // computes the new time. Cleared when anything but the time changes.
  const withTrails = options.trails !== false;
  // Trail history: the centre of every observed object, frame by frame.
  //
  // Trails used to be drawn by evaluating the scene again at past times (a full evaluation per
  // sample): in a complex scene that froze the page at the start (45 evaluations on the first
  // frame). Now a trail is drawn from what the engine has already seen: the path is recorded
  // while playing, at no cost.
  const history = new Map<string, { t: number; p: Vec2 }[]>();
  const traced = new Set<string>();
  // "Unwrapped" time: when the animation starts over, time keeps growing, so a trail can follow
  // the path across the loop.
  let lastAt: number | undefined;
  let wraps = 0;
  // The scene's signature (without time): when it changes, the history is no longer valid.
  let sceneKey = '';

  // Each node's source (imported SVG or primitive), by its own key: not rebuilt when only its effects
  // change. And what its stack produces, step by step (see runStack).
  const sources = new Map<string, { key: string; geo: Geometry }>();
  const memos = new Map<string, StepMemo>();
  const memoOf = (id: string) => {
    let m = memos.get(id);
    if (!m) memos.set(id, (m = { steps: [] }));
    return m;
  };
  // `deps`: for the ones that use another object, a fingerprint of what they saw of each (its geometry and
  // where both were). While it doesn't change, the result holds: touching something else doesn't redo it.
  const cache = new Map<string, { key: string; source: Geometry; result: Geometry; dynamic: boolean; deps: [string, number][]; refs: StackRefs; volatile?: boolean; drafted?: boolean }>();
  // Each object made again with its Seeds moved (TargetLookup.variant), and what it gave per salt while its entry holds.
  const remakes = new Map<string, (salt: number) => Geometry | null>();
  const remade = new WeakMap<object, Map<number, Geometry | null>>();
  const groupCache = new Map<string, { key: string; result: Geometry; refs: StackRefs }>();
  const groupInputs = new Map<string, { key: string; geo: Geometry }>();
  let liveSources = 0;
  /** What came out last time (matrix and geometry of each node): the first pass starts from there. */
  let last = new Map<string, { world: Mat; geo: Geometry; own?: Geometry; refs?: StackRefs }>();

  function evaluate(authored: SceneV1, past?: PastScenes): DocumentResult {
    const scene = withNeighbours(authored);
    const resolution = scene.resolution ?? 0.01;
    // Unwrapped time: when the animation starts over (the loop), time keeps growing, so a trail
    // can follow the path across the lap. A jump back that is not the loop (the user dragging
    // the timeline) does not count.
    if (scene.at !== undefined) {
      const d = scene.animation?.duration ?? 0;
      const isLoop = d > 0 && lastAt !== undefined && lastAt >= d * 0.9 && scene.at <= d * 0.1;
      if (lastAt !== undefined && scene.at < lastAt - 1e-6 && isLoop) wraps += d;
      lastAt = scene.at;
    }
    const unwrappedAt = (scene.at ?? 0) + wraps;
    const seen = new Set<string>();
    const byId = new Map<string, SceneNode>();
    const ancestorLinear = new Map<string, Mat>();
    // The composition each node is drawn in (its nearest composition group), for what measures its document.
    const compositionOf = new Map<string, SceneNode>();
    const parentOf = new Map<string, SceneNode>();
    // Auto-orient (a position track's `orient`): extra rotation along the path, at this time.
    const orients = orientAngles(scene);
    // Each top-level object's camera view (a layer's own camera; without layers, the scene's), when it moves anything.
    const views = camerasOf(scene);
    // …or the 3D space it opens (see space3d.ts): what stands in it, and where each object is seen.
    const spaces = spacesOf(scene);
    const standing = new Map<string, Standing>(), seenAt = new Map<string, Shape[]>();
    const zOf = (id: string): number => { let z = 0; for (let n = byId.get(id); n; n = parentOf.get(n.id)) z += Number(n.transform?.z) || 0; return z; };
    const reparentAll = (node: SceneNode, m: Mat) => {
      const info = nodes.get(node.id);
      if (info) { info.matrix = multiply(m, info.matrix); info.box = transformBox(info.box, m); }
      for (const c of node.children ?? []) reparentAll(c, m);
    };
    const placed = (n: SceneNode) => {
      const p = placementOf(n), turn = orients.get(n.id);
      return turn === undefined ? p : { ...p, rotation: p.rotation + turn };
    };
    for (const { node, parent } of walkNodes(scene.objects)) {
      byId.set(node.id, node);
      ancestorLinear.set(node.id, parent ? multiply(ancestorLinear.get(parent.id) ?? IDENTITY, linearOf(placed(parent))) : IDENTITY);
      const composition = parent && (parent.kind === 'group' && parent.composition ? parent : compositionOf.get(parent.id));
      if (composition) compositionOf.set(node.id, composition);
      if (parent) parentOf.set(node.id, parent);
    }
    const broken = brokenInstances(byId);
    // For trails: the scene without the time (animated values at their value at 0), as the cache key.
    // When the scene changes, the history of the trails is stale: it is cleared.
    let pastBase: SceneV1 | null = null;
    const baseScene = () => {
      if (pastBase) return pastBase;
      const { at: _at, ...rest } = scene;
      pastBase = rest as SceneV1;
      // The live pointer and runtime values change every frame of Play, not the scene.
      const key = JSON.stringify(sampleScene({ ...pastBase, pointer: undefined, runtime: undefined, pokes: undefined, bursts: undefined, drags: undefined, sweeps: undefined }, 0), (k, v) => (k === 'at' ? undefined : v));
      if (key !== sceneKey) {
        sceneKey = key;
        history.clear();
        lastAt = undefined;
        wraps = 0;
      }
      return pastBase;
    };
    // What Effectors add to each node (at the end of its stack, in scene order).
    const extra = effectorStacks(scene, byId);
    const stackOf = (node: SceneNode) => {
      const more = extra.get(node.id);
      const own = node.stack ?? [];
      const all = idled(more ? [...own, ...more] : own);
      return options.cut ? options.cut(all) : all;
    };
    // Nodes inside a group with Physics (its whole stack, also when the past is evaluated with it cut): their
    // Gravity doesn't simulate on its own, it hands its pull and floor to that Physics.
    const inWorld = new Set<string>();
    // Clicks on bodies (Play), by the node clicked: the group's Physics finds them on that body's shapes.
    const pokesOf = new Map<string, { at: number; dir: Vec2; body?: string }[]>();
    for (const poke of scene.pokes ?? []) pokesOf.set(poke.node, [...(pokesOf.get(poke.node) ?? []), { at: poke.at, dir: poke.dir, ...(poke.body ? { body: poke.body } : {}) }]);
    const dragsOf = new Map<string, { id: number; points: { at: number; x: number; y: number }[]; end?: number; body?: string }[]>();
    for (const drag of scene.drags ?? []) dragsOf.set(drag.node, [...(dragsOf.get(drag.node) ?? []), { id: drag.id, points: drag.points, ...(drag.end !== undefined ? { end: drag.end } : {}), ...(drag.body ? { body: drag.body } : {}) }]);
    const burstsOf = new Map<string, { at: number; body?: string }[]>();
    for (const burst of scene.bursts ?? []) burstsOf.set(burst.node, [...(burstsOf.get(burst.node) ?? []), { at: burst.at, ...(burst.body ? { body: burst.body } : {}) }]);
    {
      const simulates = (node: SceneNode) => node.kind === 'group' && [...(node.stack ?? []), ...(extra.get(node.id) ?? [])].some((m) => m.type === 'physics' && m.enabled !== false);
      const mark = (nodes: SceneNode[], inside: boolean) => {
        for (const node of nodes) {
          if (inside) inWorld.add(node.id);
          if (node.children?.length) mark(node.children, inside || simulates(node));
        }
      };
      mark(scene.objects, false);
    }
    // Raster source objects used by Image Fill are assets by default. Keep their evaluated geometry
    // available to target lookups, but omit them from drawing and from a parent's physics input.
    // Objects something else looks at (an instance's source, an effect's target, a mask): their geometry has
    // readers besides the frame. Only looked for when a renderer may be left work (`locals`, see `final`).
    const shared = new Set<string>();
    if (options.locals) {
      const strings = (value: unknown) => {
        if (typeof value === 'string') { if (byId.has(value)) shared.add(value); }
        else if (Array.isArray(value)) value.forEach(strings);
        else if (value && typeof value === 'object') Object.values(value).forEach(strings);
      };
      // (Only the parameters that are references: an object called `grid` is not what a Clone's `mode: 'grid'` names.)
      const effects = (stack: ModifierInstance[]) => { for (const inst of stack) { strings(options.references ? options.references(inst) : inst.params); if (inst.children?.length) effects(inst.children); } };
      for (const node of byId.values()) {
        effects(stackOf(node));
        // (An instance with values of its own for its source's props makes the source again: it doesn't read what the source made.)
        if (node.kind === 'instance') strings([node.variant ? undefined : node.of, node.random?.targets, node.mouse?.target]);
      }
    }
    const imageFillSources = new Set<string>();
    const collectImageFillSources = (stack: ModifierInstance[]) => {
      for (const inst of stack) {
        const params = inst.params;
        if (inst.enabled !== false && inst.type === 'imagefill' && params?.hideSource !== false && typeof params?.source === 'string' && params.source)
          imageFillSources.add(params.source);
        if (inst.children?.length) collectImageFillSources(inst.children);
      }
    };
    for (const node of byId.values()) collectImageFillSources(stackOf(node));
    /**
     * An effect's input in the past: the node's result at that time, with the stack cut before it.
     * `used` is told when an effect asks for it (that node is then redone every time).
     */
    const historyFor = (nodeId: string, used?: () => void) =>
      past
        ? (inst: ModifierInstance): HistoryLookup => {
            used?.();
            return {
              key: `${past.key()}|${nodeId}|${inst.id}`,
              scope: `${past.scope()}|${nodeId}|${inst.id}`,
              now: scene.at ?? 0,
              fps: scene.animation?.fps ?? 30,
              duration: scene.animation?.duration ?? 0,
              at(t) {
                const then = past.at(t);
                const geo = then?.doc.resultOf(nodeId);
                if (!then || !geo) return null;
                // Its parameters then (the time of Physics, for instance), in that scene's node and effectors.
                const nodesThen = new Map<string, SceneNode>();
                for (const { node } of walkNodes(then.scene.objects)) nodesThen.set(node.id, node);
                const node = nodesThen.get(nodeId);
                const stackThen = node ? [...node.stack, ...(effectorStacks(then.scene, nodesThen).get(nodeId) ?? [])] : [];
                const matrix = then.doc.nodes.get(nodeId)?.matrix;
                return { geo, params: stackThen.find((m) => m.id === inst.id)?.params ?? inst.params ?? {}, ...(matrix ? { matrix } : {}) };
              },
            };
          }
        : undefined;
    /** From the previous pass: matrix and result (in the document) of each node. */
    let known = last;
    // Fingerprint of the geometry of each known node (computed once per pass).
    let prints = new Map<string, number>();
    const printOf = (id: string) => {
      let h = prints.get(id);
      if (h === undefined) prints.set(id, (h = known.has(id) ? hashGeo(known.get(id)!.geo) : -1));
      return h;
    };
    /** What `ownerId` sees of `id`: changes if the other changes or if either of them moves. */
    const depOf = (ownerId: string, ref: string) => {
      // (A reference marked PAINTED sees the other's paint too: for effects that copy it, as Object Fill.)
      const painted = ref.endsWith(PAINTED), id = painted ? ref.slice(0, -1) : ref;
      const owner = known.get(ownerId);
      const entering = id.indexOf('\u0002');
      if (entering >= 0) {
        const other = known.get(id.slice(0, entering)), into = other?.refs?.[id.slice(entering + 1)]?.input;
        return owner && other && into ? mix(mix(hashGeo(into), other.world), owner.world) : -1;
      }
      if (!owner || !known.has(id)) return -1;
      // (How much nearer it stands counts too.)
      const nearer = zOf(id) - zOf(ownerId), seen = mix(printOf(id), owner.world);
      const h = nearer ? Math.imul(seen ^ Math.round(nearer * 100), 16777619) | 0 : seen;
      return painted ? (Math.imul(h ^ paintMark(known.get(id)!.geo), 16777619) | 0) : h;
    };
    let nodes = new Map<string, NodeInfo>();
    let shapes: Shape[] = [];
    let lenses: { id: string; most: number; shapes: Shape[] }[] = [];
    let finalResults = new Map<string, Geometry>();
    let fx = new Map<string, FilterChain>();
    let innerFx = new Map<string, { chain: FilterChain; ref: Bounds; node: string }>();
    let masked = new Map<string, { source: string; mode: string; invert: boolean; whole?: boolean }>();
    // With locals: what each object's stack made before its trailing Transforms (see ShapeLocal), hidden ones too.
    const heads = new Map<string, { shapes: Shape[]; tail: ModifierInstance[]; bounds: Bounds }>();

    for (let passNo = 0; passNo < 3; passNo++) {
      nodes = new Map<string, NodeInfo>();
      const results = new Map<string, Geometry>();
      let asked = false;
      // What was asked in this pass, to know whether the next one is needed.
      const seenDeps: { owner: string; id: string; h: number }[] = [];
      const lookupFor = (ownerId: string, deps?: [string, number][]): TargetLookup => {
        const register = (id: string) => {
          asked = true;
          const h = depOf(ownerId, id);
          deps?.push([id, h]);
          seenDeps.push({ owner: ownerId, id, h });
          return h;
        };
        const look: TargetLookup = (id, paint) => {
          if (!id || id === ownerId) return null;
          register(paint ? id + PAINTED : id);
          const owner = known.get(ownerId);
          const t = known.get(id);
          if (!owner || !t) return null;
          // The same geometry seen from the same place is the same object: what is kept by it (an Arrange's moves,
          // a hash) holds from frame to frame while neither changes.
          const inverse = invert(owner.world), seen = lookedAt.get(t.geo);
          if (seen && seen.inverse.every((v, i) => v === inverse[i])) return seen.geo;
          const geo = transformGeo(t.geo, inverse);
          lookedAt.set(t.geo, { inverse, geo });
          return geo;
        };
        look.fingerprint = (id, paint) => (!id || id === ownerId ? -3 : register(paint ? id + PAINTED : id));
        look.space = (id) => {
          if (!id || id === ownerId) return null;
          register(id);
          const owner = known.get(ownerId), t = known.get(id);
          if (!owner || !t) return null;
          const w = owner.world;
          return targetSpace(t.own, multiply(invert(w), t.world), (zOf(id) - zOf(ownerId)) / (Math.sqrt(Math.abs(w[0] * w[3] - w[1] * w[2])) || 1));
        };
        look.input = (id, effect) => {
          if (!id || id === ownerId) return null;
          register(inputRef(id, effect));
          const owner = known.get(ownerId), other = known.get(id), box = other?.refs?.[effect];
          if (!owner || !other || !box?.input) return null;
          const matrix = multiply(invert(owner.world), other.world);
          return { geo: transformGeo(box.input, matrix), own: box.input, matrix, box };
        };
        look.variant = (id, salt) => {
          if (!id || id === ownerId) return null;
          register(id + PAINTED);
          const owner = known.get(ownerId), t = known.get(id), remake = remakes.get(id);
          if (!owner || !t || !remake) return null;
          const local = remake(salt);
          return local && transformGeo(local, multiply(invert(owner.world), t.world));
        };
        return look;
      };

      // Trails: oldest first, on a fixed grid of times; the last one, now.
      let usedTrail = false;
      const trailFor = (ownerId: string): TrailLookup | undefined =>
        withTrails
          ? (id, length, samples) => {
              usedTrail = true;
              traced.add(id);
              asked = true;
              const owner = known.get(ownerId);
              const now = known.get(id);
              // What was seen of the object (from the previous pass): if it changed in this one, another pass.
              seenDeps.push({ owner: ownerId, id, h: owner && now ? depOf(ownerId, id) : -2 });
              if (!owner || !now) return null;
              const toOwner = invert(owner.world);
              const local = (q: Vec2): [number, number] => apply(toOwner, q) as [number, number];
              const current = centroid(now.geo);
              const at = scene.at;
              if (at === undefined || !scene.animation || !current) return current ? [local(current)] : [];
              const n = Math.max(1, Math.min(240, Math.round(samples)));
              const out: [number, number][] = [];
              // The history: the object's centre at each past frame, with its time.
              const hist = history.get(id);
              const hp: { t: number; p: Vec2 }[] = [];
              if (hist) for (const h of hist) if (h.t <= unwrappedAt + 1e-6 && h.t >= unwrappedAt - length - 1e-6) hp.push(h);
              // Resampled to the requested density, interpolating between frames.
              if (!hp.length) return current ? [local(current)] : [];
              const t0 = Math.max(hp[0]!.t, unwrappedAt - length);
              for (let k = 0; k < n; k++) {
                const want = t0 + ((unwrappedAt - t0) * k) / Math.max(1, n - 1);
                let j = 0;
                while (j + 1 < hp.length && hp[j + 1]!.t < want) j++;
                const a = hp[j]!, b = hp[Math.min(j + 1, hp.length - 1)]!;
                const u = b.t > a.t ? Math.max(0, Math.min(1, (want - a.t) / (b.t - a.t))) : 0;
                out.push(local([a.p[0] + (b.p[0] - a.p[0]) * u, a.p[1] + (b.p[1] - a.p[1]) * u]));
              }
              out.push(local(current));
              return out;
            }
          : undefined;

      // Filters (shadow, blur…): their shapes go inside a group with the node's filter.
      fx = new Map();
      // Filters on part of the drawing (what is inside RGB Split): `@key` becomes `<node>--<key>`.
      innerFx = new Map();
      const adoptInner = (node: SceneNode, result: Geometry, shapes: Shape[]): Shape[] => {
        if (!result.inner) return shapes;
        const idOf = (key: string) => `${node.id}--${key}`;
        for (const [key, f] of Object.entries(result.inner)) innerFx.set(idOf(key), { ...f, node: node.id });
        return shapes.map((s) => (s.wrap?.some((w) => w.startsWith('@')) ? { ...s, wrap: s.wrap.map((w) => (w.startsWith('@') ? idOf(w.slice(1)) : w)) } : s));
      };
      // Masks: the whole object (with its filters) inside a <g mask>; the mask is built at the end.
      masked = new Map();
      heads.clear();
      const withMask = (node: SceneNode, shapes: Shape[]): Shape[] => {
        const m = maskOf(stackOf(node));
        if (!m || (m.whole && m.mode === 'shape') || !shapes.length || m.source === node.id) return shapes;
        const id = `${node.id}--mask`;
        masked.set(id, m);
        return shapes.map((s) => ({ ...s, wrap: [id, ...(s.wrap ?? [])] }));
      };
      const withFilters = (node: SceneNode, shapes: Shape[]): Shape[] => {
        // An instance also carries the original's filters (its shadow, its blur…).
        const of = node.kind === 'instance' && !broken.has(node.id) ? byId.get(node.of) : undefined;
        const f = filtersOf(of && of.kind !== 'group' ? [...stackOf(of), ...stackOf(node)] : stackOf(node));
        if (!f || !shapes.length) return shapes;
        fx.set(node.id, f);
        // (Placed copies stay so: their points aren't made just to say which filters wrap them.)
        return shapes.map((s) => withTags(s, { wrap: [node.id, ...(s.wrap ?? [])] }));
      };

      // The document box, centred on (x, y); without a document, 1000 × 1000 at the origin (as percentages).
      const doc = scene.document;
      const sceneFrame = doc ? { x: (doc.x ?? 0) - doc.width / 2, y: (doc.y ?? 0) - doc.height / 2, width: doc.width, height: doc.height } : { x: -500, y: -500, width: 1000, height: 1000 };
      // Returns the node's geometry in its parent's coordinates.
      // `direct`: what the node draws goes to the frame only moved (no group above it has effects).
      /** How many groups around the node being worked out are translucent or blended. */
      let seenThrough = 0;
      // What a 3D camera sees aslant is worked out here, point by point; only a Swarm or Particles with Depth may still be left
      // to the renderer, which places them in that space itself (see space3d.ts).
      let aslant = false;
      // (Whether the layer has a 3D camera at all: what falls in it falls straight down in that space.)
      let standing3d = false;
      const upright = (list: ModifierInstance[]) => (standing3d && list.some((inst) => inst.type === 'gravity') ? list.map((inst) => (inst.type === 'gravity' ? { ...inst, upright: true } : inst)) : list);
      const flies = (stack: readonly ModifierInstance[], solid = false) => {
        const on = stack.filter((m) => m.enabled !== false && !options.passive?.(m));
        // (And a solid, which goes whole: made by its stack, or one already, a 3D shape or a Random Instance of solids.)
        const made = !!on[0] && SOLID_MAKERS.has(on[0].type);
        if ((made || (solid && on.length > 0)) && on.slice(made ? 1 : 0).every((m) => SOLID_KEEPERS.has(m.type) || SOLID_MOVERS.has(m.type))) return true;
        const i = on.findIndex((m) => (m.type === 'swarm' || m.type === 'particles') && Number(m.params?.depth) > 0);
        return i >= 0 && on.slice(i + 1).every((m) => (on[i]!.type === 'swarm' ? ['color', 'arrange', 'stagger', 'range'] : ['wind', 'flow']).includes(m.type));
      };
      const isSeenThrough = (node: SceneNode) => (typeof node.opacity === 'number' && node.opacity < 1) || (!!node.blend && node.blend !== 'normal');
      const evalNode = (node: SceneNode, parentMatrix: Mat, direct = true): Shape[] => {
        seen.add(node.id);
        if (node.kind === 'effector' || (node.kind === 'instance' && node.mouse)) return [];
        if (node.kind === 'camera') {
          // A camera draws nothing: its frame is the document, placed as it is (see cameraView).
          const ref = docFrame(scene), m = placementMatrix(placed(node), ref, centerOf(ref));
          const world = multiply(parentMatrix, m);
          results.set(node.id, { viewBox: [0, 0, 0, 0], shapes: [] });
          nodes.set(node.id, { id: node.id, kind: 'camera', bounds: ref, matrix: world, box: transformBox(ref, world) });
          return [];
        }
        if (node.kind === 'shape' && node.shape === 'light') {
          // A light draws nothing either: where it is, for the solids of its layer (see lamps below).
          const ref: Bounds = { x: -LIGHT_BOX / 2, y: -LIGHT_BOX / 2, width: LIGHT_BOX, height: LIGHT_BOX }, world = multiply(parentMatrix, placementMatrix(placed(node), ref, [0, 0]));
          results.set(node.id, { viewBox: [0, 0, 0, 0], shapes: [] });
          nodes.set(node.id, { id: node.id, kind: 'shape', bounds: ref, matrix: world, box: transformBox(ref, world) });
          return [];
        }
        let stack = stackOf(node);
        if (inWorld.has(node.id)) {
          const handOver = (m: ModifierInstance): ModifierInstance => m.type === 'gravity' ? { ...m, inWorld: true } : m.children?.length ? { ...m, children: m.children.map(handOver) } : m;
          stack = stack.map(handOver);
        }
        const p = placed(node);
        // Effects from an Effector node measure in the scene: they get this node's place in it.
        // A node inside a group only knows its place in the group (the group's own placement comes later).
        const inScene = (world: Mat) => {
          const worldPicture = (m: ModifierInstance) => m.type === 'imagefill' && m.params?.mapping === 'world';
          // Sound too: it pans each note by where it happened across the document.
          const needsScene = (m: ModifierInstance): boolean => m.space === 'scene' || m.type === 'gravity' || m.type === 'physics' || m.type === 'sound' || m.type === 'objectfill' || worldPicture(m) || (m.type === 'crosshatch' && m.params?.fixLines === true) || !!m.children?.some(needsScene);
          if (!stack.some(needsScene)) return;
          const space: SceneSpace = { world, frame: sceneFrame };
          // Parent translations cancel in Gravity's relative floor frame; its orientation and scale
          // are known before the parent's geometry-dependent pivot is evaluated.
          const gravitySpace: SceneSpace = { world: multiply(ancestorLinear.get(node.id) ?? IDENTITY, world), frame: sceneFrame };
          // Document edges as walls: from the document into this stack, with its whole place in the scene
          // (the previous pass knows it for nested groups; at the top level `world` is already all of it).
          const toStack = doc && scene.physicsBounds || scene.sweeps?.length ? invert(known.get(node.id)?.world ?? world) : null;
          if (doc && scene.physicsBounds) gravitySpace.edges = toStack!;
          // Its document: the scene's, or inside a composition that composition's, whose coordinates are the
          // composition group's own. A composition group's stack is in them; a direct child's `world` (its place
          // in its parent) leads into them; deeper down, the previous pass knows the way (none before it: no floor).
          const composition = compositionOf.get(node.id);
          const ownDoc = node.kind === 'group' && node.composition ? node.composition.scene.document : composition?.kind === 'group' ? composition.composition?.scene.document : undefined;
          if (ownDoc && (node.kind === 'group' && node.composition || composition)) {
            const outer = composition ? known.get(composition.id)?.world : undefined;
            const toDoc = node.kind === 'group' && node.composition ? IDENTITY
              : parentOf.get(node.id) === composition ? invert(world)
              : outer && known.get(node.id) ? multiply(invert(known.get(node.id)!.world), outer) : null;
            if (toDoc) {
              gravitySpace.documentFrame = { x: (ownDoc.x ?? 0) - ownDoc.width / 2, y: (ownDoc.y ?? 0) - ownDoc.height / 2, width: ownDoc.width, height: ownDoc.height };
              gravitySpace.document = toDoc;
            }
          } else if (doc && !composition) gravitySpace.document = toStack ?? invert(known.get(node.id)?.world ?? world);
          // The pointer's path (Hover push), in this stack's coordinates.
          if (scene.sweeps?.length) gravitySpace.sweeps = scene.sweeps.map((s) => ({ at: s.at, point: apply(toStack!, [s.x, s.y]) as [number, number] }));
          // Physics too: it turns a click's direction (in the document) into its own axes; and Image Fill (World) stays on the document.
          const usesGravity = (m: ModifierInstance): boolean => m.type === 'gravity' || m.type === 'physics' || worldPicture(m) || !!m.children?.some(usesGravity);
          // Object Fill: only how it is turned and scaled (what it packs goes with it), as its lookup of the objects
          // to pack has it: in the first pass of a frame, from the frame before.
          const [a, b, c, d] = known.get(node.id)?.world ?? gravitySpace.world, turnOnly: SceneSpace = { world: [a, b, c, d, 0, 0], frame: sceneFrame };
          stack = stack.map((m) => (needsScene(m) ? { ...m, scene: m.type === 'objectfill' ? turnOnly : usesGravity(m) ? gravitySpace : space } : m));
        };
        if (node.kind === 'object' || node.kind === 'shape' || node.kind === 'instance') {
          // Instance: its source is the original's result (without its placement). If not computed yet in
          // this pass, the previous pass's, and another pass is asked for.
          let instSrc: { geo: Geometry; key: string } | null = null;
          let alternatives: { sources: Geometry[]; seed: number } | undefined;
          if (node.kind === 'instance') {
            const ids = node.random ? node.random.targets : [node.of];
            const sources: Geometry[] = [];
            // What each source is, for the key (its hash, worked out once per geometry; not the geometry written out).
            const marks: number[] = [];
            // With values of its own for its source's props: the source made again with them (see InstanceNode.variant),
            // here and now. Its effects may leave work to the renderer when this instance only places what they make.
            let live = false;
            if (node.variant && !node.random && !broken.has(node.id)) {
              const variant = node.variant;
              evalNode(variant, IDENTITY, direct && !shared.has(node.id) && !node.children?.length && !stack.some((inst) => inst.enabled !== false && !options.passive?.(inst)));
              const made = results.get(variant.id);
              // (It is no object of the scene: nothing else is to find it.)
              for (const { node: part } of walkNodes([variant])) { nodes.delete(part.id); heads.delete(part.id); results.delete(part.id); }
              if (made) {
                live = made.shapes.some((shape) => shape.batch);
                sources.push({ ...made, shapes: made.shapes.map(({ node: _n, wrap: _w, ...shape }) => shape) });
              }
            } else
            for (const id of ids) {
              let geo: Geometry | null = null;
              if (!broken.has(node.id)) {
                geo = results.get(id) ?? null;
                if (!geo) {
                  const k = known.get(id);
                  if (k) geo = transformGeo(k.geo, invert(k.world));
                }
                if (!results.has(id) && byId.has(id)) {
                  asked = true;
                  seenDeps.push({ owner: node.id, id, h: depOf(node.id, id) });
                }
              }
              if (geo) {
                const shapes = geo.shapes.map(({ node: _n, wrap: _w, ...shape }) => shape);
                // (A solid or Clone 3D's cards stay so: what a Clone 3D after it copies whole.)
                sources.push({ ...geo, shapes, ...(geo.solid3d?.shapes === geo.shapes ? { solid3d: { ...geo.solid3d, shapes } } : {}), ...(geo.cards3d?.shapes === geo.shapes ? { cards3d: { ...geo.cards3d, shapes } } : {}) });
                marks.push(hashGeo(geo), paintMark(geo));
              }
            }
            const seed = typeof node.random?.seed === 'number' ? node.random.seed : 1;
            const selected = sources[Math.floor(rng(seed)() * sources.length)];
            const clean: Geometry = selected ?? { viewBox: [0, 0, 0, 0], shapes: [] };
            if (node.random && sources.length) alternatives = { sources, seed };
            // (A shape that stands for work left to the renderer carries this frame's values: never kept.)
            instSrc = { geo: clean, key: node.random ? `random:${JSON.stringify([ids, seed, marks])}` : live ? `live:${++liveSources}` : `inst:${node.of}:${hashGeo(clean)}` };
          }
          const childShapes: Shape[] = [];
          for (let i = (node.children?.length ?? 0) - 1; i >= 0; i--) childShapes.push(...evalNode(node.children![i]!, IDENTITY, false));
          // A shape sized in percentages depends on the document: its size is part of the key.
          const unitDoc = node.kind === 'shape' && hasPercent(node.params) ? (scene.document ?? null) : null;
          const sk = node.kind === 'instance' ? instSrc!.key : node.kind === 'object' ? node.source : JSON.stringify([node.shape, node.params, node.shape === 'text' ? fontsVersion() : 0, unitDoc && [unitDoc.width, unitDoc.height]]);
          let src = sources.get(node.id);
          if (!src || src.key !== sk) {
            src = { key: sk, geo: node.kind === 'instance' ? instSrc!.geo : node.kind === 'object' ? (node.source ? importSVG(node.source) : { viewBox: [0, 0, 0, 0], shapes: [] }) : buildShape(node.shape, node.params, { document: scene.document }) };
            sources.set(node.id, src);
          }
          const ref = bounds(src.geo);
          // An imported object is centred on the origin (or on its own origin point if it has one: Text with an anchor).
          // Dynamic shapes with an explicit origin can change bounds over time. Scaling around that
          // moving box's centre makes the origin drift, so use it as the default pivot.
          const origin = src.geo.origin;
          const dynamicText = node.kind === 'shape' && node.shape === 'text' && node.params.liveText === true;
          const anchoredDynamicShape = node.kind === 'shape' && (dynamicText || node.shape === 'path' || shapeRegistry.get(node.shape)?.timeDriven) && origin;
          const originPivot: [number, number] | undefined = anchoredDynamicShape && node.transform?.pivot === undefined
            ? [
                ref.width ? (origin[0] - ref.x) / ref.width : 0.5,
                ref.height ? (origin[1] - ref.y) / ref.height : 0.5,
              ]
            : undefined;
          const m = placementMatrix(originPivot ? { ...p, pivot: originPivot } : p, ref, [0, 0], origin);
          const world = multiply(parentMatrix, m);
          inScene(world);
          const childKey = childShapes.length ? '|' + hashGeo({ viewBox: [0, 0, 0, 0], shapes: childShapes }) + '|' + JSON.stringify(childShapes.map((s) => [s.style, s.clone, s.emission, s.node, s.wrap, s.gradients, s.image, s.imageFill, s.texture, s.relief, s.softBody, s.pins, s.wind, s.force, s.pokes, s.bursts, s.drags, s.rangeSelections, s.gridRow, s.gridColumn, s.gridSpan, s.bodyGroup, s.rigidGroup, s.rigidAmount, s.rigidPivot, s.rigidTransforms, s.networkNodes, s.networkLink])) : '';
          // Each › Shape: the shape rebuilt with other values for its own parameters (one per element).
          let own: string | undefined;
          const rebuild = node.kind === 'shape' && !childShapes.length
            ? (over: Record<string, number>, weight = 1, from: Record<string, number> = {}) => {
                if (!Object.keys(over).length) return null;
                // (Part of the way, by a weight: from what the copy had, the shape's own value or its default.)
                const mixed = weight === 1 ? over : Object.fromEntries(Object.entries(over).map(([key, value]) => {
                  const was = from[key] ?? node.params[key] ?? (shapeRegistry.get(node.shape)?.params as Record<string, { default?: unknown }> | undefined)?.[key]?.default;
                  return [key, typeof was === 'number' ? was + (value - was) * weight : value];
                }));
                // (The values it was built with, for the next Shape to start from.)
                const shapeValues = { ...from, ...mixed };
                // Kept by its values: copies that share them share one drawing, the same from frame to frame.
                own ??= JSON.stringify([node.shape, node.params, scene.document ?? 0]);
                let kept = rebuilds.get(own);
                if (!kept) { if (rebuilds.size > 64) rebuilds.clear(); rebuilds.set(own, (kept = new Map())); }
                const values = JSON.stringify(shapeValues), had = kept.get(values);
                if (had) return had;
                const built = buildShape(node.shape, { ...node.params, ...shapeValues }, { document: scene.document });
                const made = { ...built, shapes: built.shapes.map((shape) => ({ ...shape, shapeValues })) };
                if (kept.size > 4000) kept.clear();
                kept.set(values, made);
                return made;
              }
            : undefined;
          // Transform and Transform 3D at the end of the stack only move what the rest made: that is kept while
          // only they change (an animated Transform doesn't redo a Clone), and they run on it each frame.
          const split = splitTail(stack, options.passive);
          let head = split.head;
          // (What turns its copies in space is in the tail, or is the layer's camera: a flat Clone 3D is told.)
          head = upright(head);
          if (aslant || split.tail.some((t) => t.type === 'rotate3d' && t.enabled !== false)) head = head.map((inst) => (inst.type === 'clone3d' ? { ...inst, inSpace: true } : inst));
          // Its effects are told when nothing else reads what the stack makes (see ModifierContext.final; which of
          // them is the last to make shapes, runStack knows).
          if (options.locals && direct && (!aslant || flies(head, (alternatives?.sources ?? [src.geo]).every((one) => !!one.solid3d && one.solid3d.shapes === one.shapes))) && !childShapes.length && !shared.has(node.id)) head = head.map((inst) => ({ ...inst, final: true, ...(seenThrough || isSeenThrough(node) ? { seeThrough: true } : {}) }));
          const tail = split.tail;
          // Reuse the source key, including text font revisions and percentage dimensions.
          // Serializing the parameters again here would walk every point in a Path twice per frame.
          let key = JSON.stringify([resolution, head, node.kind]) + '\n' + sk + childKey;
          // A Field › Image reads pictures, which a browser decodes in the background: worked out again when one arrives.
          if (head.some((inst) => inst.type === 'field' && (inst.params as { shape?: unknown } | undefined)?.shape === 'image')) key += '\n' + picturesVersion();
          let entry = cache.get(node.id);
          // One that uses another object is valid if what it sees of it hasn't changed.
          // A trail, or an effect that reads its past (Echo), depends on the time: it is not cached.
          const fresh = entry && !entry.volatile && !(entry.drafted && !interaction.adjusting) && entry.key === key && (!entry.dynamic || entry.deps.every(([id, h]) => depOf(node.id, id) === h));
          if (entry && fresh && entry.dynamic) {
            asked = true;
            for (const [id, h] of entry.deps) seenDeps.push({ owner: node.id, id, h });
          }
          if (!entry || !fresh) {
            const source = src.geo;
            const local = childShapes;
            const combinedSource: Geometry = local.length ? { ...source, shapes: [...source.shapes, ...local].map((shape) => ({ ...shape, signalGroup: 0 })) } : source;
            const before = asked;
            asked = false;
            const deps: [string, number][] = [];
            const refs: StackRefs = {};
            usedTrail = false;
            const computed = runStack(combinedSource, head, ref, resolution, lookupFor(node.id, deps), memoOf(node.id), refs, trailFor(node.id), historyFor(node.id, () => (usedTrail = true)), rebuild, alternatives);
            const result = local.length ? { ...computed, shapes: computed.shapes.map(({ signalGroup: _signalGroup, ...shape }) => shape) } : computed;
            entry = { key, source, result, dynamic: asked, deps, refs, volatile: usedTrail, drafted: memoOf(node.id).steps.some((step) => step?.drafted) };
            asked = asked || before;
            cache.set(node.id, entry);
          }
          if (options.reseed) {
            const made = entry, reseed = options.reseed, all = [...head, ...tail];
            remakes.set(node.id, (salt) => {
              let byTheSalt = remade.get(made);
              if (!byTheSalt) remade.set(made, (byTheSalt = new Map()));
              if (byTheSalt.has(salt)) return byTheSalt.get(salt)!;
              const stackFor = reseed(all, salt);
              const source = childShapes.length ? { ...made.source, shapes: [...made.source.shapes, ...childShapes] } : made.source;
              const out = stackFor ? runStack(source, stackFor, ref, resolution, lookupFor(node.id), undefined, {}, undefined, undefined, rebuild) : null;
              byTheSalt.set(salt, out);
              if (byTheSalt.size > 4000) byTheSalt.clear();
              return out;
            });
          }
          let output = entry.result;
          let outRefs = entry.refs;
          const tailRef = entry.refs[''] ?? ref;
          if (tail.length) {
            const tailRefs: StackRefs = {};
            output = runStack(entry.result, tail, tailRef, resolution, undefined, undefined, tailRefs);
            outRefs = { ...entry.refs, ...tailRefs };
          }
          const placed = transformGeo(output, m);
          for (const child of node.children ?? []) if (nodes.has(child.id)) reparent(child, world);
          for (const { node: child } of walkNodes(node.children ?? [])) {
            const info = nodes.get(child.id);
            const own = output.shapes.filter((shape) => shape.node === child.id);
            if (info && own.length) info.box = boundsOf({ viewBox: output.viewBox, shapes: own }, world);
          }
          results.set(node.id, output);
          if (spaces.size) {
            // (A flat drawing's copies the renderer isn't left with: cards.)
            const own = output.solid3d?.shapes === output.shapes ? output.solid3d : undefined, laid = own?.flat && !isOneSolid(output) ? { ...cardsOf([own]), shapes: output.shapes } : undefined;
            const solid = laid ? undefined : own, cards = laid ?? (output.cards3d?.shapes === output.shapes ? output.cards3d : undefined);
            const all = output.solids3d, solids = all && all.flatMap((one) => one.shapes).every((shape, i) => shape === output.shapes[i]) && all.reduce((n, one) => n + one.shapes.length, 0) === output.shapes.length ? all : undefined;
            if ((solid || cards || solids) && output.shapes.length) standing.set(node.id, { solid, cards, ...(solids ? { solids } : {}), opacity: Number(output.shapes[0]!.style.opacity ?? 1) });
            else standing.delete(node.id);
          }
          const usedPivot = pivotPoint(ref, originPivot ?? p.pivot);
          nodes.set(node.id, { id: node.id, kind: node.kind, bounds: ref, refs: outRefs, matrix: world, box: boundsOf(output, world), origin: origin ?? centerOf(ref), pivot: usedPivot });
          if (options.locals) heads.set(node.id, { shapes: entry.result.shapes, tail, bounds: tailRef });
          if (node.visible === false || hidesSelf(node) || (imageFillSources.has(node.id) && output.shapes.some((shape) => shape.image))) return [];
          // With locals: each shape knows what it was before the tail, and where it goes (see ShapeLocal).
          // (A Transform 3D after a solid or Clone 3D's copies turns them in space and draws them again: no flat
          // picture before it to turn as a matrix.)
          const solidTurn = tail.some((t) => t.type === 'rotate3d') && !!(entry.result.solid3d || entry.result.solids3d || entry.result.cards3d);
          const sameCount = options.locals && !solidTurn && entry.result.shapes.length === placed.shapes.length;
          // (withTags: a placed copy whose points nobody has read stays one.)
          const tagged = placed.shapes.map((s, i) => tagCopy(s, s.node ?? node.id, sameCount ? { shape: entry.result.shapes[i]!, tail, bounds: tailRef, matrix: m } : undefined));
          return withMask(node, withFilters(node, withBlend(withOpacity(adoptInner(node, output, tagged), node.opacity), node.blend)));
        }
        // Group: the children at their places; then the group's stack on all of them; then its placement.
        // They are painted bottom up (the first in the list, in front); for Step, Color…
        // each child is an element numbered in list order (keeping its copies).
        const childShapes: Shape[] = [];
        for (let i = node.children.length - 1; i >= 0; i--) {
          const child = node.children[i]!;
          // (Filters and masks leave the geometry as it is: under a group that has only those, a child's effects
          // are still the last to read what they make, and may leave it to the renderer.)
          if (isSeenThrough(node)) seenThrough++;
          const out = evalNode(child, IDENTITY, direct && !stack.some((inst) => inst.enabled !== false && !options.passive?.(inst)));
          if (isSeenThrough(node)) seenThrough--;
          const element = child.kind === 'group' ? child.elementIndex ?? i : i;
          // (One by one: a Clone of hundreds of thousands of copies would overflow a spread's arguments.)
          for (const s of out) childShapes.push(({ ...s, ...(pokesOf.has(s.node ?? '') ? { pokes: pokesOf.get(s.node!) } : {}), ...(burstsOf.has(s.node ?? '') ? { bursts: burstsOf.get(s.node!) } : {}), ...(dragsOf.has(s.node ?? '') ? { drags: dragsOf.get(s.node!) } : {}), clone: elementKey(element, s.clone ?? 0), ...(s.bodyGroup !== undefined ? { bodyGroup: elementKey(element, s.bodyGroup) } : {}), ...(child.kind === 'group' && child.eventIndex !== undefined ? { emission: child.eventIndex } : {}) }));
        }
        // A group's stack reshapes its children: their locals would describe something else.
        const inner: Geometry = { viewBox: [0, 0, 0, 0], shapes: stack.length && options.locals ? childShapes.map(({ local: _local, ...shape }) => shape) : childShapes };
        const frame = node.composition?.scene.document;
        const ref = frame ? { x: (frame.x ?? 0) - frame.width / 2, y: (frame.y ?? 0) - frame.height / 2, width: frame.width, height: frame.height } : bounds(inner);
        const c = centerOf(ref);
        // Grouping moves nothing: the group's centre stays where it is.
        const m = placementMatrix(p, ref, c);
        const world = multiply(parentMatrix, m);
        inScene(world);
        let refs: StackRefs = {};
        let result = inner;
        // A group's effects are told too when nothing else reads what its stack makes (see ModifierContext.final).
        stack = upright(stack);
        if (aslant) stack = stack.map((inst) => (inst.type === 'clone3d' ? { ...inst, inSpace: true } : inst));
        if (options.locals && direct && (!aslant || flies(stack)) && !node.composition && !shared.has(node.id)) stack = stack.map((inst) => ({ ...inst, final: true, ...(seenThrough || isSeenThrough(node) ? { seeThrough: true } : {}) }));
        if (stack.length) {
          // What its stack produced holds while its children (shape and style) and its stack don't change, and
          // it doesn't look at other objects (that is always redone): a Metaball isn't repeated in every pass of a frame.
          const childrenKey = hashGeo(inner) + '|' + JSON.stringify(childShapes.map((s) => [s.style, s.clone, s.emission, s.node, s.wrap, s.gradients, s.image && [stringHash(s.image.href), s.image.width, s.image.height, s.image.preserveAspectRatio], s.imageFill && [stringHash(s.imageFill.href), s.imageFill.x, s.imageFill.y, s.imageFill.width, s.imageFill.height, s.imageFill.sourceWidth, s.imageFill.sourceHeight, s.imageFill.fit, s.imageFill.scale, s.imageFill.position, s.imageFill.background, s.imageFill.mapping, s.imageFill.repeat, s.imageFill.rotation], s.texture, s.relief, s.patternTransform, s.softBody, s.pins, s.wind, s.force, s.pokes, s.bursts, s.drags, s.rangeSelections, s.gridRow, s.gridColumn, s.gridSpan, s.bodyGroup, s.rigidGroup, s.rigidAmount, s.rigidPivot, s.rigidTransforms, s.networkNodes, s.networkLink]));
          const gkey = JSON.stringify([resolution, stack]) + '|' + childrenKey;
          // (A shape that stands for work left to the renderer carries this frame's values: never yesterday's.)
          const live = childShapes.some((s) => s.batch);
          const hit = live ? undefined : groupCache.get(node.id);
          if (hit && hit.key === gkey) {
            result = hit.result;
            refs = hit.refs;
          } else {
            const before = asked;
            asked = false;
            // What reads its past is redone each time: the past can change while the input now doesn't.
            let reads = false;
            // The children as one geometry, the same object while they don't change: the step memo recognises it,
            // so when only a later effect of the stack changes (an animated Gradient after a Metaball) the ones
            // before it are not redone.
            let base = live ? undefined : groupInputs.get(node.id);
            if (!base || base.key !== childrenKey) groupInputs.set(node.id, (base = { key: childrenKey, geo: inner }));
            result = runStack(base.geo, stack, ref, resolution, lookupFor(node.id), memoOf(node.id), refs, undefined, historyFor(node.id, () => (reads = true)));
            if (!asked && !reads && !live) groupCache.set(node.id, { key: gkey, result, refs });
            else groupCache.delete(node.id);
            asked = asked || before;
          }
        }
        // The children are already in group coordinates: their real matrix is the group's times theirs.
        for (const child of node.children) if (nodes.has(child.id)) reparent(child, world);
        results.set(node.id, result);
        nodes.set(node.id, { id: node.id, kind: 'group', bounds: ref, refs, matrix: world, box: node.composition && !result.shapes.length ? (() => {
          const pts = [[ref.x, ref.y], [ref.x + ref.width, ref.y], [ref.x, ref.y + ref.height], [ref.x + ref.width, ref.y + ref.height]].map(([x, y]) => apply(world, [x!, y!]));
          const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
          return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
        })() : boundsOf(result, world) });
        if (node.visible === false || hidesSelf(node) || (imageFillSources.has(node.id) && result.shapes.some((shape) => shape.image))) return [];
        return withMask(node, withFilters(node, withBlend(withOpacity(adoptInner(node, result, transformGeo(result, m).shapes.map((s) => node.composition ? { ...s, node: node.id } : s.node ? s : { ...s, node: node.id })), node.opacity), node.blend)));
      };

      // A child inside a group was evaluated with the identity: here the group's matrix is composed in.
      const reparent = (node: SceneNode, groupWorld: Mat) => {
        // A node that wasn't evaluated (inside a runtime copy's hidden dependencies) has nothing to move.
        const info = nodes.get(node.id);
        if (info) {
          info.matrix = multiply(groupWorld, info.matrix);
          info.box = transformBox(info.box, groupWorld);
        }
        for (const c of node.children ?? []) reparent(c, groupWorld);
      };

      // The first in the list is painted last: it ends up in front.
      // (Each layer through its camera: what is seen moves, the scene's own coordinates don't.)
      const drawnIn = (n: SceneNode) => {
        const out = evalNode(n, IDENTITY), view = views.get(n.id);
        return view ? transformGeo({ viewBox: [0, 0, 0, 0], shapes: out }, view).shapes : out;
      };
      if (!spaces.size) shapes = [...scene.objects].reverse().flatMap(drawnIn);
      else {
        // (What one 3D camera sees is drawn together: its layer, or the whole scene. Aslant, its points are needed
        // here: nothing is left to the renderer to place.)
        shapes = [];
        lenses = [];
        seenAt.clear();
        const list = [...scene.objects].reverse(), light = resolveLight(scene) ?? undefined;
        for (let i = 0; i < list.length;) {
          const space = spaces.get(list[i]!.id);
          if (!space) { shapes.push(...drawnIn(list[i++]!)); continue; }
          const made: Shape[] = [];
          for (; i < list.length && spaces.get(list[i]!.id) === space; i++) {
            aslant = space.tilted || !!space.lens;
            standing3d = true;
            for (const s of evalNode(list[i]!, IDENTITY)) made.push(s);
            aslant = standing3d = false;
          }
          // (A group with effects of its own has already drawn what it holds: flat.)
          const whole = (id: string) => { for (let n = parentOf.get(id); n; n = parentOf.get(n.id)) if (n.stack?.some((inst) => inst.enabled !== false && !options.passive?.(inst))) return true; return false; };
          const nearness: Parameters<typeof throughSpace>[3] = space.lens ? new Map() : undefined;
          const from = shapes.length;
          for (const s of throughSpace(made, space, { matrixOf: (id) => nodes.get(id)?.matrix ?? null, zOf, standing: (id) => (whole(id) ? undefined : standing.get(id)), light, move: transformGeo }, nearness)) {
            shapes.push(s);
            if (!s.node) continue;
            const of = seenAt.get(s.node);
            if (of) of.push(s); else seenAt.set(s.node, [s]);
          }
          if (!nearness) continue;
          // Depth of field: what it draws goes through one filter, with the same shapes as a map of how blurred each is.
          const on = space.lens!.on ? nodes.get(space.lens!.on) : undefined;
          const focused = on ? inSpace(space, [...centerOf(on.box), zOf(on.id)])[2] : 0;
          // (What only the GPU can place, Particles with no Depth, isn't in the map: it stays sharp.)
          const mine = shapes.slice(from).filter((s) => s.space || (!s.batch && !s.roams));
          const blur = blurMap(mine.map((shape) => ({ shape, near: nearness.get(shape)! })), space, space.distance - focused - space.lens!.focus);
          if (!blur) continue;
          const id = `lens:${lenses.length}`, held = new Set(mine);
          for (let k = from; k < shapes.length; k++) if (held.has(shapes[k]!)) shapes[k] = { ...shapes[k]!, wrap: [id, ...(shapes[k]!.wrap ?? [])] };
          lenses.push({ id, ...blur });
        }
      }
      // An Effector measures on its first target (its handles go there); it has no box of its own to drag.
      for (const n of byId.values()) {
        if (n.kind !== 'effector') continue;
        const first = n.targets.map((id) => nodes.get(id)).find(Boolean);
        nodes.set(n.id, first ? { ...first, id: n.id, kind: 'effector', box: { x: 0, y: 0, width: 0, height: 0 } } : { id: n.id, kind: 'effector', bounds: { x: 0, y: 0, width: 0, height: 0 }, matrix: IDENTITY, box: { x: 0, y: 0, width: 0, height: 0 } });
        results.set(n.id, { viewBox: [0, 0, 0, 0], shapes: [] });
      }
      finalResults = results;
      // Nobody asked for another object: no need for another pass.
      if (!asked) {
        last = new Map();
        break;
      }
      known = new Map([...nodes].map(([id, info]) => [id, { world: info.matrix, geo: transformGeo(results.get(id)!, info.matrix), ...(results.get(id)!.solid3d || results.get(id)!.cards3d ? { own: results.get(id)! } : {}), ...(info.refs ? { refs: info.refs } : {}) }]));
      prints = new Map();
      last = known;
      // If what came out now would look the same as what was seen, done: another pass would give the same.
      if (seenDeps.every((d) => depOf(d.owner, d.id) === d.h)) break;
    }

    // Trail history: the centre of every observed object, in this frame.
    if (scene.at !== undefined) {
      for (const id of traced) {
        const g = finalResults.get(id);
        const info = nodes.get(id);
        if (!g || !info) continue;
        const c = centroid(g, info.matrix);
        if (!c) continue;
        const arr = history.get(id) ?? [];
        const last = arr[arr.length - 1];
        if (!last || Math.abs(unwrappedAt - last.t) > 1e-9) arr.push({ t: unwrappedAt, p: c });
        // Only the recent window is needed; older entries go.
        while (arr.length > 1 && arr[0]!.t < unwrappedAt - 30) arr.shift();
        if (arr.length > 4000) arr.shift();
        history.set(id, arr);
      }
    }

    // Where things are seen: each layer's objects through its camera (after the trails, which stay in the scene).
    const inSpaceAll = (node: SceneNode, space: Space) => {
      const info = nodes.get(node.id);
      if (info) info.placed = { matrix: info.matrix, box: info.box };
      if (info && node.kind === 'camera') { info.matrix = multiply(space.flat, info.matrix); info.box = transformBox(info.box, space.flat); }
      else if (info) {
        // (Its frame: the flat one closest to how it is seen about its middle.)
        const m = flatAt(space, centerOf(info.box), zOf(node.id)), drawn = seenAt.get(node.id);
        info.matrix = multiply(m, info.matrix);
        info.box = drawn ? bounds({ viewBox: [0, 0, 0, 0], shapes: drawn }) : transformBox(info.box, m);
      }
      for (const c of node.children ?? []) inSpaceAll(c, space);
      if (info && node.kind === 'group' && node.children.length) info.box = union([info.box, ...node.children.filter((c) => c.kind !== 'camera').map((c) => nodes.get(c.id)?.box).filter((b): b is Bounds => !!b)]);
    };
    for (const n of scene.objects) { const space = spaces.get(n.id), view = views.get(n.id); if (space) inSpaceAll(n, space); else if (view) reparentAll(n, view); }

    // The lights of each layer (of the scene, without layers), on what its solids left to the renderer: put on once all
    // is worked out, so that moving one makes nothing again.
    const lamps = new Map<string, Lamp[]>(), layered = scene.objects.some((n) => n.kind === 'group' && n.layer), topOf = (id: string) => { let n = byId.get(id); for (let up = n; up; up = parentOf.get(up.id)) n = up; return n?.id; };
    for (const { node } of walkNodes(scene.objects)) {
      if (node.kind !== 'shape' || node.shape !== 'light') continue;
      let shown = true;
      for (let n: SceneNode | undefined = node; n; n = parentOf.get(n.id)) if (n.visible === false) shown = false;
      const info = nodes.get(node.id), top = topOf(node.id);
      if (!shown || !info || !top) continue;
      const p = resolveParams(shapeRegistry.get('light')!.params, node.params) as { intensity: number; range: number; color: string }, rgb = parseColor(p.color);
      if (!rgb || !(p.intensity > 0) || !(p.range > 0)) continue;
      const space = spaces.get(top), m = (space && info.placed?.matrix) || info.matrix, z = zOf(node.id), by = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
      const view = views.get(top), near = view ? Math.sqrt(Math.abs(view[0] * view[3] - view[1] * view[2])) : 1;
      const at = space ? inSpace(space, [m[4], m[5], z]) : [m[4], m[5], z * near] as const, key = layered ? top : '', list = lamps.get(key) ?? [];
      if (list.length < MOST_LAMPS) list.push({ x: at[0], y: at[1], z: at[2], range: p.range * by * (space?.zoom ?? 1), color: [0, 1, 2].map((i) => (rgb[i]! / 255) * p.intensity) as Lamp['color'] });
      lamps.set(key, list);
    }
    if (lamps.size) shapes = shapes.map((s) => {
      const batch = solidBatchOf(s), own = batch && lamps.get(layered ? (s.node && topOf(s.node)) || '' : '');
      return own ? { ...s, batch: { ...batch, lamps: own } } : s;
    });

    // The source of each object, with its final matrix (its groups' included).
    const placedSources: Shape[] = [];
    for (const { node } of walkNodes(scene.objects)) {
      if (node.kind === 'group' || node.kind === 'effector' || node.visible === false) continue;
      const entry = cache.get(node.id);
      const info = nodes.get(node.id);
      if (entry && info) placedSources.push(...transformGeo(entry.source, info.matrix).shapes.map((s) => ({ ...s, node: node.id })));
    }
    for (const id of [...cache.keys()]) if (!seen.has(id)) cache.delete(id);
    for (const id of [...groupCache.keys()]) if (!seen.has(id)) groupCache.delete(id);
    for (const id of [...groupInputs.keys()]) if (!seen.has(id)) groupInputs.delete(id);
    for (const map of [sources, memos, remakes]) for (const id of [...map.keys()]) if (!seen.has(id)) map.delete(id);

    // Objects other filters read as a map (Displace › Map › Object), by id.
    const mapIds = new Set<string>();
    // …and those a Relief reads as its height, with how it lays them.
    const heightIds = new Map<string, { source: string; mapping: 'local' | 'world' }>();
    const lookForMaps = (stack: readonly ModifierInstance[]) => {
      for (const inst of stack) {
        if (inst.enabled === false) continue;
        const q = inst.params as Record<string, unknown> | undefined;
        for (const id of mapSourcesOf(inst.type, q)) {
          mapIds.add(id);
          if (inst.type !== 'relief' && inst.type !== 'lift') continue;
          // (Lift's is laid over the object itself: its box, in the drawing's coordinates, says where.)
          const mapping = inst.type === 'relief' && q!.mapping === 'world' ? 'world' : 'local';
          heightIds.set(heightKey(id, mapping), { source: id, mapping });
        }
        if (inst.children) lookForMaps(inst.children);
      }
    };
    for (const { node } of walkNodes(scene.objects)) lookForMaps(stackOf(node));
    // A hidden object used as a mask or a map isn't drawn, so its own filters weren't kept: they still need them.
    for (const m of [...masked.values(), ...[...mapIds].map((source) => ({ source }))]) {
      const source = byId.get(m.source);
      if (!source || source.visible !== false || fx.has(source.id)) continue;
      const f = filtersOf(stackOf(source));
      if (f) fx.set(source.id, f);
    }
    // The area of each filter: the object's box in the document, plus how far the filter reaches.
    // The geometric box leaves out the stroke: a thick stroke reaches past it (half its width, up to the width
    // at a miter), and a region cut at the box would clip its blur or glow straight.
    const strokeReach = (list: Shape[]) => {
      let r = 0;
      for (const s of list) if (s.style.stroke && s.style.stroke !== 'none') r = Math.max(r, Number(s.style['stroke-width'] ?? 1) || 0);
      return r;
    };
    // Lines alone, with no fill anywhere (see FilterStep.bare). By their style: reading the paths would make a GPU batch's.
    const areBare = (list: Shape[]) => list.length > 0 && list.every((s) => s.style.fill === 'none' && !!s.style.stroke && s.style.stroke !== 'none');
    let filters: Record<string, FilterDef> | undefined;
    for (const [id, f] of fx) {
      const info = nodes.get(id);
      if (!info) continue;
      // A later generator (for example Mirror on a Mouse Instance collection) can move
      // filtered shapes beyond their source node's original box. Keep each generated clone
      // in its own filter region: unioning both sides of a Mirror makes every blur rasterize
      // a huge mostly-empty rectangle on every frame.
      const filtered = shapes.filter((s) => s.wrap?.includes(id));
      // (Only a filter the Mirror reflected: one put on around it, its group's Neon, is a single picture of all of it.)
      const reflected = (shape: Shape) => shape.filterRegion !== undefined && shape.wrap!.length - shape.wrap!.indexOf(id) <= (shape.filterDepth ?? 0);
      const hasMirrorBranches = filtered.some(reflected);
      const m = info.matrix, r = info.refs?.[''] ?? info.bounds;
      const scale = Math.hypot(m[0], m[1]);
      const placeFor = (region: [number, number, number, number], of: Shape[]) => ({
        bare: areBare(of),
        point: (fx: number, fy: number) => apply(m, [r.x + fx * r.width, r.y + fy * r.height]),
        size: Math.max(r.width, r.height) * scale,
        rotation: (Math.atan2(m[1], m[0]) * 180) / Math.PI,
        region,
      });
      if (!filtered.length || !hasMirrorBranches) {
        // Where its shapes ended up: an ancestor's simulation (Physics) may have carried them
        // far from the node's own box, and a region left behind would clip them away.
        // Shapes the renderer moves itself (GPU particles) may be anywhere: over the whole document then.
        const page = (filtered.some((s) => s.roams) || f.page) && scene.document
          ? { x: (scene.document.x ?? 0) - scene.document.width / 2, y: (scene.document.y ?? 0) - scene.document.height / 2, width: scene.document.width, height: scene.document.height }
          : null;
        const b = page ? union([page, bounds({ viewBox: [0, 0, 0, 0], shapes: filtered })]) : filtered.length ? bounds({ viewBox: [0, 0, 0, 0], shapes: filtered }) : info.box;
        const pad = f.padFor(b) + strokeReach(filtered);
        const region: [number, number, number, number] = [b.x - pad, b.y - pad, b.width + 2 * pad, b.height + 2 * pad];
        (filters ??= {})[id] = { markup: f.markup(id, placeFor(region, filtered)), region, steps: f.steps(placeFor(region, filtered)) };
        continue;
      }
      const groups = new Map<string, Shape[]>();
      for (const shape of filtered) {
        const branch = shape.filterRegion ?? '';
        const group = groups.get(branch) ?? [];
        group.push(shape);
        groups.set(branch, group);
      }
      const split = [...groups.keys()].some(Boolean) && groups.size > 1;
      for (const [branch, group] of groups) {
        const filterId = split ? `${id}--mirror-${branch || 'root'}` : id;
        if (split) {
          shapes = shapes.map((shape) => shape.wrap?.includes(id) && (shape.filterRegion ?? '') === branch
            ? { ...shape, wrap: shape.wrap.map((wrapper) => wrapper === id ? filterId : wrapper) }
            : shape);
        }
        const b = bounds({ viewBox: [0, 0, 0, 0], shapes: group });
        const pad = f.padFor(b) + strokeReach(group);
        const region: [number, number, number, number] = [b.x - pad, b.y - pad, b.width + 2 * pad, b.height + 2 * pad];
        (filters ??= {})[filterId] = { markup: f.markup(filterId, placeFor(region, group)), region, steps: f.steps(placeFor(region, group)) };
      }
    }
    // Inner ones: their area, that of the shapes that carry them (already in the document) plus their reach;
    // their place, the box of that part (in the node) with the node's matrix.
    for (const [id, f] of innerFx) {
      const info = nodes.get(f.node);
      const mine = shapes.filter((s) => s.wrap?.includes(id));
      if (!info || !mine.length) continue;
      const b = bounds({ viewBox: [0, 0, 0, 0], shapes: mine });
      const pad = f.chain.padFor(b) + strokeReach(mine);
      const region: [number, number, number, number] = [b.x - pad, b.y - pad, b.width + 2 * pad, b.height + 2 * pad];
      const m = info.matrix, r = f.ref;
      const place = {
        bare: areBare(mine),
        point: (fx: number, fy: number) => apply(m, [r.x + fx * r.width, r.y + fy * r.height]),
        size: Math.max(r.width, r.height) * Math.hypot(m[0], m[1]),
        rotation: (Math.atan2(m[1], m[0]) * 180) / Math.PI,
        region,
      };
      (filters ??= {})[id] = { markup: f.chain.markup(id, place), region, steps: f.chain.steps(place) };
    }
    // What everything takes up, counting how far filters reach (a long shadow isn't clipped).
    const all = union([bounds({ viewBox: [0, 0, 0, 0], shapes }), ...Object.values(filters ?? {}).map(({ region: [x, y, width, height] }) => ({ x, y, width, height }))]);
    let viewBox: [number, number, number, number];
    if (scene.document) {
      const { width: w, height: h, x = 0, y = 0 } = scene.document;
      viewBox = [x - w / 2, y - h / 2, w, h];
    } else {
      const m = Math.max(all.width, all.height) * 0.05 || 1;
      viewBox = [all.x - m, all.y - m, all.width + 2 * m, all.height + 2 * m].map((n) => Math.round(n * 100) / 100) as [number, number, number, number];
    }
    const geometryOf = (id: string) => {
      const seenThere = seenAt.get(id);
      if (seenThere) return { viewBox: [0, 0, 0, 0] as Geometry['viewBox'], shapes: seenThere };
      const g = finalResults.get(id);
      const info = nodes.get(id);
      return g && info ? transformGeo(g, info.matrix) : null;
    };
    // Masks: the other object already placed (even if hidden), in the document. A generous area.
    for (const [id, m] of masked) {
      const content = geometryOf(m.source);
      if (!content?.shapes.length) continue;
      const [vx, vy, vw, vh] = viewBox;
      const cb = bounds(content);
      const all = union([{ x: vx, y: vy, width: vw, height: vh }, cb]);
      const region: [number, number, number, number] = [all.x - all.width, all.y - all.height, all.width * 3, all.height * 3];
      const d = (s: Shape) => toPathData(s, 2, true);
      let markup: string;
      let drawn: Shape[];
      if (m.mode === 'luminance') {
        // With its colours (and its gradients).
        const defs = gradientDefs(content);
        // Each shape inside the filters and masks it carries (a blurred shape gives a soft mask).
        const own = filters?.[m.source] && filters[m.source]!.kind !== 'mask' ? [m.source] : [];
        const wrapped = (s: Shape) => [...own, ...(s.wrap ?? [])].filter((w) => w !== id && (filters?.[w] || masked.has(w))).reduceRight(
          (inner, w) => `<g ${filters?.[w]?.kind === 'mask' || masked.has(w) ? 'mask' : 'filter'}="${filterRef(w, filters?.[w]?.kind === 'mask' || masked.has(w))}">${inner}</g>`,
          `<path d="${d(s)}"${styleAttrs(withoutCss(s.style))}/>`);
        markup = (defs ? `<defs>${defs}</defs>` : '') + content.shapes.map(wrapped).join('');
        drawn = content.shapes.map((s) => ({ ...s, wrap: [...own, ...(s.wrap ?? [])].filter((w) => w !== id && (filters?.[w] || masked.has(w))) }));
      } else {
        // Its shape: what shows, in white (or, inverted, everything white and the shape in black).
        const ink = m.invert ? '#000' : '#fff';
        const paint = (s: Shape) => {
          const st = s.style;
          const fill = st.fill !== 'none' && s.subpaths.some((sp) => sp.closed) ? ink : 'none';
          const stroke = st.stroke && st.stroke !== 'none' ? ` stroke="${ink}" stroke-width="${st['stroke-width'] ?? 1}" stroke-linecap="${st['stroke-linecap'] ?? 'butt'}" stroke-linejoin="${st['stroke-linejoin'] ?? 'miter'}"` : '';
          return `<path d="${d(s)}" fill="${fill}"${st['fill-rule'] ? ` fill-rule="${st['fill-rule']}"` : ''}${stroke}/>`;
        };
        const [rx, ry, rw, rh] = region;
        markup = (m.invert ? `<rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="#fff"/>` : '') + content.shapes.map(paint).join('');
        drawn = content.shapes.map(({ wrap: _wrap, gradients: _gradients, ...s }) => {
          const st = s.style;
          const style: Shape['style'] = { fill: st.fill !== 'none' && s.subpaths.some((sp) => sp.closed) ? '#fff' : 'none' };
          if (st['fill-rule']) style['fill-rule'] = st['fill-rule'];
          if (st.stroke && st.stroke !== 'none') Object.assign(style, { stroke: '#fff', 'stroke-width': st['stroke-width'] ?? 1, 'stroke-linecap': st['stroke-linecap'] ?? 'butt', 'stroke-linejoin': st['stroke-linejoin'] ?? 'miter' });
          return { ...s, style };
        });
      }
      // For a renderer that keeps drawings between frames: each shape says which drawing of its object it is
      // (the same one while the object only moves), and where the object is.
      const made = heads.get(m.source), where = nodes.get(m.source);
      if (made && where && made.shapes.length === drawn.length) {
        drawn = drawn.map((s, i) => ({ ...s, local: { shape: made.shapes[i]!, tail: made.tail, bounds: made.bounds, matrix: where.matrix } }));
      }
      const invert = m.mode !== 'luminance' && m.invert;
      // Where the mask lets anything through: its shapes' box and their strokes.
      const reach = drawn.reduce((w, s) => Math.max(w, s.style.stroke && s.style.stroke !== 'none' ? Number(s.style['stroke-width'] ?? 1) || 0 : 0), 0);
      const box: [number, number, number, number] | undefined = invert || drawn.some((s) => s.wrap?.length) ? undefined : [cb.x - reach, cb.y - reach, cb.width + reach * 2, cb.height + reach * 2];
      // Where the masked object itself paints: its shapes, their strokes and the filters they are inside.
      // (A group's children may carry filters of their own that reach further: not known here.)
      const masker = id.slice(0, -'--mask'.length);
      const object = geometryOf(masker);
      let within: [number, number, number, number] | undefined;
      if (object?.shapes.length && byId.get(masker)?.kind !== 'group') {
        const ob = bounds(object);
        const wide = object.shapes.reduce((w, s) => Math.max(w, s.style.stroke && s.style.stroke !== 'none' ? Number(s.style['stroke-width'] ?? 1) || 0 : 0), 0);
        let all: Bounds = { x: ob.x - wide, y: ob.y - wide, width: ob.width + wide * 2, height: ob.height + wide * 2 };
        for (const w of new Set([masker, ...object.shapes.flatMap((s) => s.wrap ?? [])])) {
          const f = filters?.[w];
          if (f && f.kind !== 'mask') all = union([all, { x: f.region[0], y: f.region[1], width: f.region[2], height: f.region[3] }]);
        }
        within = [all.x, all.y, all.width, all.height];
      }
      (filters ??= {})[id] = { markup, region, kind: 'mask', mask: { shapes: drawn, invert, ...(box ? { box } : {}), ...(within ? { within } : {}) } };
    }
    // Maps (Displace › Map › Object): the other object placed in the document, under its own filters (for a
    // renderer that paints it itself), and as a picture of each filter's area in the markup, over mid grey.
    const heights: NonNullable<Geometry['heights']> = {};
    if (mapIds.size) {
      const mapShapes = new Map<string, Shape[] | null>();
      const shapesOf = (source: string): Shape[] | null => {
        if (!mapShapes.has(source)) {
          const content = geometryOf(source);
          const made = heads.get(source), where = nodes.get(source);
          const keep = (w: string) => !!filters?.[w];
          const own = filters?.[source] && filters[source]!.kind !== 'mask' ? [source] : [];
          mapShapes.set(source, content?.shapes.length ? content.shapes.map((s, i) => ({
            ...s,
            wrap: [...own, ...(s.wrap ?? [])].filter(keep),
            // (Which drawing of its object each shape is, for a renderer that keeps drawings between frames.)
            ...(made && where && made.shapes.length === content.shapes.length ? { local: { shape: made.shapes[i]!, tail: made.tail, bounds: made.bounds, matrix: where.matrix } } : {}),
          })) : null);
        }
        return mapShapes.get(source)!;
      };
      const withMaps = (steps: FilterStep[]): FilterStep[] => steps.map((step) => {
        const q = step.params;
        // (Several objects read as one map, Reaction's zones: their shapes together.)
        const parts = mapSourcesOf(step.type, q).map((id) => shapesOf(id)).filter((m): m is Shape[] => !!m);
        const map = parts.length ? parts.flat() : null;
        return { ...step, ...(map ? { map } : {}), ...(step.children ? { children: withMaps(step.children) } : {}) };
      });
      for (const [key, { source, mapping }] of heightIds) {
        const drawn = shapesOf(source);
        if (!drawn) continue;
        let b = bounds({ viewBox, shapes: drawn });
        if (mapping === 'world') {
          // (Where it is: with its strokes and what its filters, a Blur, spread around it.)
          const wide = strokeReach(drawn) / 2 + 2;
          b = { x: b.x - wide, y: b.y - wide, width: b.width + wide * 2, height: b.height + wide * 2 };
          for (const w of new Set(drawn.flatMap((s) => s.wrap ?? []))) {
            const f = filters?.[w];
            if (f && f.kind !== 'mask') b = union([b, { x: f.region[0], y: f.region[1], width: f.region[2], height: f.region[3] }]);
          }
        }
        if (b.width > 0 && b.height > 0) heights[key] = { shapes: drawn, box: [b.x, b.y, b.width, b.height] };
      }
      for (const [id, def] of Object.entries(filters ?? {})) {
        if (def.kind === 'mask' || !def.steps) continue;
        let markup = def.markup;
        for (const source of mapIds) {
          const href = mapHref(source);
          if (!markup.includes(href)) continue;
          const map = shapesOf(source);
          const [, , w, h] = def.region;
          const picture = toSVG({ viewBox: def.region, background: '#808080', shapes: (map ?? []).map(({ wrap: _wrap, ...s }) => s) })
            .replace('<svg ', `<svg width="${Math.max(1, Math.round(w))}" height="${Math.max(1, Math.round(h))}" preserveAspectRatio="none" `);
          markup = markup.split(href).join(`data:image/svg+xml;utf8,${encodeURIComponent(picture)}`);
        }
        filters![id] = { ...def, markup, steps: withMaps(def.steps) };
      }
    }
    // Cloth: the sheet (the object's box, with its strokes), the balls that push it and the air it hangs in.
    for (const [id, def] of Object.entries(filters ?? {})) {
      if (!def.steps?.some((s) => s.type === 'cloth')) continue;
      const info = nodes.get(id);
      if (!info) continue;
      const mine = shapes.filter((s) => s.wrap?.includes(id));
      const m = info.matrix, r = info.refs?.[''] ?? info.bounds, pad = strokeReach(mine) / 2 / (Math.hypot(m[0], m[1]) || 1);
      // (What the GPU moves anywhere, Particles, isn't inside its box: the sheet is the document.)
      const whole = scene.document && mine.some((s) => s.roams) ? docFrame(scene) : null;
      const corner = (x: number, y: number): Vec2 => (whole ? [whole.x + x * whole.width, whole.y + y * whole.height] : apply(m, [r.x - pad + x * (r.width + 2 * pad), r.y - pad + y * (r.height + 2 * pad)]));
      const at = corner(0, 0), right = corner(1, 0), low = corner(0, 1);
      const wind = mine.find((s) => s.wind?.length)?.wind?.[0];
      filters![id] = { ...def, steps: def.steps.map((step) => {
        if (step.type !== 'cloth') return step;
        const ids = Array.isArray(step.params.bodies) ? step.params.bodies.filter((v): v is string => typeof v === 'string' && !!v) : [];
        const bodies = ids.flatMap((body) => geometryOf(body)?.shapes ?? []).map((shape): [number, number, number] => {
          const b = bounds({ viewBox: [0, 0, 0, 0], shapes: [shape] });
          return [b.x + b.width / 2, b.y + b.height / 2, Math.max(b.width, b.height) / 2];
        });
        return { ...step, sheet: { at, across: [right[0] - at[0], right[1] - at[1]], down: [low[0] - at[0], low[1] - at[1]] }, bodies, ...(wind ? { wind } : {}) };
      }) };
    }
    // Depth of field, around everything its camera sees (SVG leaves it as it is). Its map keeps only the masks.
    for (const { id, most, shapes: map } of lenses) {
      const mine = shapes.filter((s) => s.wrap?.[0] === id), inner = new Set(mine.flatMap((s) => s.wrap!.slice(1)));
      // (Copies the renderer moves may be anywhere in the document.)
      const b = union([bounds({ viewBox: [0, 0, 0, 0], shapes: mine }), ...(mine.some((s) => s.space) && scene.document ? [docFrame(scene)] : []), ...[...inner].flatMap((w) => { const f = filters?.[w]; return f && f.kind !== 'mask' ? [{ x: f.region[0], y: f.region[1], width: f.region[2], height: f.region[3] }] : []; })]);
      const pad = most + strokeReach(mine);
      const masked = map.map((s) => { const wrap = s.wrap?.filter((w) => filters?.[w]?.kind === 'mask'); const { wrap: _w, ...rest } = s; return wrap?.length ? { ...rest, wrap } : rest; });
      (filters ??= {})[id] = { markup: '<feOffset dx="0" dy="0"/>', region: [b.x - pad, b.y - pad, b.width + 2 * pad, b.height + 2 * pad], steps: [{ type: 'lens', params: { most }, size: 0, rotation: 0, map: masked }] };
    }
    const resultOf = (id: string) => finalResults.get(id) ?? null;
    const diagnosticMap = new Map<string, { code: string; effectId?: string; message: string }>();
    for (const result of finalResults.values()) for (const diagnostic of result.diagnostics ?? []) {
      diagnosticMap.set(`${diagnostic.code}:${diagnostic.effectId ?? ''}`, diagnostic);
    }
    const diagnostics = [...diagnosticMap.values()];
    return { geometry: { viewBox, shapes, ...(filters ? { filters } : {}), ...(Object.keys(heights).length ? { heights } : {}), ...(scene.background ? { background: scene.background } : {}) }, ...(diagnostics.length ? { diagnostics } : {}), sources: { viewBox, shapes: placedSources }, nodes, geometryOf, resultOf };
  }

  return { evaluate };
}

/**
 * The stack each (visible) Effector adds to each of its targets. With `delay` and the scene at a time
 * (`at`), target n gets its effects with the Effector's tracks read n × delay earlier.
 */
/** The document as a box centred where it is (a camera's frame); a 0×0 box at the origin without one. */
function docFrame(scene: Pick<SceneV1, 'document'>): Bounds {
  const d = scene.document;
  return d ? { x: (d.x ?? 0) - d.width / 2, y: (d.y ?? 0) - d.height / 2, width: d.width, height: d.height } : { x: 0, y: 0, width: 0, height: 0 };
}

/** The side of the mark a light has on the canvas (px). */
const LIGHT_BOX = 32;

/**
 * A camera's placement as it moves: its own, on top of the camera it follows by `depth` (a chain of them;
 * a loop stops where it closes).
 */
function cameraPlacement(cam: CameraNode, byId: Map<string, SceneNode>, seen = new Set<string>()): Placement {
  const own = placementOf(cam);
  const lead = cam.follow ? byId.get(cam.follow) : undefined;
  if (!lead || lead.kind !== 'camera' || seen.has(cam.id)) return own;
  seen.add(cam.id);
  const d = Number.isFinite(Number(cam.depth)) ? Number(cam.depth) : 1;
  const l = cameraPlacement(lead, byId, seen);
  return { ...own, x: own.x + l.x * d, y: own.y + l.y * d, rotation: own.rotation + l.rotation * d, scale: own.scale * Math.pow(Math.max(1e-4, l.scale), d) };
}

/**
 * The view through a camera: its frame (the document, placed as the camera is) brought back to the document.
 * Null when it moves nothing.
 */
export function cameraView(scene: Pick<SceneV1, 'document'>, p: Placement): Mat | null {
  const scale = Math.max(1e-4, Number(p.scale) || 1);
  // Flip and Stretch too: a camera flipped sees its layer mirrored, one stretched sees it squeezed that way.
  const sx = (p.flipX ? -1 : 1) / (Number(p.stretch?.[0]) || 1), sy = (p.flipY ? -1 : 1) / (Number(p.stretch?.[1]) || 1);
  if (!p.x && !p.y && !p.rotation && scale === 1 && sx === 1 && sy === 1) return null;
  const r = docFrame(scene), c: Vec2 = [r.x + r.width / 2, r.y + r.height / 2];
  const view: Mat = multiply([sx, 0, 0, sy, 0, 0], rotateScale(-p.rotation, 1 / scale));
  return multiply(translate(c[0], c[1]), multiply(view, translate(-(c[0] + p.x), -(c[1] + p.y))));
}

/**
 * What tells how a 3D camera is turned, on the page: the horizon it sees (see horizonOf) and a squared floor at the
 * document's bottom edge, or at `floorY` (see floorGrid). Null for a flat one. The scene with its formulas worked out.
 */
export function cameraGuides(scene: SceneV1, camera: string, floorY?: number): { horizon: { at: Vec2; along: Vec2 } | null; floor: FloorGrid } | null {
  const byId = new Map<string, SceneNode>();
  for (const { node } of walkNodes(scene.objects)) byId.set(node.id, node);
  const cam = byId.get(camera);
  if (cam?.kind !== 'camera') return null;
  const p = cameraPlacement(cam, byId), space = spaceOf(scene, p, cameraView(scene, p)), r = docFrame(scene);
  if (!space) return null;
  return { horizon: horizonOf(space), floor: floorGrid(space, floorY ?? r.y + r.height, [r.x + r.width / 2 + p.x, r.y + r.height / 2 + p.y], Math.max(r.width, r.height)) };
}

/** Lines in a layer's space (x, y in the document, z towards the viewer) as its 3D camera sees them; null for a flat one. */
export function throughCamera(scene: SceneV1, camera: string, lines: readonly (readonly [number, number, number][])[]): Vec2[][] | null {
  const byId = new Map<string, SceneNode>();
  for (const { node } of walkNodes(scene.objects)) byId.set(node.id, node);
  const cam = byId.get(camera);
  if (cam?.kind !== 'camera') return null;
  const p = cameraPlacement(cam, byId), space = spaceOf(scene, p, cameraView(scene, p));
  return space && lines.map((line) => line.map((q) => seenIn(space, [...q])));
}

/** Each top-level object's view: a layer through its first camera; without layers, everything through the scene's. */
export function camerasOf(scene: SceneV1): Map<string, Mat> {
  const out = new Map<string, Mat>();
  const byId = new Map<string, SceneNode>();
  for (const { node } of walkNodes(scene.objects)) byId.set(node.id, node);
  const viewOf = (list: SceneNode[]) => {
    const cam = list.find((n): n is CameraNode => n.kind === 'camera' && n.visible !== false);
    return cam ? cameraView(scene, cameraPlacement(cam, byId)) : null;
  };
  if (scene.objects.some((n) => n.kind === 'group' && n.layer)) {
    for (const n of scene.objects) { const v = n.kind === 'group' && n.layer ? viewOf(n.children) : null; if (v) out.set(n.id, v); }
  } else {
    const v = viewOf(scene.objects);
    if (v) for (const n of scene.objects) out.set(n.id, v);
  }
  return out;
}

/** The 3D space each top-level object is in: its layer's camera's, or the scene's without layers (the same one for all). */
function spacesOf(scene: SceneV1): Map<string, Space> {
  const out = new Map<string, Space>();
  const byId = new Map<string, SceneNode>();
  const opens = (list: SceneNode[]): Space | null => {
    const cam = list.find((n): n is CameraNode => n.kind === 'camera' && n.visible !== false);
    if (!cam) return null;
    if (!byId.size) for (const { node } of walkNodes(scene.objects)) byId.set(node.id, node);
    const p = cameraPlacement(cam, byId);
    return spaceOf(scene, p, cameraView(scene, p), cam.focusOn);
  };
  if (scene.objects.some((n) => n.kind === 'group' && n.layer)) {
    for (const n of scene.objects) { const s = n.kind === 'group' && n.layer ? opens(n.children) : null; if (s) out.set(n.id, s); }
  } else {
    const s = opens(scene.objects);
    if (s) for (const n of scene.objects) out.set(n.id, s);
  }
  return out;
}

export function effectorStacks(scene: SceneV1, byId: Map<string, SceneNode>): Map<string, ModifierInstance[]> {
  const out = new Map<string, ModifierInstance[]>();
  for (const n of byId.values()) {
    if (n.kind !== 'effector' || n.visible === false || !(n.stack?.length)) continue;
    const tracks = (scene.animation?.tracks ?? []).filter((tr) => tr.node === n.id && tr.on === 'modifier');
    const delay = n.delay ?? 0;
    let i = 0;
    for (const id of n.targets ?? []) {
      const t = byId.get(id);
      if (!t || t.kind === 'effector' || id === n.id) continue;
      let stack = n.stack ?? [];
      if (delay > 0 && i > 0 && tracks.length && scene.at !== undefined) {
        stack = structuredClone(stack);
        const at = Math.max(0, scene.at - i * delay);
        for (const tr of tracks) {
          const m = tr.modifier ? findModifier(stack, tr.modifier) : null;
          const v = trackValue(tr, scene.animation?.infinite ? Math.min(at, scene.animation.duration) : at);
          if (!m || v === undefined) continue;
          if (tr.param === 'enabled') m.enabled = !!v;
          else m.params = { ...m.params, [tr.param]: v };
        }
      }
      // They measure in the scene, not on each target's own box (a Field is one place for all of them).
      out.set(id, [...(out.get(id) ?? []), ...stack.map((m) => ({ ...m, space: 'scene' as const }))]);
      i++;
    }
  }
  return out;
}

/**
 * The scene reduced to what is needed to draw node `id`: the top-level nodes that contain it and
 * everything they use (other objects in their effects, an instance's original, the Effectors that
 * touch them…), again and again. For trails: no need to compute the rest at each past time.
 * What an effect uses is recognised by its parameter strings that are node ids.
 */
export function onlyFor(authored: SceneV1, id: string): SceneV1 {
  // (Its Intersections' objects count as any other reference.)
  const scene = withNeighbours(authored);
  const byId = new Map<string, SceneNode>();
  const rootOf = new Map<string, SceneNode>();
  for (const top of scene.objects) for (const { node } of walkNodes([top])) (byId.set(node.id, node), rootOf.set(node.id, top));
  const effectorsOf = new Map<string, SceneNode[]>();
  for (const n of byId.values()) if (n.kind === 'effector') for (const t of n.targets ?? []) effectorsOf.set(t, [...(effectorsOf.get(t) ?? []), n]);
  const roots = new Set<SceneNode>();
  const seen = new Set<string>();
  const todo = [id];
  const refs = (list: ModifierInstance[], out: string[]) => {
    for (const m of list) {
      for (const v of Object.values(m.params ?? {})) {
        for (const id of Array.isArray(v) ? v : [v]) if (typeof id === 'string' && byId.has(id)) out.push(id);
      }
      if (m.linked) out.push(m.linked.owner);
      refs(m.children ?? [], out);
    }
  };
  while (todo.length) {
    const cur = todo.pop()!;
    if (seen.has(cur)) continue;
    seen.add(cur);
    const root = rootOf.get(cur);
    if (!root) continue;
    roots.add(root);
    // Everything under its top-level node (it is part of the same computation).
    for (const { node } of walkNodes([root])) {
      const out: string[] = [];
      refs(node.stack ?? [], out);
      if (node.kind === 'instance') {
        out.push(...(node.random?.targets ?? [node.of]));
        if (typeof node.mouse?.target === 'string' && node.mouse.target) out.push(node.mouse.target);
      }
      if (node.kind === 'effector') out.push(...(node.targets ?? []));
      for (const e of effectorsOf.get(node.id) ?? []) out.push(e.id);
      for (const x of out) if (!seen.has(x)) todo.push(x);
      if (!seen.has(node.id)) seen.add(node.id);
    }
  }
  return { ...scene, objects: scene.objects.filter((n) => roots.has(n)) };
}

/**
 * Instances that would depend on themselves: on their own group (or something containing it), on another
 * instance that ends up in them… Following `of` and group children leads back to them.
 */
export function brokenInstances(byId: Map<string, SceneNode>): Set<string> {
  const bad = new Set<string>();
  for (const n of byId.values()) {
    if (n.kind !== 'instance') continue;
    const todo = n.random ? [...n.random.targets] : [n.of];
    const visited = new Set<string>();
    while (todo.length) {
      const id = todo.pop()!;
      if (id === n.id) {
        bad.add(n.id);
        break;
      }
      if (visited.has(id)) continue;
      visited.add(id);
      const t = byId.get(id);
      if (t?.kind === 'instance') todo.push(...(t.random?.targets ?? [t.of]));
      else if (t?.children?.length) for (const c of t.children) todo.push(c.id);
    }
  }
  return bad;
}

/** The style without what is CSS-only in SVG (a blend inside a mask does nothing). */
const withoutCss = (st: Record<string, string>) => {
  const { 'mix-blend-mode': _b, isolation: _i, ...rest } = st;
  return rest;
};

/** Box of a transformed box (its four corners). */
function transformBox(b: Bounds, m: Mat): Bounds {
  const pts: [number, number][] = [
    [b.x, b.y],
    [b.x + b.width, b.y],
    [b.x, b.y + b.height],
    [b.x + b.width, b.y + b.height],
  ].map(([x, y]) => [m[0] * x! + m[2] * y! + m[4], m[1] * x! + m[3] * y! + m[5]]);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}

export { union as unionBounds };

/** Numeric fingerprint of a geometry (its points, rounded): to know whether it changed. */
const stringHashCache = new Map<string, number>();
function stringHash(text: string): number {
  const cached = stringHashCache.get(text);
  if (cached !== undefined) return cached;
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h >>>= 0;
  if (stringHashCache.size >= 128) stringHashCache.clear();
  stringHashCache.set(text, h);
  return h;
}

/** A geometry as another object last saw it (in that one's own coordinates). */
const lookedAt = new WeakMap<Geometry, { inverse: readonly number[]; geo: Geometry }>();

/** (A geometry is never changed once made: the same one, hidden dots another object reads every frame, is hashed once.) */
const hashes = new WeakMap<Geometry, number>();
function hashGeo(geo: Geometry): number {
  let h = hashes.get(geo);
  if (h === undefined) hashes.set(geo, (h = hashOf(geo)));
  return h;
}
/** Its paint (what hashGeo leaves out), as a number, worked out once per geometry. */
const paints = new WeakMap<Geometry, number>();
function paintMark(geo: Geometry): number {
  let h = paints.get(geo);
  if (h === undefined) {
    // (Besides colours: what the GPU paints over them, Texture and Image Fill, on a shape or on a solid's faces.)
    const bases = (faces: readonly { base: { style: unknown; texture?: unknown; imageFill?: unknown; liquid?: unknown } }[]) => [...new Set(faces.map((f) => f.base))].map((b) => [b.style, b.texture ?? 0, b.imageFill ?? 0, b.liquid ? 1 : 0]);
    const solid = geo.solid3d?.shapes === geo.shapes ? bases(geo.solid3d.faces) : 0;
    paints.set(geo, (h = stringHash(JSON.stringify([geo.shapes.map((shape) => { const batch = solidBatchOf(shape); return [shape.style, shape.gradients ?? 0, shape.texture ?? 0, shape.imageFill ?? 0, batch ? bases(batch.faces) : 0]; }), solid]))));
  }
  return h;
}
function hashOf(geo: Geometry): number {
  let h = 2166136261;
  const add = (v: number) => {
    h ^= Math.round(v * 1000) | 0;
    h = Math.imul(h, 16777619);
  };
  for (const s of geo.shapes) {
    add(s.subpaths.length);
    add(s.rigidGroup === undefined ? -1 : s.rigidGroup);
    add(s.rigidAmount ?? 1);
    add(s.rigidPivot === undefined ? -1 : ['center', 'n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'].indexOf(s.rigidPivot));
    for (const char of JSON.stringify(s.rigidTransforms ?? '')) {
      h ^= char.charCodeAt(0);
      h = Math.imul(h, 16777619);
    }
    for (const char of JSON.stringify([s.networkNodes ?? [], s.networkLink ?? null])) {
      h ^= char.charCodeAt(0);
      h = Math.imul(h, 16777619);
    }
    if (s.image) {
      h ^= stringHash(s.image.href); h = Math.imul(h, 16777619);
      for (const value of [s.image.width, s.image.height]) add(value);
    }
    if (s.imageFill) {
      h ^= stringHash(s.imageFill.href); h = Math.imul(h, 16777619);
      h ^= stringHash(`${s.imageFill.fit}|${s.imageFill.background}|${s.imageFill.mapping}|${s.imageFill.repeat}|${s.imageFill.rotation}`); h = Math.imul(h, 16777619);
      for (const value of [s.imageFill.x, s.imageFill.y, s.imageFill.width, s.imageFill.height, s.imageFill.sourceWidth, s.imageFill.sourceHeight, s.imageFill.scale, ...s.imageFill.position, ...(s.patternTransform ?? [])]) add(value);
    }
    if (s.bump) { h ^= stringHash(`bump${s.bump}`); h = Math.imul(h, 16777619); }
    if (s.finish) { h ^= stringHash(JSON.stringify(s.finish)); h = Math.imul(h, 16777619); }
    if (s.relief) { h ^= stringHash(JSON.stringify(s.relief)); h = Math.imul(h, 16777619); if (!s.texture && !s.imageFill) for (const value of s.patternTransform ?? []) add(value); }
    if (s.texture) {
      h ^= stringHash(JSON.stringify(s.texture)); h = Math.imul(h, 16777619);
      for (const value of s.patternTransform ?? []) add(value);
    }
    if (s.materialTransform) for (const value of s.materialTransform) add(value);
    if (s.impulse) for (const char of JSON.stringify(s.impulse)) { h ^= char.charCodeAt(0); h = Math.imul(h, 16777619); }
    // (An outline's own fingerprint is kept with it: see outlineHash.)
    h ^= outlineHash(s.subpaths);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const outlineHashes = new WeakMap<Shape['subpaths'], { n: number; last: number; h: number }>();
/** The fingerprint of an outline's points, kept while it has the same pieces (drawings that stay are read once). */
function outlineHash(subpaths: Shape['subpaths']): number {
  const n = subpaths.length, last = n ? subpaths[n - 1]!.segs.length : 0;
  const kept = outlineHashes.get(subpaths);
  if (kept && kept.n === n && kept.last === last) return kept.h;
  let h = 2166136261;
  const add = (v: number) => {
    h ^= Math.round(v * 1000) | 0;
    h = Math.imul(h, 16777619);
  };
  for (const sp of subpaths) {
    add(sp.start[0]);
    add(sp.start[1]);
    add(sp.closed ? 1 : 0);
    for (const g of sp.segs) {
      add(g.c1[0]); add(g.c1[1]); add(g.c2[0]); add(g.c2[1]); add(g.p[0]); add(g.p[1]);
    }
  }
  outlineHashes.set(subpaths, { n, last, h });
  return h;
}

/** The geometry's fingerprint, together with the matrix of whoever looks at it. */
function mix(h: number, m: Mat): number {
  for (const v of m) {
    h ^= Math.round(v * 1000) | 0;
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * How long (seconds) the scene's trails span: the window to play through before drawing them.
 * A trail is drawn from what the engine has already seen, so a still image has to play that
 * stretch first (otherwise the trail would be empty).
 */
export function sceneTrailWindow(scene: SceneV1): number {
  let max = 0;
  const walk = (nodes: SceneNode[]) => {
    for (const node of nodes) {
      const stacks = (m: { type: string; params?: Record<string, unknown>; children?: unknown[] }) => {
        if (m.type === 'trace') max = Math.max(max, Number(m.params?.length ?? 0));
        for (const c of m.children ?? []) stacks(c as { type: string; params?: Record<string, unknown>; children?: unknown[] });
      };
      for (const m of node.stack ?? []) stacks(m);
      if (node.children?.length) walk(node.children);
      if (node.kind === 'group' && node.composition) walk(node.composition.scene.objects);
    }
  };
  walk(scene.objects);
  return max;
}

/** The fonts used by the scene's texts. */
export function sceneFonts(scene: SceneV1) {
  const params: Record<string, unknown>[] = [];
  const visit = (nodes: SceneNode[]) => {
    for (const { node } of walkNodes(nodes)) {
      if (node.kind === 'shape' && node.shape === 'text') params.push(node.params);
      if (node.kind === 'group' && node.composition) visit(node.composition.scene.objects);
    }
  };
  visit(scene.objects);
  return fontsOf(params);
}

/** Downloads from Fontsource the fonts the scene uses that aren't registered yet. */
export async function loadFonts(scene: SceneV1): Promise<void> {
  await Promise.all(sceneFonts(scene).filter((f) => !hasFont(f.key)).map((f) => loadFont(f.family, f.weight, f.italic)));
}

/**
 * Nodes born at runtime (Mouse Instance copies, `since` in scene seconds) do not exist before their birth.
 * Evaluating the past (Physics reading when its pieces changed) then sees the scene as it was, so a body
 * clicked into a simulation joins it at that moment instead of having been there from the start.
 */
export function withoutUnborn(scene: SceneV1): SceneV1 {
  const at = scene.at;
  if (at === undefined) return scene;
  let changed = false;
  const keep = (nodes: SceneNode[]): SceneNode[] => {
    const out: SceneNode[] = [];
    for (const node of nodes) {
      const since = (node as { since?: number }).since;
      if (since !== undefined && since > at + 1e-9) { changed = true; continue; }
      if (node.children?.length) {
        const children = keep(node.children);
        out.push(children === node.children ? node : ({ ...node, children } as SceneNode));
      } else out.push(node);
    }
    return out.length === nodes.length && out.every((n, i) => n === nodes[i]) ? nodes : out;
  };
  const objects = keep(scene.objects);
  return changed ? { ...scene, objects } : scene;
}
