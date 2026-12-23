import type { ImageAdjust } from './adjust';
import type { FilterChain } from './chain';
import { multiply, type Mat } from './matrix';
// Internal geometry: everything is a cubic curve. A shape has subpaths and a style.

export type Vec2 = readonly [number, number];

/** A cubic segment; its start point is the end of the previous segment (or `start`). */
export interface Cubic {
  c1: Vec2;
  c2: Vec2;
  p: Vec2;
}

export interface SubPath {
  start: Vec2;
  segs: Cubic[];
  closed: boolean;
  /**
   * How it was drawn (a Pencil stroke): one sample per anchor, `start` first and then each segment's end, so a
   * closed one ends with its start's again. Kept while its points are only moved; gone when it is rebuilt.
   */
  gesture?: GestureSample[];
}

/** How a stroke was drawn at a point: pointer speed (px/s), pen pressure (0–1; a mouse gives 0.5) and time (s from its start). */
export interface GestureSample { speed: number; pressure: number; time: number }

/** The gesture between two samples, a fraction `t` of the way. */
export function lerpGesture(a: GestureSample, b: GestureSample, t: number): GestureSample {
  return { speed: a.speed + (b.speed - a.speed) * t, pressure: a.pressure + (b.pressure - a.pressure) * t, time: a.time + (b.time - a.time) * t };
}

export type Style = Record<string, string>;

/** Transform controls nested in Rigid Pieces wait for a downstream deformer to act. */
export interface RigidPieceTransform {
  type: 'transform' | 'rotate3d';
  params: Record<string, unknown>;
}

export interface NetworkNodeRef { networkId: string; node: number }
export interface NetworkLinkRef { networkId: string; from: number; to: number; restLength: number; elasticity: number; resistance: number }

/** Initial motion metadata consumed by the next rigid-body simulation. */
export interface Impulse {
  velocity: Vec2;
  spin: number;
  immovable?: boolean;
  attractor?: boolean;
  attractionStrength?: number;
  attractionRange?: number;
  attractionAbsorption?: number;
  attractionSleepThreshold?: number;
  /** Normalized mass-center position within this body group's bounds. */
  centerOfMass?: Vec2;
  /** Pin: a point of the body (in the drawing's coordinates, carried with it as it is placed) held in place; the body turns about it. */
  pin?: Vec2;
}

export interface SoftMaterial {
  mode: string; body: string; stiffness: number; bending: number; volume: number; damping: number; recovery: number; segments: number;
}

/**
 * Pin: which points of a shape a simulation (Gravity, Physics) holds, and where. Points and regions are in the
 * shape's coordinates and are carried with it as it is placed.
 */
export interface PinSpec {
  /** Which points (all of them add up): those within `radius` of each of `centres` (each one the nearest if none), those inside `region` (closed contours of other objects) and the `ends` of open paths. */
  centres?: Vec2[];
  radius?: number;
  region?: { polys: Vec2[][]; evenodd: boolean }[];
  ends?: 'start' | 'end' | 'both';
  /** 0–1: 1 holds them still; less, a spring towards their anchor. */
  strength: number;
  /** Relative pin: the centre of the object they follow now. The pinned points keep their arrangement with their centre there. Absent: they stay where they started, in the scene. */
  follow?: Vec2;
}

/**
 * Sand: grains poured from above into the shape as into a vessel open at the top, piling up inside it, worked out
 * on the GPU (svertikGL). Lengths in the shape's coordinates.
 */
export interface SandFill {
  color: string;
  /** 0–1: how much of the stream rains at each step. */
  pour: number;
  /** The stream: across the drawing from `from` to `to` (its coordinates). */
  from: number;
  to: number;
  /** How far above the drawing the grains start (px), how fast they fall (px/s), how big they are (px). */
  drop: number;
  speed: number;
  grain: number;
  /** 0–1: how much the grains' shades vary. */
  shade: number;
  /** The grains' colours: all `color` (one), each one of `colors` at random, or the colours in turn every
   *  `period` seconds of pouring (layers). */
  coloring: 'one' | 'random' | 'layers';
  colors: string[];
  period: number;
  /** Each grain's shape: another object's drawing as a mask, MASK_SIZE cells a side (null: square grains), and
   *  how much each one is turned at random (0–1). */
  mask: Uint8Array | null;
  spin: number;
  /** 0–1: how much each grain strays from its cell and grows, over its neighbours (a heap, not a grid). */
  heap: number;
  /**
   * Pour at another time of the simulation (seconds, as `time`), when it may have been otherwise: catching up
   * after a jump, each step pours as it did then. Absent: `pour` all along.
   */
  pourAt?: (time: number) => number;
  /** Whether the grains still falling are painted too (else only the sand settled in the drawing). */
  falling: boolean;
  time: number;
  seed: number;
}

/**
 * Marble: the shape's fill as coloured inks in a liquid held inside its outline, stirred and dropped into, worked
 * out on the GPU (svertikGL). Lengths in the shape's coordinates.
 */
export interface MarbleFill {
  colors: string[];
  /** Cells across the longer side of the drawing. */
  resolution: number;
  /** How fast the stirring moves the liquid (px/s), the size of its eddies (px) and how fast they change (1/s). */
  speed: number;
  eddy: number;
  change: number;
  vorticity: number;
  /** Drops of ink a second, and how wide (px). */
  drops: number;
  dropSize: number;
  /** 0–1: the dark threads where inks meet; and the wet shine. */
  detail: number;
  shine: number;
  /** The inks as they are laid before anything stirs them: a Texture's pattern in `colors`, carried as the place each point comes from (so its edges stay sharp); absent, poured. */
  start?: TextureFill;
  /** Where the stirring starts (absent: everywhere): a place, how far around it, and how fast that reach grows (px/s). */
  stir?: { at: Vec2; radius: number; spread: number };
  time: number;
  seed: number;
}

/**
 * Flow: a fluid the next simulation is carried by (svertikGL: a Particles at the end of the stack), worked out on
 * a grid of `cols` × `rows` cells over `box`, in the shape's coordinates. A stream (`velocity`, px/s) comes in from
 * every edge of the box; the cells of `solid` (1, row by row) are obstacles it goes around, shedding eddies that
 * `vorticity` keeps alive. Outside the box the fluid is the stream.
 */
export interface FlowSpec {
  velocity: Vec2;
  /** 0–1: how much the stream wavers as it comes in (what starts the eddies). */
  turbulence: number;
  /** How strongly the eddies are kept turning (vorticity confinement). */
  vorticity: number;
  /** How fast what it carries takes the fluid's speed (1/s). */
  catch: number;
  seed: number;
  /** x, y, width, height. */
  box: [number, number, number, number];
  cols: number;
  rows: number;
  /** The obstacles' cells, or null when there are none. */
  solid: Uint8Array | null;
  /** How fast it comes towards the viewer (px/s; below 0, away), for what flies in depth. */
  rise?: number;
  /** The same fluid in space, for what flies up to `depth` px nearer and further: cols × rows × `layers` cells from `near` on. */
  deep?: (depth: number) => FlowSpec;
  layers?: number;
  near?: number;
}

/**
 * Wind: air moving through the scene, in the shape's coordinates (carried with it as it is placed). The next
 * simulation drags what it moves towards the air's speed there, `catch` per second.
 */
export interface WindSpec {
  /** The air's mean velocity (px/s). */
  velocity: Vec2;
  /** How fast it blows towards the viewer (px/s; below 0, away), for what flies in depth. */
  rise?: number;
  /** Present: the air blows out of this point, and `velocity` is measured from the line out of it at each place (x: away from it, y: around it). */
  from?: Vec2;
  /** 0–1 (absent = 1): how much of that mean velocity pushes; at 0 the air only stirs (gusts and eddies), going nowhere. */
  steady?: number;
  /** 0–1: how much the speed rises and drops over time, about `gustRate` times per second. */
  gust: number;
  gustRate: number;
  /** 0–1: how much the air's speed and direction vary from place to place; `scale` is the size of those eddies (px). They travel with the wind. */
  turbulence: number;
  scale: number;
  /** How fast what it carries takes the air's speed (1/s). */
  catch: number;
  seed: number;
}

