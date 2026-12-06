// svertikGL's Each on the GPU. The engine's Each runs its nested effects once per element, every frame. Here,
// when nothing else reads what it makes (`ctx.final`) and its elements are copies of one drawing, it only says
// what to draw: one shape that stands for all the copies (`Shape.batch`), with
// - what never changes while the copies don't (kept per input drawing): each copy's matrix, box and `element.*`;
// - its nested effects compiled (formula.ts): the frame's values, and per-element columns;
// and the shader (batch.ts) places, bends and colours every copy. The CPU's work per frame doesn't grow with the
// number of copies.
//
// For now: copies of one drawing in plain colours (a fill whose contours don't cross, see meshes.ts fillMesh),
// with Transform (uniform scale), Noise (one) and Color nested in it. Anything else stays with the engine's Each.
import {
  IDENTITY, bounds, builtins, elementsOf, instanceOf, isNumericExpression, mapPoints, multiply, parseColor, toHex,
  type Bounds, type ElementValues, type ExpressionContext, type Geometry, type Mat, type ModifierContext, type ModifierDef,
  type ResolvedModifier, type Shape, type SubPath,
} from '@svertik/engine';
import { createFormulas, evaluateFormula, type Columns, type Formula, type Formulas } from './formula';
import { fillMesh } from './meshes';

const realEach = builtins.find((d) => d.type === 'each')!;

type RGB = [number, number, number];

/** A nested effect, compiled. */
export type EachStep =
  | { type: 'transform'; x: Formula; y: Formula; rotation: Formula; scale: Formula; pivot: [Formula, Formula] }
  | { type: 'noise'; amount: Formula; scale: Formula; evolution: Formula; seed: Formula }
  | { type: 'opacity'; opacity: Formula }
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
}

/**
 * A copy's floats, as vec4s: 0 matrix a b c d · 4 matrix e f, Noise's rows for x and y (the painter's) ·
 * 8 its box x y width height · 12 element index, count, row, column · 16 u, v, distance, random ·
 * 20 span, stroke r g b · 24 fill r g b · 28… the columns its formulas read.
 */
export const COPY = { matrix: 0, rows: 6, box: 8, element: 12, color: 21, fill: 24, columns: 28 } as const;
const ELEMENT_ORDER = ['index', 'count', 'row', 'column', 'u', 'v', 'distance', 'random', 'span'] as const;
export const elementSlot = (field: keyof ElementValues) => COPY.element + ELEMENT_ORDER.indexOf(field);

const hasFormula = (value: unknown): boolean => isNumericExpression(value) || (Array.isArray(value) && value.some(hasFormula));
const number = (value: unknown, wanted: number) => typeof value === 'number' && value === wanted;

function compile(children: readonly ResolvedModifier[]): EachProgram | null {
  const formulas = createFormulas();
  const steps: EachStep[] = [];
  const fixedColors: ResolvedModifier[] = [];
  let noise: EachProgram['noise'] = null;
  const add = (value: unknown) => (typeof value === 'number' || isNumericExpression(value) ? formulas.add(value) : null);
  for (const child of children) {
    if (!child.enabled) continue;
    if (child.children.length) return null;
    const p = child.params;
    if (child.def.type === 'transform') {
      // A stretched copy would need its stroke built again: only the same scale along both axes.
      if (!number(p.scaleX, 1) || !number(p.scaleY, 1) || !Array.isArray(p.pivot)) return null;
      const [x, y, rotation, scale, fx, fy] = [p.x, p.y, p.rotation, p.scale, p.pivot[0], p.pivot[1]].map(add);
      if (!x || !y || !rotation || !scale || !fx || !fy) return null;
      steps.push({ type: 'transform', x, y, rotation, scale, pivot: [fx, fy] });
    } else if (child.def.type === 'noise') {
      if (noise) return null;
      const [amount, scale, evolution, seed] = [p.amount, p.scale, p.evolution, p.seed].map(add);
      if (!amount || !scale || !evolution || !seed) return null;
      steps.push((noise = { type: 'noise', amount, scale, evolution, seed }));
    } else if (child.def.type === 'opacity') {
      const opacity = add(p.opacity);
      if (!opacity) return null;
      steps.push({ type: 'opacity', opacity });
    } else if (child.def.type === 'color') {
      const colours = steps.some((s) => s.type === 'palette');
      if (!Object.values(p).some(hasFormula)) {
        if (colours) return null;
        fixedColors.push(child);
        continue;
      }
      // With formulas: a palette chosen by its index.
      if (p.mode !== 'palette' || p.paletteMode !== 'index' || Object.entries(p).some(([key, value]) => key !== 'index' && hasFormula(value))) return null;
      const parsed = (Array.isArray(p.palette) ? p.palette : []).map((c) => (typeof c === 'string' ? parseColor(c) : null)).filter((c) => c !== null);
      if (!parsed.length) continue;
      const index = add(p.index);
      if (!index || parsed.length > 32) return null;
      steps.push({ type: 'palette', index, target: p.target === 'stroke' || p.target === 'both' ? p.target : 'fill', colors: parsed.map((c) => [c[0] / 255, c[1] / 255, c[2] / 255]), hex: parsed.map((c) => toHex(c)) });
    } else return null;
  }
  // A draw has 16 vertex attributes: the copy's own seven, the drawing's two, and the columns four at a time.
  if (formulas.columns > 28) return null;
  return { formulas, steps, fixedColors, noise, stride: COPY.columns + 4 * Math.ceil(formulas.columns / 4) };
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
  boxes: Bounds[];
  /** A box around them all: the outline of the shape that stands for them. */
  outline: SubPath[];
}

