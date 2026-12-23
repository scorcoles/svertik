// The contract of a modifier and its parameter schema.
// The schema is the source of truth: it builds the UI, validates the JSON and says what can be animated.

import type { Bounds, Geometry, Shape } from './geometry';
import type { Mat } from './matrix';

export interface ParamBase {
  label?: string;
  /** Pair that can be linked in the panel (width ↔ height): with the lock on, they change in proportion. */
  pair?: string;
  /** For points: X and Y can be linked (in proportion). */
  linkable?: boolean;
  /** For linkable points and pairs: they start linked (usually the same value in X and Y). */
  linked?: boolean;
  /** Can be animated on the timeline. Yes by default. */
  animatable?: boolean;
  /**
   * How much it usually goes on in a second when it follows time (Evolution, Phase): editors offer to make it
   * `scene.time × rate` with one click.
   */
  rate?: number;
  /** Section of the attributes panel where it shows. Without a group: the main section. */
  group?: string;
  /** Inside Step, does it grow with each copy? By default numbers and angles do. */
  ramp?: boolean;
  /** Curve used by the parameter's slider; number fields remain in their original units. */
  sliderCurve?: 'linear' | 'quadratic';
  /** Show the advanced formula editor for a numeric field. Enabled by default. */
  expression?: boolean;
  /** The "no effect" value it grows from (0 by default; scale, 1). */
  neutral?: number;
  /**
   * A point that is a place in the drawing can be dragged on the canvas. Yes by default. A point in px (an offset)
   * only with `true`: its handle starts at the middle of the box.
   */
  handle?: boolean;
  /** For a point: the tip of a vector that starts at this other point parameter; editors draw the line between their handles. */
  from?: string;
  /**
   * For a point: inside an effector (Range, Field, Stagger…) it is still a place in the whole drawing, not in each
   * element (see `ModifierContext.whole`), so editors keep its handle there.
   */
  whole?: boolean;
  /** Range for the dice (randomize). false: the dice leaves it alone. Without a range: min/max or a sensible one. */
  random?: [number, number] | false;
  /** For points: the random range is added to the default value (moves it a little) instead of replacing it. */
  randomRelative?: boolean;
  /** Only shown (and only counts) when another parameter has one of these values: `{ tile: ['polygon'] }`. */
  showIf?: Record<string, readonly string[]>;
  /** Only counts (and editors only show it) on what stands in space before this effect: the flat copies of a Clone 3D, or with `solid` a solid (see in3d.ts). `flat`: on anything but a solid. */
  in3d?: boolean | 'solid' | 'flat';
  /**
   * A boolean that links one value to several (Rectangle: `radius` ↔ its four corners). Editors draw it as a
   * link button beside the values instead of a checkbox: linked shows `one`; unlinked shows `each`, two per row.
   * `prefixes` are short names for `each` inside their fields (TL, TR…).
   */
  links?: { one: string; each: readonly string[]; prefixes?: readonly string[] };
}

