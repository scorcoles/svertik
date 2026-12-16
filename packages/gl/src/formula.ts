// svertikGL's formulas: svertik's expression language (ƒx) compiled for the GPU.
//
// A formula inside Each runs once per element. Here it is split by what each part of it depends on, so the CPU
// does the least it can and the rest runs in a shader:
// - parts that read nothing of the element (`scene.time * scene.custom.speed`, `smooth(…)`) are evaluated once a
//   frame by the engine itself, whatever they call: a number per frame (a uniform);
// - parts that read only the element and need the engine (`random(0, 1, element.index * 13)`, `noise(…)`) are
//   evaluated once per element, and again only when the elements or the document's seed change: a column of
//   numbers per element;
// - what mixes both is arithmetic the GPU does (`element.index * 360 / <frame value> + 6 * <column>`).
// random() and noise() that read the element and the frame at once (`noise(floor(scene.time), element.index)`) are
// columns too, redone when the frame's part of them changes (`columnKey`): every beat, or every frame at worst.
// A formula the GPU can't run this way (`this.*`, `event.*`, smooth() of something per element…) is not compiled: `add` returns null and its Each stays on the CPU.
//
// The result is a small tree of operations (`Op`) with two readers: `formulaNode` (TSL, for the shader) and
// `evaluateFormula` (the same steps in 32-bit floats on the CPU, what the tests compare with the engine).
import {
  ELEMENT_FIELDS, evaluateTree, isNumericExpression, noise2D, parseExpression,
  type ElementValues, type ExpressionContext, type ExpressionTree, type NumericExpression,
} from '@svertik/engine';
import { abs, atan, ceil, cos, exp, float, floor, max, min, pow, select, sin, sqrt, tan, trunc } from 'three/tsl';

export type ElementField = (typeof ELEMENT_FIELDS)[number];

/** The functions the GPU runs; the others (random, noise, smooth, spring, scene.countDown) are the engine's. */
const GPU_FUNCTIONS = [
  'abs', 'atan', 'atan2', 'deg', 'ceil', 'clamp', 'cos', 'floor', 'lerp', 'map', 'mod', 'step', 'smoothstep',
  'easeIn', 'easeOut', 'easeInOut', 'pick', 'max', 'min', 'pow', 'round', 'sin', 'sqrt', 'exp', 'hypot', 'tan',
] as const;
type GpuFunction = (typeof GPU_FUNCTIONS)[number];
const isGpuFunction = (name: string): name is GpuFunction => (GPU_FUNCTIONS as readonly string[]).includes(name);
/** Functions whose value changes with time or with what they remember: never the same for a whole element. */
const TIMED = new Set(['smooth', 'spring', 'scene.countDown']);

export type Op =
  | { op: 'const'; value: number }
  /** A value per frame (see `Formulas.frame`). */
  | { op: 'frame'; slot: number }
  /** A value per element (see `Formulas.columnsFor`). */
  | { op: 'column'; slot: number }
  | { op: 'element'; field: ElementField }
  | { op: 'neg'; a: Op }
  /** `a`, kept for an element while its values are asked for: for a costly part read in several places. */
  | { op: 'once'; a: Op }
  | { op: '+' | '-' | '*' | '/' | '%' | 'pow'; a: Op; b: Op }
  | { op: 'call'; name: GpuFunction; args: Op[] }
  /**
   * The engine's noise2D at (x, y), its seed in two frame slots (seed × 7919 + step; `next`: the one after): for the
   * shader the painter puts in them the rows of that pattern's table and of the next one's.
   */
  | { op: 'patch'; x: Op; y: Op; seed: number; step: number; next: boolean };

/** A compiled formula. While its frame value `valid` is 0 (a part of it failed), it is its `fallback`. */
export interface Formula {
  root: Op;
  fallback: number;
  /** The frame slot that says whether it could be evaluated this frame (-1: always). */
  valid: number;
  /** The frame slots it reads (its `valid` among them): while they keep their values, so does it for an element. */
  reads: number[];
}