/**
 * Where a shape comes from, for a renderer that places shapes itself (svertikGL): what its object's stack made
 * before a trailing run of Transform / Transform 3D (the same object while only those change), those effects (as
 * written; `bounds`: the box they work on) and the object's placement in the document. Only with the engine's
 * `locals` option.
 */
export interface ShapeLocal {
  shape: Shape;
  tail: readonly { type: string; params?: Record<string, unknown>; enabled?: boolean }[];
  bounds: Bounds;
  matrix: Mat;
}

/**
 * A deformer left for the renderer to apply (svertikGL's Noise on the GPU): its resolved parameters, the box it
 * measured, and the copy's matrix when it ran (`before`; null for a shape that isn't a placed copy).
 */
export interface ShapeDeform {
  type: string;
  params: Record<string, number>;
  bounds: Bounds;
  before: Mat | null;
}

/** See Shape.finish (modifiers/material.ts). */
export interface FinishFill {
  glass: number; /** How much a picture on it covers the glass. */ print: number; refraction: number; body: number; tint: number; dispersion: number; roughness: number; specular: number; metalness: number;
  iridescence: number; film: number; reflection: number; sky: string; ground: string; horizon: number; envRotation: number; spots: number;
}
/** See Shape.relief (modifiers/relief.ts). */
export interface ReliefFill {
  /** px; light angle (degrees, the direction it comes from, clockwise from the right) and elevation (degrees). */
  depth: number; angle: number; elevation: number;
  /** 0–1: the drawing itself rounded from its outline (a circle: a sphere; a letter: puffed up). */
  inflate?: number;
  /** 0–1: darker towards the outline, as where rounded things touch. */
  occlusion?: number;
  /** 0–1 and the box it sits on (document px, x0 y0 x1 y1): the whole drawing, all its pieces, bulging as one dome. */
  dome?: number;
  domeBox?: [number, number, number, number];
  /** 0–1. */
  ambient: number; specular: number; roughness: number;
  /** #rrggbb. */
  light: string;
  /**
   * `rgb`: three lights instead of one, red from `angle` and green and blue 120° and 240° further round, at the same
   * elevation: together white where the surface is flat, a hue of its own for each way a slope faces.
   */
  lights?: 'rgb';
  /**
   * Finish: how much it mirrors a studio around it (sky above, ground below, a bright horizon; `envRotation`
   * degrees), how much it is metal (its reflection takes its colour, its diffuse light goes), and a thin-film
   * iridescence (0–1, with `thickness`). `horizon` (0–1, absent 1): how soft the studio's horizon is (0: a sharp
   * line); `dispersion` (0–1): the mirrored studio split by colour, red one way and blue the other, so a sharp
   * horizon reflected shows a rainbow along it.
   */
  reflection: number; metalness: number; sky: string; ground: string; envRotation: number; iridescence: number; thickness: number;
  horizon?: number; dispersion?: number;
  /** How many round lights hang in that studio (0 or absent: none), in the light's colour. */
  spots?: number;
  /**
   * Mirrors: the surface cut into flat square tiles `tile` px across in the drawing's own coordinates (0 or absent:
   * smooth), each facing as the surface does at its middle and tilted `tilt` (0–1) its own way, `gap` px apart.
   */
  tile?: number; gap?: number; tilt?: number;
  /** Parallax: px the highest parts shift against the lowest, as seen from `view` (degrees, the direction it is seen from). */
  parallax: number; view: number;
  /**
   * The height taken from another object (Geometry.heights[key]) instead of from what paints the fill. `local`: laid
   * on the drawing (where its Image Fill's picture is, or covering `frame`, a box in the drawing's own coordinates:
   * x, y, width, height); `world`: where that object is in the document.
   */
  map?: { key: string; mapping: 'local' | 'world'; frame?: [number, number, number, number] };
}

/** An object read as a height, as `Geometry.heights` has it. */
export const heightKey = (source: string, mapping: 'local' | 'world'): string => `${source}:${mapping}`;

/** See Shape.texture (modifiers/texture.ts). */
export const TEXTURE_PATTERNS = ['checker', 'noise', 'voronoi', 'stripes', 'rings', 'contours', 'dots', 'smoke', 'marble', 'wood', 'strata', 'caustics', 'glitter', 'bubbles', 'custom'] as const;

export interface TextureFill {
  pattern: (typeof TEXTURE_PATTERNS)[number];
  mapping: 'local' | 'world';
  /** px across a cell; degrees; px. */
  size: number; rotation: number; offset: Vec2;
  /** #rrggbb, at least one. */
  colors: string[];
  seed: number; evolution: number; contrast: number; jitter: number; edge: number;
  /** Evolution each copy adds to that of the one before, on a shape that stands for many (`batch`); absent: none. */
  copyStep?: number;
  /** Stripes and Rings: how wide the lines are; Dots: how big; Glitter: how many flakes; Caustics: how wide the light (0–1). */
  amount: number;
  /** Noise that bends the pattern (in cells) and how fine it is: a checker or stripes turned liquid. */
  warp: number; warpScale: number;
  /** Custom: the value of each pixel (0–1 across the colours), a formula of pixel.x, y, r, a (in cells), t (Evolution) and d (inside the outline, 0–1). */
  formula?: string;
  /**
   * Contours: what the bands follow (`distance` from the outline, parallel to it; `inflate`, the heights of Relief's
   * Inflate membrane: hills) and how many before a flat top (0: all the way).
   */
  source?: 'distance' | 'inflate'; levels?: number;
  /** On a solid: worked out in space, as if it were made of it; how many of the bends done to the solid come before it (see bakedOf). */
  through?: number;
  /** Strata: how many lines, how much of the finest ones (0–1) and how drawn out the curves are (0–1). */
  lines?: number; detail?: number; stretch?: number;
}