export type ParamSpec =
  | (ParamBase & {
      type: 'number'; default: number; min?: number; max?: number; step?: number; unit?: string;
      /**
       * Left out of a scene, the parameter takes this formula instead (`default` is its fallback): a Time that
       * follows `scene.time`, so an effect written without one plays instead of standing still.
       */
      defaultExpr?: string;
      /**
       * When the default formula is not needed: while these other parameters hold these values (written as plain
       * numbers, or left at these defaults) the parameter changes nothing, so it stays at `default` and the effect
       * isn't worked out again every frame. E.g. a Time that only moves things when Drift isn't 0.
       */
      idleWhen?: Record<string, number>;
      /**
       * How editors show it: `percent` shows and types a 0–1 (or −1–1) value as a percentage (0.5 reads 50 %). Only
       * the display: scenes, formulas and code keep the number (a formula may write 50% for 0.5). `lens`: a camera's
       * distance in times the size of what it frames, shown as a lens in mm on a 36 mm wide frame (× 36: 1 reads 36 mm).
       */
      display?: 'percent' | 'lens';
      /** Also accepts a percentage, stored as text ("50%"); `percentOf` says what 100% is (see units.ts). */
      percentOf?: import('./units').PercentOf;
    })
  | (ParamBase & { type: 'angle'; default: number })
  /** `reset`: editors offer a button that puts it back to its default (places in the drawing always have one). */
  | (ParamBase & { type: 'point'; default: [number, number] | [number, number, number]; unit?: 'fraction' | 'px'; step?: number; min?: number; reset?: boolean })
  /** A list of places (fractions of the box by default), each with its own handle; added and removed in the inspector. */
  /**
   * `weight`: each place also carries a value (its third number, with this label), as Area › Points' amount of each
   * point: in `weightUnit` ('px', or 0–1 shown as a percentage), from 0 to `weightMax`, new ones at `weightDefault`.
   * `stands`: the effect's parameter it stands for (Blur's `amount`): with points, that one is hidden and the
   * effect takes the largest point's value, each point its share of it.
   */
  | (ParamBase & {
      type: 'points'; default: [number, number][] | [number, number, number][]; unit?: 'fraction' | 'px'; step?: number;
      /** Another parameter (a palette) holding each point's colour, in the same order: edited in the points' rows. */
      colors?: string;
      /** What each one is, for the editor (its icon, its Add button); absent: a point. */
      item?: 'pin';
      weight?: string; weightUnit?: 'px' | 'percent'; weightMax?: number; weightStep?: number; weightDefault?: number; stands?: string;
    })
  | (ParamBase & { type: 'seed'; default: number })
  | (ParamBase & { type: 'boolean'; default: boolean })
  | (ParamBase & { type: 'color'; default: string; solid?: boolean })
  | (ParamBase & { type: 'palette'; default: string[] })
  | (ParamBase & { type: 'path'; default: import('./manual-path').PathContour[] })
  | (ParamBase & { type: 'enum'; default: string; options: readonly string[] })
  /** Another node of the scene (its id); empty = none. */
  /** `accepts`: only objects of that kind can do anything here (the editor offers just those): `image`, an object holding a raster image. */
  | (ParamBase & { type: 'node'; default: string; accepts?: 'image' })
  /** Several scene objects, selected as a set of node ids. */
  /**
   * Other objects. `asDrawn`: the effect reads them as a renderer may have left them (svertikGL's batches, which
   * it knows how to read), so naming them doesn't make them shapes for it (see `final`).
   */
  | (ParamBase & { type: 'nodes'; default: string[]; asDrawn?: boolean })
  /** Free text (several lines). */
  | (ParamBase & { type: 'text'; default: string; /** Edited as code in the formula editor: a Sound patch (data, never run) or a formula (a Texture's Custom). */ code?: 'patch' | 'formula' })
  /** Name of a registered font (see fonts.ts). */
  | (ParamBase & { type: 'font'; default: string });

export type ParamSchema = Record<string, ParamSpec>;

type ValueOf<S extends ParamSpec> = S['default'];
export type ParamValues<P extends ParamSchema> = { [K in keyof P]: ValueOf<P[K]> };

export interface ResolvedModifier {
  id?: string;
  def: ModifierDef<any>;
  params: Record<string, unknown>;
  enabled: boolean;
  children: ResolvedModifier[];
  /** See `ModifierContext.baked`. */
  baked?: string;
}

/**
 * A Field › Noise as numbers: the weight it gives an element from where its centre is. Several make one weight, each
 * meeting the one before by its `blend` (kept within 0–1 at each step), as Fields in a row do.
 */
export interface FieldPatch {
  /** Its two patterns are noise2D(seed × 7919 + step) and the next one, crossed over by `between` (0–1). */
  seed: number; step: number; between: number;
  /** Where the pattern starts (px) and how many of its cells there are in a px. */
  x: number; y: number; frequency: number;
  /** Coverage, where its soft edge starts (1: a hard one) and Amount. */
  share: number; inner: number; amount: number;
  curve: 'smooth' | 'linear';
  invert: boolean;
  blend: 'normal' | 'add' | 'subtract' | 'multiply' | 'min' | 'max';
}