/** What a part of a formula depends on: nothing, the frame, the element, or both. */
type Level = 0 | 1 | 2 | 3;
const join = (a: Level, b: Level): Level => (a === b || b === 0 ? a : a === 0 ? b : 3);

class Unsupported extends Error {}

function levelOf(tree: ExpressionTree): Level {
  switch (tree.kind) {
    case 'number': return 0;
    case 'child': return 1;
    case 'variable': {
      const name = tree.name;
      if (name === 'pi' || name === 'e') return 0;
      if (name.startsWith('element.')) return 2;
      // `this.*` reads the effect's other values, themselves per element; `event.*` belongs to Event.
      if (name.startsWith('this.') || name.startsWith('event.')) throw new Unsupported(name);
      return 1;
    }
    case 'unary': return levelOf(tree.value);
    case 'binary': return join(levelOf(tree.left), levelOf(tree.right));
    case 'call': {
      let level = tree.args.map(levelOf).reduce(join, 0 as Level);
      // random() and noise() read the document's seed, the others the clock: not constants.
      if (!isGpuFunction(tree.name)) level = join(level, TIMED.has(tree.name) || level === 0 ? 1 : level);
      return level;
    }
  }
}

/** Whether a part calls what remembers the frames before (smooth, spring): it can't be asked again per element. */
const remembers = (tree: ExpressionTree): boolean =>
  tree.kind === 'call' ? TIMED.has(tree.name) || tree.args.some(remembers) : tree.kind === 'unary' ? remembers(tree.value) : tree.kind === 'binary' ? remembers(tree.left) || remembers(tree.right) : false;

type Slot = { tree: ExpressionTree } | { validOf: number };

export interface Columns {
  /** Row by row: `values[element * columns + slot]`. */
  values: Float32Array;
  /** Per column, whether every element got a finite value. */
  ok: boolean[];
}

export interface Formulas {
  /** Compiles a parameter's value (a number or a formula), or null when the GPU can't run it. */
  add(value: number | NumericExpression): Formula | null;
  /** A column of its own for values someone else writes per element (a weight, a move): its slot. */
  reserve(): number;
  /** How many values per frame and per element the formulas added so far read. */
  readonly slots: number;
  readonly columns: number;
  /** The element's own values the formulas read on the GPU (`element.index`…). */
  readonly fields: ReadonlySet<ElementField>;
  /** The frame's values, in slot order (`columns`: the last `columnsFor`, for the formulas that read them). */
  frame(context: ExpressionContext, columns?: Columns, out?: Float32Array): Float32Array;
  /**
   * The elements' columns. They change only with the elements, the document's seed (`context.seedGenerator`),
   * its random salt and `columnKey`: keep them until one of those does.
   */
  columnsFor(context: ExpressionContext, elements: readonly ElementValues[]): Columns;
  /** What the columns read of the frame, as a key: empty when they read nothing of it. */
  columnKey(context: ExpressionContext): string;
}

const BARE: ExpressionContext = { time: 0, frame: 0, fps: 30, duration: 0, progress: 0, seedGenerator: 1, custom: {} };

/** What a reserved column holds until its owner writes it. */
const ZERO = parseExpression('0');

/** `formula` as far from `neutral` as the element's weight says: Range, Field and Stagger's nested effects. */
export function weightedBy(formula: Formula, neutral: number, weight: Op): Formula {
  const n: Op = { op: 'const', value: neutral };
  return { ...formula, root: { op: '+', a: n, b: { op: '*', a: { op: '-', a: formula.root, b: n }, b: weight } }, fallback: neutral };
}