export interface Shape {
  /** See ShapeLocal (svertikGL). */
  local?: ShapeLocal;
  /** See ShapeDeform (svertikGL): its points are not moved yet. */
  deform?: ShapeDeform[];
  /**
   * Copies of one drawing, packed (see ModifierContext.packed): the drawing and six numbers per copy, its matrix.
   * `box`: around them all (x0, y0, x1, y1). A shape with this has no points of its own.
   */
  packed?: { source: SubPath[]; matrices: Float64Array; box: [number, number, number, number]; /** Each copy's grid row and column (−1 off a grid), in pairs. */ cells?: Int32Array; /** How many copies in a row make one element (Morph's steps); absent: each is its own. */ per?: number; /** One of the drawings of a Random Instance: its copies are others than those of the shapes beside it, not the same ones' other parts. */ apart?: boolean };
  /**
   * This shape stands for many that the renderer draws itself (svertikGL's Each on the GPU): what it needs to,
   * the renderer's own. Its outline is only the box around them. Only from an effect told its result is `final`.
   */
  batch?: object;
  /**
   * What the renderer draws for this shape may go anywhere, not only inside its outline (svertikGL's Particles: the
   * GPU moves them). A filter over it then covers the whole document, not the outline's box.
   */
  roams?: boolean;
  /** A thread of a web (Spider Web): a Rope ties its ends to the threads they lie on. */
  web?: boolean;
  /** Material properties only; motion is evaluated by Gravity or Physics. */
  softBody?: SoftMaterial;
  /** Points held by the next simulation (Pin effects, in stack order). */
  pins?: PinSpec[];
  /** Air that the next simulation moves this shape through (Wind effects; they add up). */
  wind?: WindSpec[];
  /** Marble: its fill is inks in a liquid on the GPU. */
  marble?: MarbleFill;
  /** A solid's face that shows a liquid run over the whole solid (Marble on a 3D shape): the renderer's own, read at `surface.at`. */
  liquid?: unknown;
  /** Sand: grains poured into it, on the GPU. */
  sand?: SandFill;
  /** The fluid that the next simulation moves this shape through (Flow; the last one counts). */
  flow?: FlowSpec;
  /** Clicks on this body in Play (scene time; direction in document coordinates). A Physics with Poke consumes them. */
  pokes?: { at: number; dir: Vec2; body?: string }[];
  /** Runtime: a body of a Physics with Poke (the player pushes it on a click instead of generating Mouse copies). */
  pokeable?: boolean;
  /** Double-clicks on this body in Play (scene times). A Physics with Burst breaks it from the first one on. */
  bursts?: { at: number; body?: string }[];
  /** Runtime: a body of a Physics with Burst that a double-click can still break. */
  burstable?: boolean;
  /** Runtime: a piece of a burst body, and how fast (px/s) it leaves the body's centre. */
  burstSpeed?: number;
  /** Drags of this body in Play (the pointer's path in document coordinates). A Physics with Drag & throw follows them. */
  drags?: { id: number; points: { at: number; x: number; y: number }[]; end?: number; body?: string }[];
  /** Runtime: a body of a Physics with Drag & throw (the player lets the pointer grab it). */
  draggable?: boolean;
  /** Runtime: which body of its Physics this shape is (node and element key), for the player's gestures. */
  body?: string;
  /** Forces for the Physics of an enclosing group (a Gravity inside it): its pull and its floor. Physics consumes them. */
  force?: { acceleration: Vec2; plane?: { point: Vec2; normal: Vec2 } };
  /** Range IDs which affect this element; diagnostic only, never scene state. */
  rangeSelections?: string[];
  /** Runtime material frame, from pre-motion geometry to current stack coordinates. */
  patternTransform?: Mat;
  /**
   * A face of a solid (Extrude, Revolve, Polyhedron): `map` (3×3, row-major, projective) takes a point of the
   * pre-motion frame to the face's own surface, so a Texture lies on it as on the solid, in perspective; `shade`
   * multiplies the pattern and `shine` adds the light's colour, as the face's light does to a plain colour.
   */
  /** `ramp`: light that changes across it (smooth shading, a bulb): t = clamp(ax·x + ay·y + offset) on the page, from [shade, shine] to [shadeTo, shineTo]. */
  surface?: { map: number[]; shade: number; shine: number; ramp?: { axis: [number, number, number]; shadeTo: number; shineTo: number }; corners?: number[]; /** With a `liquid`: where each corner is on its sheet (u·w, v·w, w), holes after the outline. */ at?: number[] };
  /**
   * Runtime: the colour at each corner of its first contour (rgba 0–1, in order), for a renderer that blends them
   * across it (a solid's face shaded smoothly: its neighbours meet it in the same colour). Its fill is the nearest a
   * gradient gets; `surface.corners` is the same for a pattern on it: light factor and shine per corner.
   */
  shading?: number[];
  /** The fill `shading` goes with: another fill (an effect painted it since) and `shading` no longer stands. */
  shadingFill?: string;
  /**
   * A solid's face: how near the viewer each corner is (1 / its distance from the camera, which runs straight across
   * the face as it is seen), and which space it is in: in one space, a renderer shows at each pixel the nearest face.
   */
  depths?: { at: number[]; space: object };
  /**
   * Copies the renderer moves itself in depth (a Swarm with Depth left to svertikGL) in a layer's 3D space: `view`
   * (3×4, row-major) takes a point of the document and its px towards the viewer to the camera's own axes, about
   * `centre` on the page, seen from `distance`; `reach`: the least and most near (as `depths`) any of them may come.
   * `depths.space` of the solids there is `key`. `between`: only the copies this near (px, before the object's own
   * scale) are drawn here, the others by another shape with the same copies (`again`: not the first), so the flat
   * drawings of the space go between them.
   */
  space?: { view: number[]; centre: Vec2; distance: number; reach: [number, number]; key: object; between?: [number, number]; again?: boolean; /** A solid: the row that gives how high each of its points is, as `between` counts. */ height?: number[] };
  /** In a map of blur (Depth of field), for those copies: each one's grey, tone[0] + tone[1] × how near it is. */
  tone?: [number, number];
  /** Clone placement retained until a later Image Fill consumes it as the material frame. */
  materialTransform?: Mat;
  /** The values Each › Shape (or one in a Field, Range or Stagger) rebuilt this copy with: the next one starts from them. */
  shapeValues?: Record<string, number>;
  /** Runtime rigid-body grouping, independent of the per-element clone indices used by effectors. */
  bodyGroup?: number;
  /** Elements marked by Rigid Pieces; compatible deformers move each group without bending it. */
  rigidGroup?: number;
  /** Mix between normal pointwise deformation (0) and whole-piece rigid motion (1). */
  rigidAmount?: number;
  /** Deferred per-piece transforms; consumed by the first downstream deformer that changes this piece. */
  rigidTransforms?: RigidPieceTransform[];
  /** Runtime graph node identities used to keep Network links attached during rigid-body motion. */
  networkNodes?: NetworkNodeRef[];
  /** Runtime endpoints for a Network link; Gravity uses the attached nodes' body transforms. */
  networkLink?: NetworkLinkRef;
  /** Anchor point used when compatible deformers rotate this rigid piece. */
  rigidPivot?: 'center' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';
  impulse?: Impulse;
  /** Embedded or linked raster image carried by a rectangular path footprint. */
  image?: { href: string; width: number; height: number; preserveAspectRatio: string; adjust?: ImageAdjust };
  /** Image painted inside this path, in its original material coordinates. */
  imageFill?: {
    href: string; x: number; y: number; width: number; height: number;
    sourceWidth: number; sourceHeight: number;
    fit: 'cover' | 'contain' | 'stretch'; scale: number;
    position: Vec2; background: string;
    /** local (absent): the picture goes along with the shape (patternTransform); world: x/y/width/height are the document's, and it stays there. */
    mapping?: 'local' | 'world';
    /** Beyond the picture: none (absent, the background), repeat or mirror (tiles turned over one by one). */
    repeat?: 'none' | 'repeat' | 'mirror';
    /** Degrees, about the box's centre. */
    rotation?: number;
    /** An image object's picture drawn as this fill (svertikGL, to deform it), and its adjustments. */
    fromImage?: boolean;
    adjust?: ImageAdjust;
    /** On a solid: how much of it is laid over the fill (absent: all). */
    fade?: number;
  };
  /**
   * A procedural pattern painted inside this path by svertikGL (the Texture effect); SVG and other exports draw the
   * fill colour instead. `mapping` local: in the drawing's own frame (`patternTransform`, from it to where it is now),
   * so it goes along with the shape; world: in document coordinates, one pattern the shapes are windows on.
   */
  texture?: TextureFill;
  /**
   * Light and depth over what its Texture or Image Fill paints (the Relief effect): the pattern's height or the
   * picture's brightness as a surface lit by svertikGL. SVG and other exports leave it out.
   */
  relief?: ReliefFill;
  /** What paints each copy of a solid's faces when they differ (Color after a Clone 3D), in the order of its copies, again from the first after the last. */
  perCopy?: { fill?: readonly string[]; stroke?: readonly string[] };
  /** What a solid's faces are made of (Material), for svertikGL. */
  finish?: FinishFill;
  /** How deep (px) what is laid on a solid's surface looks (Relief): its height leans the light at each pixel, in svertikGL. */
  bump?: number;
  subpaths: SubPath[];
  style: Style;
  /** Copy number given by Clone (for effectors like Step). */
  clone?: number;
  /**
   * The element it was inside the drawing a Clone copied (a group's child, a copy of an earlier Clone): inside
   * an Each, each copy's parts are elements again, so Boolean, Step… work within the copy.
   */
  part?: number;
  /** After a Random Seed: which element it is part of and what is added to the seeds of the effects done to it (copyseed.ts). */
  reseed?: { copy: number; seed: number };
  /** Left by Life: whether its cell is alive (0/1), for how many generations, and its species (1, 2…; 0 dead). */
  life?: { alive: number; age: number; species: number; state: number };
  /** Original zero-based cell of a Clone grid (a packed tile uses its top-left cell). */
  gridRow?: number;
  /** A radial Clone copy's ring: 1 the innermost (element.ring). */
  cloneRing?: number;
  /** A Clone copy placed along a drawn stroke: the gesture where it sits (element.speed, pressure, time). */
  gesture?: GestureSample;
  gridColumn?: number;
  /** Grid cells a packed tile covers along each side (2 for a 2×2 copy); absent = 1. */
  gridSpan?: number;
  /** Runtime: the hits of the body this shape belongs to in the last seconds (Physics, Gravity), for Event › Impact. */
  impacts?: { at: number; speed: number; point: Vec2 }[];
  /** Runtime: notes to play (Event › Sound), each once when its time comes; the player reads them, nothing draws them. */
  sounds?: SoundCue[];
  /** Mirror branch path, used to keep generated filters' raster regions local. */
  filterRegion?: string;
  /** How many of its filters (the innermost of `wrap`) a Mirror reflected with it: those are one for each reflection; the ones put on later, the mirrored object's own and its groups', hold them all. */
  filterDepth?: number;
  /** Runtime input emission, shared by copies from one Mouse event. */
  emission?: number;
  /** Let out by Release: a body born where it is, never a piece of another (Physics). */
  released?: boolean;
  /** Let out into other drawings (Release › Into): their walls, which a Physics or Gravity after it keeps the bodies in. */
  walls?: Geometry;
  /** Internal tag for keeping a parent's nested shapes in one time signal. */
  signalGroup?: number;
  /** In a text: which word and which line the letter belongs to (for Range by words or lines). */
  word?: number;
  line?: number;
  /** Scene object it comes from (to select it on the canvas). */
  node?: string;
  /** Gradients its style uses (`fill="url(#id)"`); the renderer writes them in <defs>. */
  gradients?: Gradient[];
  /** Filter groups wrapping it, from outside in (ids of `Geometry.filters`). */
  wrap?: string[];
  /**
   * Runtime: this shape is `source` placed by `matrix` (a Clone copy, then moved, turned or scaled as a whole).
   * The renderer can then draw the source once and each copy as a `<use>` with its matrix. Only a hint: it is
   * used only while the points still are exactly the source through the matrix (see `instanceOf`), so an effect
   * that bends the copy afterwards needn't know about it.
   */
  instance?: InstanceRef;
}