export interface ModifierContext {
  /** Saved effect identity, for diagnostic element-selection provenance. */
  id?: string;
  /** Gravity, Physics: the name of its bake (bake.ts), to read it instead of simulating, or of who is recording it. */
  baked?: string;
  /** Box of the source drawing: a stable reference for relative parameters (fractions). */
  bounds: Bounds;
  /**
   * Inside an effector that applies its effects element by element (Range, Field, Stagger, Step…): the box of the
   * whole drawing, while `bounds` is the element's. An effect about the drawing as a whole (Explosion's centre)
   * measures on this one.
   */
  whole?: Bounds;
  /** Maximum segment length when subdividing before deforming, in SVG units. */
  resolution: number;
  /** Modifiers nested in this one (only Step and the like use them). */
  children: ResolvedModifier[];
  /** The geometry of another node (`node` params), in the coordinates of this stack; null if not known (yet). */
  target?: ((id: string, paint?: boolean) => Geometry | null) & { fingerprint?: (id: string, paint?: boolean) => number; variant?: (id: string, salt: number) => Geometry | null; input?: InputLookup; space?: (id: string) => import('./spacewalls').TargetSpace | null };
  /** Intersection: whose effect this is, and whether it is the other half of a linked one (neighbours.ts). */
  linked?: { owner: string; effect: string; half?: boolean };
  /**
   * Where the centre of another node (the centroid of its drawing: it doesn't wobble when it turns) has been in
   * the last `length` seconds, in `samples` samples: oldest first, in the coordinates of this stack. Only the
   * current one if the scene is not at a time of its animation; null if not known yet.
   */
  trail?: TrailLookup;
  /** This effect's own input at other scene times: only for those that ask for it (`history`). */
  history?: HistoryLookup;
  /**
   * Inside an Event, the event that fired on this element: a stable key (to play it once), when (scene seconds),
   * how hard (0–1 and px/s), where, and the element's size. Sound turns it into a note.
   */
  event?: { key: string; at: number; strength: number; speed: number; point: [number, number]; size: number };
  /** Only for effects an Effector node adds: where this stack sits in the scene, to measure there (Field). */
  scene?: SceneSpace;
  /**
   * Inside a Range, Field or Stagger: how much of this effect the element gets (its numbers already come scaled by
   * it). For what has no number to scale: Color mixes its colour in by it.
   */
  weight?: number;
  /**
   * A renderer's own way of applying nested effects by weight (Range, Field, Stagger), when it is left their result
   * (`final`): given how elements are keyed and weighed, it returns what it will draw, or null to leave it to the
   * engine. `cpu` is the engine's result, for what can't work with the renderer's. `patches`: the same weights as a
   * rule of where each element's centre is, when they are one (Field › Noise), for a renderer that works them out itself.
   */
  weigh?: (geo: Geometry, ctx: ModifierContext, keyOf: (s: Shape, i: number) => number, weightOf: (key: number, index: number, count: number, part: Geometry) => number, amount: number, limits: [number, number], cpu: () => Geometry, patches?: readonly FieldPatch[]) => Geometry | null;
  /**
   * A renderer's packed copies, each by its centre (x, y pairs in `points`): a Field weighs them into `weights`
   * (and sets `done`) instead of working on the drawing, when its weight is by element centre alone.
   */
  atPoints?: { points: Float64Array; weights: Float32Array; done: boolean };
  /** Inside a Range, Field, Stagger or Each: which element this is of how many (Arrange pairs it by its order). */
  element?: { index: number; count: number };
  /** Inside a group with Physics: that Physics owns the simulation (Gravity hands it its forces). */
  inWorld?: boolean;
  /** What it copies is turned in space afterwards, by what runs apart from its stack (Clone 3D's Flat). */
  inSpace?: boolean;
  /** The layer has a 3D camera: down is down in its space, however what falls is turned itself. */
  upright?: boolean;
  /** The document's light (Document › Light), when it has one: Lift shades by it on the GPU. */
  light?: import('./scene').ResolvedLight;
  /** Each: the context its children's formulas run in (scene values, props), from the scene's formula pass. */
  expressions?: unknown;
  /** Each: its own formulas that read the element (`where`), kept to be worked out per element. */
  perElement?: Record<string, unknown>;
  /** Each: what its formulas read of the frame (the engine's eachKey), so an unchanged result can be kept. */
  expressionsKey?: unknown;
  /**
   * Nothing else reads this effect's result: it goes to the frame as it is, at most moved as a whole (its
   * object's trailing Transform / Transform 3D and placement). A renderer's version of the effect may then
   * leave its work to the renderer (`Shape.batch`). Only with the engine's `locals` option.
   */
  final?: boolean;
  /**
   * Asked by a renderer's version of Clone: the copies come as one shape per shape of the drawing, with the
   * copies' matrices (`Shape.packed`), instead of a shape per copy. Only for a result nothing else reads as shapes.
   */
  packed?: boolean;
  /**
   * The types of the enabled effects that work on this one's result after it, in its stack (and, nested in an
   * Each or Event, after it there): what a renderer's version looks at before leaving work to the renderer that
   * a later effect could not see. Absent when not known.
   */
  following?: readonly string[];
  /** The renderer draws solids itself: one that nothing else reads by its faces may go to it as one shape (see solidshape.ts). */
  solids?: boolean;
  /** Its object, or a group around it, is translucent or blended. */
  seeThrough?: boolean;
  /** `final`, and what comes after works on the whole drawing (filters) or only says what air there is (Wind), with the object opaque (seen through, each line shows over the next): its shapes may be joined. */
  last?: boolean;
  /**
   * Each › Shape: the shape this stack starts from, rebuilt with other values for its own parameters (Inner,
   * Outer…), in the stack's source coordinates; `weight` (a Field's, Range's or Stagger's) takes each value only
   * that far from the shape's own (or from `from`, what an earlier Shape gave the copy). Only on shape objects; null when the values build nothing.
   */
  /** Alternative input for a generated copy (Random Instance). */
  copySource?: (index: number) => Geometry;
  rebuild?: (params: Record<string, number>, weight?: number, from?: Record<string, number>) => Geometry | null;
}

