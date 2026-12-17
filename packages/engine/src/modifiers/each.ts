import { bounds, mapPoints, placedCopy, type Bounds, type Geometry, type Shape } from '../geometry';
import type { Mat } from '../matrix';
import { defineModifier, type ModifierContext, type ResolvedModifier } from '../modifier';
import { evaluateForElement, type ElementValues, type EventValues } from '../expression';
import { rng } from '../random';

/**
 * Each: applies the effects nested in it to every element separately (Clone copies, letters, tiles…), with
 * formulas that read the element: `element.index`, `count`, `row`, `column`, `u`, `v`, `distance`, `random`, `span`, `ring` (a radial Clone's, 1 the innermost), `x` and `y`.
 * Like Step, but the per-element value comes from a formula instead of the element's order. A Shape inside it
 * rebuilds each copy of a shape object with other values for its own parameters (Inner, Outer…). Where leaves out
 * the elements whose formula gives 0 or less. Inside it, a copy made of several elements (a group's children, a
 * copy of copies) has them as its elements, so a nested Boolean or Step works within each copy.
 */
export const each = defineModifier({
  type: 'each',
  label: 'Each',
  kind: 'effector',
  params: {
    // Which elements it acts on: those where it is above 0 (a formula of element.*: `step(0.5, element.random)`).
    where: { type: 'number', default: 1, step: 1, label: 'Where' },
    seed: { type: 'seed', default: 1, label: 'Random seed' },
  },
  apply(geo, p, ctx) {
    const children = ctx.children.filter((c) => c.enabled);
    if (!children.length) return geo;
    const where = ctx.perElement?.where;
    // The same drawing in, and nothing its formulas read has changed: what it made last time (a Life between
    // generations, a Clone that holds still while time goes by).
    const sameKey = memoKey(children, p.seed, where, ctx);
    const last = sameKey !== null && ctx.id ? lastResults.get(ctx.id) : undefined;
    if (last && last.geo === geo && last.key === sameKey) return last.result;
    // Formulas worked out once per set of the element values they read (element.species: a handful, not thousands).
    const reads = fieldsRead(children, where);
    const cache = reads ? new Map<string, EvaluatedEffect>() : undefined;
    // Per element, by its shapes: an element that comes in as it was (a Life cell that stays dead) gives what it gave.
    const parts = sameKey !== null && ctx.id ? (partsMade.get(ctx.id)?.key === sameKey ? partsMade.get(ctx.id)! : { key: sameKey, made: new WeakMap<Shape, { shapes: Shape[]; element: string; out: Geometry }>() }) : undefined;
    if (parts && ctx.id) partsMade.set(ctx.id, parts);
    const result = perElement(geo, p.seed, (part, element, _key, box) => {
      const known = parts && part.shapes.length ? parts.made.get(part.shapes[0]!) : undefined;
      const elementKey = parts ? JSON.stringify(element) : '';
      if (known && known.element === elementKey && known.shapes.length === part.shapes.length && known.shapes.every((s, i) => s === part.shapes[i])) return known.out;
      const input = part.shapes;
      const out = visitOne(part, element, box);
      if (parts && input.length) parts.made.set(input[0]!, { shapes: input, element: elementKey, out });
      return out;
    }, true);
    function visitOne(part: Geometry, element: ElementValues, box: Bounds): Geometry {
      const key = reads ? reads.map((f) => element[f]).join(',') : '';
      const on = where !== undefined ? Number(evaluateForElement({ where }, element, ctx.expressions).where) : p.where;
      if (!(on > 0)) return part;
      const local: ModifierContext = { ...ctx, bounds: box, whole: ctx.whole ?? ctx.bounds, children: [], element: { index: element.index, count: element.count } };
      children.forEach((c, i) => { part = applyFor(c, part, element, followed(local, children, i, ctx), ctx.expressions, undefined, cache && { cache, key: `${i}|${key}` }); });
      return part;
    }
    if (sameKey !== null && ctx.id) {
      if (lastResults.size > 256) lastResults.clear();
      lastResults.set(ctx.id, { geo, key: sameKey, result });
    }
    return result;
  },
});

