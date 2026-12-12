import type { Geometry, Shape } from '../geometry';
import { defineModifier, type ModifierContext } from '../modifier';
import { evaluateForElement } from '../expression';
import { elementsOf } from './each';

/** A formula of element.* worked out for every element (or, written as a number, the same for all). */
function valuesOf(geo: Geometry, param: string, fixed: number, seed: number, ctx: ModifierContext): Map<number, number> {
  const own = ctx.perElement?.[param];
  const out = new Map<number, number>();
  for (const { key, element } of elementsOf(geo, seed)) {
    out.set(key, own !== undefined ? Number(evaluateForElement({ [param]: own }, element, ctx.expressions)[param]) : fixed);
  }
  return out;
}

/** An element's key, as elementsOf numbers them: its Clone copy (or piece) number, or its shape's index. */
const keyed = (geo: Geometry) => {
  const tagged = geo.shapes.some((s) => s.clone !== undefined);
  return (s: Shape, i: number) => (tagged ? (s.clone ?? -1) : i);
};

/**
 * Keep: leaves only the elements (Clone copies, letters, pieces, tiles…) where its Where formula gives more than 0,
 * e.g. `1 - step(0.7, element.distance)` cuts a grid to a disc. The others are gone for what follows (counted out
 * of element.index and count), unlike Each's Where, which only leaves them out of its own effects.
 */
export const keep = defineModifier({
  type: 'keep',
  label: 'Keep',
  kind: 'deformer',
  params: {
    where: { type: 'number', default: 1, step: 1, label: 'Where' },
    seed: { type: 'seed', default: 1, label: 'Random seed' },
  },
  apply(geo, p, ctx) {
    const values = valuesOf(geo, 'where', p.where, p.seed, ctx);
    const keyOf = keyed(geo);
    // Shapes that are no element (untagged among tagged ones) stay.
    const shapes = geo.shapes.filter((s, i) => { const k = keyOf(s, i); return k < 0 || (values.get(k) ?? 1) > 0; });
    return shapes.length === geo.shapes.length ? geo : { ...geo, shapes };
  },
});

/**
 * Sort: draws the elements in the order of its By formula, the highest in front (Reverse: the lowest), e.g.
 * `element.y` (lower ones in front) or `-element.distance` (the middle in front). Equal values keep their order.
 * The elements are numbered again in that order, so what follows (Each's element.index) sees it too.
 */
export const sort = defineModifier({
  type: 'sort',
  label: 'Sort',
  kind: 'deformer',
  params: {
    by: { type: 'number', default: 0, step: 0.01, label: 'By' },
    reverse: { type: 'boolean', default: false, label: 'Reverse', animatable: false },
    seed: { type: 'seed', default: 1, label: 'Random seed' },
  },
  apply(geo, p, ctx) {
    const values = valuesOf(geo, 'by', p.by, p.seed, ctx);
    if (values.size < 2) return geo;
    const keyOf = keyed(geo);
    const tagged = geo.shapes.some((s) => s.clone !== undefined);
    // Each element's shapes together, in the order they come; shapes that are no element go behind, as they were.
    const groups = new Map<number, Shape[]>();
    const loose: Shape[] = [];
    geo.shapes.forEach((s, i) => {
      const k = keyOf(s, i);
      if (k < 0) { loose.push(s); return; }
      const list = groups.get(k);
      if (list) list.push(s); else groups.set(k, [s]);
    });
    const sign = p.reverse ? -1 : 1;
    const order = [...groups.keys()].map((k, at) => ({ k, at, v: values.get(k) ?? 0 }));
    // Drawn later is drawn in front: ascending, so the highest ends up on top.
    order.sort((a, b) => sign * ((Number.isFinite(a.v) ? a.v : 0) - (Number.isFinite(b.v) ? b.v : 0)) || a.at - b.at);
    const shapes: Shape[] = [...loose];
    order.forEach(({ k }, n) => {
      for (const s of groups.get(k)!) shapes.push(tagged ? { ...s, clone: n } : s);
    });
    return { ...geo, shapes };
  },
});