/** A shape drawn as a placed copy of another's outline (see `Shape.instance`). */
export interface InstanceRef {
  source: SubPath[];
  matrix: Mat;
}

/**
 * One filter of a chain as data, for a renderer that computes filters itself instead of reading SVG markup: its
 * effect type and resolved parameters, and where its object is (`size`: its longest side in the document;
 * `rotation` in degrees; `center`: its Area's centre in the document, when it has one).
 */
export interface FilterStep {
  type: string;
  params: Record<string, unknown>;
  size: number;
  rotation: number;
  center?: readonly [number, number];
  /** What it filters is lines alone, with no fill anywhere: Glass bends the lines themselves, as there is no surface to bend within. */
  bare?: boolean;
  /** Area › Points: each point in the document and its amount (0–1). */
  spots?: readonly (readonly [number, number, number])[];
  /** The effects nested in this one (Halo: those that apply to the halo alone), in order: filters and deformers. */
  children?: FilterStep[];
  /** On a nested deformer: the object's box in the document, [x, y, width, height] (what it deforms within). */
  box?: [number, number, number, number];
  /**
   * Another object the filter reads as a map (Displace › Map › Object): its shapes placed in the document, inside
   * the filters they carry (`wrap`), for a renderer that paints them itself.
   */
  map?: Shape[];
  /** Cloth: the drawing's box in the document (its strokes included; Neon: without them), as its top left corner and its two sides. */
  sheet?: { at: Vec2; across: Vec2; down: Vec2 };
  /** Cloth: the balls that push it, [x, y, radius], and the air it hangs in. */
  bodies?: [number, number, number][];
  wind?: WindSpec;
}

/** An SVG filter for a group of shapes: its primitives and the area it covers (in the document). */
export interface FilterDef {
  markup: string;
  region: [number, number, number, number];
  /** The filters as data (see `FilterStep`): absent for a mask, or when what wrote the markup didn't give them. */
  steps?: FilterStep[];
  /**
   * `mask`: not a filter but a mask (`<mask>`): `markup` is what draws it, already in the document.
   * `alpha`: the shape counts (its opacity), not its colours.
   */
  kind?: 'filter' | 'mask';
  alpha?: boolean;
  /**
   * A mask as data, for a renderer that paints it itself: the shapes that draw it, placed in the document (in
   * Shape mode already in white; with their own colours and filter groups in Luminance). The masked object shows
   * as much as their picture is bright, or with `invert` as much as it is not. `box`: outside it nothing shows
   * (absent when that isn't known: inverted, or shapes with filters of their own). `within`: where the masked
   * object itself paints, its filters included (absent when not known).
   */
  mask?: { shapes: Shape[]; invert: boolean; box?: [number, number, number, number]; within?: [number, number, number, number] };
}

/** Gradient relative to each shape's box (objectBoundingBox): it follows the shape when moved or scaled. */
export interface Gradient {
  id: string;
  kind: 'linear' | 'radial';
  /**
   * Points (a Gradient's Points kind): colours placed anywhere in the box (fractions of it, as x1…), blended
   * smoothly between them, each one's own colour at its place; `power` how sharply (2 soft, higher in cells).
   * svertikGL paints them; SVG and Lottie draw the radial gradient this one also is, an approximation.
   */
  points?: { x: number; y: number; color: string; opacity: number }[];
  power?: number;
  stops: { offset: number; color: string; opacity?: number }[];
  /** Coordinate system: relative to the shape's box (default) or in user space. */
  gradientUnits?: 'objectBoundingBox' | 'userSpaceOnUse';
  /** Transform applied to the gradient (SVG transform value). */
  gradientTransform?: string;
  /**
   * Where its box coordinates are measured, when not on this shape's own box: this matrix takes them (fractions of
   * another box, such as the whole drawing's) into this shape's box. SVG gets it at the head of gradientTransform;
   * svertikGL and Lottie read it here.
   */
  matrix?: Mat;
  /** How the gradient extends beyond its bounds. */
  spreadMethod?: 'pad' | 'reflect' | 'repeat';
  /** Reference to another gradient (its id), whose attributes/stops are inherited. */
  href?: string;
  /** Linear: from (x1, y1) to (x2, y2), in fractions of the box (or user units). */
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  /** Radial: centre, radius and focus (the brightest point), in fractions of the box (or user units). */
  cx?: number;
  cy?: number;
  r?: number;
  fx?: number;
  fy?: number;
  /** Radial: focal radius (SVG2). */
  fr?: number;
}