/** A stack's place in the scene: `world` takes its coordinates to the scene's; `frame` is the document box. */
export interface SceneSpace {
  world: Mat;
  frame: Bounds;
  /**
   * The scene's `physicsBounds`: takes document coordinates into this stack's (the inverse of its full place
   * in the scene), so Physics can raise walls at the document's edges (`frame`). Absent when off.
   */
  edges?: Mat;
  /** From the document into this stack (the inverse of its full place in the scene), when the scene has one: Gravity's floor on the document's bottom edge. */
  document?: Mat;
  /** That document's box, when it isn't `frame` (inside a composition, its own document). */
  documentFrame?: Bounds;
  /** The pointer's recent path in Play (Hover push): scene times and points in this stack's coordinates. */
  sweeps?: { at: number; point: [number, number] }[];
}

/**
 * What an effect with `history` sees of its past: its input (and its own parameters, resolved) at another
 * scene time. The engine evaluates the scene at that time with the stack cut right before the effect, so
 * the answer is the same whether the scene plays, jumps or exports.
 */
export interface HistoryLookup {
  /** This effect in this scene, apart from the time: what is kept under it holds while it doesn't change. */
  key: string;
  /**
   * The same, apart from what is born at runtime too (Mouse Instance copies): a click doesn't change it, an
   * edit does. Physics keeps its running world under it.
   */
  scope: string;
  /** The scene time now, in seconds. */
  now: number;
  /** The scene's frames per second and its timeline's length (seconds). */
  fps: number;
  duration: number;
  /**
   * Input and parameters at scene time `t` (seconds); null if it can't be known. `matrix`: where the object was
   * placed then (its local coordinates to the document's).
   */
  at(t: number): { geo: Geometry; params: Record<string, unknown>; matrix?: Mat } | null;
}

export type TrailLookup = (id: string, length: number, samples: number) => [number, number][] | null;

/**
 * Another object's drawing as it comes into one of its effects: in this stack's coordinates (`geo`) and in its own
 * (`own`), where `box` is the box that effect measures on; `matrix`: from its coordinates to this stack's.
 */
export type InputLookup = (id: string, effect: string) => { geo: Geometry; own: Geometry; matrix: Mat; box: Bounds } | null;

