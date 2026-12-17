import { contoursOf, crossingsOf, cutContour, sealed } from '../crossings';
import { bounds, cubicAt, flatten, insidePolygons, mapPoints, movePlacedCopy, placeInstance, subdivide, type Bounds, type Cubic, type Geometry, type Shape, type SubPath, type Vec2 } from '../geometry';
import { areaWithin, type Area } from './area';
import { apply as at, invert, multiply, type Mat } from '../matrix';
import { defineModifier, type ModifierContext } from '../modifier';
import { through } from './through';
import { smooth } from './weighted';

const side = (a: Vec2, b: Vec2): Cubic => ({ c1: [a[0] + (b[0] - a[0]) / 3, a[1] + (b[1] - a[1]) / 3], c2: [a[0] + ((b[0] - a[0]) * 2) / 3, a[1] + ((b[1] - a[1]) * 2) / 3], p: b });

/** A lens's area, with how far its points are from its outline known up to `reach`. */
const areaOf = (lens: Geometry, reach: number): Area => areaWithin(contoursOf(lens).map((sp) => ({ points: flatten(sp, 16), closed: true })), bounds(lens), reach);

/** The matrix the nested effects are for a drawing in `box`, when they only place it (Transforms); null otherwise. */
function placingOf(box: Bounds, geo: Geometry, ctx: ModifierContext): Mat | null {
  if (ctx.children.some((c) => c.enabled && c.def.kind === 'deformer' && c.def.type !== 'transform')) return null;
  const size = Math.max(box.width, box.height, 1), x = box.x, y = box.y;
  const to = through([[x, y], [x + size, y], [x, y + size]], box, geo, ctx);
  if (!to) return null;
  const [o, u, v] = to as [Vec2, Vec2, Vec2];
  const a = (u[0] - o[0]) / size, b = (u[1] - o[1]) / size, c = (v[0] - o[0]) / size, d = (v[1] - o[1]) / size;
  return [a, b, c, d, o[0] - a * x - c * y, o[1] - b * x - d * y];
}
/** So much of a matrix: each point that far along the straight way to where it takes it. */
const partOf = (m: Mat, w: number): Mat => [1 + (m[0] - 1) * w, m[1] * w, m[2] * w, 1 + (m[3] - 1) * w, m[4] * w, m[5] * w];
/** A shape moved as a whole: a copy stays a copy, its points not even made. */
const placed = (shape: Shape, m: Mat): Shape => movePlacedCopy(shape, m) ?? mapPoints({ viewBox: [0, 0, 0, 0], shapes: [placeInstance(shape, m)] }, (q) => at(m, q) as Vec2).shapes[0]!;

/** Act › Each: every element whose centre is inside takes the nested effects as a whole, around itself. */
function bendEach(geo: Geometry, area: Area, there: Mat, softness: number, amount: number, ctx: ModifierContext): Geometry {
  const elements = new Map<number | Shape, number[]>();
  geo.shapes.forEach((shape, i) => { const key = shape.clone ?? shape, list = elements.get(key); if (list) list.push(i); else elements.set(key, [i]); });
  const out = geo.shapes.slice(), known = new Map<string, Mat | null>();
  let changed = false, index = -1;
  for (const list of elements.values()) {
    index++;
    const shapes = list.map((i) => geo.shapes[i]!), part: Geometry = { viewBox: geo.viewBox, shapes }, box = bounds(part);
    const c: Vec2 = [box.x + box.width / 2, box.y + box.height / 2], q = at(there, c) as Vec2;
    if (q[0] < area.box.x || q[1] < area.box.y || q[0] > area.box.x + area.box.width || q[1] > area.box.y + area.box.height || !area.inside(q)) continue;
    const w = amount * (softness > 0 ? smooth(Math.min(1, area.near(q) / softness)) : 1);
    if (!(w > 0)) continue;
    // (Elements of one size: the same matrix about their centres.)
    const key = `${box.width.toFixed(4)},${box.height.toFixed(4)}`;
    if (!known.has(key)) known.set(key, placingOf({ x: -box.width / 2, y: -box.height / 2, width: box.width, height: box.height }, geo, ctx));
    const m = known.get(key)!;
    changed = true;
    if (m) {
      const own = partOf(m, w);
      const go: Mat = [own[0], own[1], own[2], own[3], own[4] + c[0] - own[0] * c[0] - own[2] * c[1], own[5] + c[1] - own[1] * c[0] - own[3] * c[1]];
      list.forEach((i) => { out[i] = placed(geo.shapes[i]!, go); });
      continue;
    }
    const size = Math.max(box.width, box.height), fine = subdivide(part, Math.max(size / 24, 1e-6)), points: Vec2[] = [];
    mapPoints(fine, (p) => { points.push(p); return p; });
    const to = through(points, box, part, { ...ctx, element: { index, count: elements.size } });
    if (!to) return geo;
    let n = 0;
    const bent = mapPoints(fine, (p) => { const g = to[n++]!; return [p[0] + (g[0] - p[0]) * w, p[1] + (g[1] - p[1]) * w]; });
    list.forEach((i, k) => { out[i] = bent.shapes[k]!; });
  }
  return changed ? { ...geo, shapes: out } : geo;
}