const STYLE_KEYS = ['fill', 'fill-rule', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-linejoin', 'stroke-linecap', 'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset', 'opacity', 'stroke-opacity'] as const;
const unpainted = (value: string | undefined) => value === 'none' || value === 'transparent';

/** Whether a drawing's fill can be drawn for many copies at once (asked once per drawing and fill rule). */
const fillables = new WeakMap<SubPath[], Map<string, boolean>>();
function fillable(source: SubPath[], rule = 'nonzero'): boolean {
  let byRule = fillables.get(source);
  if (!byRule) fillables.set(source, (byRule = new Map()));
  let ok = byRule.get(rule);
  if (ok === undefined) byRule.set(rule, (ok = !!fillMesh({ subpaths: source, style: { 'fill-rule': rule } }, 1, Infinity, true)));
  return ok;
}

function layoutOf(geo: Geometry, seed: number): EachLayout | null {
  const parts = elementsOf(geo, seed);
  if (!parts.length || parts.length !== geo.shapes.length) return null;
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
    if (!ref || ref.source !== source || shape.image || shape.imageFill || shape.deform?.length || shape.softBody || shape.cloth) return null;
    if (shape.style !== style && STYLE_KEYS.some((key) => shape.style[key] !== style[key])) return null;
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
    if (s) { data[o + COPY.color] = s[0] / 255; data[o + COPY.color + 1] = s[1] / 255; data[o + COPY.color + 2] = s[2] / 255; }
    if (f) { data[o + COPY.fill] = f[0] / 255; data[o + COPY.fill + 1] = f[1] / 255; data[o + COPY.fill + 2] = f[2] / 255; }
  }
  return { layout, program, data, fills, strokes, version: 1, columns: { values: new Float32Array(0), ok: [] }, columnsKey: '', seeds: null, seedsKey: '', seedsVersion: 0 };
}

/** What the shape that stands for an Each's copies carries (`Shape.batch`). */
export interface EachBatch {
  kind: 'each';
  binding: EachBinding;
  /** This frame's values, in the program's slot order. */
  frame: Float32Array;
  /** The copies as shapes, as the engine's Each makes them: for what can't work with the batch. */
  expand(): Geometry;
}

export const eachBatchOf = (shape: Shape | undefined): EachBatch | null => {
  const batch = shape?.batch as EachBatch | undefined;
  return batch?.kind === 'each' ? batch : null;
};

const BARE: ExpressionContext = { time: 0, frame: 0, fps: 30, duration: 0, progress: 0, seedGenerator: 1, custom: {} };
/** More Noise seeds than this in one Each stay on the CPU (each is a row of the GPU's table). */
const MAX_SEEDS = 8192;

const programs = new Map<string, EachProgram | null>();
const layouts = new WeakMap<Geometry, Map<number, EachLayout | null>>();
const bindings = new WeakMap<EachLayout, Map<EachProgram, EachBinding | null>>();

function programOf(children: readonly ResolvedModifier[]): EachProgram | null {
  const key = JSON.stringify(children.map((c) => [c.def.type, c.enabled, c.params, c.children.length]));
  if (!programs.has(key)) {
    if (programs.size > 256) programs.clear();
    programs.set(key, compile(children));
  }
  return programs.get(key)!;
}

/** The values of a frame for an Each: null when it must stay on the CPU. */
function batchOf(geo: Geometry, seed: number, ctx: ModifierContext, expand: () => Geometry): EachBatch | null {
  const program = programOf(ctx.children);
  if (!program) return null;
  let bySeed = layouts.get(geo);
  if (!bySeed) layouts.set(geo, (bySeed = new Map()));
  if (!bySeed.has(seed)) bySeed.set(seed, layoutOf(geo, seed));
  const layout = bySeed.get(seed);
  if (!layout) return null;
  let byProgram = bindings.get(layout);
  if (!byProgram) bindings.set(layout, (byProgram = new Map()));
  if (!byProgram.has(program)) byProgram.set(program, bind(layout, program, ctx));
  const binding = byProgram.get(program);
  if (!binding) return null;

  const context = (ctx.expressions as ExpressionContext | undefined) ?? BARE;
  const { formulas, stride } = program;
  // Columns follow the document's seed (random(), noise()).
  const columnsKey = `${context.seedGenerator}|${context.randomSalt ?? 0}`;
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
  noise: { amount: number; scale: number; evolution: number; seed: number; bounds: Bounds } | null;
  /** Its colours (what it doesn't paint: as its floats say), and as the engine would write them in its style. */
  fill: RGB;
  stroke: RGB;
  paints: { fill: string; stroke: string };
  /** How much of the drawing's own opacity it keeps (Opacity nested in the Each). */
  opacity: number;
}