export interface ModifierDef<P extends ParamSchema = ParamSchema> {
  type: string;
  label: string;
  kind: 'deformer' | 'generator' | 'effector' | 'style' | 'filter';
  /**
   * The result takes up another area (copies, a reflection…): the effects below measure their fractions
   * (centre, radius, strength…) on the box of what this one outputs, not on the source's.
   */
  reframe?: boolean;
  /**
   * Changing it redraws too much to follow the pointer: while one of its values is dragged in an editor it stays as
   * it was, and is worked out on release. Without it, only when it turns out to be slow (interaction.ts `SLOW`);
   * `false`: never, it has a quick draft of its own.
   */
  onRelease?: boolean;
  /**
   * Mask: does not change the geometry; the document wraps the whole object (after its stack and its
   * filters) in a `<mask>` made from another object. See modifiers/mask.ts.
   */
  mask?: boolean;
  /**
   * Reads its own input at other times (`ctx.history`): Physics, to know when its pieces changed. Slower,
   * since the scene is evaluated at those times too; while doing so the stack stops right before it.
   */
  history?: boolean;
  /**
   * A renderer's version of an effect that takes what the renderer was left to draw (`Shape.batch`) as its input:
   * the effect before it may still be told its result is `final`.
   */
  batches?: boolean;
  /** As `batches`, only for what these effects leave to the renderer (svertikGL: an Explosion takes a Sand's grains). */
  batchesOf?: readonly string[];
  /** Its params are free (Each › Shape: the shape's own parameter names), kept as given instead of by schema. */
  freeParams?: boolean;
  /** Family (to group them in the menus even when their kinds differ): 'glitch', 'utils'. */
  family?: string;
  /** Holds nested effects (`children`) though it is not an effector: RGB Split, Halo, Keep Bounds. */
  holds?: boolean;
  params: P;
  apply(geo: Geometry, params: ParamValues<P>, ctx: ModifierContext): Geometry;
  /**
   * Only for `filter` kind: they don't change the geometry; they give SVG filter primitives that read `input`
   * and leave their result in `out`. `place` says where the object is in the document (for zoned filters).
   * They apply to the whole object, after its other effects, in stack order. `inner`: for a filter that holds
   * others (Halo): their primitives, reading `input` and leaving their result in `out`; absent when it holds none.
   * `io.base`: the picture as it reached the first filter of this type in the stack, when this is a later one.
   */
  filter?(params: ParamValues<P>, io: { input: string; out: string; id: string; base?: string }, place: FilterPlace, inner?: (input: string, out: string) => string): string;
  /**
   * How far the filter reaches beyond the object's box, in document units (so it isn't clipped); `box`, the box it
   * is for, when the reach grows with it (Glass › Bulge magnifies about a point).
   */
  filterPad?(params: ParamValues<P>, box?: { width: number; height: number }): number;
  /**
   * It works on the objects of a group (Physics): the editor adds it as a group of its own, named and drawn as the
   * effect, at the top level when nothing is selected, and a loose object selected goes into it.
   */
  group?: boolean;
  /** A filter whose picture may reach anywhere (Feedback's trails): its area is the whole document. */
  page?: boolean;
  /** Guides for the editor canvas (lines and points, in object coordinates): the bones of Bones. */
  guides?(params: ParamValues<P>, bounds: Bounds): { lines: (readonly [number, number])[][]; points: (readonly [number, number])[] };
}

/** Where the object a filter applies to is, in the document. */
export interface FilterPlace {
  /** What is filtered is lines alone, with no fill anywhere. */
  bare?: boolean;
  /** A point of the object in fractions of its box (0–1), already in the document (with its rotation and scale). */
  point(fx: number, fy: number): readonly [number, number];
  /** The size of the object (its longest side), in the document: for relative measures. */
  size: number;
  /** The rotation of the object, in degrees. */
  rotation: number;
  /** The area of the filter: [x, y, width, height]. */
  region: [number, number, number, number];
}

/** Type helper: infers the parameters from the schema. */
export const defineModifier = <P extends ParamSchema>(def: ModifierDef<P>): ModifierDef<P> => def;

/** Default values, completed with whatever comes in the scene. */
export function resolveParams<P extends ParamSchema>(schema: P, given: Record<string, unknown> = {}): ParamValues<P> {
  const out: Record<string, unknown> = {};
  for (const [name, spec] of Object.entries(schema)) {
    const v = given[name];
    out[name] = v === undefined ? spec.default : v;
  }
  return out as ParamValues<P>;
}

/** The same parameters with `by` added to their seeds (after a Random Seed). */
export function reseedParams<P extends ParamSchema>(schema: P, params: ParamValues<P>, by: number | undefined): ParamValues<P> {
  if (!by) return params;
  const out: Record<string, unknown> = { ...params };
  for (const [name, spec] of Object.entries(schema)) if (spec.type === 'seed') out[name] = Number(out[name]) + by;
  return out as ParamValues<P>;
}

/**
 * Parameters of a modifier for copy k (1, 2, 3…) inside Step:
 * numbers grow from their neutral value; the seed changes per copy; the rest stays.
 */