export interface Geometry {
  shapes: Shape[];
  /**
   * Runtime: the weight (0–1) the last Field gave each of these shapes, for a Field right after it to blend its own
   * with. Beside the shapes, not on them: the ones a Field leaves alone stay the same objects.
   */
  weights?: Map<Shape, number>;
  /** Runtime: the points an Intersection has just put on it (where they ended up), for its guides. */
  marks?: Vec2[];
  /** Runtime diagnostics from effects, collected by the document evaluator for editor feedback. */
  diagnostics?: { code: string; effectId?: string; message: string; count?: number }[];
  /** viewBox of the source SVG: [x, y, width, height]. */
  viewBox: [number, number, number, number];
  /**
   * Runtime: the solid these shapes are a picture of (Extrude, Revolve, Polyhedron, the 3D shapes), its faces before
   * they are turned, for Clone 3D to place copies of it in space. Only while `shapes` is still that picture.
   */
  solid3d?: import('./modifiers/extrude').SolidModel;
  /**
   * Runtime: several solids in one space whose pictures `shapes` is, one after another (a Random Instance's targets
   * under a Clone 3D, each with its copies): for a Gravity after it to drop them all together.
   */
  solids3d?: import('./modifiers/extrude').SolidModel[];
  /** Runtime: the flat drawings Clone 3D laid as cards in space (each with its turn and place), for another Clone 3D. */
  cards3d?: import('./modifiers/clone3d').CardModel;
  /** SVG filters (shadow, blur…) of the objects that have them, by id. See `Shape.wrap`. */
  filters?: Record<string, FilterDef>;
  /** The objects Reliefs read as a height (ReliefFill.map), by key, placed in the document, and the box each takes. */
  heights?: Record<string, { shapes: Shape[]; box: [number, number, number, number] }>;
  /** The scene's background colour (only on a whole document's geometry). Static exports draw it. */
  background?: string;
  /**
   * Only in a node's source: the point placed at its position (x, y). Without it, the centre of its
   * box. A left-anchored text doesn't move when its words change.
   */
  origin?: Vec2;
  /**
   * Filters that only go on part of the drawing (what is inside RGB Split: the coloured copies), by
   * key. The shapes that carry them have `@key` in their `wrap`; when the node is placed they become
   * real filters (with their id and area). `ref`: the box of that part, for zoned filters.
   */
  inner?: Record<string, { chain: FilterChain; ref: Bounds }>;
}

/** The inner filters of `before` that `after` lacks (an effect that rebuilt the geometry): they are kept. */
export function keepInner(before: Geometry, after: Geometry): Geometry {
  if (!before.inner || after === before) return after;
  return { ...after, inner: { ...before.inner, ...after.inner } };
}

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

const dist = (a: Vec2, b: Vec2) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** A straight line as a cubic (controls at one and two thirds). */
export const line = (a: Vec2, b: Vec2): Cubic => ({ c1: lerp(a, b, 1 / 3), c2: lerp(a, b, 2 / 3), p: b });

/** Splits a cubic at t (de Casteljau). */
export function splitCubic(p0: Vec2, s: Cubic, t: number): [Cubic, Cubic] {
  const a = lerp(p0, s.c1, t);
  const b = lerp(s.c1, s.c2, t);
  const c = lerp(s.c2, s.p, t);
  const d = lerp(a, b, t);
  const e = lerp(b, c, t);
  const m = lerp(d, e, t);
  return [
    { c1: a, c2: d, p: m },
    { c1: e, c2: c, p: s.p },
  ];
}

/** Approximate length from the control polygon (an upper bound, enough to subdivide). */
const hullLength = (p0: Vec2, s: Cubic) => dist(p0, s.c1) + dist(s.c1, s.c2) + dist(s.c2, s.p);

/**
 * Subdivides every segment until none is longer than `maxLength`.
 * Needed before deforming: a long curve with only two controls doesn't bend.
 */
export function subdivide(geo: Geometry, maxLength: number, near?: (p0: Vec2, s: Cubic) => boolean): Geometry {
  return mapSubPaths(geo, (sp) => {
    const segs: Cubic[] = [];
    let p0 = sp.start;
    for (const s of sp.segs) {
      // Only where the deformation acts (`near`): the rest keeps its segments, it won't move.
      const n = near && !near(p0, s) ? 1 : Math.max(1, Math.ceil(hullLength(p0, s) / maxLength));
      let rest = s;
      let from = p0;
      for (let i = n; i > 1; i--) {
        const [a, b] = splitCubic(from, rest, 1 / i);
        segs.push(a);
        from = a.p;
        rest = b;
      }
      segs.push(rest);
      p0 = s.p;
    }
    return { start: sp.start, segs, closed: sp.closed };
  });
}

export function mapSubPaths(geo: Geometry, fn: (sp: SubPath, shape: Shape) => SubPath): Geometry {
  return {
    viewBox: geo.viewBox,
    shapes: geo.shapes.map((shape) => ({ ...shape, subpaths: shape.subpaths.map((sp) => fn(sp, shape)) })),
  };
}

/** Applies a function to every point (anchors and controls). */
export function mapPoints(geo: Geometry, fn: (p: Vec2) => Vec2): Geometry {
  return mapSubPaths(geo, (sp) => ({
    start: fn(sp.start),
    segs: sp.segs.map((s) => ({ c1: fn(s.c1), c2: fn(s.c2), p: fn(s.p) })),
    closed: sp.closed,
    ...(sp.gesture ? { gesture: sp.gesture } : {}),
  }));
}

/** Rebuilds a Network wire between its live endpoints, preserving slack and snapping it when over-tensioned. */
export function networkLinkShape(shape: Shape, start: Vec2, end: Vec2): Shape | null {
  const link = shape.networkLink;
  const source = shape.subpaths[0];
  if (!link || !source) return shape;
  const dx = end[0] - start[0], dy = end[1] - start[1];
  const distance = Math.hypot(dx, dy);
  const rest = Math.max(1e-6, link.restLength);
  if (distance > rest * Math.max(1, link.resistance)) return null;
  const slack = Math.max(0, rest - distance) * Math.max(0, Math.min(1, link.elasticity));
  const bow = Math.min(slack * 0.5, distance * 0.35);
  const normal: Vec2 = distance > 1e-6 ? [-dy / distance, dx / distance] : [0, -1];
  return {
    ...shape,
    subpaths: shape.subpaths.map((path, index) => index === 0 ? {
      ...source,
      start,
      segs: [{
        c1: [start[0] + dx / 3 + normal[0] * bow, start[1] + dy / 3 + normal[1] * bow],
        c2: [start[0] + 2 * dx / 3 + normal[0] * bow, start[1] + 2 * dy / 3 + normal[1] * bow],
        p: end,
      }],
      closed: false,
    } : path),
  };
}