/** `geo` with the nested deformers on what lies inside `lens` only, in the lens's coordinates; the same `geo` if nothing does. */
function bend(geo: Geometry, lens: Geometry, within: Area, box: Bounds, softness: number, amount: number, ctx: ModifierContext): Geometry {
  const outline = contoursOf(lens), area = within.box, size = Math.max(area.width, area.height);
  if (!(size > 0) || !(amount > 0)) return geo;
  const touches = (q: readonly Vec2[]) => {
    const xs = q.map((v) => v[0]), ys = q.map((v) => v[1]);
    return Math.max(...xs) >= area.x && Math.min(...xs) <= area.x + area.width && Math.max(...ys) >= area.y && Math.min(...ys) <= area.y + area.height;
  };
  // A point on every crossing with the outline, so each piece between two of them is inside or outside whole; and
  // the path cut finely enough inside to bend.
  const { cuts } = crossingsOf(contoursOf(geo), outline, false);
  let n = 0;
  const cut: Geometry = { ...geo, shapes: geo.shapes.map((shape) => ({ ...shape, subpaths: shape.subpaths.map((sp) => { const here = cuts[n++]!; return here.length ? cutContour(sealed(sp), here).path : sealed(sp); }) })) };
  const fine = subdivide(cut, Math.max(size / 400, Math.min(size / 40, softness > 0 ? softness / 4 : Infinity)), (a, s) => touches([a, s.c1, s.c2, s.p]));

  // How much each point takes: all of it inside, less and less over the last `softness` px before the outline.
  const weight = (q: Vec2): number => (softness > 0 ? smooth(Math.min(1, within.near(q) / softness)) : 1);
  // The pieces inside, and the points they need moved.
  const points: Vec2[] = [];
  /** Per piece, where its four points are among them (-1: outside). */
  const inside = fine.shapes.map((shape) => shape.subpaths.map((sp) => {
    let p0 = sp.start;
    return sp.segs.map((s) => {
      const at = touches([p0, s.c1, s.c2, s.p]) && within.inside(cubicAt(p0, s, 0.5)) ? points.length : -1;
      if (at >= 0) points.push(p0, s.c1, s.c2, s.p);
      p0 = s.p;
      return at;
    });
  }));
  if (!points.length) return geo;
  const to = through(points, box, geo, ctx);
  if (!to) return geo;
  const moved = points.map((q, i): Vec2 => { const w = weight(q) * amount; return [q[0] + (to[i]![0] - q[0]) * w, q[1] + (to[i]![1] - q[1]) * w]; });
  const shapes = fine.shapes.map((shape, k) => {
    // (What has nothing inside stays the very same.)
    if (!inside[k]!.some((list) => list.some((n) => n >= 0))) return geo.shapes[k]!;
    return { ...shape, subpaths: shape.subpaths.map((sp, m): SubPath => {
      const own = inside[k]![m]!;
      if (!own.some((n) => n >= 0)) return geo.shapes[k]!.subpaths[m]!;
      const start = own.length && own[0]! >= 0 ? moved[own[0]!]! : sp.start, segs: Cubic[] = [];
      let p0 = sp.start, pen = start;
      // Where it goes in or out with a hard edge, a straight side joins what moved with what didn't.
      const join = (q: Vec2) => { if (Math.hypot(pen[0] - q[0], pen[1] - q[1]) > 1e-9 * size) segs.push(side(pen, q)); };
      sp.segs.forEach((s, i) => {
        const n = own[i]!;
        join(n >= 0 ? moved[n]! : p0);
        const next = n >= 0 ? { c1: moved[n + 1]!, c2: moved[n + 2]!, p: moved[n + 3]! } : s;
        segs.push(next);
        p0 = s.p; pen = next.p;
      });
      if (sp.closed) join(start);
      return { start, segs, closed: sp.closed };
    }) };
  });
  return { ...geo, shapes };
}

