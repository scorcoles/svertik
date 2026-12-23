// svertikGL's Each on the GPU. The engine's Each runs its nested effects once per element, every frame. Here,
// when nothing else reads what it makes (`ctx.final`) and its elements are copies of one drawing, it only says
// what to draw: one shape that stands for all the copies (`Shape.batch`), with
// - what never changes while the copies don't (kept per input drawing): each copy's matrix, box and `element.*`;
// - its nested effects compiled (formula.ts): the frame's values, and per-element columns;
// and the shader (batch.ts) places, bends and colours every copy. The CPU's work per frame doesn't grow with the
// number of copies.
//
// For now: copies of one drawing in plain colours (a fill whose contours don't cross, see meshes.ts fillMesh),
// with Transform (uniform scale), Noise (one), Color, Opacity and Shape nested in it. Shape (the engine's
// shapevalues) only for values that stretch the drawing about its centre (an ellipse's width and height, a
// polygon's radius): see stretchOf. Anything else stays with the engine's Each.
import type { MarbleBatch } from './marble';
import {
  IDENTITY, arrangeMoves, bounds, heightKey, builtins, rng, echoesOf, elementsOf, alongMoves, flockAt, foldPoint, foldSheet, type FoldSheet, swarmSpots, hopShifts, type HopSettings, hslToRgb, instanceOf, isNumericExpression, mapPoints, mixColor, multiply, noise2D, parseColor, rgbToHsl, rgbToOklab, swarmGoals, swarmObstacles, type SwarmObstacles, SWARM_OBSTACLES, toHex, fromFraction, ropePoints, ROPE_KEEP, ropeGrip, tiesOf,
  type Bounds, type ElementValues, type ExpressionContext, type Geometry, type Mat, type ModifierContext, type ModifierDef,
  type ArrangeMove, type ResolvedModifier, type Shape, type SubPath, type SwarmSettings,
} from '@svertik/engine';
import { SOLID_BENDERS, layeredNoise2D, noiseLayers, attractPoint, attractionsOf, type DistanceGrid, edgeOf, liftPoint, liftView, spherized, tunnelPoint, tunnelValues, type FieldPatch } from '@svertik/engine';
import { flockDepths, flockPlaces, type FlockSpec } from './flock';
import type { RopeSpec } from './ropes';
import { tuning } from './tuning';
import { gradientOf } from './gradient';
import { createFormulas, evaluateFormula, weightedBy, type Columns, type Formula, type Formulas, type Op } from './formula';
import { fillMesh, overlapping, unnested } from './meshes';

const realEach = builtins.find((d) => d.type === 'each')!;

type RGB = [number, number, number];
type Axis = 'x' | 'y' | 'both';
/** A shape object as Shape needs it: its drawing, and how to build it with other values (the engine's). */
type Rebuilt = { source: SubPath[]; rebuild: (params: Record<string, number>) => Geometry | null };

/** A nested effect, compiled. */
export type EachStep =
  /** `even`: Scale X and Scale Y are both 1 (the copy keeps its shape). */
  | { type: 'transform'; x: Formula; y: Formula; rotation: Formula; scale: Formula; scaleX: Formula; scaleY: Formula; even: boolean; pivot: [Formula, Formula] }
  /** `layers`: null for one. */
  | { type: 'noise'; amount: Formula; scale: Formula; evolution: Formula; seed: Formula; layers: Formula | null }
  | { type: 'opacity'; opacity: Formula }
  /** Transform 3D: the copy turned in space about a pivot of its box and seen in perspective (fills only). */
  | { type: 'project'; rotateX: Formula; rotateY: Formula; rotateZ: Formula; x: Formula; y: Formula; translateZ: Formula; scale: Formula; perspective: Formula; pivot: [Formula, Formula] }
  /**
   * Shape: the drawing stretched about its centre, by each value along its axis. How much per unit of the value
   * depends on the drawing as it is (it may change every frame): it is the binding's, not the program's.
   */
  | { type: 'stretch'; parts: { value: Formula; key: string; axis: Axis }[]; uniform: boolean }
  /** Color › Shift with formulas: the copy's colour moved in HSL (hue in degrees). */
  | { type: 'shift'; hue: Formula; saturation: Formula; lightness: Formula; target: 'fill' | 'stroke' | 'both' }
  | { type: 'palette'; index: Formula; target: 'fill' | 'stroke' | 'both'; colors: RGB[]; /** As the engine's Color writes them. */ hex: string[] };

/** An Each's nested effects, compiled once per way of writing them. */
export interface EachProgram {
  formulas: Formulas;
  steps: EachStep[];
  /** Color effects with fixed values, before any other colouring: the engine's Color runs them once per copy. */
  fixedColors: ResolvedModifier[];
  noise: (EachStep & { type: 'noise' }) | null;
  /** Floats per copy (see COPY). */
  stride: number;
  /** The frame slots of its Fields' noise seeds (see the formulas' `patch`), in pairs. */
  patches: [seed: number, step: number][];
  /** The column that holds each copy's weight (Range, Field, Stagger), or -1. */
  weight: number;
  /** Arrange nested in it: where each copy's move is kept (four columns from `slot`: x, y, turn, growth). */
  arranges: { target: string; then: string[]; turn: boolean; resize: boolean; slot: number }[];
}

/**
 * A copy's floats, as vec4s: 0 matrix a b c d · 4 matrix e f, Noise's rows for x and y (the painter's) ·
 * 8 its box x y width height · 12 element index, count, row, column · 16 u, v, distance, random ·
 * 20 span, stroke r g b · 24 fill r g b, ring · 28… the columns its formulas read.
 */
export const COPY = { matrix: 0, rows: 6, box: 8, element: 12, color: 21, fill: 24, ring: 27, columns: 28 } as const;
const ELEMENT_ORDER = ['index', 'count', 'row', 'column', 'u', 'v', 'distance', 'random', 'span'] as const;
/** Where a copy's `element.*` is among its floats (`x` and `y` are not kept: the shader reads them off its box). */
export const elementSlot = (field: (typeof ELEMENT_ORDER)[number] | 'ring') => field === 'ring' ? COPY.ring : COPY.element + ELEMENT_ORDER.indexOf(field);

const hasFormula = (value: unknown): boolean => isNumericExpression(value) || (Array.isArray(value) && value.some(hasFormula));
const number = (value: unknown, wanted: number) => typeof value === 'number' && value === wanted;

/**
 * What one of a shape's values does to its drawing, when that is only to stretch it about its origin: along which
 * axis, and by how much per unit of the value (the drawing as it is: value · k = 1). Found by building the shape
 * with two values and comparing. Null for anything else (a donut's inner radius, a corner's rounding…).
 */
const stretches = new WeakMap<SubPath[], Map<string, { axis: Axis; k: number } | null>>();
function stretchOf({ source, rebuild }: Rebuilt, key: string): { axis: Axis; k: number } | null {
  let byKey = stretches.get(source);
  if (!byKey) stretches.set(source, (byKey = new Map()));
  if (byKey.has(key)) return byKey.get(key)!;
  const points = (subpaths: SubPath[] | undefined): number[][] | null => {
    if (!subpaths) return null;
    const xs: number[] = [], ys: number[] = [];
    for (const sub of subpaths) for (const q of [sub.start, ...sub.segs.flatMap((g) => [g.c1, g.c2, g.p])]) { xs.push(q[0]); ys.push(q[1]); }
    return [xs, ys];
  };
  const built = (value: number) => { const g = rebuild({ [key]: value }); return g && g.shapes.length === 1 ? points(g.shapes[0]!.subpaths) : null; };
  const U = 64;
  const g0 = points(source), g1 = built(U), g2 = built(2 * U);
  /** b = r · a for every number of them, or null. */
  const ratio = (a: number[], b: number[]): number | null => {
    let aa = 0, ab = 0, size = 0;
    for (let i = 0; i < a.length; i++) { aa += a[i]! * a[i]!; ab += a[i]! * b[i]!; size = Math.max(size, Math.abs(a[i]!), Math.abs(b[i]!)); }
    if (!(aa > 1e-12)) return null;
    const r = ab / aa;
    for (let i = 0; i < a.length; i++) if (Math.abs(b[i]! - r * a[i]!) > 1e-6 * size) return null;
    return r;
  };
  let found: { axis: Axis; k: number } | null = null;
  if (g0 && g1 && g2 && g0[0]!.length === g1[0]!.length && g1[0]!.length === g2[0]!.length) {
    const x21 = ratio(g1[0]!, g2[0]!), y21 = ratio(g1[1]!, g2[1]!), x01 = ratio(g1[0]!, g0[0]!), y01 = ratio(g1[1]!, g0[1]!);
    const is = (r: number | null, wanted: number) => r !== null && Math.abs(r - wanted) < 1e-6;
    if (x01 !== null && y01 !== null && x01 > 1e-9 && y01 > 1e-9) {
      if (is(x21, 2) && is(y21, 2) && Math.abs(x01 - y01) < 1e-6 * x01) found = { axis: 'both', k: 1 / (U * x01) };
      else if (is(x21, 2) && is(y21, 1) && is(y01, 1)) found = { axis: 'x', k: 1 / (U * x01) };
      else if (is(x21, 1) && is(y21, 2) && is(x01, 1)) found = { axis: 'y', k: 1 / (U * y01) };
    }
  }
  byKey.set(key, found);
  return found;
}

/** Whether an outline has no corners (every piece leaves as the one before it arrives): its stroke has no joins to redo when it is stretched. */
function smooth(source: SubPath[]): boolean {
  for (const sub of source) {
    // Each piece's way out of its start and into its end (pieces with no length are no pieces).
    const ways: { out: [number, number]; into: [number, number] }[] = [];
    let from = sub.start;
    for (const seg of sub.segs) {
      const chain = [from, seg.c1, seg.c2, seg.p];
      from = seg.p;
      const way = (order: number[]): [number, number] | null => {
        for (let k = 1; k < 4; k++) {
          const x = chain[order[k]!]![0] - chain[order[0]!]![0], y = chain[order[k]!]![1] - chain[order[0]!]![1], l = Math.hypot(x, y);
          if (l > 1e-9) return [x / l, y / l];
        }
        return null;
      };
      const out = way([0, 1, 2, 3]), back = way([3, 2, 1, 0]);
      if (out && back) ways.push({ out, into: [-back[0], -back[1]] });
    }
    for (let i = 0; i < ways.length; i++) {
      if (i === ways.length - 1 && !sub.closed) break;
      const a = ways[i]!.into, b = ways[(i + 1) % ways.length]!.out;
      if (a[0] * b[0] + a[1] * b[1] < 0.999) return false;
    }
  }
  return true;
}

/** What of a Field › Noise is in the shader itself; its numbers are the frame's (`scene.custom.p0_share`…). */
type PatchLook = Pick<FieldPatch, 'curve' | 'invert' | 'blend'>;
const PATCH_NUMBERS = ['seed', 'step', 'between', 'x', 'y', 'frequency', 'share', 'inner', 'range', 'amount'] as const;

/** An element's weight by Fields › Noise in a row, as field.ts works it out, from where its centre is. */
function patchWeight(formulas: Formulas, looks: readonly PatchLook[], seeds: EachProgram['patches']): Op {
  const num = (value: number): Op => ({ op: 'const', value });
  const bin = (op: '+' | '-' | '*' | '/', a: Op, b: Op): Op => ({ op, a, b });
  const call = (name: 'clamp' | 'max' | 'min' | 'step' | 'smoothstep', ...args: Op[]): Op => ({ op: 'call', name, args });
  const read = ($expr: string): Op => formulas.add({ $expr, fallback: 0 })!.root;
  const unit = (a: Op) => call('clamp', a, num(0), num(1));
  let before: Op | null = null;
  looks.forEach((look, i) => {
    const at = Object.fromEntries(PATCH_NUMBERS.map((name) => [name, read(`scene.custom.p${i}_${name}`)])) as Record<(typeof PATCH_NUMBERS)[number], Op>;
    const seed = (at.seed as Op & { op: 'frame' }).slot, step = (at.step as Op & { op: 'frame' }).slot;
    seeds.push([seed, step]);
    const x = bin('*', bin('-', read('element.x'), at.x), at.frequency), y = bin('*', bin('-', read('element.y'), at.y), at.frequency);
    const n = bin('+', bin('*', { op: 'patch', x, y, seed, step, next: false }, bin('-', num(1), at.between)), bin('*', { op: 'patch', x, y, seed, step, next: true }, at.between));
    const d: Op = { op: 'once', a: bin('/', bin('-', num(1), unit(bin('+', num(0.5), bin('*', n, num(1.2))))), at.share) };
    const t = bin('/', bin('-', num(1), d), at.range);
    const w = call('max', call('step', d, at.inner), look.curve === 'smooth' ? call('smoothstep', num(0), num(1), t) : unit(t));
    const own = bin('*', look.invert ? bin('-', num(1), w) : w, at.amount);
    before = unit(!before ? own : look.blend === 'add' ? bin('+', before, own) : look.blend === 'subtract' ? bin('-', before, own) : look.blend === 'multiply' ? bin('*', before, own) : call(look.blend === 'min' ? 'min' : 'max', before, own));
  });
  return { op: 'once', a: before! };
}

function compile(children: readonly ResolvedModifier[], shape: Rebuilt | null, where?: unknown): EachProgram | null {
  const formulas = createFormulas();
  // Each's Where: a copy it leaves out takes every nested value at its neutral, so nothing happens to it. What has
  // no neutral (a colour of a palette, another shape, a way to a counterpart) stays the engine's.
  const only = where === undefined ? null : isNumericExpression(where) ? formulas.add(where) : null;
  if (where !== undefined && !only) return null;
  const gate: Op | null = only && { op: 'once', a: { op: 'call', name: 'step', args: [{ op: 'const', value: 1e-6 }, only.root] } };
  const gated = (formula: Formula, neutral: number) => (gate ? weightedBy(formula, neutral, gate) : formula);
  const steps: EachStep[] = [];
  const fixedColors: ResolvedModifier[] = [];
  let noise: EachProgram['noise'] = null;
  let weight = -1, rule: Op | null = null;
  const patches: EachProgram['patches'] = [];
  const arranges: EachProgram['arranges'] = [];
  // A value marked `weighted` (see weighGL) goes from that neutral to itself by the copy's weight.
  const add = (value: unknown) => {
    if (typeof value !== 'number' && !isNumericExpression(value)) return null;
    const formula = formulas.add(value);
    const neutral = (value as { weighted?: number } | null)?.weighted;
    if (!formula || typeof neutral !== 'number') return formula;
    const own = (value as { patches?: PatchLook[] }).patches;
    if (own) return weightedBy(formula, neutral, (rule ??= patchWeight(formulas, own, patches)));
    if (weight < 0) weight = formulas.reserve();
    return weightedBy(formula, neutral, { op: 'column', slot: weight });
  };
  for (const child of children) {
    if (!child.enabled) continue;
    if (child.children.length) return null;
    const p = child.params;
    if (gate && !(['transform', 'rotate3d', 'noise', 'opacity'].includes(child.def.type) || (child.def.type === 'color' && p.mode === 'shift' && Object.values(p).some(hasFormula)))) return null;
    if (child.def.type === 'transform') {
      if (!Array.isArray(p.pivot)) return null;
      const even = number(p.scaleX, 1) && number(p.scaleY, 1);
      // Stretched after Noise: the stroke, bent already, would be stretched with it.
      if (!even && noise) return null;
      const [x, y, rotation, scale, scaleX, scaleY, fx, fy] = [p.x, p.y, p.rotation, p.scale, p.scaleX, p.scaleY, p.pivot[0], p.pivot[1]].map(add);
      if (!x || !y || !rotation || !scale || !scaleX || !scaleY || !fx || !fy) return null;
      steps.push({ type: 'transform', x: gated(x, 0), y: gated(y, 0), rotation: gated(rotation, 0), scale: gated(scale, 1), scaleX: gated(scaleX, 1), scaleY: gated(scaleY, 1), even, pivot: [fx, fy] });
    } else if (child.def.type === 'noise') {
      if (noise || steps.some((s) => s.type === 'project')) return null;
      const [amount, scale, evolution, seed] = [p.amount, p.scale, p.evolution, p.seed].map(add);
      if (!amount || !scale || !evolution || !seed) return null;
      const layers = p.layers === undefined || p.layers === 1 ? null : add(p.layers);
      if (!layers && p.layers !== undefined && p.layers !== 1) return null;
      steps.push((noise = { type: 'noise', amount: gated(amount, 0), scale, evolution, seed, layers }));
    } else if (child.def.type === 'shapevalues') {
      // First of all: the drawing itself, before anything moves it.
      if (steps.length || !shape) return null;
      const parts: { value: Formula; key: string; axis: Axis }[] = [];
      for (const [key, raw] of Object.entries(p)) {
        const value = add(raw);
        // (The engine's Shape only takes numbers.)
        if (!value) continue;
        const found = stretchOf(shape, key);
        if (!found) return null;
        parts.push({ value, key, axis: found.axis });
      }
      if (parts.length) steps.push({ type: 'stretch', parts, uniform: parts.every((part) => part.axis === 'both') });
    } else if (child.def.type === 'rotate3d') {
      // One, and not with Noise (one bend between the copy's two matrices).
      if (noise || steps.some((s) => s.type === 'project') || !Array.isArray(p.pivot)) return null;
      const [rotateX, rotateY, rotateZ, x, y, translateZ, scale, perspective, fx, fy] = [p.rotateX, p.rotateY, p.rotateZ, p.x, p.y, p.translateZ, p.scale, p.perspective, p.pivot[0], p.pivot[1]].map(add);
      if (!rotateX || !rotateY || !rotateZ || !x || !y || !translateZ || !scale || !perspective || !fx || !fy) return null;
      steps.push({ type: 'project', rotateX: gated(rotateX, 0), rotateY: gated(rotateY, 0), rotateZ: gated(rotateZ, 0), x: gated(x, 0), y: gated(y, 0), translateZ: gated(translateZ, 0), scale: gated(scale, 1), perspective, pivot: [fx, fy] });
    } else if (child.def.type === 'arrange') {
      // Each copy's way to its counterpart, kept per copy (see arranged); Amount takes it that far along.
      const amount = add(p.amount);
      if (!amount || typeof p.target !== 'string' || !p.target) return null;
      const slot = formulas.reserve();
      for (let k = 1; k < 4; k++) formulas.reserve();
      const along: Op = { op: 'call', name: 'clamp', args: [amount.root, { op: 'const', value: 0 }, { op: 'const', value: 1 }] };
      const part = (k: number, from: number): Formula => {
        const moved: Op = { op: '*', a: { op: 'column', slot: slot + k }, b: along };
        return { root: from ? { op: '+', a: { op: 'const', value: from }, b: moved } : moved, fallback: from, valid: amount.valid, reads: amount.reads };
      };
      const fixed = (value: number): Formula => ({ root: { op: 'const', value }, fallback: value, valid: -1, reads: [] });
      steps.push({ type: 'transform', x: part(0, 0), y: part(1, 0), rotation: part(2, 0), scale: part(3, 1), scaleX: fixed(1), scaleY: fixed(1), even: true, pivot: [fixed(0.5), fixed(0.5)] });
      arranges.push({ target: p.target, then: Array.isArray(p.then) ? p.then.filter((id: unknown): id is string => typeof id === 'string') : [], turn: p.turn !== false, resize: p.resize !== false, slot });
    } else if (child.def.type === 'opacity') {
      const opacity = add(p.opacity);
      if (!opacity) return null;
      steps.push({ type: 'opacity', opacity: gated(opacity, 1) });
    } else if (child.def.type === 'keep') {
      // Only under a weight (see weightedChildren): a copy its Where leaves out is hidden when its draw falls under
      // its weight, as the engine's Keep does.
      const marked = p.weighted as true | { patches: PatchLook[] } | undefined;
      const where = marked && (typeof p.where === 'number' || isNumericExpression(p.where)) ? formulas.add(p.where) : null;
      if (!where) return null;
      let w: Op;
      if (typeof marked === 'object') w = rule ??= patchWeight(formulas, marked.patches, patches);
      else { if (weight < 0) weight = formulas.reserve(); w = { op: 'column', slot: weight }; }
      const call = (name: 'step' | 'abs', ...args: Op[]): Op => ({ op: 'call', name, args });
      const one: Op = { op: 'const', value: 1 };
      const out: Op = { op: '-', a: one, b: call('step', { op: 'const', value: 1e-6 }, where.root) };
      const drawn: Op = { op: '-', a: one, b: call('step', call('abs', w), formulas.add({ $expr: 'element.random', fallback: 0 })!.root) };
      steps.push({ type: 'opacity', opacity: { ...where, root: { op: '-', a: one, b: { op: '*', a: out, b: drawn } }, fallback: 1 } });
    } else if (child.def.type === 'color') {
      const colours = steps.some((s) => s.type === 'palette' || s.type === 'shift');
      if (!Object.values(p).some(hasFormula)) {
        if (colours) return null;
        fixedColors.push(child);
        continue;
      }
      const target = p.target === 'stroke' || p.target === 'both' ? p.target : 'fill';
      // With formulas: a Shift by them…
      if (p.mode === 'shift' && Object.entries(p).every(([key, value]) => key === 'hue' || key === 'saturation' || key === 'lightness' || !hasFormula(value))) {
        const [hue, saturation, lightness] = [p.hue, p.saturation, p.lightness].map(add);
        if (!hue || !saturation || !lightness) return null;
        steps.push({ type: 'shift', hue: gated(hue, 0), saturation: gated(saturation, 0), lightness: gated(lightness, 0), target });
        continue;
      }
      // …or a palette chosen by its index.
      if (p.mode !== 'palette' || p.paletteMode !== 'index' || Object.entries(p).some(([key, value]) => key !== 'index' && hasFormula(value))) return null;
      const parsed = (Array.isArray(p.palette) ? p.palette : []).map((c) => (typeof c === 'string' ? parseColor(c) : null)).filter((c) => c !== null);
      if (!parsed.length) continue;
      const index = add(p.index);
      if (!index || parsed.length > 32) return null;
      steps.push({ type: 'palette', index, target, colors: parsed.map((c) => [c[0] / 255, c[1] / 255, c[2] / 255]), hex: parsed.map((c) => toHex(c)) });
    } else return null;
  }
  // A draw has 16 vertex attributes: the copy's own seven, the drawing's two, and the columns four at a time.
  if (formulas.columns > 28) return null;
  return { formulas, steps, fixedColors, noise, stride: COPY.columns + 4 * Math.ceil(formulas.columns / 4), weight, patches, arranges };
}