export function createFormulas(): Formulas {
  const slots: Slot[] = [];
  const columns: ExpressionTree[] = [];
  const fields = new Set<ElementField>();
  const formulas: { formula: Formula; frames: number[]; columns: number[] }[] = [];
  const frameIndex = new Map<string, number>();
  const columnIndex = new Map<string, number>();
  /** The parts of the columns that read the frame only (see `columnKey`). */
  const timed = new Map<string, ExpressionTree>();
  const timedIn = (tree: ExpressionTree): void => {
    const level = levelOf(tree);
    if (level === 0 || level === 2) return;
    if (level === 1) {
      if (remembers(tree)) throw new Unsupported('remembers');
      timed.set(JSON.stringify(tree), tree);
      return;
    }
    if (tree.kind === 'unary') timedIn(tree.value);
    else if (tree.kind === 'binary') { timedIn(tree.left); timedIn(tree.right); }
    else if (tree.kind === 'call') {
      // What remembers the frames before (smooth, spring) can't be asked once per element.
      if (TIMED.has(tree.name)) throw new Unsupported(tree.name);
      tree.args.forEach(timedIn);
    }
  };

  const slotFor = (index: Map<string, number>, tree: ExpressionTree, push: () => number) => {
    const key = JSON.stringify(tree);
    let slot = index.get(key);
    if (slot === undefined) index.set(key, (slot = push()));
    return slot;
  };

  return {
    get slots() { return slots.length; },
    get columns() { return columns.length; },
    fields,
    reserve() { return columns.push(ZERO) - 1; },
    add(value) {
      if (typeof value === 'number') return { root: { op: 'const', value }, fallback: value, valid: -1, reads: [] };
      if (!isNumericExpression(value)) return null;
      const reads = { frames: [] as number[], columns: [] as number[] };
      const emit = (tree: ExpressionTree): Op => {
        const level = levelOf(tree);
        if (level === 0) return { op: 'const', value: evaluateTree(tree, BARE) };
        if (level === 1) {
          const slot = slotFor(frameIndex, tree, () => slots.push({ tree }) - 1);
          if (!reads.frames.includes(slot)) reads.frames.push(slot);
          return { op: 'frame', slot };
        }
        switch (tree.kind) {
          case 'variable': {
            const field = tree.name.slice('element.'.length) as ElementField;
            // What a Life leaves on its cells, and how a Pencil stroke was drawn where each copy sits: a column,
            // worked out per element when the copies change.
            if (field === 'alive' || field === 'age' || field === 'species' || field === 'state' || field === 'speed' || field === 'pressure' || field === 'time') {
              const slot = slotFor(columnIndex, tree, () => columns.push(tree) - 1);
              if (!reads.columns.includes(slot)) reads.columns.push(slot);
              return { op: 'column', slot };
            }
            fields.add(field);
            return { op: 'element', field };
          }
          case 'unary': return tree.op === '-' ? { op: 'neg', a: emit(tree.value) } : emit(tree.value);
          case 'binary': return { op: tree.op === '^' || tree.op === '**' ? 'pow' : tree.op, a: emit(tree.left), b: emit(tree.right) };
          case 'call': {
            if (isGpuFunction(tree.name)) return { op: 'call', name: tree.name, args: tree.args.map(emit) };
            // The engine's own functions: once per element when they read nothing else.
            if (TIMED.has(tree.name)) throw new Unsupported(tree.name);
            if (level !== 2) tree.args.forEach(timedIn);
            const slot = slotFor(columnIndex, tree, () => columns.push(tree) - 1);
            if (!reads.columns.includes(slot)) reads.columns.push(slot);
            return { op: 'column', slot };
          }
          default: throw new Unsupported(tree.kind);
        }
      };
      let root: Op;
      try { root = emit(parseExpression(value.$expr)); }
      catch { return null; }
      const fallback = Number.isFinite(value.fallback) ? value.fallback : 0;
      // A constant that isn't a finite number is its fallback, as in the engine.
      if (root.op === 'const') return { root: Number.isFinite(root.value) ? root : { op: 'const', value: fallback }, fallback, valid: -1, reads: [] };
      const valid = slots.push({ validOf: formulas.length }) - 1;
      const formula: Formula = { root, fallback, valid, reads: [...reads.frames, valid] };
      formulas.push({ formula, ...reads });
      return formula;
    },
    frame(context, cols, out = new Float32Array(slots.length)) {
      slots.forEach((slot, i) => {
        if ('validOf' in slot) return;
        let v: number;
        try { v = evaluateTree(slot.tree, context); } catch { v = NaN; }
        out[i] = v;
      });
      for (const f of formulas) {
        const ok = f.frames.every((s) => Number.isFinite(out[s])) && f.columns.every((c) => cols?.ok[c] ?? false);
        out[f.formula.valid] = ok ? 1 : 0;
      }
      return out;
    },
    columnKey(context) {
      if (!timed.size) return '';
      let key = '';
      for (const tree of timed.values()) {
        let v: number;
        try { v = evaluateTree(tree, context); } catch { v = NaN; }
        key += `${v},`;
      }
      return key;
    },
    columnsFor(context, elements) {
      const n = columns.length;
      const values = new Float32Array(elements.length * n);
      const ok = columns.map(() => true);
      const ctx: ExpressionContext = Object.create(context);
      elements.forEach((element, row) => {
        ctx.element = element;
        for (let c = 0; c < n; c++) {
          let v: number;
          try { v = evaluateTree(columns[c]!, ctx); } catch { v = NaN; }
          if (!Number.isFinite(v)) ok[c] = false;
          values[row * n + c] = v;
        }
      });
      return { values, ok };
    },
  };
}