/** Maps geometry while preserving marked pieces as rigid translations and rotations. */
export function mapDeformer(geo: Geometry, fn: (p: Vec2) => Vec2, maxLength = 0, near?: (p0: Vec2, s: Cubic) => boolean): Geometry {
  if (!geo.shapes.some((shape) => shape.rigidGroup !== undefined)) {
    return mapPoints(maxLength > 0 ? subdivide(geo, maxLength, near) : geo, fn);
  }
  const flexible = geo.shapes.filter((shape) => shape.rigidGroup === undefined);
  const refined = maxLength > 0 && flexible.length
    ? subdivide({ viewBox: geo.viewBox, shapes: flexible }, maxLength, near).shapes
    : flexible;
  let flexibleIndex = 0;
  const shapes = geo.shapes.map((shape) => shape.rigidGroup === undefined ? refined[flexibleIndex++]! : shape);
  const groups = new Map<number, Shape[]>();
  for (const shape of shapes) if (shape.rigidGroup !== undefined) {
    const group = groups.get(shape.rigidGroup) ?? [];
    group.push(shape);
    groups.set(shape.rigidGroup, group);
  }
  const transforms = new Map<number, (point: Vec2) => Vec2>();
  const activated = new Set<number>();
  for (const [id, members] of groups) {
    const b = bounds({ viewBox: geo.viewBox, shapes: members });
    const pivot = members[0]?.rigidPivot ?? 'center';
    const fractions: Record<NonNullable<Shape['rigidPivot']>, Vec2> = {
      center: [0.5, 0.5], n: [0.5, 0], ne: [1, 0], e: [1, 0.5], se: [1, 1],
      s: [0.5, 1], sw: [0, 1], w: [0, 0.5], nw: [0, 0],
    };
    const [fx, fy] = fractions[pivot];
    const anchor: Vec2 = [b.x + b.width * fx, b.y + b.height * fy];
    const target = fn(anchor);
    const epsilon = Math.max(Math.hypot(b.width, b.height) * 1e-4, 1e-3);
    let vx = fn([anchor[0] + epsilon, anchor[1]])[0] - target[0];
    let vy = fn([anchor[0] + epsilon, anchor[1]])[1] - target[1];
    if (Math.hypot(vx, vy) < 1e-10) {
      const vertical = fn([anchor[0], anchor[1] + epsilon]);
      vx = vertical[1] - target[1];
      vy = target[0] - vertical[0];
    }
    const angle = Math.atan2(vy, vx), c = Math.cos(angle), s = Math.sin(angle);
    const amount = Math.max(0, Math.min(1, members[0]?.rigidAmount ?? 1));
    const pieceChanged = members.some((shape) => shape.subpaths.some((path) => {
      const points = [path.start, ...path.segs.flatMap((seg) => [seg.c1, seg.c2, seg.p])];
      return points.some((point) => {
        const moved = fn(point);
        return Math.hypot(moved[0] - point[0], moved[1] - point[1]) > 1e-6;
      });
    }));
    let rigidMap = ([x, y]: Vec2): Vec2 => {
      const dx = x - anchor[0], dy = y - anchor[1];
      return [target[0] + dx * c - dy * s, target[1] + dx * s + dy * c];
    };
    if (pieceChanged && amount > 0) {
      for (const operation of members[0]?.rigidTransforms ?? []) {
        const current = mapPoints({ viewBox: geo.viewBox, shapes: members }, rigidMap);
        const box = bounds(current);
        const params = operation.params;
        const px = box.x + box.width * (pivot === 'nw' || pivot === 'w' || pivot === 'sw' ? 0 : pivot === 'ne' || pivot === 'e' || pivot === 'se' ? 1 : 0.5);
        const py = box.y + box.height * (pivot === 'nw' || pivot === 'n' || pivot === 'ne' ? 0 : pivot === 'sw' || pivot === 's' || pivot === 'se' ? 1 : 0.5);
        const previous = rigidMap;
        if (operation.type === 'transform') {
          const rotation = (Number(params.rotation ?? 0) * Math.PI) / 180;
          const scale = Number(params.scale ?? 1);
          const co = Math.cos(rotation) * scale, si = Math.sin(rotation) * scale;
          const tx = Number(params.x ?? 0), ty = Number(params.y ?? 0);
          rigidMap = (point) => {
            const [x, y] = previous(point), dx = x - px, dy = y - py;
            return [px + dx * co - dy * si + tx, py + dx * si + dy * co + ty];
          };
        } else {
          const rx = (Number(params.rotateX ?? 30) * Math.PI) / 180;
          const ry = (Number(params.rotateY ?? 0) * Math.PI) / 180;
          const rz = (Number(params.rotateZ ?? 0) * Math.PI) / 180;
          const [sx, cx] = [Math.sin(rx), Math.cos(rx)];
          const [sy, cy] = [Math.sin(ry), Math.cos(ry)];
          const [sz, cz] = [Math.sin(rz), Math.cos(rz)];
          const scale = Number(params.scale ?? 1), tx = Number(params.x ?? 0), ty = Number(params.y ?? 0), tz = Number(params.translateZ ?? 0);
          const distance = Number(params.perspective ?? 2) * Math.max(box.width, box.height);
          rigidMap = (point) => {
            let [x, y] = previous(point);
            x = (x - px) * scale; y = (y - py) * scale;
            let z = 0;
            [x, y] = [x * cz - y * sz, x * sz + y * cz];
            [y, z] = [y * cx - z * sx, y * sx + z * cx];
            [x, z] = [x * cy + z * sy, -x * sy + z * cy];
            x += tx; y += ty; z += tz;
            const f = distance / Math.max(distance - z, distance * 0.05);
            return [px + x * f, py + y * f];
          };
        }
      }
      activated.add(id);
    }
    transforms.set(id, (source) => {
      // Whole (Amount 100 %): only the piece's own move, never the flexible one it would be mixed with.
      if (amount === 1) return rigidMap(source);
      const flexible = fn(source);
      if (amount === 0) return flexible;
      const rigid = rigidMap(source);
      return [flexible[0] + (rigid[0] - flexible[0]) * amount, flexible[1] + (rigid[1] - flexible[1]) * amount];
    });
  }
  const moved = mapSubPaths({ viewBox: geo.viewBox, shapes }, (path, shape) => {
    const map = shape.rigidGroup === undefined ? fn : transforms.get(shape.rigidGroup)!;
    return {
      start: map(path.start),
      segs: path.segs.map((segment) => ({ c1: map(segment.c1), c2: map(segment.c2), p: map(segment.p) })),
      closed: path.closed,
    };
  });
  if (activated.size) moved.shapes = moved.shapes.map((shape) => shape.rigidGroup !== undefined && activated.has(shape.rigidGroup)
    ? (({ rigidTransforms: _pending, ...rest }) => rest)(shape)
    : shape);
  return moved;
}

