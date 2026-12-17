import { bounds, mapPoints, movePlacedCopy, withTags, type Geometry, type Shape } from '../geometry';
import { areaOf, plan, vesselOf, wallsOf, type Spot, type Vessel } from './vessel';
import { defineModifier, type ModifierContext } from '../modifier';
import { evaluateForElement } from '../expression';
import { elementsOf } from './each';
import { rng } from '../random';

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
 * of element.index and count), unlike Each's Where, which only leaves them out of its own effects. Nested in a
 * Range, Field or Stagger, only a share of the elements it leaves out go, as large as each one's weight (picked at
 * random by its Seed): Where 0 in a Field › Image thins the elements out where the picture is bright.
 */
export const keep = defineModifier({
  type: 'keep',
  label: 'Keep',
  kind: 'deformer',
  params: {
    where: { type: 'number', default: 1, step: 1, label: 'Where', ramp: false },
    seed: { type: 'seed', default: 1, label: 'Random seed' },
  },
  apply(geo, p, ctx) {
    const values = valuesOf(geo, 'where', p.where, p.seed, ctx);
    const keyOf = keyed(geo);
    // Under a weight (nested in a Range, Field or Stagger), each one it leaves out goes only if its draw falls under it.
    const w = ctx.weight;
    // (Its draw by its place among the effector's elements: here it is alone in the drawing.)
    const goes = (k: number) => w === undefined || rng((p.seed | 0) * 7919 + (ctx.element?.index ?? k) + 1)() < Math.abs(w);
    // Shapes that are no element (untagged among tagged ones) stay.
    const shapes = geo.shapes.filter((s, i) => { const k = keyOf(s, i); return k < 0 || (values.get(k) ?? 1) > 0 || !goes(k); });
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
 * apart across), in place, or Into other drawings: inside them, over what has gone in already, until they are full.
 * A Gravity or Physics after it takes each one from where it comes out (and keeps it inside the drawing it went into):
 * a container filled as poured.
 */
export const release = defineModifier({
  type: 'release',
  label: 'Release',
  kind: 'deformer',
  params: {
    rate: { type: 'number', default: 6, min: 0.1, max: 200, step: 0.1, unit: '/s', label: 'Rate' },
    start: { type: 'number', default: 0, min: 0, step: 0.05, unit: 's', label: 'Start' },
    from: { type: 'enum', default: 'above', options: ['above', 'point', 'place', 'into'] as const, label: 'From', animatable: false },
    into: { type: 'nodes', default: [], label: 'Into', animatable: false, random: false, showIf: { from: ['into'] } },
    fill: { type: 'number', display: 'percent', default: 1, min: 0.05, max: 1.2, step: 0.01, label: 'Fill', ramp: false, showIf: { from: ['into'] } },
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
    if (p.from === 'into') {
      const poured = pouredInto(geo, groups, p.into as string[], p.fill, p.seed, ctx);
      if (!poured) return geo;
      let n = 0;
      const shown = new Set([...groups.keys()].filter(() => n++ < out));
      return { ...geo, shapes: geo.shapes.flatMap((s, i) => { const k = keyOf(s, i); return k < 0 ? [s] : shown.has(k) ? poured.get(s) ?? [] : []; }) };
    }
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

/** The vessels and walls of the drawings last poured into, by what they look like; and each input's pieces, as planned. */
const vessels = new Map<string, { vessels: Vessel[]; walls: Geometry } | null>();
const poured = new WeakMap<Geometry, { key: string; shapes: Map<Shape, Shape> }>();

/** Each shape where it comes out into `ids` (the ones with no room left are missing); null when there is nothing to pour into. */
function pouredInto(geo: Geometry, groups: Map<number, Shape[]>, ids: string[], fill: number, seed: number, ctx: ModifierContext): Map<Shape, Shape> | null {
  const list = [...new Set(ids)];
  const looks = list.map((id) => ctx.target?.fingerprint?.(id));
  const drawn = () => list.flatMap((id) => { const g = ctx.target?.(id); return g?.shapes.length ? [g] : []; });
  const key = looks.every((v) => v !== undefined) ? `${list.join()}|${looks.join()}` : '';
  let into = key ? vessels.get(key) : undefined;
  if (into === undefined) {
    const drawings = drawn(), found = drawings.map(vesselOf).filter((v): v is Vessel => !!v), walls = found.length ? wallsOf(drawings) : null;
    into = walls ? { vessels: found, walls } : null;
    if (key) { if (vessels.size > 32) vessels.delete(vessels.keys().next().value!); vessels.set(key, into); }
  }
  if (!into) return null;
  const { walls } = into, full = `${key}|${fill}|${seed}`;
  const had = key ? poured.get(geo) : undefined;
  if (had?.key === full) return had.shapes;
  const elements = [...groups.values()];
  const pieces = elements.map((shapes) => { const b = bounds({ ...geo, shapes }); return { x: b.x + b.width / 2, y: b.y + b.height / 2, reach: Math.max(b.width, b.height) / 2, area: areaOf(shapes) }; });
  const spots: Spot[] = plan(into.vessels, pieces, fill, (n) => hash(n + 1 + seed * 104729));
  const shapes = new Map<Shape, Shape>();
  elements.forEach((own, i) => {
    const spot = spots[i], { x, y } = pieces[i]!;
    if (!spot) return;
    const k = spot.scale, dx = spot.x - x * k, dy = spot.y - y * k;
    for (const s of own) shapes.set(s, withTags(movePlacedCopy(s, [k, 0, 0, k, dx, dy]) ?? mapPoints({ ...geo, shapes: [s] }, ([a, b]) => [a * k + dx, b * k + dy]).shapes[0]!, { released: true, walls }));
  });
  if (key) poured.set(geo, { key: full, shapes });
  return shapes;
}

/** 0–1 from an integer, the same every time. */
function hash(n: number): number {
  let h = Math.imul(n | 0, 2654435761) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}
