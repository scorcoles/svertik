import { bounds, mapPoints, type Bounds, type Geometry, type Shape } from '../geometry';
import { defineModifier, type ModifierContext, type ResolvedModifier } from '../modifier';
import { evaluateForElement, type ElementValues, type EventValues } from '../expression';
import { rng } from '../random';

/**
 * Each: applies the effects nested in it to every element separately (Clone copies, letters, tiles…), with
 * formulas that read the element: `element.index`, `count`, `row`, `column`, `u`, `v`, `distance`, `random`, `span`, `x` and `y`.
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
    return perElement(geo, p.seed, (part, element) => {
      const on = where !== undefined ? Number(evaluateForElement({ where }, element, ctx.expressions).where) : p.where;
      if (!(on > 0)) return part;
      const local: ModifierContext = { ...ctx, bounds: bounds(part), whole: ctx.whole ?? ctx.bounds, children: [], element: { index: element.index, count: element.count } };
      children.forEach((c, i) => { part = applyFor(c, part, element, followed(local, children, i, ctx), ctx.expressions); });
      return part;
    });
  },
});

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
  const boxes = parts.map(([, shapes]) => bounds({ viewBox: geo.viewBox, shapes }));
  const centres = boxes.map((b) => [b.x + b.width / 2, b.y + b.height / 2] as const);
  let mx = 0, my = 0, far = 0, rows = 0, cols = 0;
  for (const c of centres) { mx += c[0]; my += c[1]; }
  mx /= centres.length || 1;
  my /= centres.length || 1;
  for (const c of centres) far = Math.max(far, Math.hypot(c[0] - mx, c[1] - my));
  // Its cell and span: of its first shape that says so.
  const cells = parts.map(([, shapes]) => {
    let row: number | undefined, column: number | undefined, span: number | undefined;
    for (const s of shapes) {
      row ??= s.gridRow;
      column ??= s.gridColumn;
      span ??= s.gridSpan;
    }
    if (row !== undefined) rows = Math.max(rows, row + 1);
    if (column !== undefined) cols = Math.max(cols, column + 1);
    return { row, column, span: span ?? 1 };
  });

  return parts.map(([key, shapes], index) => {
    const { row, column, span } = cells[index]!;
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
        x: cx,
        y: cy,
      },
      box: boxes[index]!,
    };
  });
}

/**
 * Runs `visit` on every element of the drawing (see `elementsOf`) and puts the results back in order, each
 * keeping its element number. Shared by Each and Event.
 */
export function perElement(geo: Geometry, seed: number, visit: (part: Geometry, element: ElementValues, key: number) => Geometry): Geometry {
  const tagged = geo.shapes.some((s) => s.clone !== undefined);
  const out: Shape[] = [];
  let inner = geo.inner;
  for (const { key, shapes, element } of elementsOf(geo, seed)) {
    // A copy made of elements (a group's children…) shows them as its elements; they go back to parts after.
    const whole = shapes.some((s) => s.part !== undefined);
    const inside = whole ? shapes.map((s) => ({ ...s, clone: s.part ?? 0 })) : shapes;
    const part = visit({ viewBox: geo.viewBox, shapes: inside }, element, key);
    for (const s of part.shapes) {
      if (!tagged) out.push(s);
      else if (whole) out.push({ ...s, clone: key, ...(s.clone !== undefined ? { part: s.clone } : {}) });
      else out.push({ ...s, clone: key });
    }
    if (part.inner) inner = { ...inner, ...part.inner };
  }
  const untouched = tagged ? geo.shapes.filter((s) => (s.clone ?? -1) < 0) : [];
  return { viewBox: geo.viewBox, shapes: [...out, ...untouched], ...(inner ? { inner } : {}) };
}

/** The context of the nested effect at `i`: what follows it there, then what follows its container. */
export const followed = (local: ModifierContext, children: readonly ResolvedModifier[], i: number, ctx: ModifierContext): ModifierContext =>
  (ctx.following ? { ...local, following: [...children.slice(i + 1).map((c) => c.def.type), ...ctx.following] } : local);

/** One nested effect on one element: its formulas evaluated for that element (and its own children's too). */
export function applyFor(c: ResolvedModifier, part: Geometry, element: ElementValues, ctx: ModifierContext, expressions: unknown, event?: EventValues): Geometry {
  const params = evaluateForElement(c.params, element, expressions, event);
  const children = c.children.map((k) => ({ ...k, params: evaluateForElement(k.params, element, expressions, event) }));
  return c.def.apply(part, params, { ...ctx, children });
}

/**
 * Each › Shape: rebuilds each copy of a shape object with other values for the shape's own parameters (names as in
 * the scene: `innerRadius`, `radius`…). The new copy goes where the Clone put the old one, with its style. Only for
 * shape objects, and for copies a Clone placed (their placement travels with them).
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
    const rebuilt = ctx.rebuild(over);
    if (!rebuilt) return geo;
    const [a, b, c, d, e, f] = placed;
    const moved = mapPoints(rebuilt, ([x, y]) => [a * x + c * y + e, b * x + d * y + f]);
    // Same number of shapes: keep each one's style and tags, with the new outline. Otherwise, the rebuilt ones.
    const shapes = moved.shapes.length === geo.shapes.length
      ? geo.shapes.map((s, i) => ({ ...s, subpaths: moved.shapes[i]!.subpaths }))
      : moved.shapes.map((s) => ({ ...geo.shapes[0]!, ...s, subpaths: s.subpaths }));
    return { viewBox: geo.viewBox, shapes };
  },
});