/** Each's last result, per Each: the drawing that came in, what its formulas read, and what it made. */
const lastResults = new Map<string, { geo: Geometry; key: string; result: Geometry }>();
/** What each Each made of each element, by the element's first shape, while what its formulas read stays the same. */
const partsMade = new Map<string, { key: string; made: WeakMap<Shape, { shapes: Shape[]; element: string; out: Geometry }> }>();
/** Nested effects whose result depends on more than their parameters and the element: never taken from memory. */
const LIVE = new Set(['sound', 'event', 'shapevalues']);
const anyNested = (list: readonly ResolvedModifier[], test: (c: ResolvedModifier) => boolean): boolean => list.some((c) => test(c) || anyNested(c.children, test));
/**
 * What an Each's result depends on besides the drawing that comes in, as text; null when it can't be told (it
 * follows other objects, plays sounds, rebuilds shapes, or its formulas remember the frame before).
 */
function memoKey(children: readonly ResolvedModifier[], seed: number, where: unknown, ctx: ModifierContext): string | null {
  if (ctx.expressionsKey === undefined) return null;
  if (anyNested(children, (c) => LIVE.has(c.def.type) || Object.entries(c.def.params as Record<string, { type: string }>).some(([name, spec]) => (spec.type === 'node' || spec.type === 'nodes') && (Array.isArray(c.params[name]) ? (c.params[name] as unknown[]).length > 0 : !!c.params[name])))) return null;
  const text = JSON.stringify([seed, where ?? 0, ctx.expressionsKey, ctx.bounds, children.map(function strip(c): unknown { return [c.id, c.def.type, c.params, c.children.map(strip)]; })]);
  return /\b(smooth|spring)\(/.test(text) ? null : text;
}
/**
 * The element values the nested formulas read (`element.species`…), or null when they read the element in a way
 * that can't be grouped by them (none of them: every element the same; or followers, which remember per element).
 */
function fieldsRead(children: readonly ResolvedModifier[], where: unknown): (keyof ElementValues)[] | null {
  const text = JSON.stringify([where ?? 0, children.map(function strip(c): unknown { return [c.params, c.children.map(strip)]; })]);
  if (/\b(smooth|spring)\(/.test(text) || text.includes('random(')) return null;
  return [...new Set([...text.matchAll(/element\.([a-z]+)/g)].map((m) => m[1] as keyof ElementValues))];
}
/** A nested effect's parameters worked out for an element (and its own children's). */
interface EvaluatedEffect { params: Record<string, unknown>; children: ResolvedModifier[] }

/** An element of a drawing (a Clone copy, a letter, a tile…): its shapes, its copy number and what formulas read of it. */
export interface DrawingElement {
  key: number;
  shapes: Shape[];
  element: ElementValues;
  /** The box around its shapes. */
  box: Bounds;
}

/**
 * The elements of a drawing, in order: by copy number when there are any, else one shape each (as in Step). With
 * what formulas read of each (`element.*`); `seed` is behind `element.random`.
 */
/** Each shape's box, kept while the shape is alive (the same copy frame after frame: no new walk over its points). */
const shapeBoxes = new WeakMap<Shape, Bounds>();
function boxOf(viewBox: Geometry['viewBox'], shapes: Shape[]): Bounds {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of shapes) {
    let b = shapeBoxes.get(s);
    if (!b) { b = bounds({ viewBox, shapes: [s] }); shapeBoxes.set(s, b); }
    if (!(b.width >= 0)) continue;
    x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.width); y1 = Math.max(y1, b.y + b.height);
  }
  return x0 <= x1 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : bounds({ viewBox, shapes: [] });
}