/** A whole number small enough to raise to by multiplying (the GPU's pow() has no negative bases). */
const smallPower = (b: Op) => (b.op === 'const' && Number.isInteger(b.value) && Math.abs(b.value) <= 16 ? b.value : null);

// ── On the CPU, as the GPU does it ───────────────────────────────────────────────────────────────────────────────

export interface FormulaValues {
  frame: ArrayLike<number>;
  /** The element's row of columns. */
  column: (slot: number) => number;
  element: ElementValues;
}

const f = Math.fround;
type Run = (values: FormulaValues) => number;
// A formula runs per element (Event looks at every copy's colour each frame): compiled once into closures.
const compiled = new WeakMap<Formula, Run>();

/** A compiled formula for one element, step by step in 32-bit floats like the shader. */
export function evaluateFormula(formula: Formula, values: FormulaValues): number {
  if (formula.valid >= 0 && !(values.frame[formula.valid]! > 0.5)) return formula.fallback;
  let run = compiled.get(formula);
  if (!run) compiled.set(formula, (run = runOf(formula.root)));
  return run(values);
}

const once = new WeakMap<Op, Run>();
function runOf(op: Op): Run {
  switch (op.op) {
    case 'const': { const value = f(op.value); return () => value; }
    case 'frame': { const { slot } = op; return (v) => f(v.frame[slot]!); }
    case 'column': { const { slot } = op; return (v) => f(v.column(slot)); }
    case 'element': { const { field } = op; return (v) => f(v.element[field]); }
    case 'neg': { const a = runOf(op.a); return (v) => -a(v); }
    case 'once': {
      let run = once.get(op);
      if (!run) {
        const a = runOf(op.a);
        let of: FormulaValues | null = null, was = 0;
        once.set(op, (run = (v) => { if (v !== of) { was = a(v); of = v; } return was; }));
      }
      return run;
    }
    case 'pow': return powerOf(runOf(op.a), op.b);
    case 'call': return callOf(op.name, op.args);
    case 'patch': { const x = runOf(op.x), y = runOf(op.y), { seed, step, next } = op; return (v) => f(noise2D(v.frame[seed]! * 7919 + v.frame[step]! + (next ? 1 : 0))(x(v), y(v))); }
  }
  const a = runOf(op.a), b = runOf(op.b);
  switch (op.op) {
    case '+': return (v) => f(a(v) + b(v));
    case '-': return (v) => f(a(v) - b(v));
    case '*': return (v) => f(a(v) * b(v));
    case '/': return (v) => f(a(v) / b(v));
    case '%': return (v) => { const x = a(v), y = b(v); return f(x - y * Math.trunc(f(x / y))); };
  }
}

function powerOf(a: Run, exponent: Op): Run {
  const n = smallPower(exponent);
  if (n === null) { const b = runOf(exponent); return (v) => f(Math.pow(a(v), b(v))); }
  const times = Math.abs(n);
  return (v) => {
    const x = a(v);
    let r = 1;
    for (let i = 0; i < times; i++) r = f(r * x);
    return n < 0 ? f(1 / r) : r;
  };
}

const unit = (t: number) => Math.min(1, Math.max(0, t));

