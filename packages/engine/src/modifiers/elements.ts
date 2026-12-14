import { bounds, mapPoints, type Geometry, type Shape } from '../geometry';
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

/**
 * Release: lets the elements (Clone copies, letters, pieces, Object Fill's copies…) out one after another, Rate a
 * second from Start, in their order; the ones not out yet are not there for what follows. Each comes out Above (its
 * centre Height px over the drawing's top, straight over its place), from a Point of the drawing's box (Spread px
 * apart across), or in place. A Gravity or Physics after it takes each one from where it comes out: a container
 * filled as poured.
 */
export const release = defineModifier({
  type: 'release',
  label: 'Release',
  kind: 'deformer',
  params: {
    rate: { type: 'number', default: 6, min: 0.1, max: 200, step: 0.1, unit: '/s', label: 'Rate' },
    start: { type: 'number', default: 0, min: 0, step: 0.05, unit: 's', label: 'Start' },
    from: { type: 'enum', default: 'above', options: ['above', 'point', 'place'] as const, label: 'From', animatable: false },
    height: { type: 'number', default: 100, min: 0, max: 5000, step: 1, unit: 'px', label: 'Height', showIf: { from: ['above'] } },
    point: { type: 'point', default: [0.5, 0], unit: 'fraction', label: 'Point', showIf: { from: ['point'] } },
    spread: { type: 'number', default: 0, min: 0, max: 2000, step: 1, unit: 'px', label: 'Spread', showIf: { from: ['point'] } },
    time: { type: 'number', default: 0, defaultExpr: 'scene.time', min: 0, step: 0.01, label: 'Time (s)' },
    seed: { type: 'seed', default: 1, label: 'Random seed' },
  },
  apply(geo, p, ctx) {
    const keyOf = keyed(geo);
    // Each element's shapes, in the order the elements come.
    const groups = new Map<number, Shape[]>();
    geo.shapes.forEach((s, i) => {
      const k = keyOf(s, i);
      if (k < 0) return;
      const list = groups.get(k);
      if (list) list.push(s); else groups.set(k, [s]);
    });
    const out = Math.max(0, Math.floor((p.time - p.start) * p.rate) + 1);
    const box = ctx.whole ?? ctx.bounds;
    const moved = new Map<Shape, Shape>();
    const gone = new Set<Shape>();
    let n = 0;
    for (const [k, list] of groups) {
      if (n++ >= out) { for (const s of list) gone.add(s); continue; }
      if (p.from === 'place') continue;
      const b = bounds({ ...geo, shapes: list });
      const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
      let dx = 0, dy = 0;
      if (p.from === 'above') dy = box.y - p.height - cy;
      else {
        const [fx, fy] = Array.isArray(p.point) ? (p.point as [number, number]) : [0.5, 0];
        // (Across Spread, the same for an element every time: k and the seed pick it.)
        const across = p.spread * (hash(k * 7919 + p.seed * 104729) - 0.5);
        dx = box.x + fx * box.width + across - cx; dy = box.y + fy * box.height - cy;
      }
      if (dx || dy) {
        const shifted = mapPoints({ ...geo, shapes: list }, ([x, y]) => [x + dx, y + dy]).shapes;
        list.forEach((s, i) => moved.set(s, shifted[i]!));
      }
    }
    // (Marked as let out: a Physics or Gravity after it gives each a body of its own, born where it comes out.)
    return { ...geo, shapes: geo.shapes.flatMap((s, i) => gone.has(s) ? [] : keyOf(s, i) < 0 ? [s] : [{ ...(moved.get(s) ?? s), released: true }]) };
  },
});

/** 0–1 from an integer, the same every time. */
function hash(n: number): number {
  let h = Math.imul(n | 0, 2654435761) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}