export function elementsOf(geo: Geometry, seed: number): DrawingElement[] {
  const tagged = geo.shapes.some((s) => s.clone !== undefined);
  const byKey = new Map<number, Shape[]>();
  geo.shapes.forEach((s, i) => {
    const key = tagged ? (s.clone ?? -1) : i;
    if (key < 0) return;
    const list = byKey.get(key);
    if (list) list.push(s); else byKey.set(key, [s]);
  });
  const parts = [...byKey].sort((a, b) => a[0] - b[0]);

  // Where each element is: its box and centre, its grid cell. Distance is from the centre of all of them.
  const boxes = parts.map(([, shapes]) => boxOf(geo.viewBox, shapes));
  const centres = boxes.map((b) => [b.x + b.width / 2, b.y + b.height / 2] as const);
  let mx = 0, my = 0, far = 0, rows = 0, cols = 0;
  for (const c of centres) { mx += c[0]; my += c[1]; }
  mx /= centres.length || 1;
  my /= centres.length || 1;
  for (const c of centres) far = Math.max(far, Math.hypot(c[0] - mx, c[1] - my));
  // Its cell and span: of its first shape that says so.
  const cells = parts.map(([, shapes]) => {
    let row: number | undefined, column: number | undefined, span: number | undefined, ring: number | undefined, life: Shape['life'], gesture: Shape['gesture'];
    for (const s of shapes) {
      row ??= s.gridRow;
      column ??= s.gridColumn;
      span ??= s.gridSpan;
      ring ??= s.cloneRing;
      life ??= s.life;
      gesture ??= s.gesture;
    }
    if (row !== undefined) rows = Math.max(rows, row + 1);
    if (column !== undefined) cols = Math.max(cols, column + 1);
    return { row, column, span: span ?? 1, ring: ring ?? 0, life, gesture };
  });

  return parts.map(([key, shapes], index) => {
    const { row, column, span, ring, life, gesture } = cells[index]!;
    const along = parts.length > 1 ? index / (parts.length - 1) : 0.5;
    const grid = row !== undefined && column !== undefined;
    const [cx, cy] = centres[index]!;
    return {
      key,
      shapes,
      element: {
        index,
        count: parts.length,
        row: row ?? 0,
        column: column ?? 0,
        u: grid ? (cols > 1 ? column! / (cols - 1) : 0.5) : along,
        v: grid ? (rows > 1 ? row! / (rows - 1) : 0.5) : along,
        distance: far > 0 ? Math.hypot(cx - mx, cy - my) / far : 0,
        random: rng(seed * 7919 + index + 1)(),
        span,
        ring,
        x: cx,
        y: cy,
        alive: life?.alive ?? 0,
        age: life?.age ?? 0,
        species: life?.species ?? 0,
        state: life?.state ?? 0,
        speed: gesture?.speed ?? 0,
        pressure: gesture?.pressure ?? 0,
        time: gesture?.time ?? 0,
      },
      box: boxes[index]!,
    };
  });
}

/**
 * Runs `visit` on every element of the drawing (see `elementsOf`) and puts the results back in order, each
 * keeping its element number. Shared by Each and Event.
 */
export function perElement(geo: Geometry, seed: number, visit: (part: Geometry, element: ElementValues, key: number, box: Bounds) => Geometry, pieces = false): Geometry {
  const tagged = geo.shapes.some((s) => s.clone !== undefined);
  // Each element's shapes come back where the element was drawn (Echo puts its higher numbers behind).
  const first = new Map<number, number>();
  geo.shapes.forEach((s, i) => { const k = tagged ? (s.clone ?? -1) : i; if (!first.has(k)) first.set(k, i); });
  const done: { at: number; shapes: Shape[] }[] = [];
  // Numbers no element has, for the pieces (see below).
  let fresh = 1 + geo.shapes.reduce((most, s) => Math.max(most, s.clone ?? -1), -1);
  let inner = geo.inner, broken = false;
  const said = new Map((geo.diagnostics ?? []).map((d) => [`${d.code}|${d.effectId}`, d]));
  for (const { key, shapes, element, box } of elementsOf(geo, seed)) {
    const out: Shape[] = [];
    done.push({ at: first.get(key) ?? 0, shapes: out });
    // A copy made of elements (a group's children…) shows them as its elements; they go back to parts after.
    const whole = shapes.some((s) => s.part !== undefined);
    const inside = whole ? shapes.map((s) => ({ ...s, clone: s.part ?? 0 })) : shapes;
    const part = visit({ viewBox: geo.viewBox, shapes: inside }, element, key, box);
    for (const d of part.diagnostics ?? []) said.set(`${d.code}|${d.effectId}`, d);
    const own = pieces ? new Set(part.shapes.map((s) => s.clone)) : null;
    if (own && own.size > new Set(inside.map((s) => s.clone)).size) {
      // Broken into elements of its own (Voronoi, Crack, Clone…): they are the elements from here on.
      broken = true;
      const numbers = new Map([...own].map((clone) => [clone, fresh++]));
      for (const s of part.shapes) out.push({ ...s, clone: numbers.get(s.clone)!, part: undefined });
      continue;
    }
    for (const s of part.shapes) {
      if (!tagged) out.push(s);
      else if (whole) out.push({ ...s, clone: key, ...(s.clone !== undefined ? { part: s.clone } : {}) });
      else out.push({ ...s, clone: key });
    }
    if (part.inner) inner = { ...inner, ...part.inner };
  }
  const out = done.sort((a, b) => a.at - b.at).flatMap((d) => d.shapes);
  if (broken) {
    // All numbered again, in the order of the elements they come from, the whole ones among them.
    const numbers = new Map<number | Shape, number>();
    const next = (id: number | Shape) => { let n = numbers.get(id); if (n === undefined) numbers.set(id, (n = numbers.size)); return n; };
    out.forEach((s, i) => { if (!tagged || (s.clone ?? -1) >= 0) out[i] = { ...s, clone: next(s.clone ?? s) }; });
  }
  const untouched = tagged ? geo.shapes.filter((s) => (s.clone ?? -1) < 0) : [];
  return { viewBox: geo.viewBox, shapes: [...out, ...untouched], ...(inner ? { inner } : {}), ...(said.size ? { diagnostics: [...said.values()] } : {}) };
}