/** The copies an Each works on, as the GPU needs them. Kept while its input (what Clone made) is the same object. */
export interface EachLayout {
  count: number;
  /** The drawing every copy is, and what of it is painted. */
  drawing: Shape;
  fill: boolean;
  stroke: boolean;
  shapes: Shape[];
  /** Each copy's element key (its Clone copy number), as Event numbers them. */
  keys: number[];
  elements: ElementValues[];
  matrices: Mat[];
  /** A Clone's own batch: its copies' matrices, six numbers each, instead of `matrices` (and no shapes). */
  placed?: Float64Array;
  /** Each copy's grid row and column (−1 off a grid), in pairs: a Clone's own batch, on a grid. */
  cells?: Int32Array;
  /** One of a Random Instance's drawings: its copies are others than those of the batches beside it (Shape.packed). */
  apart?: boolean;
  boxes: Bounds[];
  /** A box around them all: the outline of the shape that stands for them. */
  outline: SubPath[];
}

const STYLE_KEYS = ['fill-rule', 'fill-opacity', 'stroke-width', 'stroke-linejoin', 'stroke-linecap', 'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset', 'opacity', 'stroke-opacity'] as const;
export const unpainted = (value: string | undefined) => value === 'none' || value === 'transparent';

/** Whether a drawing's fill can be drawn for many copies at once (asked once per drawing and fill rule). */
const fillables = new WeakMap<SubPath[], Map<string, boolean>>();
export function fillable(source: SubPath[], rule = 'nonzero'): boolean {
  let byRule = fillables.get(source);
  if (!byRule) fillables.set(source, (byRule = new Map()));
  let ok = byRule.get(rule);
  if (ok === undefined) byRule.set(rule, (ok = !!fillMesh({ subpaths: source, style: { 'fill-rule': rule } }, 1, Infinity, true)));
  return ok;
}

type Part = ReturnType<typeof elementsOf>[number];

/** More drawings than this among an Each's copies (a Random Instance's targets) stay on the CPU. */
const MAX_DRAWINGS = 64;
/** Runs of different paints a group of shapes may have and still go to the GPU together (each run a draw). */
const MAX_PAINTS = 8;

/**
 * The layouts of an Each's copies: one per drawing they are copies of (a Random Instance's Clone makes copies of
 * several), each with its copies in order. Copies of one drawing are drawn together, so where copies of different
 * drawings overlap, the order may not be the engine's.
 */
function layoutsOf(geo: Geometry, seed: number): EachLayout[] | null {
  const all = elementsOf(geo, seed);
  if (!all.length || all.length !== geo.shapes.length) return null;
  const bySource = new Map<unknown, Part[]>();
  for (const part of all) {
    const source = part.shapes[0]?.instance?.source;
    if (!source) return null;
    const list = bySource.get(source);
    if (list) list.push(part); else bySource.set(source, [part]);
  }
  if (bySource.size > MAX_DRAWINGS) return null;
  const out: EachLayout[] = [];
  for (const parts of bySource.values()) {
    const layout = layoutOf(geo, parts);
    if (!layout) return null;
    out.push(layout);
  }
  return out;
}

function layoutOf(geo: Geometry, parts: Part[]): EachLayout | null {
  const first = parts[0]!.shapes[0]!;
  const source = first.instance?.source;
  const style = first.style;
  // Plain colours; a fill the GPU can draw for many copies at once.
  const fill = !unpainted(style.fill), stroke = !!style.stroke && !unpainted(style.stroke) && Number.parseFloat(style['stroke-width'] ?? '1') > 0;
  if (!source || (!fill && !stroke) || (fill && !parseColor(style.fill ?? '#000000')) || (stroke && !parseColor(style.stroke))) return null;
  if (fill && !fillable(source, style['fill-rule'])) return null;
  const matrices: Mat[] = [], boxes: Bounds[] = [], shapes: Shape[] = [];
  for (const { shapes: [shape], box } of parts) {
    const ref = shape && instanceOf(shape);
    if (!ref || ref.source !== source || shape.image || (shape.imageFill && shape.imageFill !== first0Fill(parts)) || shape.deform?.length || shape.softBody) return null;
    // Only their colours may differ (a Color before the Each): `bind` reads each one's, plain and as opaque as the first.
    if (shape.style !== style && (STYLE_KEYS.some((key) => shape.style[key] !== style[key]) || unpainted(shape.style.fill) === fill || (!!shape.style.stroke && !unpainted(shape.style.stroke)) !== (!!style.stroke && !unpainted(style.stroke)))) return null;
    matrices.push(ref.matrix);
    boxes.push(box);
    shapes.push(shape);
  }
  const b = bounds(geo);
  const corner = (x: number, y: number) => ({ c1: [x, y] as [number, number], c2: [x, y] as [number, number], p: [x, y] as [number, number] });
  const outline: SubPath[] = [{ start: [b.x, b.y], closed: true, segs: [corner(b.x + b.width, b.y), corner(b.x + b.width, b.y + b.height), corner(b.x, b.y + b.height), corner(b.x, b.y)] } as SubPath];
  return { count: parts.length, drawing: { ...first, subpaths: source }, fill, stroke, shapes, keys: parts.map((p) => p.key), elements: parts.map((p) => p.element), matrices, boxes, outline };
}

/** A layout with a program: every copy's floats, and what of them follows the document's seed. */
export interface EachBinding {
  layout: EachLayout;
  program: EachProgram;
  /** `stride` floats per copy (see COPY); Noise's rows are left for the painter. */
  data: Float32Array;
  /** Each copy's fill and stroke before the program's own colouring, as the engine writes them in its style. */
  fills: string[];
  strokes: string[];
  /** Shape: how much each of its values stretches the drawing, per unit (see the step). */
  stretch: number[];
  /** Grows when `data` changes. */
  version: number;
  columns: Columns;
  columnsKey: string;
  /** Noise's seed per copy (null without Noise), and when they last changed. */
  seeds: Float32Array | null;
  seedsKey: string;
  seedsVersion: number;
}

/** Null when a fixed Color gives something that isn't a plain colour of the drawing's own opacity. */
function bind(layout: EachLayout, program: EachProgram, ctx: ModifierContext): EachBinding | null {
  const { stride } = program;
  // A copy tilted (Transform 3D) or stretched more one way than the other keeps its stroke as wide all along (the
  // shader pushes it across the outline as it ends up): only with no joins to redo.
  if (layout.stroke && program.steps.some((step) => step.type === 'project' || (step.type === 'transform' && !step.even)) && layout.drawing.style['stroke-linejoin'] !== 'round' && !smooth(layout.drawing.subpaths)) return null;
  const stretch = program.steps.find((step) => step.type === 'stretch');
  const per: number[] = [];
  if (stretch) {
    for (const part of stretch.parts) {
      const found = ctx.rebuild ? stretchOf({ source: layout.drawing.subpaths, rebuild: ctx.rebuild }, part.key) : null;
      if (!found || found.axis !== part.axis) return null;
      per.push(found.k);
    }
    // Stretched about the drawing's origin: its box must be about it too, and every copy upright. A stroke stretched more one way than the other: only with no joins to redo.
    const b = bounds({ viewBox: [0, 0, 0, 0], shapes: [layout.drawing] });
    const size = Math.max(b.width, b.height);
    if (Math.abs(b.x + b.width / 2) > 1e-6 * size || Math.abs(b.y + b.height / 2) > 1e-6 * size) return null;
    if (layout.matrices.some((m) => Math.abs(m[1]!) > 1e-9 || Math.abs(m[2]!) > 1e-9)) return null;
    if (layout.stroke && !stretch.uniform && layout.drawing.style['stroke-linejoin'] !== 'round' && !smooth(layout.drawing.subpaths)) return null;
  }
  const data = new Float32Array(layout.count * stride);
  const own = layout.drawing.style;
  const alphaOf = (value: string | undefined) => parseColor(value)?.[3] ?? 1;
  const fillAlpha = alphaOf(own.fill ?? '#000000'), strokeAlpha = alphaOf(own.stroke);
  const fills: string[] = [], strokes: string[] = [];
  const fixed = program.fixedColors.length > 0;
  for (let i = 0; i < layout.count; i++) {
    const shape = layout.shapes[i]!;
    let style = shape.style;
    if (fixed) {
      // The engine's Color, a copy at a time as inside Each, for the colours that never change. (Only what
      // Color reads of the copy: making a copy of the shape itself would build its points.)
      let geo: Geometry = { viewBox: [0, 0, 0, 0], shapes: [{ subpaths: layout.drawing.subpaths, style, clone: shape.clone, emission: shape.emission }] };
      for (const c of program.fixedColors) geo = c.def.apply(geo, c.params, { ...ctx, children: [] });
      style = geo.shapes[0]?.style ?? own;
    }
    const fill = style.fill ?? '#000000', stroke = style.stroke ?? '';
    const f = layout.fill ? parseColor(fill) : null, s = layout.stroke ? parseColor(stroke) : null;
    if ((layout.fill && (!f || f[3] !== fillAlpha)) || (layout.stroke && (!s || s[3] !== strokeAlpha))) return null;
    fills.push(fill);
    strokes.push(stroke);
    const o = i * stride, box = layout.boxes[i]!, element = layout.elements[i]!, m = layout.matrices[i]!;
    for (let k = 0; k < 6; k++) data[o + COPY.matrix + k] = m[k]!;
    data[o + COPY.box] = box.x; data[o + COPY.box + 1] = box.y; data[o + COPY.box + 2] = box.width; data[o + COPY.box + 3] = box.height;
    for (let k = 0; k < ELEMENT_ORDER.length; k++) data[o + COPY.element + k] = element[ELEMENT_ORDER[k]!];
    data[o + COPY.ring] = element.ring;
    if (s) { data[o + COPY.color] = s[0] / 255; data[o + COPY.color + 1] = s[1] / 255; data[o + COPY.color + 2] = s[2] / 255; }
    if (f) { data[o + COPY.fill] = f[0] / 255; data[o + COPY.fill + 1] = f[1] / 255; data[o + COPY.fill + 2] = f[2] / 255; }
  }
  return { layout, program, data, fills, strokes, stretch: per, version: 1, columns: { values: new Float32Array(0), ok: [] }, columnsKey: '', seeds: null, seedsKey: '', seedsVersion: 0 };
}

/** What the shape that stands for an Each's copies carries (`Shape.batch`). */
export interface EachBatch {
  kind: 'each';
  binding: EachBinding;
  /** This frame's values, in the program's slot order. */
  frame: Float32Array;
  /** The copies as shapes, as the engine's Each makes them: for what can't work with the batch. */
  expand(): Geometry;
  /** A Clone's copies as they are (no Each): only what the painter needs of them is filled in. */
  plain?: boolean;
  /** Deformers after it left to the GPU too: the whole drawing warped once its copies are placed (see Warp). */
  warps?: Warp[];
  /**
   * Deformers of the drawing itself, before each copy is placed (a Fold before a Clone or an Echo: see `unwarped`):
   * each copy is the drawing so warped.
   */
  pre?: Warp[];
  /** Tints after it left to the GPU: the copies' colours pushed towards another in the shader (see Tint). */
  tints?: Tint[];
  /**
   * One of the shapes of a Clone's drawing: which, and where its copies go in depth among the others' (a copy
   * takes `stride` steps in all, this shape's from `offset`).
   */
  weave?: { group: object; offset: number; stride: number };
  /** A Swarm after it left to the GPU: the copies are moved by a simulation there (flock.ts). */
  flock?: FlockSpec;
  /** Color › Field after that Swarm, left to the GPU too: only the shader knows where each copy is (see ColorField). */
  fields?: ColorField[];
  /** A Rope after the Clone left to the GPU: its copies are chains simulated and drawn there (ropes.ts). */
  ropes?: RopeSpec;
  /** Arrange after that Swarm, left to the GPU too: each copy taken from where the simulation has it towards its counterpart (see Settle). */
  settle?: Settle;
  /** Rigid Pieces after the Clone (whole, about each copy's centre): the warps after it move each copy whole (batch.ts). */
  rigid?: boolean;
  /** Dust's grains, and the Fields and Eaches after it so far as one program (see `chained`). */
  chain?: Chain;
}

/**
 * An Arrange after a Swarm on the GPU (batch.ts): per copy, where its counterpart is (x, y), how that one is turned
 * (radians) and how much of the way it goes (Arrange's Amount, by the weight of the Stagger or Range it is nested in).
 */
export interface Settle { to: Float32Array; turn: boolean; /** Changes when `to` does. */ version: number }

/**
 * A Color › Field left to the shader (batch.ts `fielded`): each copy coloured by how near it is to the points.
 * `points`: x, y and the colour it gives (r, g, b in 0–1) of each, MAX_FIELD_POINTS at most.
 */
export interface ColorField { target: 'fill' | 'stroke' | 'both'; radius: number; points: number[]; /** After an Arrange that follows the Swarm: by where that one takes the copy. */ settled?: boolean }
export const MAX_FIELD_POINTS = 8;

export const eachBatchOf = (shape: Shape | undefined): EachBatch | null => {
  const batch = shape?.batch as EachBatch | undefined;
  return batch?.kind === 'each' ? batch : null;
};

const BARE: ExpressionContext = { time: 0, frame: 0, fps: 30, duration: 0, progress: 0, seedGenerator: 1, custom: {} };
/** More Noise seeds than this in one Each stay on the CPU (each is a row of the GPU's table). */
const MAX_SEEDS = 8192;

const programs = new Map<string, EachProgram | null>();
const layouts = new WeakMap<Geometry, Map<number, EachLayout[] | null>>();
const bindings = new WeakMap<EachLayout, Map<EachProgram, EachBinding | null>>();

function programOf(children: readonly ResolvedModifier[], shape: Rebuilt | null, where?: unknown): EachProgram | null {
  // A Shape's program also depends on what its values do to the drawing.
  const shaped = children.flatMap((c) => (c.enabled && c.def.type === 'shapevalues' ? Object.keys(c.params).map((key) => (shape ? stretchOf(shape, key)?.axis ?? null : null)) : []));
  const key = JSON.stringify([children.map((c) => [c.def.type, c.enabled, c.params, c.children.length]), shaped, where ?? null]);
  if (!programs.has(key)) {
    if (programs.size > 256) programs.clear();
    programs.set(key, compile(children, shape, where));
  }
  return programs.get(key)!;
}

/** The values of a frame for an Each: null when it must stay on the CPU. */
function batchesOf(geo: Geometry, seed: number, ctx: ModifierContext, expand: () => Geometry): EachBatch[] | null {
  let bySeed = layouts.get(geo);
  if (!bySeed) layouts.set(geo, (bySeed = new Map()));
  if (!bySeed.has(seed)) bySeed.set(seed, layoutsOf(geo, seed));
  const found = bySeed.get(seed);
  if (!found) return null;
  const out: EachBatch[] = [];
  for (const layout of found) {
    const batch = batchOf(layout, ctx, expand);
    if (!batch) return null;
    out.push(batch);
  }
  return out;
}

function batchOf(layout: EachLayout, ctx: ModifierContext, expand: () => Geometry): EachBatch | null {
  const program = programOf(ctx.children, ctx.rebuild ? { source: layout.drawing.subpaths, rebuild: ctx.rebuild } : null, ctx.perElement?.where);
  if (!program) return null;
  let byProgram = bindings.get(layout);
  if (!byProgram) bindings.set(layout, (byProgram = new Map()));
  if (!byProgram.has(program)) byProgram.set(program, bind(layout, program, ctx));
  const binding = byProgram.get(program);
  if (!binding) return null;

  const context = (ctx.expressions as ExpressionContext | undefined) ?? BARE;
  const { formulas, stride } = program;
  // Columns follow the document's seed (random(), noise()), and what they read of the frame.
  const columnsKey = `${context.seedGenerator}|${context.randomSalt ?? 0}|${formulas.columnKey(context)}`;
  if (binding.columnsKey !== columnsKey) {
    binding.columnsKey = columnsKey;
    binding.columns = formulas.columnsFor(context, layout.elements);
    const n = formulas.columns;
    for (let i = 0; i < layout.count; i++) for (let c = 0; c < n; c++) binding.data[i * stride + COPY.columns + c] = binding.columns.values[i * n + c]!;
    binding.seedsKey = '';
    binding.version++;
  }
  const frame = formulas.frame(context, binding.columns);
  // Noise's seeds, a table row each on the GPU: again only when what their formula reads of the frame changes.
  if (program.noise) {
    const seedOf = program.noise.seed;
    const seedsKey = seedOf.reads.map((slot) => frame[slot]).join(',');
    if (!binding.seeds || binding.seedsKey !== seedsKey) {
      const seeds = new Float32Array(layout.count);
      for (let i = 0; i < layout.count; i++) seeds[i] = evaluateFormula(seedOf, valuesOf(binding, frame, i));
      if (new Set(seeds).size > MAX_SEEDS) return null;
      binding.seeds = seeds;
      binding.seedsKey = seedsKey;
      binding.seedsVersion++;
    }
  }
  return { kind: 'each', binding, frame, expand };
}

const valuesOf = (binding: EachBinding, frame: ArrayLike<number>, i: number) => ({
  frame,
  element: binding.layout.elements[i]!,
  column: (slot: number) => binding.data[i * binding.program.stride + COPY.columns + slot]!,
});

/** A copy as the shader draws it, computed here the same way (for the painter's sizes, and for tests). */
export interface EachCopy {
  /** Its matrix when Noise runs (its whole matrix without Noise), and what comes after Noise. */
  before: Mat;
  after: Mat;
  noise: { amount: number; scale: number; evolution: number; seed: number; layers: number; bounds: Bounds } | null;
  /** Its colours (what it doesn't paint: as its floats say), and as the engine would write them in its style. */
  fill: RGB;
  stroke: RGB;
  paints: { fill: string; stroke: string };
  /** How much of the drawing's own opacity it keeps (Opacity nested in the Each). */
  opacity: number;
  /** How much Shape stretches its drawing about its origin, along x and y (before its matrix). */
  stretch: [number, number];
  /** Transform 3D, between `before` and `after`: its values (degrees, px) and the box it works on. */
  project: Projection | null;
}

export interface Projection { rotateX: number; rotateY: number; rotateZ: number; x: number; y: number; translateZ: number; scale: number; perspective: number; pivot: [number, number]; bounds: Bounds }

/** A point through Transform 3D, as the engine's (modifiers/rotate3d.ts). */
export function projected(p: Projection, x0: number, y0: number): [number, number] {
  const px = p.bounds.x + p.pivot[0] * p.bounds.width, py = p.bounds.y + p.pivot[1] * p.bounds.height;
  const d = p.perspective * Math.max(p.bounds.width, p.bounds.height), rad = Math.PI / 180;
  const sx = Math.sin(p.rotateX * rad), cx = Math.cos(p.rotateX * rad), sy = Math.sin(p.rotateY * rad), cy = Math.cos(p.rotateY * rad), sz = Math.sin(p.rotateZ * rad), cz = Math.cos(p.rotateZ * rad);
  let x = (x0 - px) * p.scale, y = (y0 - py) * p.scale, z = 0;
  [x, y] = [x * cz - y * sz, x * sz + y * cz];
  [y, z] = [y * cx - z * sx, y * sx + z * cx];
  [x, z] = [x * cy + z * sy, -x * sy + z * cy];
  x += p.x; y += p.y; z += p.translateZ;
  const f = d / Math.max(d - z, d * 0.05);
  return [px + x * f, py + y * f];
}

/** A colour through Color › Shift, as the engine writes it; and a colour as the shader's three numbers. */
const shifted = (paint: string, [hue, saturation, lightness]: readonly [number, number, number]): string => {
  const c = parseColor(paint);
  if (!c) return paint;
  const [h, s, l] = rgbToHsl(c);
  return toHex(hslToRgb(h + hue, s + saturation, l + lightness, c[3]));
};
const unit = (paint: string): RGB => { const c = parseColor(paint); return c ? [c[0] / 255, c[1] / 255, c[2] / 255] : [0, 0, 0]; };

const wrapped = (index: number, n: number) => { const k = Number.isFinite(index) ? Math.floor(index) : 0; return ((k % n) + n) % n; };

export function copyOf(batch: EachBatch, i: number, placeOnly = false): EachCopy {
  const { binding, frame } = batch;
  const { layout, program, data } = binding;
  const values = valuesOf(binding, frame, i);
  const value = (formula: Formula) => evaluateFormula(formula, values);
  const box = layout.boxes[i]!;
  const o = i * program.stride;
  let project: Projection | null = null;
  let before: Mat = layout.placed ? (Array.from(layout.placed.subarray(i * 6, i * 6 + 6)) as unknown as Mat) : layout.matrices[i]!, after: Mat = IDENTITY;
  const stretch: [number, number] = [1, 1];
  let noise: EachCopy['noise'] = null;
  let stroke: RGB = [data[o + COPY.color]!, data[o + COPY.color + 1]!, data[o + COPY.color + 2]!];
  let fill: RGB = [data[o + COPY.fill]!, data[o + COPY.fill + 1]!, data[o + COPY.fill + 2]!];
  const paints = { fill: binding.fills[i]!, stroke: binding.strokes[i]! };
  let opacity = 1;
  for (const step of program.steps) {
    if (placeOnly && (step.type === 'opacity' || step.type === 'shift' || step.type === 'palette')) continue;
    if (step.type === 'transform') {
      const px = box.x + value(step.pivot[0]) * box.width, py = box.y + value(step.pivot[1]) * box.height;
      const turn = (value(step.rotation) * Math.PI) / 180, scale = value(step.scale);
      // As the engine's Transform: scaled along the drawing's axes, turned, then moved.
      const sx = scale * value(step.scaleX), sy = scale * value(step.scaleY);
      const a = Math.cos(turn) * sx, b = Math.sin(turn) * sx, c = -Math.sin(turn) * sy, d = Math.cos(turn) * sy;
      const t: Mat = [a, b, c, d, px - a * px - c * py + value(step.x), py - b * px - d * py + value(step.y)];
      if (noise || project) after = multiply(t, after); else before = multiply(t, before);
    } else if (step.type === 'noise') {
      noise = { amount: value(step.amount), scale: value(step.scale), evolution: value(step.evolution), seed: binding.seeds![i]!, layers: step.layers ? noiseLayers(value(step.layers)) : 1, bounds: box };
    } else if (step.type === 'opacity') {
      opacity *= Math.max(0, Math.min(1, value(step.opacity)));
    } else if (step.type === 'stretch') {
      for (const [j, part] of step.parts.entries()) {
        const by = Math.max(1e-6, Math.abs(value(part.value) * binding.stretch[j]!));
        if (part.axis !== 'y') stretch[0] *= by;
        if (part.axis !== 'x') stretch[1] *= by;
      }
    } else if (step.type === 'project') {
      project = { rotateX: value(step.rotateX), rotateY: value(step.rotateY), rotateZ: value(step.rotateZ), x: value(step.x), y: value(step.y), translateZ: value(step.translateZ), scale: value(step.scale), perspective: value(step.perspective), pivot: [value(step.pivot[0]), value(step.pivot[1])], bounds: box };
    } else if (step.type === 'shift') {
      const by = [value(step.hue), value(step.saturation), value(step.lightness)] as const;
      if (step.target !== 'stroke' && layout.fill) { paints.fill = shifted(paints.fill, by); fill = unit(paints.fill); }
      if (step.target !== 'fill' && layout.stroke) { paints.stroke = shifted(paints.stroke, by); stroke = unit(paints.stroke); }
    } else {
      const k = wrapped(value(step.index), step.colors.length);
      if (step.target !== 'stroke' && layout.fill) { fill = step.colors[k]!; paints.fill = step.hex[k]!; }
      if (step.target !== 'fill' && layout.stroke) { stroke = step.colors[k]!; paints.stroke = step.hex[k]!; }
    }
  }
  return { before, after, noise, fill, stroke, paints, opacity, stretch, project };
}

