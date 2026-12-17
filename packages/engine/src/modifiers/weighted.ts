import { bounds, withTags, type Geometry, type Shape } from '../geometry';
import { fallTogether, type Fall } from './gravity';
import { weightParams, type FieldPatch, type ModifierContext } from '../modifier';

/**
 * Applies the nested effects to each element with a weight from 0 to 1 (Range, Field). With weight 0 the
 * element stays as it was; with 1, it gets the full effects. Fractions are measured on each one's box.
 */
export function applyWeighted(
  geo: Geometry,
  ctx: ModifierContext,
  keyOf: (s: Shape, i: number) => number,
  weightOf: (key: number, index: number, count: number, part: Geometry) => number,
  amount: number,
  /** Weight range: Range and Field go from 0 to 1; Stagger lets it overshoot (back, elastic curves). */
  limits: [number, number] = [0, 1],
  selectionId?: string,
  /** Leave each element's weight beside the shapes (`Geometry.weights`), for a Field after this one to blend with. */
  carry = false,
  /** The same weights as a rule a renderer can work out itself (see ModifierContext.weigh). */
  patches?: readonly FieldPatch[],
  /** What the weights depend on, when they are the same for the same drawing while it is: what comes before a nested Gravity is then kept. */
  still?: string,
): Geometry {
  const children = ctx.children.filter((c) => c.enabled);
  if (!children.length && !selectionId && !carry) return geo;
  // A renderer that draws the copies itself only needs their weights.
  if (ctx.weigh && children.length) {
    const made = ctx.weigh(geo, ctx, keyOf, weightOf, amount, limits, () => applyWeighted(geo, { ...ctx, weigh: undefined }, keyOf, weightOf, amount, limits, selectionId, carry, undefined, still), patches);
    if (made) return made;
  }
  // Nothing nested, nothing made: the drawing itself goes on (the same object, so what comes after keeps what it
  // knows of it), with its weights kept beside it, worked out when the Field after it asks for them.
  if (carry && !children.length && !selectionId) {
    const id = ctx.id ?? '';
    let under = carried.get(geo);
    while (under && under.by === id) under = under.under;
    let weights: Map<Shape, number> | undefined;
    carried.set(geo, { by: id, weights: () => (weights ??= weigh(geo, keyOf, weightOf, amount, limits)), ...(patches ? { patches } : {}), ...(under ? { under } : {}) });
    return geo;
  }
  const { byKey, keys } = grouped(geo, keyOf);
  // (Each element's shapes as they come out; drawn below in the drawing's own order, so what is not an element,
  // as a container behind copies, stays where it was.)
  const made = new Map<number, Shape[]>();
  let out: Shape[] = [];
  const weights = carry ? new Map<Shape, number>() : null;
  let inner = geo.inner;
  // A nested Gravity drops them all in one world: the effects go one after another, each on every element.
  // Before it, while nothing moves but time, they give what they gave: the fall alone is worked out each frame.
  const until = children.findIndex((c) => c.def.type === 'gravity'), first = children.slice(0, Math.max(0, until));
  const stillKey = still !== undefined && until >= 0 && first.every((c) => STILL.has(c.def.type)) ? JSON.stringify([still, amount, limits, ctx.bounds, first.map((c) => [c.id, c.def.type, c.params])]) : undefined;
  const known = stillKey !== undefined ? held.get(geo) : undefined, same = known?.key === stillKey ? known : undefined;
  const weighted = keys.map((key, index) => {
    if (same) return { ...same.items[index]! };
    const own = byKey.get(key)!, part: Geometry = { viewBox: geo.viewBox, shapes: own };
    return { key, own, part, w: Math.max(limits[0], Math.min(limits[1], weightOf(key, index, keys.length, part))) * amount };
  });
  const acted = weighted.map((item, index) => ({ item, index })).filter(({ item }) => Math.abs(item.w) > 1e-6);
  const locals = acted.map(({ item, index }): ModifierContext => ({ ...ctx, bounds: bounds(item.part), whole: ctx.whole ?? ctx.bounds, children: [], weight: item.w, element: { index, count: keys.length } }));
  const drop: Fall = same?.drop ?? {};
  children.forEach((c, at) => {
    if (same && at < until) return;
    if (at === until && !same && stillKey !== undefined) held.set(geo, { key: stillKey, items: weighted.map((item) => ({ ...item })), drop });
    if (c.def.type === 'gravity') {
      const falling = acted.filter(({ item }) => item.part.shapes.length);
      if (falling.length) fallTogether(falling.map(({ item }) => ({ geo: item.part, weight: item.w })), c.params, { ...ctx, id: c.id, baked: c.baked }, at === until ? drop : {}).forEach((part, i) => { falling[i]!.item.part = part; });
    } else acted.forEach(({ item }, i) => { item.part = c.def.apply(item.part, weightParams(c.def.params, c.params, item.w), { ...locals[i]!, id: c.id, children: c.children }); });
  });
  weighted.forEach(({ key, own, part, w }) => {
    // Nothing to apply (no weight, or nothing nested): the element stays as it is, the very same shapes.
    if (Math.abs(w) > 1e-6 && (children.length || selectionId)) {
      // What comes out keeps its element (and its word and line tags).
      const tag = own[0]!;
      const commonSelections = (tag.rangeSelections ?? []).filter((id) => own.every((s) => s.rangeSelections?.includes(id)));
      out = [];
      made.set(key, out);
      const from = out.length;
      out.push(...part.shapes.map((s) => (!selectionId && (s === tag || (own.length === 1 && s.clone !== undefined && s.clone === tag.clone && s.word === tag.word && s.line === tag.line && s.gridRow === tag.gridRow && s.gridColumn === tag.gridColumn && s.gridSpan === tag.gridSpan && s.cloneRing === tag.cloneRing && s.gesture === tag.gesture)) ? s : withTags(s, { clone: s.clone ?? tag.clone, word: s.word ?? tag.word, line: s.line ?? tag.line, gridRow: s.gridRow ?? tag.gridRow, gridColumn: s.gridColumn ?? tag.gridColumn, gridSpan: s.gridSpan ?? tag.gridSpan, cloneRing: s.cloneRing ?? tag.cloneRing, gesture: s.gesture ?? tag.gesture,
        ...(selectionId ? { rangeSelections: [...new Set([...(s.rangeSelections ?? commonSelections), selectionId])] } : {}),
      }))));
      if (weights) for (let i = from; i < out.length; i++) weights.set(out[i]!, w);
      if (part.inner) inner = { ...inner, ...part.inner };
    } else {
      made.set(key, own);
      if (weights) for (const s of own) weights.set(s, w);
    }
  });
  out = [];
  const drawn = new Set<number>();
  geo.shapes.forEach((s, i) => {
    const key = keyOf(s, i);
    if (key < 0) { out.push(s); return; }
    if (drawn.has(key)) return;
    drawn.add(key);
    out.push(...made.get(key)!);
  });
  return { viewBox: geo.viewBox, shapes: out, ...(inner ? { inner } : {}), ...(weights ? { weights } : {}) };
}