/**
 * Overlap: its object is a lens. The deformers nested in it act on what other objects (those below it, above, any,
 * or the ones chosen) have inside its outline, as it passes over them, and it stays as it is. They measure on its
 * own box: a Transform's scale magnifies from its centre, a Twist turns around it. Softness fades them out towards
 * the outline. Act › Each takes each element (a copy, a letter) whose centre is inside as a whole, around itself,
 * instead of the points inside as one drawing. The work is done on each of those objects, at the end of its stack (neighbours.ts); it is
 * Intersection's sister, for the area instead of the crossings.
 */
export const overlap = defineModifier({
  type: 'overlap',
  label: 'Overlap',
  kind: 'deformer',
  holds: true,
  params: {
    with: { type: 'enum', default: 'below', options: ['below', 'above', 'any', 'objects'] as const, label: 'With', animatable: false },
    objects: { type: 'nodes', default: [], label: 'Objects', animatable: false, random: false, showIf: { with: ['objects'] } },
    softness: { type: 'number', default: 40, min: 0, max: 500, step: 1, unit: 'px', label: 'Softness', sliderCurve: 'quadratic' },
    act: { type: 'enum', default: 'together', options: ['together', 'each'] as const, label: 'Act', animatable: false },
    hide: { type: 'boolean', default: false, label: 'Hide self', animatable: false },
    amount: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Amount' },
  },
  apply(geo, p, ctx) {
    // (On the lens itself it does nothing: only its drawing, as it comes in here, is read by the others.)
    if (!ctx.linked?.half || !geo.shapes.length || !ctx.children.some((c) => c.enabled && c.def.kind === 'deformer')) return geo;
    const lens = ctx.target?.input?.(ctx.linked.owner, ctx.linked.effect);
    if (!lens) return geo;
    const softness = Math.max(0, p.softness), amount = Math.max(0, Math.min(1, p.amount));
    if (!(amount > 0)) return geo;
    const there = invert(lens.matrix), scale = Math.sqrt(Math.abs(there[0] * there[3] - there[1] * there[2]));
    if (p.act === 'each') return bendEach(geo, areaOf(lens.own, softness), there, softness, amount, ctx);
    // Most shapes of many (a Clone's copies) are wholly outside, and stay as they are, or wholly inside past Softness:
    // when the nested effects only place things, those are moved as they are. The rest goes point by point.
    const spots = geo.shapes.map((shape) => {
      const b = bounds({ viewBox: geo.viewBox, shapes: [shape] });
      return { at: at(there, [b.x + b.width / 2, b.y + b.height / 2]) as Vec2, r: (Math.hypot(b.width, b.height) / 2) * Math.max(scale, Math.hypot(there[0], there[1]), Math.hypot(there[2], there[3])) * (1 + 1e-6) + 1e-6 };
    });
    const { box } = areaOf(lens.own, 0), most = Math.max(box.width, box.height);
    const small = spots.reduce((top, { r }) => (r < most ? Math.max(top, r) : top), 0);
    const area = areaOf(lens.own, softness + small * 1.001), m = geo.shapes.length > 1 ? placingOf(lens.box, geo, ctx) : null;
    const whole = m && multiply(lens.matrix, multiply(partOf(m, amount), there));
    const shapes = geo.shapes.slice(), rest: number[] = [];
    spots.forEach(({ at: q, r }, i) => {
      if (q[0] + r < box.x || q[1] + r < box.y || q[0] - r > box.x + box.width || q[1] - r > box.y + box.height) return;
      const d = r < most ? area.near(q) : 0;
      if (d > r && !area.inside(q)) return;
      if (whole && d >= r + softness) shapes[i] = placed(geo.shapes[i]!, whole);
      else rest.push(i);
    });
    if (rest.length) {
      const local = mapPoints({ ...geo, shapes: rest.map((i) => geo.shapes[i]!) }, (q) => at(there, q) as Vec2);
      const bent = bend(local, lens.own, area, lens.box, softness, amount, ctx);
      if (bent !== local) {
        const back = mapPoints(bent, (q) => at(lens.matrix, q) as Vec2);
        rest.forEach((i, k) => { if (bent.shapes[k] !== local.shapes[k]) shapes[i] = back.shapes[k]!; });
      }
    }
    return shapes.every((shape, i) => shape === geo.shapes[i]) ? geo : { ...geo, shapes };
  },
});