/** A copy's colour alone, as the engine would write it: its fill, or its stroke without one (what Event watches). */
export function paintOf(batch: EachBatch, i: number): string {
  const { binding, frame } = batch;
  const filled = binding.layout.fill;
  let paint = filled ? binding.fills[i]! : binding.strokes[i]!;
  let values: ReturnType<typeof valuesOf> | null = null;
  for (const step of binding.program.steps) {
    if ((step.type !== 'palette' && step.type !== 'shift') || step.target === (filled ? 'stroke' : 'fill')) continue;
    values ??= valuesOf(binding, frame, i);
    paint = step.type === 'shift' ? shifted(paint, [evaluateFormula(step.hue, values), evaluateFormula(step.saturation, values), evaluateFormula(step.lightness, values)]) : step.hex[wrapped(evaluateFormula(step.index, values), step.hex.length)]!;
  }
  return paint;
}

/** How much of the drawing's opacity a copy keeps (see EachCopy), alone: what Event watches to see it appear. */
export function opacityOf(batch: EachBatch, i: number): number {
  const { binding, frame } = batch;
  let opacity = 1;
  let values: ReturnType<typeof valuesOf> | null = null;
  for (const step of binding.program.steps) if (step.type === 'opacity') opacity *= Math.max(0, Math.min(1, evaluateFormula(step.opacity, (values ??= valuesOf(binding, frame, i)))));
  return opacity;
}

/** A copy as a shape, placed and coloured (not bent: Noise is the shader's), for what needs one of them. */
export function shapeOf(batch: EachBatch, i: number): Shape {
  const { layout } = batch.binding;
  const copy = copyOf(batch, i);
  const scaled: Mat = [copy.stretch[0], 0, 0, copy.stretch[1], 0, 0];
  const [a, b, c, d, e, f] = copy.project ? multiply(copy.before, scaled) : multiply(multiply(copy.after, copy.before), scaled);
  const [A, B, C, D, E, F] = copy.after;
  const placed = mapPoints({ viewBox: [0, 0, 0, 0], shapes: [layout.drawing] }, ([x, y]) => {
    const at: [number, number] = [a * x + c * y + e, b * x + d * y + f];
    if (!copy.project) return at;
    const [u, v] = projected(copy.project, at[0], at[1]);
    return [A * u + C * v + E, B * u + D * v + F];
  }).shapes[0]!;
  const shape = layout.shapes[i]!;
  return { ...shape, subpaths: placed.subpaths, style: { ...shape.style, ...(layout.fill ? { fill: copy.paints.fill } : {}), ...(layout.stroke ? { stroke: copy.paints.stroke } : {}), ...(copy.opacity < 1 ? { opacity: String(Number(shape.style.opacity ?? 1) * copy.opacity) } : {}) }, ...(copy.project ? { instance: undefined } : { instance: { source: layout.drawing.subpaths, matrix: [a, b, c, d, e, f] } }) };
}

/** The engine's Each, left to the GPU when it can be (see the top of this file). */
export const deferredEach: ModifierDef<any> = {
  ...realEach,
  batchesOf: ['dust'],
  apply(geo, p, ctx) {
    // Where the same for every element (no element.* in it): all of them or none.
    if (ctx.perElement?.where === undefined && p.where <= 0) return geo;
    // After Dust: its nested effects added to the grains' chain.
    if (geo.shapes.some((shape) => eachBatchOf(shape)?.chain)) {
      const packs = !ctx.perElement?.where ? chainOf(geo) : null;
      const out = packs && chained(geo, packs, ctx.children.filter((child) => child.enabled), {}, (ctx.expressions as ExpressionContext | undefined) ?? BARE, p.seed, undefined, ctx, () => realEach.apply(unchained(geo), p, ctx));
      return out ?? realEach.apply(unchained(geo), p, ctx);
    }
    let expanded: Geometry | undefined;
    const batches = ctx.final ? batchesOf(geo, p.seed, ctx, () => (expanded ??= realEach.apply(geo, p, ctx))) : null;
    if (!batches) return realEach.apply(geo, p, ctx);
    return { viewBox: geo.viewBox, shapes: batches.map((batch) => ({ subpaths: batch.binding.layout.outline, style: batch.binding.layout.drawing.style, batch, ...paintsOf(batch.binding.layout.drawing) })) };
  },
};

// ── Range, Field, Stagger and Arrange ────────────────────────────────────────────────────────────────────────────
// The engine's Range, Field and Stagger apply their nested effects to every element with a weight, making each
// copy again every frame. Left to draw their result (`ctx.final`), svertikGL only works out the weights (the
// effect's own rule: a Field's shape, wake and blend, a Stagger's turns…) and writes one float per copy; the
// shader takes each nested value from its neutral towards itself by that weight. Arrange (alone, or nested in
// them) keeps each copy's way to its counterpart per copy, and the shader takes it Amount of the way.

/** Nested effects with their weighted values as the frame's (so the program is the same from frame to frame). */
/**
 * A Color that gives a whole colour (Solid, or Palette, a colour per copy) under a weight: that colour
 * comes into each copy's own by the copy's weight (see weighGL). Solid keeps its colour; the others, the Color itself.
 */
interface WeightedSolid { color?: [number, number, number, number]; child?: ResolvedModifier; target: 'fill' | 'stroke' | 'both' }
function weightedChildren(children: readonly ResolvedModifier[], patches?: readonly FieldPatch[]): { children: ResolvedModifier[]; custom: Record<string, number>; solids: WeightedSolid[] } | null {
  const custom: Record<string, number> = {};
  const out: ResolvedModifier[] = [];
  const solids: WeightedSolid[] = [];
  let k = 0;
  // The weight as a rule: its numbers the frame's, the rest in the shader.
  const looks = patches?.map(({ curve, invert, blend }): PatchLook => ({ curve, invert, blend }));
  patches?.forEach((patch, i) => { for (const name of PATCH_NUMBERS) custom[`p${i}_${name}`] = name === 'range' ? 1 - patch.inner || 1 : patch[name]; });
  for (const child of children) {
    if (!child.enabled) continue;
    const type = child.def.type;
    // A whole colour (no formulas), first: mixed into each copy's own colour on the CPU when the weights change,
    // the copies drawn in one go all the same.
    const whole = child.params.mode === 'solid' || child.params.mode === 'palette';
    if (type === 'color' && whole && !child.children.length && !out.length && !Object.values(child.params).some(hasFormula)) {
      const target = child.params.target === 'stroke' || child.params.target === 'both' ? child.params.target : 'fill';
      if (child.params.mode !== 'solid') { solids.push({ child, target }); continue; }
      const c = parseColor(String(child.params.color ?? ''));
      if (!c) return null;
      solids.push({ color: c, target });
      continue;
    }
    // A Color that gives a whole colour mixes it in by the weight (the engine's); a Shape is all or nothing.
    if (child.children.length || type === 'shapevalues' || (type === 'color' && child.params.mode !== 'shift')) return null;
    // Keep goes by the weight itself, not by a value weighed (the shader reads it: see compile).
    if (type === 'keep') { out.push({ ...child, params: { ...child.params, weighted: looks ? { patches: looks } : true } }); continue; }
    const params: Record<string, unknown> = { ...child.params };
    for (const [name, spec] of Object.entries(child.def.params as Record<string, { type: string; ramp?: boolean; neutral?: number }>)) {
      const value = child.params[name];
      if ((spec.type !== 'number' && spec.type !== 'angle') || spec.ramp === false || typeof value !== 'number') continue;
      if (type === 'color' && name !== 'hue' && name !== 'saturation' && name !== 'lightness') continue;
      const key = `w${k++}`, neutral = spec.neutral ?? 0;
      // (What does nothing at any weight needs none: each reading of a rule is noise per vertex.)
      if (looks && value === neutral) continue;
      custom[key] = value;
      params[name] = { $expr: `scene.custom.${key}`, fallback: neutral, weighted: neutral, ...(looks ? { patches: looks } : {}) };
    }
    out.push({ ...child, params });
  }
  return out.length || solids.length ? { children: out, custom, solids } : null;
}

/**
 * Each copy's own colours with the solid colours mixed in by its weight (as the engine's Color does under a weight,
 * in OKLCH), written over the colours its floats hold; the painter sends them again only if one changed.
 */
const solidBases = new WeakMap<EachBinding, { fill: (number[] | null)[]; stroke: (number[] | null)[] }>();
/** Each copy's colours as a Palette Color gives them whole, by the binding and the Color's values. */
const wholeColours = new WeakMap<EachBinding, Map<string, { fill: (number[] | null)[]; stroke: (number[] | null)[] }>>();
function coloursOf(binding: EachBinding, child: ResolvedModifier, geo: Geometry, ctx: ModifierContext): { fill: (number[] | null)[]; stroke: (number[] | null)[] } {
  let mine = wholeColours.get(binding);
  if (!mine) wholeColours.set(binding, (mine = new Map()));
  const key = JSON.stringify(child.params);
  let held = mine.get(key);
  if (!held) {
    if (mine.size > 8) mine.clear();
    const painted = child.def.apply(geo, child.params, { ...ctx, children: [], weight: undefined });
    const at = new Map<Shape, number>();
    geo.shapes.forEach((shape, i) => at.set(shape, i));
    const style = (i: number) => painted.shapes[at.get(binding.layout.shapes[i]!) ?? -1]?.style;
    held = {
      fill: binding.layout.shapes.map((_, i) => parseColor(style(i)?.fill ?? '')),
      stroke: binding.layout.shapes.map((_, i) => parseColor(style(i)?.stroke ?? '')),
    };
    mine.set(key, held);
  }
  return held;
}
function mixSolids(binding: EachBinding, solids: WeightedSolid[], weightOf: (i: number) => number, geo: Geometry, ctx: ModifierContext): void {
  const { layout, data, program } = binding;
  let base = solidBases.get(binding);
  if (!base) solidBases.set(binding, (base = { fill: binding.fills.map((c) => parseColor(c)), stroke: binding.strokes.map((c) => parseColor(c)) }));
  const given = solids.map((s) => (s.child ? coloursOf(binding, s.child, geo, ctx) : null));
  let changed = false;
  for (let i = 0; i < layout.count; i++) {
    const w = Math.max(0, Math.min(1, weightOf(i)));
    for (const [at, target, own] of [[COPY.fill, 'fill', base.fill[i]], [COPY.color, 'stroke', base.stroke[i]]] as const) {
      if (!own || (target === 'fill' ? !layout.fill : !layout.stroke)) continue;
      let c = own as [number, number, number, number];
      solids.forEach((s, k) => {
        if (s.target !== target && s.target !== 'both') return;
        const to = (s.color ?? given[k]![target][i]) as [number, number, number, number] | null | undefined;
        if (to) c = w <= 0 ? c : w >= 1 ? to : mixColor(c, to, w);
      });
      const o = i * program.stride + at;
      for (let k = 0; k < 3; k++) { const v = Math.round(c[k]!) / 255; if (data[o + k] !== v) { data[o + k] = v; changed = true; } }
    }
  }
  if (changed) binding.version++;
}

/** Writes a column of a batch's copies; the painter sends them again only if one changed. */
function writeColumn(binding: EachBinding, slot: number, value: (i: number) => number): void {
  const { data, layout, program } = binding;
  let changed = false;
  for (let i = 0, o = COPY.columns + slot; i < layout.count; i++, o += program.stride) {
    const v = Math.fround(value(i));
    if (data[o] !== v) { data[o] = v; changed = true; }
  }
  if (changed) binding.version++;
}

const movesOf = new WeakMap<EachBinding, Map<string, { other: Geometry | null; moves: ArrangeMove[] | null }>>();

/**
 * Each copy's way to its counterpart in the Arrange's other object (see the engine's arrangeMoves), or with Then,
 * the way to where `amount` has it along them (the shader takes it all of that way past 100 %). False when that
 * can't be known here (Then without one amount for all the copies): the engine's then.
 */
function arranged(batches: EachBatch[], geo: Geometry, ctx: ModifierContext, amount?: number): boolean {
  for (const { binding } of batches) {
    for (const arrange of binding.program.arranges) {
      if (arrange.then.length && amount === undefined) return false;
      const { layout } = binding;
      // The same copies towards the same drawing of an object: the same moves.
      let known = movesOf.get(binding);
      if (!known) movesOf.set(binding, (known = new Map()));
      const towards = (id: string): ArrangeMove[] | null => {
        const other = ctx.target?.(id) ?? null, key = `${arrange.slot}:${id}`;
        let held = known!.get(key);
        if (!held || held.other !== other) {
          held = { other, moves: other ? arrangeMoves(layout.shapes.map((shape, i) => ({ shapes: [shape], index: layout.elements[i]!.index })), geo.viewBox, other, arrange.turn, arrange.resize).moves : null };
          known!.set(key, held);
        }
        return held.moves;
      };
      let moves = towards(arrange.target);
      if (moves && arrange.then.length && amount! > 1) {
        const ways = [moves, ...arrange.then.map(towards).filter((m): m is ArrangeMove[] => !!m)];
        moves = alongMoves(ways, Math.min(ways.length, amount!));
      }
      writeColumn(binding, arrange.slot, (i) => moves?.[i]!.x ?? 0);
      writeColumn(binding, arrange.slot + 1, (i) => moves?.[i]!.y ?? 0);
      writeColumn(binding, arrange.slot + 2, (i) => moves?.[i]!.rotation ?? 0);
      writeColumn(binding, arrange.slot + 3, (i) => moves?.[i]!.scale ?? 0);
    }
  }
  return true;
}

const drawn = (geo: Geometry, batches: EachBatch[]): Geometry => ({ viewBox: geo.viewBox, shapes: batches.map((batch) => ({ subpaths: batch.binding.layout.outline, style: batch.binding.layout.drawing.style, batch })) });

/** Range, Field and Stagger's nested effects by weight, for the engine's `ctx.weigh`. */
export const weighGL: NonNullable<ModifierContext['weigh']> = (geo, ctx, keyOf, weightOf, amount, limits, cpu, patches) => {
  // Field › Noise: the shader works out each copy's weight, nothing per copy here. (A whole colour is mixed in by
  // the CPU; a seed must go through the shader's 32-bit numbers as it is.)
  if (patches?.length && amount === 1 && patches.every((patch) => Math.fround(patch.seed) === patch.seed && Math.abs(patch.step) < 2 ** 24)) {
    const ruled = weightedChildren(ctx.children, patches);
    if (ruled && !ruled.solids.length) {
      let expanded: Geometry | undefined;
      const batches = batchesOf(geo, 1, { ...ctx, children: ruled.children, expressions: { ...BARE, custom: ruled.custom }, rebuild: undefined }, () => (expanded ??= cpu()));
      if (batches && arranged(batches, geo, ctx)) return drawn(geo, batches);
    }
  }
  const prepared = weightedChildren(ctx.children);
  if (!prepared) return null;
  const context: ExpressionContext = { ...BARE, custom: prepared.custom };
  let expanded: Geometry | undefined;
  const batches = batchesOf(geo, 1, { ...ctx, children: prepared.children, expressions: context, rebuild: undefined }, () => (expanded ??= cpu()));
  if (!batches) return null;
  // The weight of each element (a copy, or a word, a row… of them), as the engine's applyWeighted asks for it.
  const keyOfShape = new Map<Shape, number>();
  const parts = new Map<number, Shape[]>();
  geo.shapes.forEach((shape, i) => {
    const key = keyOf(shape, i);
    keyOfShape.set(shape, key);
    if (key < 0) return;
    const list = parts.get(key);
    if (list) list.push(shape); else parts.set(key, [shape]);
  });
  const keys = [...parts.keys()].sort((a, b) => a - b);
  const weights = new Map<number, number>();
  keys.forEach((key, index) => weights.set(key, Math.max(limits[0], Math.min(limits[1], weightOf(key, index, keys.length, { viewBox: geo.viewBox, shapes: parts.get(key)! }))) * amount));
  for (const { binding } of batches) {
    const { shapes } = binding.layout;
    if (prepared.solids.length) mixSolids(binding, prepared.solids, (i) => weights.get(keyOfShape.get(shapes[i]!) ?? -1) ?? 0, geo, ctx);
    if (binding.program.weight < 0) continue;
    writeColumn(binding, binding.program.weight, (i) => weights.get(keyOfShape.get(shapes[i]!) ?? -1) ?? 0);
  }
  // (With Then, how far along varies with the weight: the engine's.)
  if (!arranged(batches, geo, ctx)) return null;
  return drawn(geo, batches);
};

const realArrange = builtins.find((d) => d.type === 'arrange')!;

// ── Arrange after a Swarm on the GPU ─────────────────────────────────────────────────────────────────────────────
// Where the simulation has each copy is only known on the GPU, so the shader takes it from there towards its
// counterpart: here, only where that one is and how much of the way each copy goes.

/** What is kept of a Swarm's copies from frame to frame, by the drawing they are copies of and the Swarm. */
interface Settling {
  count: number;
  stand?: Geometry;
  moves?: { other: Geometry; turn: boolean; moves: ArrangeMove[] };
  data?: { to: Float32Array; version: number };
  weights?: { key: string; weights: Float32Array };
}
const settlings = new WeakMap<SubPath[], Map<string, Settling>>();
let settleVersions = 0;
function settlingOf(from: EachBatch): Settling {
  const { layout } = from.binding, source = layout.drawing.subpaths, key = from.flock!.key;
  let mine = settlings.get(source);
  if (!mine) settlings.set(source, (mine = new Map()));
  let kept = mine.get(key);
  if (!kept || kept.count !== layout.count) {
    if (mine.size > 8) mine.clear();
    mine.set(key, (kept = { count: layout.count }));
  }
  return kept;
}

/** A point per copy of a Swarm's batch, where the Clone put it: what stands for the copies when an effect asks which they are. */
function settleStand(from: EachBatch): Geometry {
  const { layout } = from.binding, kept = settlingOf(from);
  let stand = kept.stand;
  if (!stand) {
    const home = from.flock!.home;
    const shapes: Shape[] = [];
    for (let i = 0; i < layout.count; i++) {
      const at: [number, number] = [home[i * 2]!, home[i * 2 + 1]!];
      shapes.push({ subpaths: [{ start: at, closed: false, segs: [{ c1: at, c2: at, p: at }] } as SubPath], style: {}, clone: i });
    }
    kept.stand = stand = { viewBox: [0, 0, 0, 0], shapes };
  }
  return stand;
}

/**
 * The batch of a Swarm on the GPU with an Arrange (its values in `arrange`) after it, each copy `weightOf` of its
 * Amount along; null when it can't be (no such batch, a Resize, which the shader doesn't do, no other object).
 */
function settled(geo: Geometry, from: EachBatch, arrange: Record<string, any>, weightOf: (i: number) => number, ctx: ModifierContext, expand: () => Geometry): Geometry | null {
  // (The weights are written again only when something they depend on changed: the painter sends them then.)
  if (!from.flock || !tuning.compute || from.settle || from.warps?.length || from.weave || arrange.resize !== false || typeof arrange.amount !== 'number') return null;
  const other = arrange.target ? ctx.target?.(arrange.target) : null;
  if (!other) return null;
  const { layout } = from.binding, { count } = layout, turn = arrange.turn !== false;
  const kept = settlingOf(from);
  let held = kept.moves;
  if (!held || held.other !== other || held.turn !== turn) {
    const stand = settleStand(from);
    kept.moves = held = { other, turn, moves: arrangeMoves(stand.shapes.map((shape, index) => ({ shapes: [shape], index })), stand.viewBox, other, turn, false).moves };
  }
  const data = (kept.data ??= { to: new Float32Array(count * 4), version: ++settleVersions });
  const { to } = data, home = from.flock.home;
  let changed = false;
  for (let i = 0; i < count; i++) {
    const move = held.moves[i]!, o = i * 4;
    const x = Math.fround(home[i * 2]! + move.x), y = Math.fround(home[i * 2 + 1]! + move.y), turned = Math.fround((move.rotation * Math.PI) / 180);
    // (One with no counterpart stays with the flock.)
    const w = Math.fround(move.scale === -1 ? 0 : weightOf(i) * arrange.amount);
    if (to[o] !== x || to[o + 1] !== y || to[o + 2] !== turned || to[o + 3] !== w) { to[o] = x; to[o + 1] = y; to[o + 2] = turned; to[o + 3] = w; changed = true; }
  }
  if (changed) data.version = ++settleVersions;
  return { viewBox: geo.viewBox, shapes: [{ ...geo.shapes[0]!, batch: { ...from, settle: { to, turn, version: data.version }, expand } }] };
}