function callOf(name: GpuFunction, ops: Op[]): Run {
  if (name === 'pow') return powerOf(runOf(ops[0]!), ops[1]!);
  const runs = ops.map(runOf);
  const [a, b, c, d, e] = runs as [Run, Run, Run, Run, Run];
  switch (name) {
    case 'abs': return (v) => Math.abs(a(v));
    case 'atan': return (v) => f(Math.atan(a(v)));
    case 'atan2': return (v) => f(Math.atan2(a(v), b(v)));
    case 'deg': { const k = f(180 / Math.PI); return (v) => f(a(v) * k); }
    case 'ceil': return (v) => Math.ceil(a(v));
    case 'clamp': return (v) => Math.min(c(v), Math.max(b(v), a(v)));
    case 'cos': return (v) => f(Math.cos(a(v)));
    case 'floor': return (v) => Math.floor(a(v));
    case 'lerp': return (v) => { const x = a(v); return f(x + f(f(b(v) - x) * c(v))); };
    case 'map': return (v) => { const lo = b(v), hi = c(v), out = d(v); return hi === lo ? out : f(out + f(f(f(a(v) - lo) * f(e(v) - out)) / f(hi - lo))); };
    case 'mod': return (v) => { const x = a(v), y = b(v); return f(x - f(y * Math.floor(f(x / y)))); };
    case 'step': return (v) => (b(v) < a(v) ? 0 : 1);
    case 'smoothstep': return (v) => { const lo = a(v), hi = b(v), x = c(v), t = unit(hi === lo ? (x < lo ? 0 : 1) : f(f(x - lo) / f(hi - lo))); return f(f(t * t) * f(3 - 2 * t)); };
    case 'easeIn': return (v) => { const u = unit(a(v)); return f(f(u * u) * u); };
    case 'easeOut': return (v) => { const u = f(1 - unit(a(v))); return f(1 - f(f(u * u) * u)); };
    case 'easeInOut': return (v) => { const u = unit(a(v)), w = f(2 - 2 * u); return u < 0.5 ? f(4 * f(f(u * u) * u)) : f(1 - f(f(f(w * w) * w) / 2)); };
    case 'pick': { const all = runs.slice(1), n = all.length; return (v) => { const i = Math.floor(a(v)); return all[Math.round(f(i - n * Math.floor(f(i / n))))]!(v); }; }
    case 'max': return (v) => { let m = -Infinity; for (const r of runs) m = Math.max(m, r(v)); return m; };
    case 'min': return (v) => { let m = Infinity; for (const r of runs) m = Math.min(m, r(v)); return m; };
    case 'round': return (v) => Math.floor(f(a(v) + 0.5));
    case 'sin': return (v) => f(Math.sin(a(v)));
    case 'sqrt': return (v) => f(Math.sqrt(a(v)));
    case 'exp': return (v) => f(Math.exp(a(v)));
    case 'hypot': return (v) => { let sum = 0; for (const r of runs) { const x = r(v); sum = f(sum + f(x * x)); } return f(Math.sqrt(sum)); };
    case 'tan': return (v) => f(Math.tan(a(v)));
  }
}

// ── In the shader ────────────────────────────────────────────────────────────────────────────────────────────────

// TSL's node types are too strict to write this with; it works on untyped nodes.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Where a shader finds the values a formula reads. */
export interface FormulaNodes {
  frame: (slot: number) => N;
  column: (slot: number) => N;
  element: (field: ElementField) => N;
  /** The engine's noise through the table in `row`. */
  noise?: (x: N, y: N, row: N) => N;
}

/** A compiled formula as a TSL node (a float). */
export function formulaNode(formula: Formula, nodes: FormulaNodes): N {
  const value = opNode(formula.root, nodes, new Map());
  return formula.valid < 0 ? value : select(nodes.frame(formula.valid).greaterThan(0.5), value, float(formula.fallback));
}

/** (`made`: a part read twice in a formula is worked out once.) */
function opNode(op: Op, nodes: FormulaNodes, made: Map<Op, N>): N {
  let node = made.get(op);
  if (!node) made.set(op, (node = makeNode(op, nodes, (o) => opNode(o, nodes, made))));
  return node;
}