export function rampParams(schema: ParamSchema, params: Record<string, unknown>, k: number): Record<string, unknown> {
  const out: Record<string, unknown> = { ...params };
  for (const [name, spec] of Object.entries(schema)) {
    const v = params[name];
    if (spec.type === 'seed' && typeof v === 'number') out[name] = v + Math.round(k) - 1;
    if ((spec.type !== 'number' && spec.type !== 'angle') || spec.ramp === false || typeof v !== 'number') continue;
    const n = spec.neutral ?? 0;
    out[name] = n + (v - n) * k;
  }
  return out;
}

/** For Range and Field: numbers and angles, from their neutral to their value, by weight w (0–1). Seeds don't change. */
export function weightParams(schema: ParamSchema, params: Record<string, unknown>, w: number): Record<string, unknown> {
  const out: Record<string, unknown> = { ...params };
  for (const [name, spec] of Object.entries(schema)) {
    const v = params[name];
    if ((spec.type !== 'number' && spec.type !== 'angle') || spec.ramp === false || typeof v !== 'number') continue;
    const n = spec.neutral ?? 0;
    out[name] = n + (v - n) * w;
  }
  return out;
}

/**
 * Random values for the dice. Respects the schema ranges; what makes no sense to randomize
 * (colours, offsets in pixels…) stays as it is.
 */
/**
 * "To zero": numbers and angles to 0 (or to their neutral value, like scale 1; or to their minimum if 0 isn't allowed).
 * Points, colours, modes, texts and seeds are left alone.
 */
export function zeroParams(schema: ParamSchema, current: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...current };
  for (const [name, spec] of Object.entries(schema)) {
    if (spec.type === 'angle') out[name] = 0;
    else if (spec.type === 'number') {
      const v = spec.neutral ?? 0;
      out[name] = Math.min(spec.max ?? Infinity, Math.max(spec.min ?? -Infinity, v));
    }
    // A place in the drawing (centre, pivot, corner…) doesn't go to 0,0 (the corner): it goes back to its default.
    else if (spec.type === 'point' && spec.unit === 'fraction' && spec.handle !== false) out[name] = [...spec.default];
    // The other points are distances (gap, offset): to zero, or to their minimum.
    else if (spec.type === 'point') out[name] = spec.default.map(() => Math.max(spec.min ?? -Infinity, 0));
  }
  return out;
}

export function randomizeParams(schema: ParamSchema, current: Record<string, unknown>, rand: () => number): Record<string, unknown> {
  const out: Record<string, unknown> = { ...current };
  // Triangular distribution (mean of two): more often near the middle of the range than at the edges.
  const between = (a: number, b: number) => a + (b - a) * ((rand() + rand()) / 2);
  const snap = (v: number, step?: number) => (step ? Math.round(v / step) * step : v);
  const round = (v: number, step?: number) => Number(snap(v, step).toFixed(step && step < 1 ? String(step).split('.')[1]!.length : 3));
  for (const [name, spec] of Object.entries(schema)) {
    if (spec.random === false) continue;
    switch (spec.type) {
      case 'number': {
        // Without a range of its own: around the default value (30 % of the range), not end to end.
        // The extremes are rarely useful; normal use is close to the starting values.
        let range = spec.random ?? null;
        if (!range && spec.min !== undefined && spec.max !== undefined) {
          const w = (spec.max - spec.min) * 0.3;
          const lo = Math.max(spec.min, spec.default - w / 2), hi = Math.min(spec.max, spec.default + w / 2);
          range = [lo, hi];
        }
        if (!range) break;
        out[name] = round(between(range[0], range[1]), spec.step);
        break;
      }
      case 'angle': {
        const [a, b] = spec.random ?? [spec.default - 45, spec.default + 45];
        out[name] = Math.round(between(a, b));
        break;
      }
      case 'point': {
        if (spec.handle === false && !spec.random) break;
        const [a, b] = spec.random ?? [0.2, 0.8];
        const base: readonly number[] = spec.randomRelative ? spec.default : spec.default.map(() => 0);
        const x = round(base[0]! + between(a, b));
        // Linked: the same change in all.
        out[name] = base.map((c, i) => (i === 0 ? x : spec.linked ? round(c + (x - base[0]!)) : round(c + between(a, b))));
        break;
      }
      case 'seed':
        out[name] = 1 + Math.floor(rand() * 9999);
        break;
      case 'enum':
        if (spec.animatable === false && spec.random === undefined) break; // axes and modes: the user's decision
        out[name] = spec.options[Math.floor(rand() * spec.options.length)];
        break;
      case 'boolean':
      case 'color':
      case 'palette':
      case 'points':
      case 'node':
      case 'nodes':
      case 'text':
      case 'font':
        break;
    }
  }
  return out;
}