/**
 * Range and Stagger left to draw their result: the engine weighs the elements and the GPU applies the nested effects
 * (weighGL). With an Arrange alone in them after a Swarm on the GPU, the copies stay there: the effect is asked the
 * weight of each (by points that stand for them) and the shader does the rest (`settled`).
 */
export function deferredWeighted(real: ModifierDef<any>): ModifierDef<any> {
  return {
    ...real,
    batches: true,
    apply(geo, p, ctx) {
      const first = geo.shapes.map((shape) => eachBatchOf(shape)).find((batch) => batch);
      let whole: Geometry | undefined;
      const plain = () => (whole ??= real.apply(first ? first.expand() : geo, p, ctx.final ? { ...ctx, weigh: weighGL } : ctx));
      const children = ctx.children.filter((child) => child.enabled);
      if (!first?.flock || !tuning.compute || geo.shapes.length !== 1 || children.length !== 1 || children[0]!.def.type !== 'arrange' || (Array.isArray(children[0]!.params.then) && children[0]!.params.then.length)) return plain();
      // The same effect with the same values weighs the same copies the same.
      const { layout } = first.binding, key = JSON.stringify(p), settling = settlingOf(first), kept = settling.weights;
      if (kept?.key === key) return settled(geo, first, children[0]!.params, (i) => kept.weights[i]!, ctx, plain) ?? plain();
      const weights = new Float32Array(layout.count);
      let weighed = false;
      real.apply(settleStand(first), p, { ...ctx, weigh: (stand, _ctx, keyOf, weightOf, amount, limits) => {
        const keys = stand.shapes.map((shape, i) => keyOf(shape, i)), parts = new Map<number, Shape[]>();
        keys.forEach((key, i) => { if (key < 0) return; const list = parts.get(key); if (list) list.push(stand.shapes[i]!); else parts.set(key, [stand.shapes[i]!]); });
        const sorted = [...parts.keys()].sort((a, b) => a - b);
        const byKey = new Map<number, number>();
        sorted.forEach((key, index) => byKey.set(key, Math.max(limits[0], Math.min(limits[1], weightOf(key, index, sorted.length, { viewBox: stand.viewBox, shapes: parts.get(key)! }))) * amount));
        keys.forEach((key, i) => { weights[i] = byKey.get(key) ?? 0; });
        weighed = true;
        return stand;
      } });
      if (weighed) settling.weights = { key, weights };
      return (weighed ? settled(geo, first, children[0]!.params, (i) => weights[i]!, ctx, plain) : null) ?? plain();
    },
  };
}

/** An Arrange nothing else reads: its copies stay one draw, each taken Amount of its way by the shader. */
export const deferredArrange: ModifierDef<any> = {
  ...realArrange,
  batches: true,
  apply(geo, p, ctx) {
    // After a Swarm on the GPU: from where the simulation has each copy. Other batches: as shapes.
    const first = geo.shapes.map((shape) => eachBatchOf(shape)).find((batch) => batch);
    if (first) {
      let whole: Geometry | undefined;
      const made = geo.shapes.length === 1 && !ctx.element && !(Array.isArray(p.then) && p.then.length) ? settled(geo, first, p, () => 1, ctx, () => (whole ??= realArrange.apply(first.expand(), p, ctx))) : null;
      if (made) return made;
      geo = first.expand();
    }
    const other = ctx.final && !ctx.element && p.target ? ctx.target?.(p.target) : null;
    // The other object's spare elements grow in as new copies: the engine's.
    if (!other || elementsOf(other, 1).length > elementsOf(geo, 1).length) return realArrange.apply(geo, p, ctx);
    const child: ResolvedModifier = { def: realArrange, enabled: true, children: [], params: { ...p, amount: { $expr: 'scene.custom.amount', fallback: 0 } } };
    let expanded: Geometry | undefined;
    const batches = batchesOf(geo, 1, { ...ctx, children: [child], expressions: { ...BARE, custom: { amount: p.amount } }, rebuild: undefined }, () => (expanded ??= realArrange.apply(geo, p, ctx)));
    if (!batches) return realArrange.apply(geo, p, ctx);
    if (!arranged(batches, geo, ctx, p.amount)) return realArrange.apply(geo, p, ctx);
    return drawn(geo, batches);
  },
};

// ── A Clone's copies, as they are ────────────────────────────────────────────────────────────────────────────────
// A Clone nothing else reads (`ctx.final`) whose copies are of one drawing hands them over the same way: one shape
// that stands for them, drawn in one go with each copy's matrix. What a Clone that changes every frame costs is
// then its own placing of the copies, not a shape per copy through the document and the painter.

const realClone = builtins.find((d) => d.type === 'clone')!;
/** Fewer copies than this are drawn as shapes (they share a mesh anyway). */
const MIN_COPIES = 16;
const sourceBoxes = new WeakMap<SubPath[], Bounds>();

/**
 * The copies' floats and colours, kept from frame to frame per Clone and drawing (a Clone that changes every frame
 * would otherwise leave a few hundred kB behind each time, and the collector's pauses show).
 */
const kept = new WeakMap<SubPath[], Map<string, { data: Float32Array; fills: string[]; strokes: string[] }>>();

function plainBatch(first: Shape | undefined, id: string, expand: () => Geometry, least = MIN_COPIES): { batch: EachBatch; outline: SubPath[] } | null {
  const packed = first?.packed;
  if (!first || !packed) return null;
  const { source, matrices: placed } = packed, count = placed.length / 6;
  if (count < least || first.image || first.deform?.length || first.softBody || first.batch) return null;
  const style = first.style;
  const fill = !unpainted(style.fill), stroke = !!style.stroke && !unpainted(style.stroke) && Number.parseFloat(style['stroke-width'] ?? '1') > 0;
  if (!fill && !stroke) return null;
  // (A gradient fill: painted per pixel by the batch's shader, its copies' colour white under it. Only on a drawing
  // of its own, whose box its fractions are of.)
  const graded = fill && count === 1 && !!gradientOf(first, style.fill);
  const f = fill ? (graded ? ([255, 255, 255, 1] as const) : parseColor(style.fill ?? '#000000')) : null, k = stroke ? parseColor(style.stroke) : null;
  if ((fill && !f) || (stroke && !k) || (fill && !fillable(source, style['fill-rule']) && !overlapsAllowed(source, style, f!))) return null;
  const program = programOf([], null);
  if (!program) return null;
  const { stride } = program;
  let byClone = kept.get(source);
  if (!byClone) kept.set(source, (byClone = new Map()));
  let held = byClone.get(id);
  const fillText = style.fill ?? '#000000', strokeText = style.stroke ?? '';
  if (!held || held.data.length !== count * stride || held.fills[0] !== fillText || held.strokes[0] !== strokeText) {
    if (byClone.size > 8) byClone.clear();
    byClone.set(id, (held = { data: new Float32Array(count * stride), fills: new Array(count).fill(fillText), strokes: new Array(count).fill(strokeText) }));
  }
  const data = held.data;
  const fr = f ? f[0] / 255 : 0, fg = f ? f[1] / 255 : 0, fb = f ? f[2] / 255 : 0, kr = k ? k[0] / 255 : 0, kg = k ? k[1] / 255 : 0, kb = k ? k[2] / 255 : 0;
  for (let i = 0; i < count; i++) {
    const o = i * stride, m = i * 6;
    const a = placed[m]!, b = placed[m + 1]!, c = placed[m + 2]!, d = placed[m + 3]!;
    // A stroke is as wide all round only on a copy that keeps its shape.
    if (stroke) {
      const sx = Math.hypot(a, b), sy = Math.hypot(c, d);
      if (Math.abs(sx - sy) > 1e-4 * Math.max(sx, sy) || Math.abs(a * c + b * d) > 1e-4 * sx * sy) return null;
    }
    data[o] = a; data[o + 1] = b; data[o + 2] = c; data[o + 3] = d; data[o + 4] = placed[m + 4]!; data[o + 5] = placed[m + 5]!;
    data[o + COPY.element] = Math.floor(i / (packed.per ?? 1));
    data[o + COPY.color] = kr; data[o + COPY.color + 1] = kg; data[o + COPY.color + 2] = kb;
    data[o + COPY.fill] = fr; data[o + COPY.fill + 1] = fg; data[o + COPY.fill + 2] = fb;
  }
  const [x0, y0, x1, y1] = packed.box;
  if (!Number.isFinite(x0 + y0 + x1 + y1)) return null;
  const corner = (x: number, y: number) => ({ c1: [x, y] as [number, number], c2: [x, y] as [number, number], p: [x, y] as [number, number] });
  const outline: SubPath[] = [{ start: [x0, y0], closed: true, segs: [corner(x1, y0), corner(x1, y1), corner(x0, y1), corner(x0, y0)] } as SubPath];
  const { packed: _packed, ...rest } = first;
  const layout: EachLayout = { count, drawing: { ...rest, subpaths: source }, fill, stroke, shapes: [], keys: [], elements: [], matrices: [], placed, ...(packed.cells ? { cells: packed.cells } : {}), ...(packed.apart ? { apart: true } : {}), boxes: [], outline };
  const binding: EachBinding = { layout, program, data, fills: held.fills, strokes: held.strokes, stretch: [], version: 1, columns: { values: new Float32Array(0), ok: [] }, columnsKey: '', seeds: null, seedsKey: '', seedsVersion: 0 };
  return { batch: { kind: 'each', binding, frame: new Float32Array(program.formulas.slots), expand, plain: true }, outline };
}

/**
 * A fill whose outlines touch or overlap may still be drawn as one when it is opaque and none lies inside another: each
 * filled whole (see `overlapping`).
 */
function overlapsAllowed(source: SubPath[], style: Shape['style'], fill: readonly number[]): boolean {
  if (overlapping.has(source)) return true;
  const opaque = fill[3] === 1 && Number(style.opacity ?? 1) >= 1 && Number(style['fill-opacity'] ?? 1) >= 1;
  if (!opaque || !unnested(source)) return false;
  overlapping.add(source);
  if (fillMesh({ subpaths: source, style: {} })) return true;
  overlapping.delete(source);
  return false;
}

/** The engine's Clone (or a flat Clone 3D), its copies left whole to the GPU when nothing else reads them. */
export const handingOver = (real: ModifierDef<any>): ModifierDef<any> => ({
  ...real,
  apply(geo, p, ctx) {
    if (!ctx.final) return real.apply(geo, p, ctx);
    // Asked for its copies packed: their matrices, no shape per copy. What can't be drawn so: the shapes.
    const shapes = () => real.apply(geo, p, ctx);
    const made = real.apply(geo, p, { ...ctx, packed: true });
    if (!made.shapes.some((shape) => shape.packed)) return made;
    // A drawing folded before it (see `unwarped`): each copy folded on the GPU, where its light is painted.
    const back = unwarpedPacks(made.shapes);
    if (back) {
      // (However few copies: the light is only the GPU's.)
      const out = plainBatches(back.shapes, ctx.id ?? '', shapes, 1);
      if (out && out.length === back.pre.length && out.every((shape) => eachBatchOf(shape))) {
        return { viewBox: made.viewBox, shapes: out.map((shape, i) => ({ ...shape, batch: { ...eachBatchOf(shape)!, pre: back.pre[i]! } })) };
      }
    }
    const out = plainBatches(made.shapes, ctx.id ?? '', shapes);
    return out ? { viewBox: made.viewBox, shapes: out } : shapes();
  },
});
export const deferredClone = handingOver(realClone);

const realMorph = builtins.find((d) => d.type === 'morph')!;
/** Morph's steps when they are one drawing placed along the way: one draw, as a Clone's copies. */
export const deferredMorph: ModifierDef<any> = {
  ...realMorph,
  apply(geo, p, ctx) {
    const shapes = () => realMorph.apply(geo, p, ctx);
    if (!ctx.final) return shapes();
    const made = realMorph.apply(geo, p, { ...ctx, packed: true });
    if (!made.shapes.some((shape) => shape.packed)) return made;
    const out = plainBatches(made.shapes, ctx.id ?? 'morph', shapes);
    return out ? { viewBox: made.viewBox, shapes: out } : shapes();
  },
};

const realDust = builtins.find((d) => d.type === 'dust')!;
/** Dust's grains as copies of one mark per group: one draw for each, however many thousands. */
export const deferredDust: ModifierDef<any> = {
  ...realDust,
  apply(geo, p, ctx) {
    const shapes = () => realDust.apply(geo, p, ctx);
    if (!ctx.final) return shapes();
    const made = realDust.apply(geo, p, { ...ctx, packed: true });
    const packs = made.shapes.filter((shape) => shape.packed);
    if (!packs.length) return made;
    // (Asked for as shapes, the marks alone: the drawing it keeps is there already.)
    const out = plainBatches(packs, ctx.id ?? 'dust', () => realDust.apply(geo, { ...p, source: 'replace' }, ctx), 1);
    if (!out) return shapes();
    // Where each batch's grains are among all of them, for what is chained after it (see `chained`).
    const batches = out.map((shape) => eachBatchOf(shape));
    if (batches.every((batch) => batch?.binding.layout.placed)) {
      const total = batches.reduce((n, batch) => n + batch!.binding.layout.count, 0);
      let offset = 0;
      for (const batch of batches) { batch!.chain = { base: batch!.binding.layout, children: [], custom: {}, offset, total }; offset += batch!.binding.layout.count; }
    }
    // (Each grain moved whole by the deformers after it: a gap, never a smear.)
    for (const batch of batches) if (batch) batch.rigid = true;
    return { viewBox: made.viewBox, shapes: [...made.shapes.filter((shape) => !shape.packed), ...out] };
  },
};

// ── Chains: Dust's grains through Field and Each with no shape per grain ─────────────────────────────────────────
// Hundreds of thousands of grains can't be a shape each. Left to the GPU, Dust hands its grains on as batches of
// copies (their matrices); a Field after it weighs each grain by its centre (the engine's Field, given the points:
// see ModifierContext.atPoints) and an Each adds its nested effects: the batch's program grows with every effect,
// one draw in the end, and nothing here is made per grain but its numbers.

/** A Dust batch with what has been applied after it so far. */
export interface Chain {
  /** The batch's own copies as Dust left them. */
  base: EachLayout;
  /** The nested effects so far, one after another (a Field's marked weighted), and their values of this frame. */
  children: ResolvedModifier[];
  custom: Record<string, number>;
  /** An Each's: what its formulas read of the scene. */
  expressions?: ExpressionContext;
  /** A Field's weight per grain (of all batches: from `offset`). */
  weights?: Float32Array;
  offset: number;
  total: number;
}

/** The batches of a geometry that is only Dust's chained batches, untouched by anything else; null otherwise. */
function chainOf(geo: Geometry): EachBatch[] | null {
  if (!geo.shapes.length) return null;
  const out: EachBatch[] = [];
  for (const shape of geo.shapes) {
    const batch = eachBatchOf(shape);
    if (!batch?.chain || batch.warps?.length || batch.pre?.length || batch.tints?.length || batch.flock || batch.fields?.length || batch.ropes || batch.settle) return null;
    out.push(batch);
  }
  return out;
}

/** The geometry with Dust's chained batches as the shapes they stand for (once, however many batches). */
export function unchained(geo: Geometry): Geometry {
  const first = geo.shapes.map((shape) => eachBatchOf(shape)).find((batch) => batch?.chain);
  if (!first) return geo;
  return { viewBox: geo.viewBox, shapes: [...geo.shapes.filter((shape) => !eachBatchOf(shape)?.chain), ...first.expand().shapes] };
}

/** Every grain's element values (Each's seed), box and centre, across all of Dust's batches: worked out once. */
const chainLayouts = new WeakMap<EachLayout, Map<number, { layouts: EachLayout[]; centres: Float64Array }>>();
function chainLayoutsOf(bases: EachLayout[], seed: number): { layouts: EachLayout[]; centres: Float64Array } {
  let bySeed = chainLayouts.get(bases[0]!);
  if (!bySeed) chainLayouts.set(bases[0]!, (bySeed = new Map()));
  const known = bySeed.get(seed);
  if (known && known.layouts.length === bases.length && known.layouts.every((layout, n) => layout.count === bases[n]!.count)) return known;
  const total = bases.reduce((n, base) => n + base.count, 0);
  const centres = new Float64Array(total * 2);
  const sizes: [number, number, number, number][] = [];
  let k = 0, mx = 0, my = 0, rows = 0, cols = 0;
  for (const base of bases) {
    const sb = bounds({ viewBox: [0, 0, 0, 0], shapes: [base.drawing] }), cx = sb.x + sb.width / 2, cy = sb.y + sb.height / 2, m = base.placed!;
    sizes.push([cx, cy, sb.width, sb.height]);
    for (let i = 0; i < base.count; i++, k++) {
      const o = i * 6, x = m[o]! * cx + m[o + 2]! * cy + m[o + 4]!, y = m[o + 1]! * cx + m[o + 3]! * cy + m[o + 5]!;
      centres[k * 2] = x; centres[k * 2 + 1] = y; mx += x; my += y;
      if (base.cells) { rows = Math.max(rows, base.cells[i * 2]! + 1); cols = Math.max(cols, base.cells[i * 2 + 1]! + 1); }
    }
  }
  mx /= total || 1; my /= total || 1;
  let far = 0;
  for (let i = 0; i < total; i++) far = Math.max(far, Math.hypot(centres[i * 2]! - mx, centres[i * 2 + 1]! - my));
  k = 0;
  const layouts = bases.map((base, n) => {
    const [, , w, h] = sizes[n]!, m = base.placed!;
    const elements: ElementValues[] = new Array(base.count), boxes: Bounds[] = new Array(base.count), matrices: Mat[] = new Array(base.count), keys: number[] = new Array(base.count);
    for (let i = 0; i < base.count; i++, k++) {
      const o = i * 6, x = centres[k * 2]!, y = centres[k * 2 + 1]!;
      const bw = Math.abs(m[o]!) * w + Math.abs(m[o + 2]!) * h, bh = Math.abs(m[o + 1]!) * w + Math.abs(m[o + 3]!) * h;
      const row = base.cells ? Math.max(0, base.cells[i * 2]!) : 0, column = base.cells ? Math.max(0, base.cells[i * 2 + 1]!) : 0, along = total > 1 ? k / (total - 1) : 0.5;
      elements[i] = { index: k, count: total, row, column, u: base.cells ? (cols > 1 ? column / (cols - 1) : 0.5) : along, v: base.cells ? (rows > 1 ? row / (rows - 1) : 0.5) : along,
        distance: far > 0 ? Math.hypot(x - mx, y - my) / far : 0, random: rng(seed * 7919 + k + 1)(), span: 1, ring: 0, x, y, alive: 0, age: 0, species: 0, state: 0, speed: 0, pressure: 0, time: 0 };
      boxes[i] = { x: x - bw / 2, y: y - bh / 2, width: bw, height: bh };
      matrices[i] = [m[o]!, m[o + 1]!, m[o + 2]!, m[o + 3]!, m[o + 4]!, m[o + 5]!];
      keys[i] = k;
    }
    return { ...base, shapes: new Array(base.count).fill(base.drawing), keys, elements, matrices, boxes };
  });
  const out = { layouts, centres };
  if (bySeed.size > 4) bySeed.clear();
  bySeed.set(seed, out);
  return out;
}

/**
 * Dust's batches with more nested effects (`children`, with this frame's `custom` values; an Each's `expressions`;
 * a Field's `weights`) after what they had: the same copies, one program for all of it. Null when it can't be.
 */
function chained(geo: Geometry, packs: EachBatch[], children: ResolvedModifier[], custom: Record<string, number>, expressions: ExpressionContext | undefined, seed: number, weights: Float32Array | undefined, ctx: ModifierContext, expand: () => Geometry): Geometry | null {
  const { layouts } = chainLayoutsOf(packs.map((batch) => batch.chain!.base), seed);
  const out: Shape[] = [];
  for (const [n, old] of packs.entries()) {
    const chain = old.chain!, all = [...chain.children, ...children], values = { ...chain.custom, ...custom }, reads = expressions ?? chain.expressions, w = weights ?? chain.weights;
    const context: ExpressionContext = { ...(reads ?? BARE), custom: { ...(reads ?? BARE).custom, ...values } };
    const batch = batchOf(layouts[n]!, { ...ctx, children: all, expressions: context, rebuild: undefined }, expand);
    if (!batch || batch.binding.program.arranges.length) return null;
    if (batch.binding.program.weight >= 0) {
      if (!w) return null;
      writeColumn(batch.binding, batch.binding.program.weight, (i) => w[chain.offset + i]!);
    }
    batch.chain = { ...chain, children: all, custom: values, ...(reads ? { expressions: reads } : {}), ...(w ? { weights: w } : {}) };
    if (old.weave) batch.weave = old.weave;
    if (old.rigid) batch.rigid = true;
    out.push({ ...geo.shapes[n]!, subpaths: batch.binding.layout.outline, batch });
  }
  return { viewBox: geo.viewBox, shapes: out };
}

/** A Field after Dust on the GPU: each grain weighed by its centre, the nested effects added to the chain. */
export function fieldChained(real: ModifierDef<any>, geo: Geometry, p: Record<string, any>, ctx: ModifierContext): Geometry | null {
  const packs = chainOf(geo);
  if (!packs || packs.some((batch) => batch.chain!.weights)) return null;
  const { centres } = chainLayoutsOf(packs.map((batch) => batch.chain!.base), 1);
  const at = { points: centres, weights: new Float32Array(centres.length / 2), done: false };
  real.apply(geo, p, { ...ctx, atPoints: at });
  if (!at.done) return null;
  const prepared = weightedChildren(ctx.children);
  if (!prepared || prepared.solids.length) return null;
  return chained(geo, packs, prepared.children, prepared.custom, undefined, 1, at.weights, ctx, () => real.apply(unchained(geo), p, ctx));
}

/**
 * Echo of a drawing folded before it (see `unwarped`), at the end of its stack: the drawing and each echo drawn as
 * the unfolded drawing folded on the GPU, each with the Fold it had then, placed where Echo puts it, so the light
 * is painted on all of them. Anything else: the engine's.
 */