/** Box containing every point (controls included). */
export function bounds(geo: Geometry): Bounds {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const add = (p: Vec2) => {
    if (p[0] < x0) x0 = p[0];
    if (p[1] < y0) y0 = p[1];
    if (p[0] > x1) x1 = p[0];
    if (p[1] > y1) y1 = p[1];
  };
  for (const shape of geo.shapes) {
    const copy = pending.get(shape);
    if (copy) {
      // A placed copy whose points nobody asked for yet: its source's box as its matrix turns and scales it
      // (kept: the copies of a grid all share it), moved to where the copy is.
      const [a, b, c, d, e, f] = copy.matrix;
      if (b === 0 && c === 0) {
        // (Only scaled: its source's box, scaled, is its own exactly. Copies of one drawing each scaled its own
        // way, as Cast Shadow's bands, aren't measured point by point each.)
        const own = outlineBox(copy.from);
        if (own[0] !== Infinity) {
          const ax = a * own[0] + e, bx = a * own[2] + e, ay = d * own[1] + f, by = d * own[3] + f;
          x0 = Math.min(x0, ax, bx); x1 = Math.max(x1, ax, bx); y0 = Math.min(y0, ay, by); y1 = Math.max(y1, ay, by);
        }
        continue;
      }
      let box = turned.get(copy.from);
      if (!box || box.a !== a || box.b !== b || box.c !== c || box.d !== d) {
        box = { a, b, c, d, x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
        const own = box;
        const moved = (p: Vec2) => {
          const x = a * p[0] + c * p[1], y = b * p[0] + d * p[1];
          if (x < own.x0) own.x0 = x;
          if (y < own.y0) own.y0 = y;
          if (x > own.x1) own.x1 = x;
          if (y > own.y1) own.y1 = y;
        };
        for (const sp of copy.from) {
          moved(sp.start);
          for (const s of sp.segs) { moved(s.c1); moved(s.c2); moved(s.p); }
        }
        turned.set(copy.from, box);
      }
      if (box.x0 !== Infinity) {
        if (box.x0 + e < x0) x0 = box.x0 + e;
        if (box.y0 + f < y0) y0 = box.y0 + f;
        if (box.x1 + e > x1) x1 = box.x1 + e;
        if (box.y1 + f > y1) y1 = box.y1 + f;
      }
      continue;
    }
    // An outline's box is kept with it: a drawing that stays the same from frame to frame (what the engine keeps
    // of each object) is measured once, not point by point every time something asks.
    const box = outlineBox(shape.subpaths);
    if (box[0] < x0) x0 = box[0];
    if (box[1] < y0) y0 = box[1];
    if (box[2] > x1) x1 = box[2];
    if (box[3] > y1) y1 = box[3];
  }
  if (x0 === Infinity) return { x: 0, y: 0, width: 0, height: 0 };
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

type Box4 = [number, number, number, number];
const outlineBoxes = new WeakMap<SubPath[], { n: number; last: number; box: Box4 }>();
/** The box of an outline's points (x0, y0, x1, y1; infinite when it has none), kept while it has the same pieces. */
export function outlineBox(subpaths: SubPath[]): Box4 {
  const n = subpaths.length, last = n ? subpaths[n - 1]!.segs.length : 0;
  const kept = outlineBoxes.get(subpaths);
  if (kept && kept.n === n && kept.last === last) return kept.box;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (p: Vec2) => {
    if (p[0] < x0) x0 = p[0];
    if (p[1] < y0) y0 = p[1];
    if (p[0] > x1) x1 = p[0];
    if (p[1] > y1) y1 = p[1];
  };
  for (const sp of subpaths) {
    add(sp.start);
    for (const s of sp.segs) { add(s.c1); add(s.c2); add(s.p); }
  }
  const box: Box4 = [x0, y0, x1, y1];
  outlineBoxes.set(subpaths, { n, last, box });
  return box;
}

/** Cubic evaluated at t. */
export function cubicAt(p0: Vec2, s: Cubic, t: number): Vec2 {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return [
    a * p0[0] + b * s.c1[0] + c * s.c2[0] + d * s.p[0],
    a * p0[1] + b * s.c1[1] + c * s.c2[1] + d * s.p[1],
  ];
}

/** Subpath → polyline (fixed samples per segment; enough for inside/outside tests). */
export function flatten(sp: SubPath, samplesPerSegment = 8): Vec2[] {
  const pts: Vec2[] = [sp.start];
  let p0 = sp.start;
  for (const s of sp.segs) {
    for (let i = 1; i <= samplesPerSegment; i++) pts.push(cubicAt(p0, s, i / samplesPerSegment));
    p0 = s.p;
  }
  return pts;
}

/** Point inside a set of polygons, by the even-odd rule (respects holes). */
export function insidePolygons(polys: Vec2[][], [x, y]: Vec2): boolean {
  let inside = false;
  for (const poly of polys) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i]!;
      const [xj, yj] = poly[j]!;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

/**
 * Centre of a drawing that doesn't change when it turns: the centroid of its surfaces (closed; holes
 * subtract if they wind the other way) or, without any, the mean of its points. Null if empty.
 */
/** Samples per segment of `centroid`. */
const SAMPLES = 8;

export function centroid(geo: Geometry, m?: readonly number[]): Vec2 | null {
  // With `m`, the centroid of the drawing transformed (its points mapped before being sampled), with
  // nothing allocated: `flatten` would build a point per sample just to add it up.
  const mm = m ?? [1, 0, 0, 1, 0, 0];
  const m0 = mm[0]!, m1 = mm[1]!, m2 = mm[2]!, m3 = mm[3]!, m4 = mm[4]!, m5 = mm[5]!;
  let a = 0, cx = 0, cy = 0, n = 0, sx = 0, sy = 0;
  for (const s of geo.shapes) {
    for (const sp of s.subpaths) {
      // The first point of the subpath, and the previous one as it is sampled.
      let px = m0 * sp.start[0] + m2 * sp.start[1] + m4;
      let py = m1 * sp.start[0] + m3 * sp.start[1] + m5;
      const fx = px, fy = py;
      let qx = px, qy = py;
      sx += px; sy += py; n++;
      for (const seg of sp.segs) {
        const c1x = m0 * seg.c1[0] + m2 * seg.c1[1] + m4, c1y = m1 * seg.c1[0] + m3 * seg.c1[1] + m5;
        const c2x = m0 * seg.c2[0] + m2 * seg.c2[1] + m4, c2y = m1 * seg.c2[0] + m3 * seg.c2[1] + m5;
        const ex = m0 * seg.p[0] + m2 * seg.p[1] + m4, ey = m1 * seg.p[0] + m3 * seg.p[1] + m5;
        for (let i = 1; i <= SAMPLES; i++) {
          const t = i / SAMPLES, u = 1 - t;
          const A = u * u * u, B = 3 * u * u * t, C = 3 * u * t * t, D = t * t * t;
          const x = A * px + B * c1x + C * c2x + D * ex;
          const y = A * py + B * c1y + C * c2y + D * ey;
          sx += x; sy += y; n++;
          if (sp.closed) {
            const c = qx * y - x * qy;
            a += c;
            cx += (qx + x) * c;
            cy += (qy + y) * c;
          }
          qx = x; qy = y;
        }
        px = ex; py = ey;
      }
      if (sp.closed) {
        const c = qx * fy - fx * qy;
        a += c;
        cx += (qx + fx) * c;
        cy += (qy + fy) * c;
      }
    }
  }
  if (Math.abs(a) > 1e-9) return [cx / (3 * a), cy / (3 * a)];
  return n ? [sx / n, sy / n] : null;
}

/** A Physics force (`Shape.force`) under the affine map `m`: vectors by its linear part, a floor's normal by its inverse transpose. */
export function transformForce(force: NonNullable<Shape['force']>, m: readonly number[]): NonNullable<Shape['force']> {
  const [ax, ay] = force.acceleration, plane = force.plane;
  const out: NonNullable<Shape['force']> = { acceleration: [m[0]! * ax + m[2]! * ay, m[1]! * ax + m[3]! * ay] };
  if (!plane) return out;
  const sign = Math.sign(m[0]! * m[3]! - m[1]! * m[2]!) || 1;
  const nx = (m[3]! * plane.normal[0] - m[1]! * plane.normal[1]) * sign, ny = (-m[2]! * plane.normal[0] + m[0]! * plane.normal[1]) * sign;
  const length = Math.hypot(nx, ny) || 1;
  const [px, py] = plane.point;
  out.plane = { point: [m[0]! * px + m[2]! * py + m[4]!, m[1]! * px + m[3]! * py + m[5]!], normal: [nx / length, ny / length] };
  return out;
}

/** Pins placed with `m` (an affine matrix): their points and regions go with the shape. */
export function transformPins(pins: PinSpec[], m: readonly number[]): PinSpec[] {
  const point = (q: Vec2): Vec2 => [m[0]! * q[0] + m[2]! * q[1] + m[4]!, m[1]! * q[0] + m[3]! * q[1] + m[5]!];
  const scale = Math.sqrt(Math.abs(m[0]! * m[3]! - m[1]! * m[2]!));
  return pins.map((pin) => ({
    ...pin,
    ...(pin.centres ? { centres: pin.centres.map(point) } : {}),
    ...(pin.radius !== undefined ? { radius: pin.radius * scale } : {}),
    ...(pin.region ? { region: pin.region.map((area) => ({ ...area, polys: area.polys.map((poly) => poly.map(point)) })) } : {}),
    ...(pin.follow ? { follow: point(pin.follow) } : {}),
  }));
}

/** Winds placed with `m`: velocities turn and scale with the shape, eddies scale. */
export function transformWinds(winds: WindSpec[], m: readonly number[]): WindSpec[] {
  const scale = Math.sqrt(Math.abs(m[0]! * m[3]! - m[1]! * m[2]!));
  return winds.map((wind) => wind.from
    // (Measured from the line out of its point, which turns with the shape: only its size follows.)
    ? { ...wind, velocity: [wind.velocity[0] * scale, wind.velocity[1] * scale], ...(wind.rise ? { rise: wind.rise * scale } : {}), scale: wind.scale * scale, from: [m[0]! * wind.from[0] + m[2]! * wind.from[1] + (m[4] ?? 0), m[1]! * wind.from[0] + m[3]! * wind.from[1] + (m[5] ?? 0)] }
    : { ...wind, velocity: [m[0]! * wind.velocity[0] + m[2]! * wind.velocity[1], m[1]! * wind.velocity[0] + m[3]! * wind.velocity[1]], ...(wind.rise ? { rise: wind.rise * scale } : {}), scale: wind.scale * scale });
}

/** A drawing's box as last turned and scaled (a b c d of a copy's matrix): see `bounds`. */
const turned = new WeakMap<SubPath[], { a: number; b: number; c: number; d: number; x0: number; y0: number; x1: number; y1: number }>();

/** Placed copies whose points are still to be made (see `placedCopy`). */
const pending = new WeakMap<Shape, { from: SubPath[]; matrix: Mat; exact: boolean }>();

/**
 * A copy of a drawing (`from`) placed by `matrix`, with the rest of the shape as given. Its points are made
 * only when something reads `subpaths`: thousands of copies that go straight to a renderer that draws them as
 * instances (or to `bounds`) never build them. A copy of it (`{ ...shape }`) is an ordinary shape. `exact`: its
 * `instance` describes these same points (false when the source had already been bent after an earlier Clone).
 */
export function placedCopy(rest: Omit<Shape, 'subpaths'>, from: SubPath[], matrix: Mat, exact: boolean): Shape {
  const shape = rest as Shape;
  pending.set(shape, { from, matrix, exact });
  // (The same two functions for every copy: with its own, each would be an object of a kind of its own, slow to make.)
  Object.defineProperty(shape, 'subpaths', UNMADE);
  return shape;
}
const UNMADE: PropertyDescriptor = {
  enumerable: true,
  configurable: true,
  get(this: Shape) {
    const copy = pending.get(this);
    if (!copy) return [];
    const { from, matrix: [a, b, c, d, e, f] } = copy;
    const at = (p: Vec2): Vec2 => [a * p[0] + c * p[1] + e, b * p[0] + d * p[1] + f];
    const made: SubPath[] = from.map((sp) => ({ start: at(sp.start), segs: sp.segs.map((s) => ({ c1: at(s.c1), c2: at(s.c2), p: at(s.p) })), closed: sp.closed, ...(sp.gesture ? { gesture: sp.gesture } : {}) }));
    pending.delete(this);
    Object.defineProperty(this, 'subpaths', { value: made, enumerable: true, configurable: true, writable: true });
    return made;
  },
  set(this: Shape, value: SubPath[]) {
    pending.delete(this);
    Object.defineProperty(this, 'subpaths', { value, enumerable: true, configurable: true, writable: true });
  },
};

/**
 * A shape with more said about it (`extra`), as `{ ...shape, ...extra }`, except that a placed copy whose points
 * nobody has read stays one (its points are not made for it).
 */
export function withTags(shape: Shape, extra: Partial<Shape>): Shape {
  const copy = pending.get(shape);
  if (!copy) return { ...shape, ...extra };
  const rest: Record<string, unknown> = {};
  for (const key of Object.keys(shape)) if (key !== 'subpaths') rest[key] = (shape as unknown as Record<string, unknown>)[key];
  return placedCopy({ ...(rest as Omit<Shape, 'subpaths'>), ...extra }, copy.from, copy.matrix, copy.exact);
}

/**
 * A placed copy whose points nobody has read, moved by `m` as a whole: still one (its matrix, and its instance's,
 * follow). Null for any other shape.
 */
export function movePlacedCopy(shape: Shape, m: Mat): Shape | null {
  const copy = pending.get(shape);
  if (!copy) return null;
  const rest: Record<string, unknown> = {};
  for (const key of Object.keys(shape)) if (key !== 'subpaths') rest[key] = (shape as unknown as Record<string, unknown>)[key];
  const instance = shape.instance ? { instance: { source: shape.instance.source, matrix: multiply(m, shape.instance.matrix) } } : {};
  return placedCopy({ ...(rest as Omit<Shape, 'subpaths'>), ...instance }, copy.from, multiply(m, copy.matrix), copy.exact);
}

/** Whether a shape is a placed copy whose points nobody has read (see `placedCopy`). */
export const isPendingCopy = (shape: Shape): boolean => pending.has(shape);

/** The shape moved by `m` as a whole: if it is a placed copy, its matrix follows (its points are moved apart). */
export function placeInstance(shape: Shape, m: Mat): Shape {
  return shape.instance ? { ...shape, instance: { source: shape.instance.source, matrix: multiply(m, shape.instance.matrix) } } : shape;
}

/**
 * The copy `shape.instance` describes, if its points still are its source through its matrix (within a
 * hundredth of a pixel): an effect after the Clone may have bent it, and then it is drawn as a path.
 */
export function instanceOf(shape: Shape): InstanceRef | null {
  const ref = shape.instance;
  if (!ref) return null;
  // Its points were never made: nothing can have bent them.
  if (pending.get(shape)?.exact) return ref;
  const { source, matrix: [a, b, c, d, e, f] } = ref;
  const subpaths = shape.subpaths;
  if (subpaths.length !== source.length) return null;
  const near = (p: Vec2, q: Vec2) => Math.abs(a * q[0] + c * q[1] + e - p[0]) < 0.01 && Math.abs(b * q[0] + d * q[1] + f - p[1]) < 0.01;
  for (let i = 0; i < subpaths.length; i++) {
    const sp = subpaths[i]!, src = source[i]!;
    if (sp.segs.length !== src.segs.length || sp.closed !== src.closed || !near(sp.start, src.start)) return null;
    for (let j = 0; j < sp.segs.length; j++) {
      const s = sp.segs[j]!, t = src.segs[j]!;
      if (!near(s.p, t.p) || !near(s.c1, t.c1) || !near(s.c2, t.c2)) return null;
    }
  }
  return ref;
}

/**
 * A note left by Sound for the player: a stable key (play it once), when (scene seconds), how hard (0–1), the
 * element's size (px), where across the document (−1…1), its Tone.js patch (text, read as data) and Sound's levels.
 */
export interface SoundCue {
  key: string; at: number; strength: number; size: number; x: number; patch: string;
  volume: number; pitch: number; sizePitch: number; pan: number;
}

/**
 * Where an Image Fill's picture goes: the matrix from the picture (0–1 across and down) to the shape's coordinates as
 * they are now (its patternTransform included), for a picture of `width` × `height` px. Null when it has no size.
 */
export function imageFillMatrix(shape: Shape, width = shape.imageFill?.sourceWidth ?? 0, height = shape.imageFill?.sourceHeight ?? 0): Mat | null {
  const fill = shape.imageFill;
  if (!fill || !(fill.width > 0) || !(fill.height > 0) || !(width > 0) || !(height > 0)) return null;
  const scale = Math.max(0.01, fill.scale);
  const fit = fill.fit === 'stretch' ? 1 : fill.fit === 'cover' ? Math.max(fill.width / width, fill.height / height) : Math.min(fill.width / width, fill.height / height);
  const iw = (fill.fit === 'stretch' ? fill.width : width * fit) * scale, ih = (fill.fit === 'stretch' ? fill.height : height * fit) * scale;
  let m: Mat = [iw, 0, 0, ih, fill.x + (fill.width - iw) * fill.position[0], fill.y + (fill.height - ih) * fill.position[1]];
  if (fill.rotation) {
    const a = (fill.rotation * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    const cx = fill.x + fill.width / 2, cy = fill.y + fill.height / 2;
    m = multiply([c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy], m);
  }
  return shape.patternTransform ? multiply(shape.patternTransform, m) : m;
}

/**
 * Where an image's picture goes: its rectangle's top left, top right and bottom left corners (the footprint as drawn:
 * start, then right, …, bottom). An outline a deformer has bent (more pieces than four) has no such corners: the
 * points furthest out that way stand for them, so the picture follows it roughly (SVG can't bend a picture).
 */
export function imageCorners(shape: Shape): [Vec2, Vec2, Vec2] | null {
  const sp = shape.subpaths[0];
  if (!sp || sp.segs.length < 3) return null;
  if (sp.segs.length === 4) return [sp.start, sp.segs[0]!.p, sp.segs[2]!.p];
  const points = [sp.start, ...sp.segs.map((s) => s.p)];
  const most = (score: (p: Vec2) => number) => points.reduce((a, b) => (score(b) > score(a) ? b : a));
  return [most(([x, y]) => -x - y), most(([x, y]) => x - y), most(([x, y]) => y - x)];
}