/** Fraction of the source box → SVG coordinates. */
export const fromFraction = (b: Bounds, [fx, fy]: readonly [number, number]): [number, number] => [
  b.x + fx * b.width,
  b.y + fy * b.height,
];

export const deg = (a: number) => (a * Math.PI) / 180;

/** The editor menus effects are grouped in, in the order the top bar shows them. */
export const EFFECT_MENUS = ['Deform', 'Cut', 'Repeat', 'Draw', 'Effect', 'Motion', 'Style', 'GL', '3D', 'Glitch', 'Filters', 'Experimental'] as const;
export type EffectMenu = (typeof EFFECT_MENUS)[number];

/** Effects whose menu is not their kind's: what they are for, not how the engine runs them. */
const MENU_OF_TYPE: Record<string, EffectMenu> = {
  // Copies of the drawing.
  clone: 'Repeat', objectfill: 'Repeat', mirror: 'Repeat', fractal: 'Repeat', particles: 'Repeat', dust: 'Repeat',
  // The drawing as it was earlier in the animation.
  echo: 'Repeat',
  // Elements by a formula, as Each: which stay, and in which order they are drawn.
  keep: 'Effect', sort: 'Effect',
  // Points of the path, or an area, instead of elements.
  intersection: 'Effect', overlap: 'Effect',
  // A shadow per element, as geometry.
  castshadow: 'Style',
  // New marks and lines drawn from the drawing (tone, links, curves).
  wavelines: 'Draw', halftone: 'Draw', crosshatch: 'Draw', dithering: 'Draw', contour: 'Draw', pixelate: 'Draw',
  network: 'Draw', weave: 'Draw', ends: 'Draw', widthprofile: 'Draw', stringart: 'Draw', spiderweb: 'Draw', connect: 'Draw', trace: 'Draw',
  // Cutting the drawing into pieces, or part of it away.
  boolean: 'Cut', trim: 'Cut', mosaic: 'Cut', voronoi: 'Cut', partition: 'Cut', crack: 'Cut', radialcut: 'Cut', damage: 'Cut', separate: 'Cut', layers: 'Cut', ribs: 'Cut', bevel: '3D', chisel: '3D', material: '3D', extrude: '3D', revolve: '3D', inflate: '3D', polyhedron: '3D', mesh: '3D', clone3d: '3D',
  // Remaking its outline.
  metaball: 'Deform', expand: 'Deform', inline: 'Deform', lift: 'Deform', attractor: 'Deform',
  // Movement, simulation and following other objects.
  // Live inside Each and Event, with the effectors.
  shapevalues: 'Effect', sound: 'Effect',
  // Painted per pixel by svertikGL (GPU only): patterns and the light over them.
  texture: 'GL', relief: 'GL', pixelsorting: 'GL', edges: 'GL', neon: 'GL', feedback: 'GL', flow: 'GL', marble: 'GL', sand: 'GL', cloth: 'GL',
  gravity: 'Motion', wind: 'Motion', physics: 'Motion', rigidbody: 'Motion', softbody: 'Motion', pin: 'Motion', explosion: 'Motion', followpath: 'Motion', lookat: 'Motion', swarm: 'Motion', arrange: 'Motion', hop: 'Motion', release: 'Motion',
  // Still being tried: they work, but they can be slow (a frame can take tens of ms) or behave oddly. The
  // editor hides this menu unless svertik → View → Experimental effects is on; scenes that use them render as ever.
  bones: 'Experimental', reaction: 'Experimental', rope: 'Experimental', spirograph: 'Experimental',
};
const MENU_OF_KIND: Record<string, EffectMenu> = { deformer: 'Deform', generator: 'Repeat', effector: 'Effect', style: 'Style', filter: 'Filters' };

/** The menu an effect belongs to (Deform, Repeat, Draw…): the same in the editor, the command line and the docs. */
export function menuOf(d: { type?: string; kind?: string; family?: string }): EffectMenu | 'Other' {
  if (d.type && MENU_OF_TYPE[d.type]) return MENU_OF_TYPE[d.type]!;
  if (d.family === 'glitch') return 'Glitch';
  if (d.family === 'adjust') return 'Filters';
  return MENU_OF_KIND[d.kind ?? ''] ?? 'Other';
}