export const deferredEcho: ModifierDef<any> = {
  ...builtins.find((d) => d.type === 'echo')!,
  apply(geo, p, ctx) {
    const real = () => builtins.find((d) => d.type === 'echo')!.apply(geo, p, ctx);
    if (!ctx.final || !geo.shapes.length) return real();
    const { echoes, front } = echoesOf(p as Parameters<typeof echoesOf>[0], ctx.history);
    const layers = [{ geo, matrix: IDENTITY as Mat, alpha: 1 }, ...echoes];
    const ordered = front ? layers : [...layers.slice(1).reverse(), layers[0]!];
    const packed: Shape[] = [], pre: Warp[][] = [];
    for (const layer of ordered) for (const shape of layer.geo.shapes) {
      const found = unwarped.get(shape.subpaths);
      if (!found) return real();
      const m = layer.matrix, b = bounds({ viewBox: geo.viewBox, shapes: [shape] });
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]] as const) {
        const px = m[0] * x + m[2] * y + m[4], py = m[1] * x + m[3] * y + m[5];
        if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
      }
      // As the engine's echoes: its opacity times the echo's, a stroke as wide as the move scales it.
      const style = { ...shape.style };
      if (layer.alpha < 1) style.opacity = String(Number(style.opacity ?? 1) * layer.alpha);
      const k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
      if (k !== 1 && style['stroke-width'] !== undefined) style['stroke-width'] = String(Number(style['stroke-width']) * k);
      const { instance: _instance, ...rest } = shape;
      packed.push({ ...rest, style, subpaths: [], packed: { source: found.from, matrices: Float64Array.from(m), box: [x0, y0, x1, y1] } });
      pre.push(found.warps);
    }
    if (packed.length > MAX_DRAWINGS) return real();
    const out = plainBatches(packed, ctx.id ?? 'echo', real, 1);
    if (!out || out.length !== packed.length || !out.every((shape) => eachBatchOf(shape))) return real();
    return { viewBox: geo.viewBox, shapes: out.map((shape, i) => ({ ...shape, batch: { ...eachBatchOf(shape)!, pre: pre[i]! } })) };
  },
};

/** Packed shapes (see Shape.packed) as batches, one each, or null when any can't be one. */
function plainBatches(packed: Shape[], id: string, expand: () => Geometry, least = MIN_COPIES): Shape[] | null {
  if (!packed.length || packed.length > MAX_DRAWINGS) return null;
  const out: Shape[] = [];
  let steps = 0;
  const group = {};
  for (const [part, shape] of packed.entries()) {
    const found = plainBatch(shape, `${id}|${part}`, expand, least);
    if (!found) {
      // One of several drawings (a Random Instance's) that can't be a batch: its copies as shapes, the rest stay.
      if (packed.length < 2 || !shape.packed) return null;
      out.push(...copiesOf(shape));
      continue;
    }
    const { layout } = found.batch.binding;
    // Several shapes per copy: woven in depth, so a copy's shapes stay together over the copies before it.
    if (packed.length > 1) { found.batch.weave = { group, offset: steps, stride: 0 }; steps += layout.fill && layout.stroke ? 2 : 1; }
    // (With the filters of part of the drawing its shape carried: a pack's, RGB Split's.)
    out.push({ subpaths: found.outline, style: layout.drawing.style, batch: found.batch, ...(shape.wrap ? { wrap: shape.wrap } : {}), ...paintsOf(shape) });
  }
  for (const shape of out) { const weave = eachBatchOf(shape)?.weave; if (weave) weave.stride = steps; }
  return out;
}

/** A packed shape's copies as shapes, each its drawing moved by its matrix. */
function copiesOf(shape: Shape): Shape[] {
  const { packed, ...rest } = shape;
  if (!packed) return [shape];
  const { source, matrices } = packed, out: Shape[] = [];
  for (let i = 0; i < matrices.length; i += 6) {
    const a = matrices[i]!, b = matrices[i + 1]!, c = matrices[i + 2]!, d = matrices[i + 3]!, e = matrices[i + 4]!, f = matrices[i + 5]!;
    const at = ([x, y]: readonly [number, number]): [number, number] => [a * x + c * y + e, b * x + d * y + f];
    out.push({ ...rest, subpaths: source.map((sp) => ({ ...sp, start: at(sp.start), segs: sp.segs.map((g) => ({ c1: at(g.c1), c2: at(g.c2), p: at(g.p) })) })) });
  }
  return out;
}

const ONE = new Float64Array([1, 0, 0, 1, 0, 0]);
/** Ordinary shapes as batches of one copy each (what a deformer left to the GPU works on), or null. */
function single(geo: Geometry, id: string, expand: () => Geometry): Shape[] | null {
  // A picture (an image object) on its upright rectangle goes as a fill of it, so the GPU's deformers bend it.
  if (geo.shapes.some((shape) => shape.image)) {
    const shapes = geo.shapes.map(pictureAsFill);
    if (shapes.some((shape) => !shape)) return null;
    geo = { ...geo, shapes: shapes as Shape[] };
  }
  if (geo.shapes.some((shape) => shape.rigidGroup !== undefined || shape.packed || !shape.subpaths.length || shape.style['stroke-dasharray'])) return null;
  // (Each shape a batch, or none: what is left to the GPU must all be.)
  const pack = (shapes: Shape[]) => {
    const made = plainBatches(shapes.map((shape): Shape => {
      const b = bounds({ viewBox: geo.viewBox, shapes: [shape] });
      const { instance: _instance, ...rest } = shape;
      return { ...rest, subpaths: [], packed: { source: shape.subpaths, matrices: ONE, box: [b.x, b.y, b.x + b.width, b.y + b.height] } };
    }), id, expand, 1);
    return made && made.every((shape) => eachBatchOf(shape)) ? made : null;
  };
  // Several (a text's letters, Echo's echoes) with nothing after it to number them (this is the stack's end): each
  // run of them in one style drawn as one, in order, as the effects act on the whole drawing.
  if (geo.shapes.length > 1) {
    // (Each with its own paint, in order: a group of a text and its background, Echo's echoes, as long as they are
    // a few paints: many, each its own draw, are cheaper as the engine's. Pictures and Textures are the engine's.)
    if (geo.shapes.some((shape) => shape.texture || shape.relief || shape.imageFill)) return null;
    // (Only their opacity or stroke width may differ, as Echo's echoes do, and still count as one paint.)
    const kind = (shape: Shape) => { const { opacity: _o, 'stroke-width': _w, ...rest } = shape.style; return JSON.stringify(rest); };
    const paints = new Set(geo.shapes.map(kind)).size;
    const runs: Shape[] = [];
    let look = '';
    for (const shape of geo.shapes) {
      const own = JSON.stringify(shape.style);
      const last = runs[runs.length - 1];
      // (A gradient is measured on its own shape's box: never joined to another.)
      if (last && own === look && !gradientOf(shape, shape.style.fill)) runs[runs.length - 1] = { ...last, subpaths: [...last.subpaths, ...shape.subpaths] };
      else { runs.push(shape); look = own; }
    }
    // (Several paints: only as a few runs of them, each a draw.)
    if (paints > 1 && runs.length > MAX_PAINTS) return null;
    // (Overlapping fills can't be drawn as one: then each shape on its own, in order, as a Clone's copies that
    // overlap.)
    return pack(runs) ?? (runs.length < geo.shapes.length && geo.shapes.length <= (paints > 1 ? MAX_PAINTS : MAX_DRAWINGS) ? pack(geo.shapes) : null);
  }
  return pack(geo.shapes);
}

/**
 * An image as a shape filled with its picture (Image Fill, Local, fitted as its preserveAspectRatio says): the same
 * drawing, which a batch can take. Null when its rectangle isn't upright (as imported it is) or it has no size.
 */
function pictureAsFill(shape: Shape): Shape | null {
  const image = shape.image;
  if (!image) return shape;
  const sp = shape.subpaths[0];
  if (shape.subpaths.length !== 1 || !sp || sp.segs.length < 4) return null;
  // (Subdivided before a deformer or not: every point on the edges of its box.)
  const points = [sp.start, ...sp.segs.map((s) => s.p)];
  const x = Math.min(...points.map((p) => p[0])), y = Math.min(...points.map((p) => p[1]));
  const rx = Math.max(...points.map((p) => p[0])), by = Math.max(...points.map((p) => p[1]));
  const near = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));
  if (!(rx > x) || !(by > y) || points.some(([px, py]) => !near(px, x) && !near(px, rx) && !near(py, y) && !near(py, by))) return null;
  const ry = y;
  const { image: _image, ...rest } = shape;
  const fit = image.preserveAspectRatio === 'none' ? 'stretch' : image.preserveAspectRatio.includes('slice') ? 'cover' : 'contain';
  return {
    ...rest,
    style: { ...shape.style, fill: '#ffffff', stroke: 'none' },
    imageFill: { href: image.href, x, y, width: rx - x, height: by - ry, sourceWidth: image.width, sourceHeight: image.height, fit, scale: 1, position: [0.5, 0.5], background: 'none', mapping: 'local', fromImage: true, ...(image.adjust ? { adjust: image.adjust } : {}) },
  };
}

// ── Styles on a Clone's batch ────────────────────────────────────────────────────────────────────────────────────

interface Restyled { fills: string[]; strokes: string[]; rgb: Float32Array; style: Shape['style']; /** Whether the copies have a fill and a stroke after it (a Paint may add or remove them). */ fill: boolean; stroke: boolean }
/** What a style effect gave a Clone's copies, by the colours they had, while the effect and their paint stay the same. */
const restyled = new WeakMap<string[], Map<string, Restyled | null>>();
/** Each such effect's own copy of the batch's floats (the Clone's are its own: it may not run again when this does). */
const painted = new WeakMap<SubPath[], Map<string, Float32Array>>();
const STAND_IN = new Set(['subpaths', 'style', 'clone', 'emission']);

/**
 * A style effect of the engine (Color, Opacity, Tint, Paint) for a Clone's batch (see plainBatch): each copy's
 * colour written in the batch and the rest of the style on the shape that stands for them, the copies never made
 * into shapes. These effects only read a copy's style and its number, so they run on stand-ins without points;
 * the result is kept while nothing they read changes (the Clone may move its copies every frame). What a batch
 * can't draw (copies of different opacity or stroke, a stroke added or removed, dashes): the engine's shapes.
 */
function deferredStyle(real: ModifierDef<any>): ModifierDef<any> {
  return {
    ...real,
    batches: true,
    apply(geo, p, ctx) {
      const first = eachBatchOf(geo.shapes[0]);
      if (!first || !geo.shapes.every((shape) => eachBatchOf(shape))) return real.apply(geo, p, ctx);
      const whole = () => real.apply(first.expand(), p, ctx);
      // An Each's batch too, while its own effects leave the copies' colours as they came (what this one reads).
      const recoloured = (batch: EachBatch) => batch.binding.program.steps.some((step) => step.type === 'palette' || step.type === 'shift');
      // Color › Field on copies a simulation on the GPU moves: their places are only known there, so the shader
      // colours them (nothing before it there that comes after it here: a Tint, a warp).
      if (real.type === 'color' && p.mode === 'field' && geo.shapes.length === 1 && first.flock && tuning.compute && !first.tints?.length && !first.warps?.length && !first.weave) {
        const points: number[] = [];
        for (const id of new Set<string>(Array.isArray(p.points) ? p.points : [])) {
          const other = ctx.target?.(id);
          const painted = other?.shapes.map((s) => parseColor(s.style.fill === 'none' ? s.style.stroke : s.style.fill ?? '#000000')).find((c) => c);
          if (!other || !painted) continue;
          const b = bounds(other);
          points.push(b.x + b.width / 2, b.y + b.height / 2, painted[0] / 255, painted[1] / 255, painted[2] / 255);
        }
        if (!points.length) return geo;
        if (points.length <= MAX_FIELD_POINTS * 5) {
          const field: ColorField = { target: p.target, radius: Math.max(1e-6, p.radius), points, settled: !!first.settle };
          return { viewBox: geo.viewBox, shapes: [{ ...geo.shapes[0]!, batch: { ...first, fields: [...(first.fields ?? []), field], expand: whole } }] };
        }
      }
      // (After such a Field only what leaves the colours as they are: the shader's come later than these.)
      if (real.type !== 'opacity' && geo.shapes.some((shape) => eachBatchOf(shape)!.fields?.length)) return whole();
      if (!geo.shapes.every((shape) => { const batch = eachBatchOf(shape)!; return batch.plain || (!recoloured(batch) && !batch.flock && !batch.warps && !batch.tints); })) return whole();
      const shapes: Shape[] = [];
      for (const [part, standing] of geo.shapes.entries()) {
      const from = eachBatchOf(standing)!;
      const { binding } = from, { layout, program } = binding, { count } = layout;
      const source = layout.drawing.subpaths, own = standing.style, emission = layout.drawing.emission;
      const key = JSON.stringify([ctx.id, real.type, p, count, own]);
      let byKey = restyled.get(binding.fills);
      if (!byKey) restyled.set(binding.fills, (byKey = new Map()));
      // (Mouse copies choose their colour by the input that made them: asked every time.)
      // Color › Field and Image read where each copy is (and where their points or object are): asked every time, with the copies' places.
      const positional = real.type === 'color' && (p.mode === 'field' || p.mode === 'image');
      // (Copies a simulation on the GPU moves are not known here.)
      if (positional && (!layout.placed || from.flock)) return whole();
      let found = emission === undefined && !positional ? byKey.get(key) : undefined;
      if (found === undefined) {
        found = null;
        // Only Color reads which copy it is: the others are asked once per colour the copies have.
        const which = new Int32Array(count), firsts: number[] = [];
        if (real.type === 'color') for (let i = 0; i < count; i++) { which[i] = i; firsts.push(i); }
        else {
          const seen = new Map<string, number>();
          for (let i = 0; i < count; i++) {
            const pair = `${binding.fills[i]}|${binding.strokes[i]}`;
            let at = seen.get(pair);
            if (at === undefined) { seen.set(pair, (at = firsts.length)); firsts.push(i); }
            which[i] = at;
          }
        }
        // A copy's place for what asks: a point at the centre of its drawing, where the Clone put it.
        let at: ((clone: number) => SubPath[]) | null = null;
        if (positional) {
          const b = bounds({ viewBox: [0, 0, 0, 0], shapes: [{ subpaths: source, style: {} }] }), cx = b.x + b.width / 2, cy = b.y + b.height / 2, m = layout.placed!;
          at = (clone) => {
            const o = clone * 6, x = m[o]! * cx + m[o + 2]! * cy + m[o + 4]!, y = m[o + 1]! * cx + m[o + 3]! * cy + m[o + 5]!;
            return [{ start: [x, y], closed: false, segs: [{ c1: [x, y], c2: [x, y], p: [x, y] }] } as SubPath];
          };
        }
        const stand: Geometry = { viewBox: geo.viewBox, shapes: firsts.map((clone) => ({ subpaths: at ? at(clone) : source, style: { ...own, fill: binding.fills[clone]!, ...(layout.stroke ? { stroke: binding.strokes[clone]! } : {}) }, clone, ...(emission === undefined ? {} : { emission }) }) as Shape) };
        const made = real.apply(stand, p, ctx).shapes;
        const style = made[0]?.style;
        const alphaOf = (value: string | undefined) => parseColor(value)?.[3] ?? 1;
        let ok = made.length === firsts.length && !!style && !style['stroke-dasharray'] && !style['paint-order'];
        // What the copies are painted with after it: the same in all of them.
        const painted = (next: Shape['style']) => !!next.stroke && !unpainted(next.stroke) && Number.parseFloat(next['stroke-width'] ?? '1') > 0;
        const hasFill = !!style && !unpainted(style.fill), hasStroke = !!style && painted(style);
        if (ok) {
          const fillAlpha = alphaOf(style!.fill ?? '#000000'), strokeAlpha = alphaOf(style!.stroke);
          const keys = Object.keys(style!).filter((k) => k !== 'fill' && k !== 'stroke');
          const fills: string[] = new Array(count), strokes: string[] = new Array(count), rgb = new Float32Array(count * 6);
          for (let i = 0; ok && i < count; i++) {
            const shape = made[which[i]!]!, next = shape.style;
            // Only their colours may differ, as opaque in all (the batch has one opacity and one stroke).
            if (!Object.keys(shape).every((k) => STAND_IN.has(k)) || (next !== style && (Object.keys(next).length - (next.fill === undefined ? 0 : 1) - (next.stroke === undefined ? 0 : 1) !== keys.length || keys.some((k) => next[k] !== style![k])))) { ok = false; break; }
            const fill = next.fill ?? '#000000', stroke = next.stroke ?? '';
            const f = hasFill ? parseColor(fill) : null, s = hasStroke ? parseColor(stroke) : null;
            const stroked = painted(next);
            if ((hasFill ? !f || f[3] !== fillAlpha : !unpainted(next.fill)) || (hasStroke ? !stroked || !s || s[3] !== strokeAlpha : stroked)) { ok = false; break; }
            fills[i] = fill; strokes[i] = stroke;
            if (s) { rgb[i * 6] = s[0] / 255; rgb[i * 6 + 1] = s[1] / 255; rgb[i * 6 + 2] = s[2] / 255; }
            if (f) { rgb[i * 6 + 3] = f[0] / 255; rgb[i * 6 + 4] = f[1] / 255; rgb[i * 6 + 5] = f[2] / 255; }
          }
          if (ok && (hasFill || hasStroke)) found = { fills, strokes, rgb, style: style!, fill: hasFill, stroke: hasStroke };
        }
        if (emission === undefined && !positional) {
          if (byKey.size > 16) byKey.clear();
          byKey.set(key, found);
        }
      }
      if (!found) return whole();
      if (found.fill !== layout.fill || found.stroke !== layout.stroke) {
        // (An Each's copies were checked for what they had: `bind`.)
        if (!from.plain) return whole();
        // A fill or a stroke added or taken away: the batch drawn with what there is now, if it can be (a fill
        // that can be drawn for many copies at once, a stroke on copies that keep their shape; and not woven
        // with other batches, whose steps of depth count on what each had).
        if (from.weave || (found.fill && !layout.fill && !fillable(source, found.style['fill-rule']))) return whole();
        if (found.stroke && !layout.stroke && layout.placed) {
          const m = layout.placed;
          for (let i = 0; i < m.length; i += 6) {
            const sx = Math.hypot(m[i]!, m[i + 1]!), sy = Math.hypot(m[i + 2]!, m[i + 3]!);
            if (Math.abs(sx - sy) > 1e-4 * Math.max(sx, sy) || Math.abs(m[i]! * m[i + 2]! + m[i + 1]! * m[i + 3]!) > 1e-4 * sx * sy) return whole();
          }
        }
      }
      const { stride } = program, { rgb } = found;
      let mine = painted.get(source);
      if (!mine) painted.set(source, (mine = new Map()));
      const mineKey = `${ctx.id ?? real.type}|${part}`;
      let data = mine.get(mineKey);
      if (!data || data.length !== binding.data.length) {
        if (mine.size > 8) mine.clear();
        mine.set(mineKey, (data = new Float32Array(binding.data.length)));
      }
      data.set(binding.data);
      for (let i = 0; i < count; i++) {
        const o = i * stride, r = i * 6;
        data[o + COPY.color] = rgb[r]!; data[o + COPY.color + 1] = rgb[r + 1]!; data[o + COPY.color + 2] = rgb[r + 2]!;
        data[o + COPY.fill] = rgb[r + 3]!; data[o + COPY.fill + 1] = rgb[r + 4]!; data[o + COPY.fill + 2] = rgb[r + 5]!;
      }
      const drawing = { ...layout.drawing, style: found.style };
      const batch: EachBatch = { ...from, binding: { ...binding, layout: { ...layout, drawing, fill: found.fill, stroke: found.stroke }, data, fills: found.fills, strokes: found.strokes }, expand: whole };
      shapes.push({ ...standing, style: found.style, batch });
      }
      return { viewBox: geo.viewBox, shapes };
    },
  };
}

const realOf = (type: string) => builtins.find((d) => d.type === type)!;
/** The style effects that keep a Clone's batch, by type. */
export const deferredStyles: Record<string, ModifierDef<any>> = Object.fromEntries(['color', 'opacity', 'tint', 'paint'].map((type) => [type, deferredStyle(realOf(type))]));

/**
 * A Tint left to the shader: the colour it pushes towards as OKLCH (lightness, chroma, hue in radians) and how
 * much (batch.ts `tinted`).
 */
export interface Tint { target: 'fill' | 'stroke' | 'both'; values: [number, number, number, number] }

const FILTERS = new Set(builtins.filter((d) => d.kind === 'filter').map((d) => d.type));
const cpuTint = deferredStyles.tint!;
/**
 * Tint: in the shader when nothing after it reads the colours it gives (only more Tints, Opacity, deformers and
 * filters follow), so an animated Tint over thousands of colours costs the CPU nothing. Otherwise as the other
 * styles: each colour asked of the engine's Tint.
 */
deferredStyles.tint = {
  ...cpuTint,
  apply(geo, p, ctx) {
    const batches = geo.shapes.map((shape) => eachBatchOf(shape));
    const first = batches[0];
    const later = ctx.following ?? [];
    if (!first || batches.some((batch) => !batch) || later.some((type) => type !== 'tint' && type !== 'opacity' && !FILTERS.has(type) && !(type in deferredWarps))) return cpuTint.apply(geo, p, ctx);
    const to = parseColor(p.color);
    if (!to || !(p.amount > 0)) return geo;
    const [L, A, B] = rgbToOklab(to);
    const tint: Tint = { target: p.target, values: [L, Math.hypot(A, B), Math.atan2(B, A), Math.min(1, p.amount)] };
    let whole: Geometry | undefined;
    const expand = () => (whole ??= realOf('tint').apply(first.expand(), p, ctx));
    return { viewBox: geo.viewBox, shapes: geo.shapes.map((shape, i) => ({ ...shape, batch: { ...batches[i]!, tints: [...(batches[i]!.tints ?? []), tint], expand } })) };
  },
};

// ── Deformers after a batch ──────────────────────────────────────────────────────────────────────────────────────

/**
 * A deformer of the engine that follows an Each or a Clone left to the GPU, left to it too: it moves every point
 * of the drawing by where it is, so the shader does it after placing each copy (batch.ts `warped`). `values`:
 * its numbers there (eight at most), in the drawing's own units.
 */