/** The context of the nested effect at `i`: what follows it there, then what follows its container. */
export const followed = (local: ModifierContext, children: readonly ResolvedModifier[], i: number, ctx: ModifierContext): ModifierContext =>
  (ctx.following ? { ...local, following: [...children.slice(i + 1).map((c) => c.def.type), ...ctx.following] } : local);

/** One nested effect on one element: its formulas evaluated for that element (and its own children's too). */
export function applyFor(c: ResolvedModifier, part: Geometry, element: ElementValues, ctx: ModifierContext, expressions: unknown, event?: EventValues, memo?: { cache: Map<string, EvaluatedEffect>; key: string }): Geometry {
  let done = memo?.cache.get(memo.key);
  if (!done) {
    done = { params: evaluateForElement(c.params, element, expressions, event), children: c.children.map((k) => ({ ...k, params: evaluateForElement(k.params, element, expressions, event) })) };
    memo?.cache.set(memo.key, done);
  }
  return c.def.apply(part, done.params, { ...ctx, children: done.children });
}

/**
 * Each › Shape: rebuilds each copy of a shape object with other values for the shape's own parameters (names as in
 * the scene: `innerRadius`, `radius`…). The new copy goes where the Clone put the old one, with its style. Only for
 * shape objects, and for copies a Clone placed (their placement travels with them). In a Field, Range or Stagger
 * each copy goes only as far as its weight from the shape's own values to these.
 */
export const shapevalues = defineModifier({
  type: 'shapevalues',
  label: 'Shape',
  kind: 'deformer',
  freeParams: true,
  params: {},
  apply(geo, p, ctx) {
    const over: Record<string, number> = {};
    for (const [key, value] of Object.entries(p as Record<string, unknown>)) if (typeof value === 'number' && Number.isFinite(value)) over[key] = value;
    const placed = geo.shapes[0]?.materialTransform;
    if (!ctx.rebuild || !placed || !Object.keys(over).length) return geo;
    // In a Field, Range or Stagger: only as far as its weight from the shape's own values. After another Shape:
    // from the values that one gave the copy, which it keeps.
    const from = geo.shapes[0]?.shapeValues ?? {};
    const rebuilt = ctx.rebuild(over, ctx.weight ?? 1, from);
    if (!rebuilt) return geo;
    // As a Clone's copies: one drawing (kept, see document.ts) through a matrix, so those with the same values are one
    // draw and nothing is built per copy.
    if (rebuilt.shapes.length === geo.shapes.length) {
      const values = rebuilt.shapes[0]?.shapeValues ?? { ...from, ...over }, matrix = placed as Mat;
      return { viewBox: geo.viewBox, shapes: geo.shapes.map((s, i) => {
        const rest: Record<string, unknown> = {};
        for (const key of Object.keys(s)) if (key !== 'subpaths') rest[key] = (s as unknown as Record<string, unknown>)[key];
        const source = rebuilt.shapes[i]!.subpaths;
        return placedCopy({ ...(rest as Omit<Shape, 'subpaths'>), instance: { source, matrix }, shapeValues: values }, source, matrix, true);
      }) };
    }
    const [a, b, c, d, e, f] = placed;
    const moved = mapPoints(rebuilt, ([x, y]) => [a * x + c * y + e, b * x + d * y + f]);
    // (Another number of shapes than it had: the rebuilt ones.)
    const values = rebuilt.shapes[0]?.shapeValues ?? { ...from, ...over };
    const shapes = moved.shapes.map((s) => ({ ...geo.shapes[0]!, ...s, subpaths: s.subpaths, shapeValues: values }));
    return { viewBox: geo.viewBox, shapes };
  },
});