const wrapped = (index: number, n: number) => { const k = Number.isFinite(index) ? Math.floor(index) : 0; return ((k % n) + n) % n; };

export function copyOf(batch: EachBatch, i: number): EachCopy {
  const { binding, frame } = batch;
  const { layout, program, data } = binding;
  const values = valuesOf(binding, frame, i);
  const value = (formula: Formula) => evaluateFormula(formula, values);
  const box = layout.boxes[i]!;
  const o = i * program.stride;
  let before = layout.matrices[i]!, after: Mat = IDENTITY;
  let noise: EachCopy['noise'] = null;
  let stroke: RGB = [data[o + COPY.color]!, data[o + COPY.color + 1]!, data[o + COPY.color + 2]!];
  let fill: RGB = [data[o + COPY.fill]!, data[o + COPY.fill + 1]!, data[o + COPY.fill + 2]!];
  const paints = { fill: binding.fills[i]!, stroke: binding.strokes[i]! };
  let opacity = 1;
  for (const step of program.steps) {
    if (step.type === 'transform') {
      const px = box.x + value(step.pivot[0]) * box.width, py = box.y + value(step.pivot[1]) * box.height;
      const turn = (value(step.rotation) * Math.PI) / 180, scale = value(step.scale);
      const a = Math.cos(turn) * scale, b = Math.sin(turn) * scale;
      const t: Mat = [a, b, -b, a, px - a * px + b * py + value(step.x), py - b * px - a * py + value(step.y)];
      if (noise) after = multiply(t, after); else before = multiply(t, before);
    } else if (step.type === 'noise') {
      noise = { amount: value(step.amount), scale: value(step.scale), evolution: value(step.evolution), seed: binding.seeds![i]!, bounds: box };
    } else if (step.type === 'opacity') {
      opacity *= Math.max(0, Math.min(1, value(step.opacity)));
    } else {
      const k = wrapped(value(step.index), step.colors.length);
      if (step.target !== 'stroke' && layout.fill) { fill = step.colors[k]!; paints.fill = step.hex[k]!; }
      if (step.target !== 'fill' && layout.stroke) { stroke = step.colors[k]!; paints.stroke = step.hex[k]!; }
    }
  }
  return { before, after, noise, fill, stroke, paints, opacity };
}

/** A copy's colour alone, as the engine would write it: its fill, or its stroke without one (what Event watches). */
export function paintOf(batch: EachBatch, i: number): string {
  const { binding, frame } = batch;
  const filled = binding.layout.fill;
  let paint = filled ? binding.fills[i]! : binding.strokes[i]!;
  let values: ReturnType<typeof valuesOf> | null = null;
  for (const step of binding.program.steps) {
    if (step.type !== 'palette' || step.target === (filled ? 'stroke' : 'fill')) continue;
    paint = step.hex[wrapped(evaluateFormula(step.index, (values ??= valuesOf(binding, frame, i))), step.hex.length)]!;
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
  const [a, b, c, d, e, f] = multiply(copy.after, copy.before);
  const placed = mapPoints({ viewBox: [0, 0, 0, 0], shapes: [layout.drawing] }, ([x, y]) => [a * x + c * y + e, b * x + d * y + f]).shapes[0]!;
  const shape = layout.shapes[i]!;
  return { ...shape, subpaths: placed.subpaths, style: { ...shape.style, ...(layout.fill ? { fill: copy.paints.fill } : {}), ...(layout.stroke ? { stroke: copy.paints.stroke } : {}), ...(copy.opacity < 1 ? { opacity: String(Number(shape.style.opacity ?? 1) * copy.opacity) } : {}) }, instance: { source: layout.drawing.subpaths, matrix: [a, b, c, d, e, f] } };
}

/** The engine's Each, left to the GPU when it can be (see the top of this file). */
export const deferredEach: ModifierDef<any> = {
  ...realEach,
  apply(geo, p, ctx) {
    const batch = ctx.final ? batchOf(geo, p.seed, ctx, () => realEach.apply(geo, p, ctx)) : null;
    if (!batch) return realEach.apply(geo, p, ctx);
    const { layout } = batch.binding;
    return { viewBox: geo.viewBox, shapes: [{ subpaths: layout.outline, style: layout.drawing.style, batch }] };
  },
};