export interface Warp {
  /**
   * `keep` and `keepend` bracket the warps of a Keep Bounds: `keep` holds its box (x, y, width, height) and softness,
   * and at `keepend` each point goes only that part of the way the warps between took it (batch.ts `keptBy`).
   */
  type: 'spherize' | 'twist' | 'tunnel' | 'cylinder' | 'wave' | 'bend' | 'ripple' | 'noise' | 'taper' | 'shear' | 'compress' | 'perspective' | 'keep' | 'keepend' | 'fold' | 'foldwave' | 'foldlight' | 'lift' | 'liftview' | 'weigh' | 'weighmore' | 'attract' | 'liftmap' | 'liftlight' | 'attractfield' | 'whole' | 'wholeend';
  values: number[]; /** Across what it bends (how short the outline's pieces must be). */ size: number;
  /** `liftmap`: the height map (Geometry.heights' key) the painter gives it. */ map?: string;
  /** `attractfield`: the distance grid the painter gives it as a texture. */ grid?: DistanceGrid }

/** Keep Bounds' weight of a point in its box (`keep`'s values): 0 on the outline, 1 from `softness` in (keepbounds.ts). */
export function keptBy(u: readonly number[], x: number, y: number): number {
  const soft = Math.max(0.01, u[4] ?? 1), step = (v: number) => { const t = Math.max(0, Math.min(1, v / soft)); return t * t * (3 - 2 * t); };
  return step(1 - Math.abs((2 * (x - u[0]!)) / (u[2] || 1) - 1)) * step(1 - Math.abs((2 * (y - u[1]!)) / (u[3] || 1) - 1));
}

/**
 * A Field › Points' weight of a point (`weigh`'s values: shape 0 circle, 1 linear, 2 box, centre, its direction, half
 * width and height, fade distance; `weighmore`'s: inner edge, invert, amount, 1 for a linear curve): field.ts.
 */
export function fieldBy(u: readonly number[], m: readonly number[], x: number, y: number): number {
  const dx = x - u[1]!, dy = y - u[2]!, along = dx * u[3]! + dy * u[4]!, across = -dx * u[4]! + dy * u[3]!;
  const lx = along / u[5]!, ly = across / u[6]!;
  const d = u[0] === 1 ? Math.max(0, along) / u[7]! : u[0] === 2 ? Math.max(Math.abs(lx), Math.abs(ly)) : Math.hypot(lx, ly);
  const t = Math.max(0, Math.min(1, (1 - d) / Math.max(1e-6, 1 - m[0]!)));
  const w = m[3] === 1 ? t : t * t * (3 - 2 * t);
  return Math.max(0, Math.min(1, (m[1] ? 1 - w : w) * m[2]!));
}

/** The brackets of a Field › Points for the shader; undefined when its field is one the shader can't weigh. */
function fieldBracket(p: Record<string, any>, b: Bounds, scene: unknown): Warp[] | undefined {
  const code = ({ circle: 0, linear: 1, box: 2 } as Record<string, number>)[p.shape];
  if (code === undefined || scene || (p.curve !== 'smooth' && p.curve !== 'linear') || !(b.width > 0) || !(b.height > 0)) return undefined;
  const size = Math.max(b.width, b.height), c = fromFraction(b, p.center), a = (Number(p.angle) * Math.PI) / 180;
  return [
    { type: 'weigh', values: [code, c[0], c[1], Math.cos(a), Math.sin(a), Math.max(1e-6, (p.width * size) / 2), Math.max(1e-6, (p.height * size) / 2), Math.max(1e-6, p.distance * size)], size: Infinity },
    { type: 'weighmore', values: [1 - Math.max(0, Math.min(1, p.softness)), p.invert ? 1 : 0, p.amount, p.curve === 'linear' ? 1 : 0], size: Infinity },
  ];
}

/**
 * Field › Points on the GPU: its deformers, when the shader can do them all, between brackets that weigh each point
 * by the field (Warp `weigh`); another field, or a deformer it can't do: the engine's.
 */
export function fieldPoints(real: ModifierDef<any>, geo: Geometry, p: Record<string, any>, ctx: ModifierContext): Geometry {
  const children = ctx.children.filter((c) => c.enabled && c.def.kind === 'deformer');
  if (!children.length) return geo;
  const b = ctx.bounds, open = fieldBracket(p, b, ctx.scene), inner = open && nestedWarps(children, b, ctx);
  if (inner && !inner.length) return geo;
  const found = open && inner ? [...open, ...inner, { type: 'keepend' as const, values: [], size: Infinity }] : undefined;
  return withWarps(geo, found, false, real.type, ctx, (g) => real.apply(unchained(g), p, ctx));
}

/** A Lift's warp on the CPU (batch.ts `lifted`): its two warps' values back as the engine's view. */
const liftNoise = new Map<number, (x: number, y: number) => number>();
function liftedPoint(u: readonly number[], w: readonly number[], x: number, y: number): [number, number] {
  const seed = u[5] ?? 1;
  let n = liftNoise.get(seed);
  if (!n) { if (liftNoise.size > 16) liftNoise.clear(); liftNoise.set(seed, (n = noise2D(seed))); }
  return liftPoint({ height: u[0]!, frequency: u[1]!, evolution: u[2]!, x0: u[3]!, y0: u[4]!, octaves: u[6]!, rough: u[7] ?? 1, cx: w[0]!, cy: w[1]!, tilt: w[2]!, turn: w[3]!, perspective: w[4]!, size: w[5]! }, n, x, y);
}

/** Where a list of warps takes a point, one after another (Keep Bounds' brackets too): batch.ts's on the CPU. */
export function warpAll(warps: readonly Warp[], x: number, y: number, pivot?: readonly [number, number]): [number, number] {
  let p: [number, number] = [x, y];
  const held: { at: [number, number]; values: number[]; more?: number[] }[] = [];
  for (let i = 0; i < warps.length; i++) {
    const warp = warps[i]!;
    if (warp.type === 'whole') {
      // What it holds moves the copy whole: by where the copy's centre (moved by what came before) goes.
      const end = wholeEnd(warps, i);
      const at = pivot ? warpAll(warps.slice(0, i), pivot[0], pivot[1]) : p;
      const to = warpAll(warps.slice(i + 1, end), at[0], at[1]);
      p = [p[0] + to[0] - at[0], p[1] + to[1] - at[1]];
      i = end;
      continue;
    }
    if (warp.type === 'wholeend') continue;
    if (warp.type === 'foldlight' || warp.type === 'foldwave' || warp.type === 'liftview' || warp.type === 'liftmap' || warp.type === 'liftlight' || warp.type === 'weighmore') continue;
    if (warp.type === 'lift') { const view = warps[i + 1]; if (view) p = liftedPoint(warp.values, view.values, p[0], p[1]); continue; }
    if (warp.type === 'keep') held.push({ at: p, values: warp.values });
    else if (warp.type === 'weigh') held.push({ at: p, values: warp.values, more: warps[i + 1]?.values });
    else if (warp.type === 'keepend') {
      const from = held.pop();
      if (!from) continue;
      const w = from.more ? fieldBy(from.values, from.more, from.at[0], from.at[1]) : keptBy(from.values, from.at[0], from.at[1]);
      p = [from.at[0] + (p[0] - from.at[0]) * w, from.at[1] + (p[1] - from.at[1]) * w];
    } else p = warpPoint(warp, p[0], p[1]);
  }
  return p;
}

/** Where a `whole` bracket that opens at `i` closes. */
export function wholeEnd(warps: readonly { type: string }[], i: number): number {
  let depth = 0;
  for (let j = i; j < warps.length; j++) {
    if (warps[j]!.type === 'whole') depth++;
    else if (warps[j]!.type === 'wholeend' && --depth === 0) return j;
  }
  return warps.length;
}

/**
 * Where warps take a point of a copy moved whole (Rigid Pieces): `pivot`, the copy's centre, goes where they take it
 * and the copy turns as they turn what is `step` to its right (batch.ts, and the engine's mapDeformer).
 */
export function warpRigid(warps: readonly Warp[], pivot: [number, number], step: number, x: number, y: number): [number, number] {
  const at = warpAll(warps, pivot[0], pivot[1]), along = warpAll(warps, pivot[0] + step, pivot[1]);
  const turn = Math.atan2(along[1] - at[1], along[0] - at[0]), c = Math.cos(turn), s = Math.sin(turn);
  const ox = x - pivot[0], oy = y - pivot[1];
  return [at[0] + ox * c - oy * s, at[1] + ox * s + oy * c];
}

/** Where a warp takes a point: batch.ts `warped` on the CPU, case by case (change them together). */
/** A Fold's sheet back from its warp's values (its wave's terms follow them: see the Fold's warp maker). */
const foldOf = (u: readonly number[]): FoldSheet => ({ ox: u[0]!, oy: u[1]!, angle: u[2]!, k: u[3]!, phase: u[4]!, sharp: u[5]! > 0.5, turn: u[8] ?? 0, seen: u[7]!, terms: [u[9] ?? 0, u[10] ?? 0, u[11] ?? 0], near: u[12] ?? 0 });

export function warpPoint({ type, values: u, grid }: Warp, x: number, y: number): [number, number] {
  const n = (i: number) => u[i] ?? 0;
  if (type === 'fold') return foldPoint(foldOf(u), x, y);
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  if (type === 'spherize') {
    const dx = x - n(0), dy = y - n(1), r = Math.hypot(dx, dy);
    if (!(r > 0) || r >= n(2)) return [x, y];
    const f = (spherized(r / n(2), n(3)) * n(2)) / r;
    return [n(0) + dx * f, n(1) + dy * f];
  }
  if (type === 'twist') {
    const dx = x - n(0), dy = y - n(1), t = Math.max(0, 1 - Math.hypot(dx, dy) / n(2));
    const th = n(3) * t * t * (3 - 2 * t), c = Math.cos(th), s = Math.sin(th);
    return [n(0) + dx * c - dy * s, n(1) + dx * s + dy * c];
  }
  if (type === 'tunnel') return tunnelPoint(u, x, y);
  if (type === 'cylinder') {
    const theta = (x - n(0)) / n(2) + n(3), k = 1 + n(4) * (Math.cos(theta) - 1) * 0.5;
    return [n(0) + n(2) * Math.sin(theta) * k, n(1) + (y - n(1)) * k];
  }
  if (type === 'wave') {
    const ux = Math.cos(n(2)), uy = Math.sin(n(2)), off = n(0) * Math.sin((x * ux + y * uy) * n(1) + n(3));
    return [x - uy * off, y + ux * off];
  }
  if (type === 'bend') {
    const along = n(3) > 0.5;
    const a = along ? x - n(0) : y - n(1), v = along ? y - n(1) : n(0) - x;
    const phi = a / n(2), r = n(2) - v, na = r * Math.sin(phi), nv = n(2) - r * Math.cos(phi);
    return along ? [n(0) + na, n(1) + nv] : [n(0) - nv, n(1) + na];
  }
  if (type === 'attractfield' && grid) { const [ax, ay] = attractPoint({ x: 0, y: 0, reach: n(5), strength: n(6), grid }, x, y); return [ax, ay]; }
  if (type === 'attract') { const [ax, ay] = attractPoint({ x: n(0), y: n(1), reach: n(2), strength: n(3) }, x, y); return [ax, ay]; }
  if (type === 'ripple') {
    const dx = x - n(4), dy = y - n(5), r = Math.hypot(dx, dy);
    const off = (n(0) * Math.sin(r * n(1) - n(2)) * Math.exp(-r * n(3))) / Math.max(r, 1e-9);
    return [x + dx * off, y + dy * off];
  }
  if (type === 'taper') {
    const upright = n(5) > 0.5, t = ((upright ? y : x) - n(0)) * n(1);
    const f = Math.max(0, 1 - n(2) * (Math.abs(n(3) - 1) < 1e-6 ? t : Math.max(0, t) ** n(3)));
    return upright ? [n(4) + (x - n(4)) * f, y] : [x, n(4) + (y - n(4)) * f];
  }
  if (type === 'noise') {
    const a = (x - n(3)) * n(1) + n(2), b = (y - n(4)) * n(1);
    // (The seed's second row takes the place of values[6] in the shader; the layers follow it.)
    const layers = noiseLayers(u[7]);
    return [x + layeredNoise2D(n(5), layers)(a, b) * n(0), y + layeredNoise2D(n(5) + 7919, layers)(a, b + n(2)) * n(0)];
  }
  if (type === 'shear') return [x + n(0) * (y - n(3)), y + n(1) * (x - n(2))];
  if (type === 'compress') {
    const along = n(7) > 0.5, t = ((along ? x : y) - n(0)) / n(1);
    if (t <= 0 || t >= 1) return [x, y];
    const c = clamp01(n(4) + (n(5) - n(4)) * clamp01(((along ? y : x) - n(2)) * n(3)));
    const k = Math.abs(n(6)), profile = (v: number) => (n(6) > 0 ? clamp01(v) ** k : 1 - (1 - clamp01(v)) ** k);
    const t2 = t >= c ? (1 - c > 0 ? c + profile((t - c) / (1 - c)) * (1 - c) : t) : c > 0 ? c - profile((c - t) / c) * c : t;
    return along ? [n(0) + t2 * n(1), y] : [x, n(0) + t2 * n(1)];
  }
  if (type === 'perspective') {
    const den = n(6) * x + n(7) * y + 1;
    return [(n(0) * x + n(1) * y + n(2)) / den, (n(3) * x + n(4) * y + n(5)) / den];
  }
  return [x, y];
}

/**
 * A deformer for batches: `warp` gives its numbers from its values and the bounds it works on; null when it does
 * nothing, undefined when the shader can't do it. Shapes that are not batches become batches of one copy when
 * nothing else reads them (`ctx.final`).
 */
const warpMakers = new Map<string, (p: any, bounds: Bounds, ctx?: ModifierContext) => Warp | Warp[] | null | undefined>();
/**
 * The warp of a deformer with these values on this box, for what warps something else than shapes (a picture:
 * the deformers nested in a Halo). Null: it does nothing; undefined: not one the GPU does.
 */
export const warpFor = (type: string, params: Record<string, unknown>, bounds: Bounds, ctx?: ModifierContext): Warp | Warp[] | null | undefined => warpMakers.get(type)?.(params, bounds, ctx);
function deferredWarp(real: ModifierDef<any>, warp: (p: any, bounds: Bounds, ctx?: ModifierContext) => Warp | Warp[] | null | undefined): ModifierDef<any> {
  warpMakers.set(real.type, warp);
  return {
    ...real,
    batches: true,
    apply(geo, p, ctx) {
      // (A solid bends in space, on the GPU too: bends.ts.)
      if (geo.solid3d?.shapes === geo.shapes && SOLID_BENDERS.has(real.type)) return real.apply(geo, p, ctx);
      const found = warp(p, ctx.bounds, ctx);
      return withWarps(geo, found && (Array.isArray(found) ? found : [found]), found === null, real.type, ctx, (g) => real.apply(g, p, ctx));
    },
  };
}

/**
 * Leaves `found` (warps, in order) to the GPU on the batches of `geo`; `none`: they do nothing; `found` undefined:
 * the shader can't do them, so `run` (the engine's effect) does it on the shapes.
 */
function withWarps(geo: Geometry, found: Warp[] | null | undefined, none: boolean, type: string, ctx: ModifierContext, run: (geo: Geometry) => Geometry): Geometry {
  if (none) return geo;
  const shapes = geo.shapes;
  // A Marble's liquid runs on as it is, and the painted result is what bends (painter.ts drawMarble). (A warp the
  // shader can't do, a Perspective shut flat, leaves it as it was.)
  const marbled = shapes.length === 1 ? shapes[0]!.batch as MarbleBatch | undefined : undefined;
  if (marbled?.kind === 'marble') {
    if (!found) return geo;
    const outline = warpedBox(shapes[0]!.subpaths, found);
    return { ...geo, shapes: [{ ...shapes[0]!, subpaths: outline, batch: { ...marbled, outline, warps: [...(marbled.warps ?? []), ...found] } satisfies MarbleBatch }] };
  }
  let whole: Geometry | undefined;
  if (found && shapes.length && !shapes.some((shape) => eachBatchOf(shape))) {
    // Ordinary shapes: each a batch of one, if nothing else reads them and they can be drawn so.
    const made = ctx.final ? single(geo, ctx.id ?? type, () => (whole ??= run(geo))) : null;
    if (!made) return ctx.final ? run(geo) : remembered(geo, run(geo), found);
    return { viewBox: geo.viewBox, shapes: made.map((shape) => ({ ...shape, subpaths: warpedBox(shape.subpaths, found), batch: { ...eachBatchOf(shape)!, warps: found } })) };
  }
  const batches = shapes.map((shape) => eachBatchOf(shape));
  const first = batches[0];
  if (!first) return run(geo);
  // (Pieces marked rigid are moved whole by the engine's deformers: its own work.)
  if (!found || batches.some((batch) => !batch || batch.binding.layout.drawing.rigidGroup !== undefined)) {
    return batches.every((batch) => batch) ? run(first.expand()) : run(geo);
  }
  const expand = () => (whole ??= run(first.expand()));
  return { viewBox: geo.viewBox, shapes: shapes.map((shape, i) => ({ ...shape, subpaths: warpedBox(shape.subpaths, found), batch: { ...batches[i]!, warps: [...(batches[i]!.warps ?? []), ...found], expand } })) };
}

/**
 * What the GPU's deformers would do to a drawing that a later effect copies or echoes: by the deformed shapes'
 * outlines (the very arrays, so anything that moves or redraws them in between leaves them unknown), the shapes
 * they were made from and the warps. A Clone or an Echo that gets these outlines draws each copy as the drawing
 * warped on the GPU (EachBatch `pre`), where a Fold's light can be painted.
 */
const unwarped = new WeakMap<SubPath[], { from: SubPath[]; warps: Warp[] }>();

/** The engine's deformed `out` for `geo`, its outlines remembered with what they were made from (see `unwarped`). */
function remembered(geo: Geometry, out: Geometry, warps: readonly Warp[]): Geometry {
  // Only the GPU's own kinds of warp that a copy's matrix may follow: a Fold (its light is the reason).
  if (out.shapes.length !== geo.shapes.length || !warps.some((warp) => warp.type === 'foldlight')) return out;
  out.shapes.forEach((shape, i) => {
    const from = geo.shapes[i]!;
    if (shape.subpaths.length && !from.packed && !from.batch && from.rigidGroup === undefined) unwarped.set(shape.subpaths, { from: from.subpaths, warps: [...warps] });
  });
  return out;
}

/** The drawings of packed shapes, put back as they were before a deformer the GPU can do (see `unwarped`), or null. */
function unwarpedPacks(shapes: Shape[]): { shapes: Shape[]; pre: Warp[][] } | null {
  const pre: Warp[][] = [];
  const out: Shape[] = [];
  for (const shape of shapes) {
    const found = shape.packed && unwarped.get(shape.packed.source);
    if (!found) return null;
    pre.push(found.warps);
    out.push({ ...shape, packed: { ...shape.packed!, source: found.from } });
  }
  return { shapes: out, pre };
}

/**
 * The box of a batch's shape (its outline) as the GPU's deformers leave it: what a filter's region, a selection or
 * a group's box measure. A grid over the box, deformed (a Fold's crests, a Spherize's bulge reach
 * past where the drawing was).
 */
function warpedBox(outline: SubPath[], warps: readonly Warp[]): SubPath[] {
  const b = bounds({ viewBox: [0, 0, 0, 0], shapes: [{ subpaths: outline, style: {} }] });
  if (!(b.width > 0 || b.height > 0)) return outline;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const N = 24;
  const corner = (x: number, y: number) => ({ c1: [x, y] as [number, number], c2: [x, y] as [number, number], p: [x, y] as [number, number] });
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
    const [x, y] = warpAll(warps, b.x + (b.width * i) / N, b.y + (b.height * j) / N);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (!(x1 >= x0 && y1 >= y0)) return outline;
  return [{ start: [x0, y0], closed: true, segs: [corner(x1, y0), corner(x1, y1), corner(x0, y1), corner(x0, y0)] } as SubPath];
}

const realRigid = realOf('rigidpieces');
/**
 * Rigid Pieces on a Clone's batch: with nothing nested, whole (Amount 100 %) and about each copy's centre, it only
 * marks the batch, and the deformers after it left to the GPU move each copy whole there. Anything else: the engine's.
 */
export const deferredRigidPieces: ModifierDef<any> = {
  ...realRigid,
  batches: true,
  apply(geo, p, ctx) {
    const batches = geo.shapes.map((shape) => eachBatchOf(shape));
    const first = batches[0];
    const run = (g: Geometry) => realRigid.apply(g, p, ctx);
    if (!first) return run(geo);
    const whole = () => run(first.expand());
    if (ctx.children.some((c) => c.enabled) || p.amount !== 1 || p.pivot !== 'center' || batches.some((b) => !b || b.warps?.length || b.flock || b.ropes || b.settle || b.rigid)) return whole();
    let made: Geometry | undefined;
    const expand = () => (made ??= whole());
    return { viewBox: geo.viewBox, shapes: geo.shapes.map((shape, i) => ({ ...shape, batch: { ...batches[i]!, rigid: true, expand } })) };
  },
};

/** What paints a drawing's fill per pixel (a Texture, an Image Fill), for the shape that stands for its copies. */
function paintsOf(shape: Shape): Partial<Shape> {
  return { ...(shape.texture ? { texture: shape.texture } : {}), ...(shape.imageFill ? { imageFill: shape.imageFill } : {}), ...(shape.relief ? { relief: shape.relief } : {}), ...(shape.gradients ? { gradients: shape.gradients } : {}) };
}

/** The Image Fill of a set of copies' first (they may all have it, if it is the same one). */
const first0Fill = (parts: { shapes: Shape[] }[]): Shape['imageFill'] => parts[0]?.shapes[0]?.imageFill;

/**
 * Image Fill after a Clone or an Each left to the GPU: Local fits the picture to the copies' drawing (each copy
 * shows all of it, as the engine's copies do); World is the document's either way.
 */
export const deferredImageFill: ModifierDef<any> = {
  ...realOf('imagefill'),
  batches: true,
  apply(geo, p, ctx) {
    const out = realOf('imagefill').apply(geo, p, ctx);
    // (A solid is known by its very shapes.)
    if (!out.shapes.some(eachBatchOf)) return out;
    return { ...out, shapes: out.shapes.map((shape) => {
      const batch = eachBatchOf(shape);
      if (!batch || !shape.imageFill || shape.imageFill.mapping === 'world') return shape;
      const box = bounds({ viewBox: geo.viewBox, shapes: [batch.binding.layout.drawing] });
      return { ...shape, imageFill: { ...shape.imageFill, x: box.x, y: box.y, width: box.width, height: box.height } };
    }) };
  },
};