/** Effects that give the same for the same element and values (no clock, no other objects): kept before a Gravity. */
const STILL = new Set(['transform', 'rotate3d', 'shapevalues', 'opacity', 'color', 'tint', 'shear', 'spherize', 'twist', 'bend', 'taper', 'noise']);
interface Item { key: number; own: Shape[]; part: Geometry; w: number }
const held = new WeakMap<Geometry, { key: string; items: Item[]; drop: Fall }>();

/** Each element's shapes, grouped in one pass (thousands of copies: not a scan of them all per element), and their order. */
function grouped(geo: Geometry, keyOf: (s: Shape, i: number) => number): { byKey: Map<number, Shape[]>; keys: number[] } {
  const byKey = new Map<number, Shape[]>();
  geo.shapes.forEach((s, i) => {
    const key = keyOf(s, i);
    if (key < 0) return;
    const list = byKey.get(key);
    if (list) list.push(s); else byKey.set(key, [s]);
  });
  return { byKey, keys: [...byKey.keys()].sort((a, b) => a - b) };
}

/** The weight of every element's shapes. */
function weigh(geo: Geometry, keyOf: (s: Shape, i: number) => number, weightOf: (key: number, index: number, count: number, part: Geometry) => number, amount: number, limits: [number, number]): Map<Shape, number> {
  const { byKey, keys } = grouped(geo, keyOf), weights = new Map<Shape, number>();
  keys.forEach((key, index) => {
    const own = byKey.get(key)!;
    const w = Math.max(limits[0], Math.min(limits[1], weightOf(key, index, keys.length, { viewBox: geo.viewBox, shapes: own }))) * amount;
    for (const s of own) weights.set(s, w);
  });
  return weights;
}

/** The weights a Field with nothing nested left beside a drawing it returned as it was, and those under them. */
interface Carried extends Before { by: string; under?: Carried }
/** What the Field before left: each shape's weight, and the rule they follow when it is one. */
export interface Before { weights(): Map<Shape, number>; patches?: readonly FieldPatch[] }
const carried = new WeakMap<Geometry, Carried>();

/** The weights the Field before `id` gave this drawing's shapes (not `id`'s own from an earlier frame). */
export function weightsBefore(geo: Geometry, id: string | undefined): Before | undefined {
  let entry = carried.get(geo);
  while (entry && entry.by === (id ?? '')) entry = entry.under;
  if (entry) return entry;
  const { weights } = geo;
  return weights && { weights: () => weights };
}

/** Elements: copies or letters (clone); without them, each shape. By words or lines, if the text tags them. */
export function keyFor(geo: Geometry, unit: string): (s: Shape, i: number) => number {
  if (unit === 'rows') return (s) => s.gridRow ?? -1;
  if (unit === 'columns') return (s) => s.gridColumn ?? -1;
  const has = (f: 'word' | 'line') => geo.shapes.some((s) => s[f] !== undefined);
  if (unit === 'words' && has('word')) return (s) => s.word ?? -1;
  if (unit === 'lines' && has('line')) return (s) => s.line ?? -1;
  const tagged = geo.shapes.some((s) => s.clone !== undefined);
  return (s, i) => (tagged ? (s.clone ?? -1) : i);
}

export const smooth = (x: number) => x * x * (3 - 2 * x);