function makeNode(op: Op, nodes: FormulaNodes, go: (o: Op) => N): N {
  switch (op.op) {
    case 'const': return float(op.value);
    case 'frame': return nodes.frame(op.slot);
    case 'column': return nodes.column(op.slot);
    case 'element': return nodes.element(op.field);
    case 'neg': return go(op.a).negate();
    case 'once': return go(op.a);
    case '+': return go(op.a).add(go(op.b));
    case '-': return go(op.a).sub(go(op.b));
    case '*': return go(op.a).mul(go(op.b));
    case '/': return go(op.a).div(go(op.b));
    // The remainder keeps the sign of what is divided, as in the engine (mod() is the other one).
    case '%': { const a = go(op.a), b = go(op.b); return a.sub(b.mul(trunc(a.div(b)))); }
    case 'pow': return powerNode(go(op.a), op.b, go);
    case 'call': return callNode(op.name, op.args, go);
    case 'patch': return nodes.noise!(go(op.x), go(op.y), nodes.frame(op.next ? op.step : op.seed));
  }
}

function powerNode(a: N, b: Op, go: (o: Op) => N): N {
  const n = smallPower(b);
  if (n === null) return pow(a, go(b));
  let r: N = float(1);
  for (let i = 0; i < Math.abs(n); i++) r = r.mul(a);
  return n < 0 ? float(1).div(r) : r;
}

function callNode(name: GpuFunction, ops: Op[], go: (o: Op) => N): N {
  if (name === 'pow') return powerNode(go(ops[0]!), ops[1]!, go);
  const args: N[] = ops.map(go);
  const [a, b, c, d, e] = args;
  const unit = (t: N): N => min(float(1), max(float(0), t));
  const gate = (x: N, edge: N): N => select(x.lessThan(edge), float(0), float(1));
  switch (name) {
    case 'abs': return abs(a);
    case 'atan': return atan(a);
    case 'atan2': return atan(a, b);
    case 'deg': return a.mul(180 / Math.PI);
    case 'ceil': return ceil(a);
    case 'clamp': return min(c, max(b, a));
    case 'cos': return cos(a);
    case 'floor': return floor(a);
    case 'lerp': return a.add(b.sub(a).mul(c));
    case 'map': return select(c.equal(b), d, d.add(a.sub(b).mul(e.sub(d)).div(c.sub(b))));
    case 'mod': return a.sub(b.mul(floor(a.div(b))));
    case 'step': return gate(b, a);
    case 'smoothstep': { const t = unit(select(b.equal(a), gate(c, a), c.sub(a).div(b.sub(a)))); return t.mul(t).mul(float(3).sub(t.mul(2))); }
    case 'easeIn': { const u = unit(a); return u.mul(u).mul(u); }
    case 'easeOut': { const u = float(1).sub(unit(a)); return float(1).sub(u.mul(u).mul(u)); }
    case 'easeInOut': { const u = unit(a), w = float(2).sub(u.mul(2)); return select(u.lessThan(0.5), u.mul(u).mul(u).mul(4), float(1).sub(w.mul(w).mul(w).div(2))); }
    case 'pick': {
      // The value at floor(i), wrapping: a chain of choices, the last value when none of the others.
      const values = args.slice(1), n = values.length, i = floor(a);
      const k = i.sub(floor(i.div(n)).mul(n));
      return values.slice(0, -1).reduceRight((rest, v, at) => select(k.lessThan(at + 0.5), v, rest), values[n - 1]);
    }
    case 'max': return args.reduce((m, x) => max(m, x));
    case 'min': return args.reduce((m, x) => min(m, x));
    // Halves go up, as in the engine (the GPU's round() sends them to the even number).
    case 'round': return floor(a.add(0.5));
    case 'sin': return sin(a);
    case 'sqrt': return sqrt(a);
    case 'exp': return exp(a);
    case 'hypot': return sqrt(args.map((x) => x.mul(x)).reduce((s, x) => s.add(x)));
    case 'tan': return tan(a);
  }
}