/** Texture after a Clone or an Each left to the GPU: it only names the pattern on the shape that stands for the copies (texture.ts paints it). */
export const deferredTexture: ModifierDef<any> = { ...realOf('texture'), batches: true };
/**
 * Relief over that Texture or Image Fill: it only names its light on the shape too. Over a Marble's liquid as well
 * (asked of the engine as over a picture, whatever the light: the liquid is painted per pixel).
 */
export const deferredRelief: ModifierDef<any> = {
  ...realOf('relief'),
  batches: true,
  apply(geo, p, ctx) {
    const liquid = (shape: Shape) => (shape.batch as MarbleBatch | undefined)?.kind === 'marble';
    if (!geo.shapes.some(liquid)) return realOf('relief').apply(geo, p, ctx);
    const painted = { href: '', x: 0, y: 0, width: 1, height: 1 } as unknown as Shape['imageFill'];
    const out = realOf('relief').apply({ ...geo, shapes: geo.shapes.map((shape) => (liquid(shape) ? { ...shape, imageFill: painted } : shape)) }, p, ctx);
    return { ...out, shapes: out.shapes.map((shape) => { if (!liquid(shape)) return shape; const { imageFill: _painted, ...rest } = shape; return rest; }) };
  },
};

/**
 * The warps of a container's deformers for the shader, a Keep Bounds (Edges) nested in it too (with its brackets); undefined when one of them is something the shader can't do.
 */
function nestedWarps(children: ModifierContext['children'], b: { x: number; y: number; width: number; height: number }, ctx?: ModifierContext): Warp[] | undefined {
  const out: Warp[] = [];
  for (const c of children) {
    if (!c.enabled || c.def.kind !== 'deformer') continue;
    const p = c.params as Record<string, unknown>;
    if (c.def.type === 'keepbounds') {
      if (p.mode !== 'edges' || !(b.width > 0) || !(b.height > 0)) return undefined;
      const inner = nestedWarps(c.children, b, ctx);
      if (!inner) return undefined;
      if (!inner.length) continue;
      out.push(...keepBracket(p, b, inner));
      continue;
    }
    if (c.children.some((n) => n.enabled)) return undefined;
    const w = warpFor(c.def.type, c.params, b, ctx);
    if (w === undefined) return undefined;
    if (w) out.push(...(Array.isArray(w) ? w : [w]));
  }
  return out;
}
const keepBracket = (p: Record<string, unknown>, b: { x: number; y: number; width: number; height: number }, inner: Warp[]): Warp[] =>
  [{ type: 'keep', values: [b.x, b.y, b.width, b.height, Math.max(0.01, Math.min(1, Number(p.softness ?? 1)))], size: Infinity }, ...inner, { type: 'keepend', values: [], size: Infinity }];

const realKeep = realOf('keepbounds');
/**
 * Keep Bounds (Edges) on the GPU: its deformers, when the shader can do them all, between the brackets that fade
 * them out towards the box (Warp `keep`). Box, or a deformer it can't do: the engine's.
 */
export const deferredKeepBounds: ModifierDef<any> = {
  ...realKeep,
  batches: true,
  apply(geo, p, ctx) {
    const run = (g: Geometry) => realKeep.apply(g, p, ctx);
    const b = ctx.bounds;
    const children = ctx.children.filter((c) => c.enabled && c.def.kind === 'deformer');
    if (!children.length) return geo;
    let found: Warp[] | undefined;
    if (p.mode === 'edges' && b.width > 0 && b.height > 0) {
      const inner = nestedWarps(children, b, ctx);
      if (inner && !inner.length) return geo;
      if (inner) found = keepBracket(p, b, inner);
    }
    return withWarps(geo, found, false, realKeep.type, ctx, run);
  },
};

// ── Swarm on a Clone's batch ─────────────────────────────────────────────────────────────────────────────────────

const realSwarm = realOf('swarm');
/**
 * Swarm › Avoid's obstacles: the engine's (those objects' outlines), but a Swarm simulated on the GPU gives
 * the places of its copies as they are now, read back from it (flock.ts `flockPlaces`; where they started until the first
 * read), taken from the simulation's coordinates to these: the batch's box, as it was made and as it is seen now
 * (three corners: the whole affine move).
 */
function obstaclesOf(ids: unknown, target: ModifierContext['target'], depth: number): SwarmObstacles | null {
  return swarmObstacles(ids, target, depth > 0, (other, z, out, drawings) => {
    for (const shape of other.shapes) {
      const batch = eachBatchOf(shape), seen = shape.subpaths[0], own = batch?.flock?.anchors ?? anchorsOf(batch?.binding.layout.outline?.[0]);
      if (!batch || !own || !seen || seen.segs.length < 2) {
        // Shapes as the engine made them.
        drawings.push({ geo: { viewBox: other.viewBox, shapes: [shape] }, z });
        continue;
      }
      // The move taking the batch's box as it was made (a, b, c) to the box seen now (p, q, r): from its own
      // coordinates to these.
      const [ax, ay, bx, by, cx, cy] = own;
      const [px, py] = seen.start, [qx, qy] = seen.segs[0]!.p, [rx, ry] = seen.segs[1]!.p;
      const det = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
      if (Math.abs(det) < 1e-9) continue;
      const m0 = ((qx - px) * (cy - ay) - (rx - px) * (by - ay)) / det, m2 = ((rx - px) * (bx - ax) - (qx - px) * (cx - ax)) / det;
      const m1 = ((qy - py) * (cy - ay) - (ry - py) * (by - ay)) / det, m3 = ((ry - py) * (bx - ax) - (qy - py) * (cx - ax)) / det;
      const m4 = px - m0 * ax - m2 * ay, m5 = py - m1 * ax - m3 * ay, grown = Math.sqrt(Math.abs(m0 * m3 - m1 * m2));
      const put = (x: number, y: number, near: number) => { if (out.length < SWARM_OBSTACLES * 3) out.push(m0 * x + m2 * y + m4, m1 * x + m3 * y + m5, z + near * grown); };
      const flock = batch.flock;
      if (flock) {
        // A Swarm on the GPU: where its copies are now (where they started until the first read).
        const places = flockPlaces(flock.key), depths = (flock.depth ?? 0) > 0 ? flockDepths(flock.key) : null;
        for (let i = 0; i < flock.count; i++) put(places ? places[i * 4]! : flock.home[i * 2]!, places ? places[i * 4 + 1]! : flock.home[i * 2 + 1]!, depths ? depths[i * 4 + 2]! : 0);
      } else {
        // Copies the GPU places (an Each's formulas): where the engine would.
        drawings.push({ geo: mapPoints(batch.expand(), ([x, y]) => [m0 * x + m2 * y + m4, m1 * x + m3 * y + m5]), z });
      }
    }
    return true;
  });
}

/** Another object as it is seen now, its copies left to the GPU as shapes: placed as the box that stands for them is. */
export function asSeen(other: Geometry): Geometry {
  if (!other.shapes.some((shape) => eachBatchOf(shape))) return other;
  const done = new Set<unknown>();
  return { ...other, shapes: other.shapes.flatMap((shape) => {
    const batch = eachBatchOf(shape), own = anchorsOf(batch?.binding.layout.outline?.[0]), seen = anchorsOf(shape.subpaths[0]);
    if (!batch) return [shape];
    // (Several drawings of one Clone: each stands for all of them.)
    if (done.has(batch.expand)) return [];
    done.add(batch.expand);
    if (!own || !seen) return batch.expand().shapes;
    const [ax, ay, bx, by, cx, cy] = own, [px, py, qx, qy, rx, ry] = seen, det = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(det) < 1e-9) return batch.expand().shapes;
    const m0 = ((qx - px) * (cy - ay) - (rx - px) * (by - ay)) / det, m2 = ((rx - px) * (bx - ax) - (qx - px) * (cx - ax)) / det;
    const m1 = ((qy - py) * (cy - ay) - (ry - py) * (by - ay)) / det, m3 = ((ry - py) * (bx - ax) - (qy - py) * (cx - ax)) / det;
    return mapPoints(batch.expand(), ([x, y]) => [m0 * (x - ax) + m2 * (y - ay) + px, m1 * (x - ax) + m3 * (y - ay) + py]).shapes;
  }) };
}

/** Three corners of a batch's box (its outline: top left, top right, bottom right), x and y each. */
function anchorsOf(box: SubPath | undefined): [number, number, number, number, number, number] | undefined {
  if (!box || box.segs.length < 2) return undefined;
  return [box.start[0], box.start[1], box.segs[0]!.p[0], box.segs[0]!.p[1], box.segs[1]!.p[0], box.segs[1]!.p[1]];
}

/** Each Swarm's own copy of the batch's floats and matrices (the Clone's are its own: see `painted`). */
const swarmed = new WeakMap<SubPath[], Map<string, { data: Float32Array; placed: Float64Array }>>();

/**
 * The engine's Swarm for a Clone's batch: the simulation is the engine's (flockAt, on the copies' centres) and each
 * copy's matrix is moved and turned in the batch, the copies never made into shapes. One plain batch only; anything
 * else (several drawings per copy, deformers before it): the engine's shapes.
 */
export const deferredSwarm: ModifierDef<any> = {
  ...realSwarm,
  batches: true,
  apply(geo, p, ctx) {
    const from = geo.shapes.length === 1 ? eachBatchOf(geo.shapes[0]) : null;
    const whole = () => realSwarm.apply(geo.shapes.some((shape) => eachBatchOf(shape)) ? eachBatchOf(geo.shapes.find((shape) => eachBatchOf(shape)))!.expand() : geo, p, ctx);
    const was = from?.binding.layout.placed;
    if (!from || from.weave || from.warps?.length || from.tints?.length || from.flock) return whole();
    // (Its own matrices moved here need a plain Clone's; the GPU's simulation takes an Each's copies too.)
    if (!tuning.compute && (!was || !from.plain)) return whole();
    const { binding } = from, { layout, program } = binding, { count } = layout, source = layout.drawing.subpaths;
    let box = sourceBoxes.get(source);
    if (!box) sourceBoxes.set(source, (box = bounds({ viewBox: [0, 0, 0, 0], shapes: [{ subpaths: source, style: {} }] })));
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    const centres = new Float64Array(count * 2);
    for (let i = 0; i < count; i++) {
      const m = was ? i * 6 : 0, w = was ?? layout.matrices[i]!;
      centres[i * 2] = w[m]! * cx + w[m + 2]! * cy + w[m + 4]!;
      centres[i * 2 + 1] = w[m + 1]! * cx + w[m + 3]! * cy + w[m + 5]!;
    }
    const depth = Math.max(0, p.depth), goals = swarmGoals(p.goals, ctx.target, depth);
    const spots = p.aim === 'outline' ? swarmSpots(p.goals, ctx.target, centres, p.flow * Math.max(0, p.time), depth, { id: ctx.id ?? 'swarm', time: p.time }) : undefined;
    const obstacles = obstaclesOf(p.avoid, ctx.target, depth);
    if (tuning.compute) {
      // On the GPU: the batch as it is, and what the simulation needs (the painter runs it).
      const flowing = geo.shapes[0]!.flow ?? null;
      const flock: FlockSpec = {
        key: ctx.id ?? 'swarm', count, home: Float32Array.from(centres), goals: goals ? goals.flat() : null, spots, time: p.time, seed: p.seed,
        speed: p.speed, turn: p.turn, twitch: (p.twitch * Math.PI) / 180, separation: p.separation, alignment: p.alignment, cohesion: p.cohesion,
        range: p.range, arrive: p.arrive, clumps: p.clumps, orient: !!p.orient, depth, perspective: p.perspective, obstacles, clearance: p.clearance,
        // (The first Wind, as Particles; a Flow takes its place.)
        wind: geo.shapes[0]!.wind?.[0] ?? null, flow: flowing && depth > 0 ? flowing.deep?.(depth) ?? flowing : flowing,
      };
      flock.anchors = anchorsOf(geo.shapes[0]!.subpaths[0]);
      return { viewBox: geo.viewBox, shapes: [{ ...geo.shapes[0]!, batch: { ...from, flock, expand: whole } }] };
    }
    if (!was || p.depth > 0) return whole();
    const { home, at, heading } = flockAt(ctx.id ?? 'swarm', centres, p as SwarmSettings, goals, spots, obstacles, geo.shapes[0]!.wind);
    let mine = swarmed.get(source);
    if (!mine) swarmed.set(source, (mine = new Map()));
    const key = ctx.id ?? 'swarm';
    let held = mine.get(key);
    if (!held || held.data.length !== binding.data.length) {
      if (mine.size > 8) mine.clear();
      mine.set(key, (held = { data: new Float32Array(binding.data.length), placed: new Float64Array(was.length) }));
    }
    const { data, placed } = held, { stride } = program;
    data.set(binding.data);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < count; i++) {
      const m = i * 6, o = i * stride;
      const cos = p.orient ? Math.cos(heading[i]!) : 1, sin = p.orient ? Math.sin(heading[i]!) : 0;
      const a = was[m]!, b = was[m + 1]!, c = was[m + 2]!, d = was[m + 3]!, e = was[m + 4]! - home[i * 2]!, f = was[m + 5]! - home[i * 2 + 1]!;
      const x = at[i * 2]!, y = at[i * 2 + 1]!;
      placed[m] = cos * a - sin * b; placed[m + 1] = sin * a + cos * b;
      placed[m + 2] = cos * c - sin * d; placed[m + 3] = sin * c + cos * d;
      placed[m + 4] = x + cos * e - sin * f; placed[m + 5] = y + sin * e + cos * f;
      for (let k = 0; k < 6; k++) data[o + k] = placed[m + k]!;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    // Where the copies are now, for whoever asks the shape that stands for them (bounds, filters' regions).
    const reach = Math.hypot(box.width, box.height) * Math.max(1, Math.hypot(was[0]!, was[1]!));
    x0 -= reach; y0 -= reach; x1 += reach; y1 += reach;
    const corner = (x: number, y: number) => ({ c1: [x, y] as [number, number], c2: [x, y] as [number, number], p: [x, y] as [number, number] });
    const outline: SubPath[] = [{ start: [x0, y0], closed: true, segs: [corner(x1, y0), corner(x1, y1), corner(x0, y1), corner(x0, y0)] } as SubPath];
    const batch: EachBatch = { ...from, binding: { ...binding, layout: { ...layout, placed, outline }, data }, expand: whole };
    return { viewBox: geo.viewBox, shapes: [{ ...geo.shapes[0]!, subpaths: outline, batch }] };
  },
};

// ── Hop on a Clone's batch ───────────────────────────────────────────────────────────────────────────────────────

const realHop = realOf('hop');
/** Each Hop's own copy of the batch's floats and matrices (the Clone's are its own). */
const hopped = new WeakMap<SubPath[], Map<string, { data: Float32Array; placed: Float64Array }>>();

/**
 * Hop on a plain Clone's batch on a grid: where each copy is now (the engine's walk, hopShifts) moves its matrix in
 * the batch, the copies never made into shapes. Anything else: the engine's shapes.
 */
export const deferredHop: ModifierDef<any> = {
  ...realHop,
  batches: true,
  apply(geo, p, ctx) {
    const from = geo.shapes.length === 1 ? eachBatchOf(geo.shapes[0]) : null;
    const whole = () => realHop.apply(geo.shapes.some((shape) => eachBatchOf(shape)) ? eachBatchOf(geo.shapes.find((shape) => eachBatchOf(shape)))!.expand() : geo, p, ctx);
    const was = from?.binding.layout.placed, cells = from?.binding.layout.cells;
    if (!from || !was || !cells || !from.plain || from.weave || from.warps?.length || from.tints?.length || from.flock || from.ropes || from.rigid) return whole();
    const { binding } = from, { layout, program } = binding, { count } = layout, source = layout.drawing.subpaths;
    let box = sourceBoxes.get(source);
    if (!box) sourceBoxes.set(source, (box = bounds({ viewBox: [0, 0, 0, 0], shapes: [{ subpaths: source, style: {} }] })));
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    const centres = new Float64Array(count * 2);
    for (let i = 0; i < count; i++) {
      const m = i * 6;
      centres[i * 2] = was[m]! * cx + was[m + 2]! * cy + was[m + 4]!;
      centres[i * 2 + 1] = was[m + 1]! * cx + was[m + 3]! * cy + was[m + 5]!;
    }
    const shifts = hopShifts(cells, centres, p as HopSettings, ctx.id ?? 'hop');
    if (!shifts) return geo;
    let mine = hopped.get(source);
    if (!mine) hopped.set(source, (mine = new Map()));
    const key = ctx.id ?? 'hop';
    let held = mine.get(key);
    if (!held || held.data.length !== binding.data.length) {
      if (mine.size > 8) mine.clear();
      mine.set(key, (held = { data: new Float32Array(binding.data.length), placed: new Float64Array(was.length) }));
    }
    const { data, placed } = held, { stride } = program;
    data.set(binding.data);
    placed.set(was);
    let reach = 0;
    for (let i = 0; i < count; i++) {
      const dx = shifts[i * 2]!, dy = shifts[i * 2 + 1]!;
      if (!dx && !dy) continue;
      placed[i * 6 + 4] = was[i * 6 + 4]! + dx; placed[i * 6 + 5] = was[i * 6 + 5]! + dy;
      data[i * stride + 4] = placed[i * 6 + 4]!; data[i * stride + 5] = placed[i * 6 + 5]!;
      reach = Math.max(reach, Math.abs(dx), Math.abs(dy));
    }
    // The box around them all, grown by the furthest any has gone (they never leave the grid, so a little).
    const o = layout.outline[0]!, xs = [o.start[0], ...o.segs.map((g) => g.p[0])], ys = [o.start[1], ...o.segs.map((g) => g.p[1])];
    const x0 = Math.min(...xs) - reach, x1 = Math.max(...xs) + reach, y0 = Math.min(...ys) - reach, y1 = Math.max(...ys) + reach;
    const corner = (x: number, y: number) => ({ c1: [x, y] as [number, number], c2: [x, y] as [number, number], p: [x, y] as [number, number] });
    const outline: SubPath[] = [{ start: [x0, y0], closed: true, segs: [corner(x1, y0), corner(x1, y1), corner(x0, y1), corner(x0, y0)] } as SubPath];
    const batch: EachBatch = { ...from, binding: { ...binding, layout: { ...layout, placed, outline }, data, version: binding.version + 1 }, expand: whole };
    return { viewBox: geo.viewBox, shapes: [{ ...geo.shapes[0]!, subpaths: outline, batch }] };
  },
};

// ── Rope on a Clone's batch ──────────────────────────────────────────────────────────────────────────────────────

const realRope = realOf('rope');
const ropeHomes = new WeakMap<SubPath[], Map<string, { placed: Float64Array; home: Float32Array; colors: Float32Array; version: number }>>();
let ropeVersions = 0;

/** What a Particles or a Swarm left to the GPU runs with, in the shape that stands for it. */
type Carried = { kind?: string; spec?: { wind?: unknown; flow?: unknown }; flock?: { wind?: unknown; flow?: unknown } };
/** Why a Flow carries nothing (shown on its row). */
export const FLOW_ALONE = 'Flow carries a Particles or a Swarm of the same object: add one to its effects.';
export const FLOW_CPU = 'Flow can’t carry these particles: it needs a single shape in a plain colour, without Keep source or Impulse, and no effects after Particles but filters.';

/**
 * Wind and Flow mark the shapes for the next simulation: the one that stands for a batch too (and its copies, if asked
 * for). After a Particles or a Swarm the GPU runs, they carry it just as before it (`by`: what it calls them), unless it
 * has one already; a Wind with a Cloth after it is the Cloth's.
 */
const marking = (real: ModifierDef<any>, by: 'wind' | 'flow'): ModifierDef<any> => ({
  ...real,
  batches: true,
  apply(geo, p, ctx) {
    const made = real.apply(geo, p, ctx);
    if (made === geo) return made;
    const later = ctx.following ?? [], cloth = by === 'wind' && later.includes('cloth');
    let simulated = false;
    const shapes = made.shapes.map((shape): Shape => {
      const batch = shape.batch as Carried | undefined, sim = batch?.kind === 'particles' ? batch.spec : batch?.flock;
      if (!sim) return shape;
      simulated = true;
      const air = by === 'wind' ? shape.wind?.[0] : shape.flow;
      if (cloth || sim[by] || !air) return shape;
      const carried = { ...sim, [by]: air };
      return { ...shape, batch: { ...batch, ...(batch!.kind === 'particles' ? { spec: carried } : { flock: carried }) } };
    });
    if (by === 'flow' && !simulated && !later.some((type) => type === 'particles' || type === 'swarm')) {
      // (After a Particles the engine runs, that one has already said why.)
      if (geo.diagnostics?.some((d) => d.code === 'flow')) return made;
      return { ...made, diagnostics: [...(made.diagnostics ?? []), { code: 'flow', effectId: ctx.id, message: FLOW_ALONE }] };
    }
    return { ...made, shapes: shapes.map((shape) => {
      const batch = eachBatchOf(shape);
      return batch ? { ...shape, batch: { ...batch, expand: () => real.apply(batch.expand(), p, ctx) } } : shape;
    }) };
  },
});
export const deferredWind = marking(realOf('wind'), 'wind'), deferredFlow = marking(realOf('flow'), 'flow');

/** What a Rope runs with on the GPU besides its chains. */
const ropeForces = (p: any, ctx: ModifierContext, wind: RopeSpec['wind']) => {
  const size = Math.max(ctx.bounds.width, ctx.bounds.height) || 1, keep = Math.max(0, Math.min(1, p.keep ?? 0));
  const [px, py] = p.space === 'scene' ? p.pointer : fromFraction(ctx.bounds, p.pointer);
  return {
    time: p.time, gravity: Math.max(0, p.gravity) * size, damping: Math.max(0, p.damping), iterations: Math.max(1, Math.round(p.stiffness)),
    free: p.pin === 'start', keep: keep * keep * ROPE_KEEP, slack: Math.max(0, p.slack ?? 0), grip: ropeGrip(p.elastic ?? 0, Math.max(1, Math.round(p.stiffness))), pointer: [px, py, Math.max(0, p.radius) * size] as [number, number, number], settle: Math.max(0, p.settle), wind,
  };
};

/** A line of length 1: what each loose line is a copy of, for what only needs to know where it is. */
const UNIT_LINE: SubPath[] = [{ start: [0, 0], closed: false, segs: [{ c1: [1 / 3, 0], c2: [2 / 3, 0], p: [1, 0] }] }];
/** Each line's nodes as drawn, by how many. */
const lineNodes = new WeakMap<SubPath, { nodes: number; at: Float32Array }>();
/** Each Rope's loose lines at the last frame: whether they stand still. */
const looseLines = new Map<string, { home: Float32Array; ties: Float32Array | null; colors: Float32Array; version: number; time: number; moving: boolean; /** When they last moved, and last changed at all. */ moved: number; changed: number }>();
/** Lines that moved are the engine's until they have stood still this long (seconds): some move a step every few frames. */
const STILL = 1;
const alike = (a: Float32Array, b: Float32Array) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
/** After a Rope on loose lines, only what works on the whole drawing (filters) and Ends. */
const afterLines = new Set(['ends', 'wind', ...builtins.filter((d) => d.kind === 'filter').map((d) => d.type)]);

/**
 * Many loose lines of one look (String Art's, a Path of many open contours) as chains for the GPU, as a Clone's copies.
 * Lines that move from frame to frame are run by the engine, where each chain goes on as its line changes, and only
 * drawn there (so they look the same). Null: not such lines.
 */
function looseRopes(geo: Geometry, p: any, ctx: ModifierContext, expand: () => Geometry): Geometry | null {
  const first = geo.shapes[0];
  if (!tuning.compute || !ctx.final || !first || ctx.following?.some((type) => !afterLines.has(type))) return null;
  // (Their widths may differ a little, as copies seen in perspective: drawn at the mean one.)
  const { stroke: _stroke, 'stroke-width': _width, ...look } = first.style, lookKey = JSON.stringify(look), windKey = JSON.stringify(first.wind ?? []);
  let widths = 0;
  if (!unpainted(first.style.fill) || (first.wind?.length ?? 0) > 1) return null;
  const lines: SubPath[] = [], inks: RGB[] = [];
  let alpha = -1;
  for (const shape of geo.shapes) {
    if (shape.batch || shape.packed || shape.wrap || shape.gradients?.length || shape.image || shape.deform?.length || shape.softBody || shape.flow || shape.pins?.length) return null;
    const { stroke, 'stroke-width': width, ...rest } = shape.style, ink = unpainted(stroke) ? null : parseColor(stroke);
    widths += Number(width ?? 1) || 0;
    if (!ink || (alpha >= 0 && ink[3] !== alpha)) return null;
    if (shape !== first && (JSON.stringify(rest) !== lookKey || JSON.stringify(shape.wind ?? []) !== windKey)) return null;
    alpha = ink[3];
    for (const sp of shape.subpaths) {
      if (sp.closed || !sp.segs.length) return null;
      lines.push(sp); inks.push([ink[0] / 255, ink[1] / 255, ink[2] / 255]);
    }
  }
  const count = lines.length;
  if (count < MIN_COPIES) return null;
  const segments = Math.max(4, Math.min(120, Math.round(p.segments))), nodes = segments + 1, key = ctx.id ?? 'rope';
  const home = new Float32Array(count * nodes * 2), colors = new Float32Array(count * 4), matrices = new Float64Array(count * 6);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  lines.forEach((sp, i) => {
    let own = lineNodes.get(sp);
    if (own?.nodes !== nodes) lineNodes.set(sp, (own = { nodes, at: Float32Array.from(ropePoints(sp, segments).flat()) }));
    home.set(own!.at, i * nodes * 2);
    colors.set(inks[i]!, i * 4);
    const end = sp.segs[sp.segs.length - 1]!.p, dx = end[0] - sp.start[0], dy = end[1] - sp.start[1];
    matrices.set([dx, dy, -dy, dx, sp.start[0], sp.start[1]], i * 6);
  });
  for (let i = 0; i < home.length; i += 2) {
    const x = home[i]!, y = home[i + 1]!;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  let held = looseLines.get(key);
  if (held && alike(held.home, home) && alike(held.colors, colors)) {
    if (held.moving && (p.time < held.time || p.time - held.moved > STILL)) {
      held.moving = false;
      held.version = ++ropeVersions;
      if (first.web && p.pin !== 'start') held.ties = tiesOf(home, nodes);
    }
    held.time = p.time;
  } else {
    if (!held && looseLines.size > 32) looseLines.clear();
    const changed = !!held && held.time !== p.time && !alike(held.home, home);
    // (A web drawn again once, a value let go, is new lines for the GPU; one that keeps changing moves.)
    const moving = changed && (!first.web || p.time - held!.changed < STILL);
    looseLines.set(key, (held = { home, ties: !moving && first.web && p.pin !== 'start' ? tiesOf(home, nodes) : null, colors, version: ++ropeVersions, time: p.time, moving, moved: moving ? p.time : -Infinity, changed: changed ? p.time : held?.changed ?? -Infinity }));
  }
  const style = { ...first.style, 'stroke-width': String(widths / geo.shapes.length) };
  const made = plainBatch({ ...first, style, subpaths: [], packed: { source: UNIT_LINE, matrices, box: [x0, y0, x1, y1] } }, key, expand);
  if (!made) return null;
  const { data, program } = made.batch.binding;
  inks.forEach((ink, i) => data.set(ink, i * program.stride + COPY.color));
  // Lines that move (a Clone 3D turning, a Phase animated): their new places are the chains' homes, and the GPU
  // goes on simulating them from where they are (pinned where the lines now start, pulled by Keep shape towards
  // them), with no start again.
  const ropes: RopeSpec = { key, count, nodes, home: held.home, ties: held.moving ? null : held.ties, colors: held.colors, version: held.version, ...ropeForces(p, ctx, first.wind?.[0] ?? null) };
  return { ...geo, shapes: [{ ...paintsOf(first), subpaths: made.outline, style, batch: { ...made.batch, ropes } }] };
}

/**
 * The engine's Rope for a Clone's batch of open, stroked paths (or many loose lines, see `looseRopes`): with compute shaders each copy is a chain simulated
 * and drawn on the GPU (ropes.ts), and here only where each one's nodes are drawn and the frame's values are
 * worked out. Anything else (a fill, closed paths, an Each's copies, several Winds): the engine's shapes.
 */
export const deferredRope: ModifierDef<any> = {
  ...realRope,
  batches: true,
  apply(geo, p, ctx) {
    const first = geo.shapes.map((shape) => eachBatchOf(shape)).find((batch) => batch);
    let made: Geometry | undefined;
    const whole = () => (made ??= realRope.apply(first ? first.expand() : geo, p, ctx));
    if (!first) return looseRopes(geo, p, ctx, whole) ?? whole();
    const from = geo.shapes.length === 1 ? first : null, standing = geo.shapes[0]!;
    if (!from || !tuning.compute || !from.plain || from.flock || from.ropes || from.warps?.length || from.tints?.length || from.weave) return whole();
    const { binding } = from, { layout, program } = binding, placed = layout.placed, source = layout.drawing.subpaths;
    const winds = standing.wind ?? [];
    if (!placed || layout.fill || !layout.stroke || layout.drawing.wind?.length || winds.length > 1 || !source.length || source.some((sp) => sp.closed || !sp.segs.length)) return whole();
    const segments = Math.max(4, Math.min(120, Math.round(p.segments))), nodes = segments + 1, per = source.length, count = layout.count * per;
    const key = ctx.id ?? 'rope';
    let mine = ropeHomes.get(source);
    if (!mine) ropeHomes.set(source, (mine = new Map()));
    const homeKey = `${key}|${nodes}|${count}`;
    let held = mine.get(homeKey);
    let same = !!held && held.placed.length === placed.length;
    if (same) for (let i = 0; i < placed.length; i++) if (held!.placed[i] !== placed[i]) { same = false; break; }
    if (!same) {
      // Each copy's nodes as drawn: the path's, where the Clone puts that copy.
      const points = source.map((sp) => ropePoints(sp, segments));
      const home = held && held.home.length === count * nodes * 2 ? held.home : new Float32Array(count * nodes * 2);
      for (let c = 0, o = 0; c < layout.count; c++) {
        const m = c * 6, a = placed[m]!, b = placed[m + 1]!, cc = placed[m + 2]!, d = placed[m + 3]!, e = placed[m + 4]!, f = placed[m + 5]!;
        for (const path of points) for (const [x, y] of path) { home[o++] = a * x + cc * y + e; home[o++] = b * x + d * y + f; }
      }
      if (mine.size > 8) mine.clear();
      mine.set(homeKey, (held = { placed: Float64Array.from(placed), home, colors: new Float32Array(count * 4), version: ++ropeVersions }));
    }
    // Each rope's colour: its copy's stroke.
    const { colors } = held!, { data } = binding, { stride } = program;
    let recoloured = false;
    for (let c = 0; c < layout.count; c++) for (let j = 0; j < per; j++) for (let k = 0; k < 3; k++) {
      const v = data[c * stride + COPY.color + k]!, o = (c * per + j) * 4 + k;
      if (colors[o] !== v) { colors[o] = v; recoloured = true; }
    }
    if (recoloured) held!.version = ++ropeVersions;
    const ropes: RopeSpec = { key, count, nodes, home: held!.home, colors, version: held!.version, ...ropeForces(p, ctx, winds[0] ?? null) };
    return { viewBox: geo.viewBox, shapes: [{ ...standing, batch: { ...from, ropes, expand: whole } }] };
  },
};

const realEnds = realOf('ends');
/**
 * The engine's Ends after a Rope left to the GPU: the dots are drawn there too, where each rope's ends are now
 * (ropes.ts). Anything else: the engine's dots on the shapes themselves.
 */
export const deferredEnds: ModifierDef<any> = {
  ...realEnds,
  batches: true,
  apply(geo, p, ctx) {
    const first = geo.shapes.map((shape) => eachBatchOf(shape)).find((batch) => batch);
    if (!first) return realEnds.apply(geo, p, ctx);
    let made: Geometry | undefined;
    const whole = () => (made ??= realEnds.apply(first.expand(), p, ctx));
    const own = p.paint === 'color' ? parseColor(p.color) : null;
    // (Another object at the ends: the engine's copies of it.)
    if (p.shape === 'object') return p.target && p.size > 0 ? whole() : geo;
    if (geo.shapes.length !== 1 || !first.ropes || first.ropes.tips || (p.paint === 'color' && !own)) return whole();
    if (!(p.size > 0)) return geo;
    const tips = { size: p.size, start: p.at !== 'end', end: p.at !== 'start', color: own ? [own[0] / 255, own[1] / 255, own[2] / 255] as [number, number, number] : null, opacity: own ? own[3] : -1 };
    return { viewBox: geo.viewBox, shapes: [{ ...geo.shapes[0]!, batch: { ...first, ropes: { ...first.ropes, tips }, expand: whole } }] };
  },
};

/**
 * Noise on a Clone's batch (or an Each's, a Swarm's): one field over the whole drawing that moves its copies, left to
 * the GPU as the other deformers. On anything else, `other` (deform.ts).
 */
/** A Noise's warp (one field over the drawing, batch.ts `noise`): also what a Field › Points or a Keep Bounds holding one hands the shader. */
const noiseWarp = (p: any, b: Bounds): Warp | null => {
  const size = Math.max(b.width, b.height), amount = p.amount * size;
  if (!amount || !(size > 0)) return null;
  // (Pieces as short as the finest layer needs, but never under a thousandth of the drawing.)
  const layers = noiseLayers(p.layers), wave = size / Math.max(0.1, p.scale);
  return { type: 'noise', values: [amount, p.scale / size, p.evolution, b.x, b.y, p.seed, 0, layers], size: Math.min(wave, Math.max(wave / 2 ** (layers - 1), size / 40)) };
};
warpMakers.set('noise', noiseWarp);

export const copiesNoise = (other: ModifierDef<any>): ModifierDef<any> => ({
  ...other,
  batches: true,
  apply(geo, p, ctx) {
    const marbled = (geo.shapes[0]?.batch as MarbleBatch | undefined)?.kind === 'marble';
    if (!geo.shapes.length || (!marbled && !geo.shapes.every((shape) => eachBatchOf(shape)))) return other.apply(geo, p, ctx);
    const found = noiseWarp(p, ctx.bounds);
    return withWarps(geo, found ? [found] : null, found === null, 'noise', ctx, (g) => other.apply(g, p, ctx));
  },
});

/** The deformers that keep a batch, by type. */
export const deferredWarps: Record<string, ModifierDef<any>> = {
  // (Up to 8 targets on the GPU; more, the engine's.)
  attractor: deferredWarp(realOf('attractor'), (p, b, ctx) => {
    if (!p.strength) return null;
    const pulls = attractionsOf(p, { bounds: b, target: ctx?.target });
    if (!pulls.length) return null;
    const grid = pulls[0]!.grid;
    if (!grid && pulls.length > 8) return undefined;
    const inner: Warp[] = grid
      ? [{ type: 'attractfield', values: [grid.x, grid.y, grid.cell, grid.columns, grid.rows, pulls[0]!.reach, pulls[0]!.strength, 0], size: grid.cell * 4, grid }]
      : pulls.map((a) => ({ type: 'attract' as const, values: [a.x, a.y, a.reach, a.strength], size: a.reach / 4 }));
    // Move › Elements: each copy shifted whole, by where its centre goes (warpAll's and batch.ts's `whole`).
    return p.move === 'points' ? inner : [{ type: 'whole', values: [], size: Infinity }, ...inner, { type: 'wholeend', values: [], size: Infinity }];
  }),
  lift: deferredWarp(realOf('lift'), (p, b, ctx) => {
    const v = liftView(p, b);
    if (!v) return null;
    const warps: Warp[] = [
      { type: 'lift', values: [v.height, v.frequency, v.evolution, v.x0, v.y0, p.seed, v.octaves, v.rough], size: v.size / (Math.max(0.1, p.scale) * 2 ** (v.octaves - 1)) },
      { type: 'liftview', values: [v.cx, v.cy, v.tilt, v.turn, v.perspective, v.size, edgeOf(p.edge)], size: Infinity },
    ];
    // From an object: its box here (the map the view paints spans it), the rest filled by the painter.
    const other = p.from === 'object' && p.source ? ctx?.target?.(p.source) : null;
    const ob = other?.shapes.length ? bounds(other) : null;
    if (ob && ob.width > 0 && ob.height > 0) warps.push({ type: 'liftmap', values: [ob.x, ob.y, ob.width, ob.height, 1, 1, 0, Math.max(0, Number(p.softness ?? 0))], size: Math.max(ob.width, ob.height) / 64, map: heightKey(p.source, 'local') });
    // The document's light (Document › Light): where it comes from, how much the side turned away keeps, its shine and colour (the shader's alone).
    const l = ctx?.light;
    if (l) {
      const a = (l.angle * Math.PI) / 180, e = (l.elevation * Math.PI) / 180, c = parseColor(l.color) ?? [255, 255, 255, 1];
      warps.push({ type: 'liftlight', values: [Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e), l.ambient, l.shine, c[0] / 255, c[1] / 255, c[2] / 255], size: Infinity });
    }
    return warps;
  }),
  spherize: deferredWarp(realOf('spherize'), (p, b) => {
    const radius = p.radius * Math.max(b.width, b.height);
    if (!(radius > 0) || !p.strength) return null;
    return { type: 'spherize', values: [b.x + p.center[0] * b.width, b.y + p.center[1] * b.height, radius, Math.max(-4, Math.min(4, p.strength))], size: radius };
  }),
  twist: deferredWarp(realOf('twist'), (p, b) => {
    const radius = p.radius * Math.max(b.width, b.height);
    if (!(radius > 0) || !p.angle) return null;
    return { type: 'twist', values: [b.x + p.center[0] * b.width, b.y + p.center[1] * b.height, radius, (p.angle * Math.PI) / 180], size: radius / Math.max(1, Math.abs(p.angle) / 90) };
  }),
  tunnel: deferredWarp(realOf('tunnel'), (p, b) => {
    const values = tunnelValues(p, b);
    // (Fine pieces: the length that turns a radian, as the engine's.)
    return values ? { type: 'tunnel', values, size: Math.abs(1 / values[3]!) } : null;
  }),
  cylinder: deferredWarp(realOf('cylinder'), (p, b) => {
    const width = b.width || 1;
    const radius = width / (2 * Math.PI * Math.max(0.01, p.wrap));
    return { type: 'cylinder', values: [b.x + width / 2, b.y + b.height / 2, radius, (p.rotation * Math.PI) / 180, p.perspective], size: radius };
  }),
  fold: deferredWarp(realOf('fold'), (p, b) => {
    const f = foldSheet(p, b);
    if (!f) return null;
    const dark = parseColor(String(p.shadow)) ?? [0, 0, 0, 1], light = parseColor(String(p.highlight)) ?? [255, 255, 255, 1];
    // (The CPU's warpPoint reads the wave's terms after the fold's own eight values: see foldOf.)
    const wave = [f.turn, ...f.terms, f.near];
    return [
      { type: 'fold', values: [f.ox, f.oy, f.angle, f.k, f.phase, f.sharp ? 1 : 0, (p.light * Math.PI) / 180, f.seen, ...wave], size: Math.PI / f.k / 2 },
      { type: 'foldwave', values: wave, size: Infinity },
      // (How the pleats are lit: the shader's alone.)
      { type: 'foldlight', values: [dark[0] / 255, dark[1] / 255, dark[2] / 255, light[0] / 255, light[1] / 255, light[2] / 255, Math.max(0, Math.min(1, p.shine)), Math.max(0, Math.min(1, p.lighting))], size: Infinity },
    ];
  }),
  wave: deferredWarp(realOf('wave'), (p, b) => {
    const size = Math.max(b.width, b.height), amplitude = p.amplitude * size, length = p.wavelength * size;
    if (!amplitude || !(length > 0)) return null;
    return { type: 'wave', values: [amplitude, (2 * Math.PI) / length, (p.direction * Math.PI) / 180, (p.phase * Math.PI) / 180], size: length / 2 };
  }),
  bend: deferredWarp(realOf('bend'), (p, b) => {
    const theta = (p.angle * Math.PI) / 180;
    if (Math.abs(theta) < 1e-6) return null;
    const along = p.axis !== 'vertical';
    const radius = (along ? b.width : b.height) / theta;
    // (Nothing along the axis to bend.)
    if (!radius) return null;
    return { type: 'bend', values: [b.x + b.width / 2, b.y + b.height / 2, radius, along ? 1 : 0], size: Math.abs(radius) };
  }),
  ripple: deferredWarp(realOf('ripple'), (p, b) => {
    const size = Math.max(b.width, b.height), amplitude = p.amplitude * size, length = p.wavelength * size;
    if (!amplitude || !(length > 0)) return null;
    return { type: 'ripple', values: [amplitude, (2 * Math.PI) / length, (p.phase * Math.PI) / 180, p.decay / size, b.x + p.center[0] * b.width, b.y + p.center[1] * b.height], size: length / 2 };
  }),
  taper: deferredWarp(realOf('taper'), (p, b) => {
    if (!p.amount) return null;
    const upright = p.axis !== 'horizontal';
    const length = (upright ? b.height : b.width) || 1;
    return { type: 'taper', values: [upright ? b.y : b.x, 1 / length, p.amount, p.curve === 0 ? 1 : 2 ** (-p.curve * 2), upright ? b.x + b.width / 2 : b.y + b.height / 2, upright ? 1 : 0], size: Math.max(b.width, b.height) / 2 || 1 };
  }),
  shear: deferredWarp(realOf('shear'), (p, b) => {
    if (!p.x && !p.y) return null;
    const tangent = (angle: number) => Math.tan((Math.max(-85, Math.min(85, angle)) * Math.PI) / 180);
    // (Straight stays straight: nothing to cut shorter.)
    return { type: 'shear', values: [tangent(p.x), tangent(p.y), b.x + b.width / 2, b.y + b.height / 2], size: Infinity };
  }),
  compress: deferredWarp(realOf('compress'), (p, b) => {
    if (!p.strength) return null;
    const along = p.axis !== 'y';
    const size = along ? b.width : b.height;
    if (!(size > 0)) return null;
    const power = (1 + 5 * Math.min(1, Math.abs(p.strength))) * Math.sign(p.strength);
    return { type: 'compress', values: [along ? b.x : b.y, size, along ? b.y : b.x, 1 / ((along ? b.height : b.width) || 1), p.start, p.end, power, along ? 1 : 0], size: size / 4 };
  }),
  perspective: deferredWarp(realOf('perspective'), (p, b) => {
    if (!b.width || !b.height) return null;
    // The one map of the plane that takes the unit square's corners to the four points (as the engine's
    // squareToQuad), after the one that takes the bounds to that square.
    const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = [p.topLeft, p.topRight, p.bottomRight, p.bottomLeft].map((q: [number, number]) => [b.x + q[0] * b.width, b.y + q[1] * b.height]) as [[number, number], [number, number], [number, number], [number, number]];
    const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
    let g = 0, h = 0;
    if (Math.abs(sx) > 1e-12 || Math.abs(sy) > 1e-12) {
      const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, den = dx1 * dy2 - dx2 * dy1;
      if (Math.abs(den) < 1e-12) return undefined;
      g = (sx * dy2 - dx2 * sy) / den;
      h = (dx1 * sy - sx * dy1) / den;
    }
    const m = [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
    // (x, y) → (u, v) = ((x − b.x) / w, (y − b.y) / h) first.
    const row = (a: number, c: number, e: number) => [a / b.width, c / b.height, e - (a * b.x) / b.width - (c * b.y) / b.height];
    const rows = [row(m[0]!, m[1]!, m[2]!), row(m[3]!, m[4]!, m[5]!), row(m[6]!, m[7]!, m[8]!)];
    const last = rows[2]![2]!;
    if (Math.abs(last) < 1e-9) return undefined;
    return { type: 'perspective', values: [...rows[0]!, ...rows[1]!, rows[2]![0]!, rows[2]![1]!].map((v) => v / last), size: Math.min(b.width, b.height) / 2 };
  }),
};
