import { contoursOf, crossingsOf, cutContour, sealed } from '../crossings';
import { bounds, cubicAt, flatten, insidePolygons, mapPoints, subdivide, type Bounds, type Cubic, type Geometry, type SubPath, type Vec2 } from '../geometry';
import { apply as at, invert } from '../matrix';
import { defineModifier, type ModifierContext } from '../modifier';
import { through } from './through';
import { smooth } from './weighted';

const side = (a: Vec2, b: Vec2): Cubic => ({ c1: [a[0] + (b[0] - a[0]) / 3, a[1] + (b[1] - a[1]) / 3], c2: [a[0] + ((b[0] - a[0]) * 2) / 3, a[1] + ((b[1] - a[1]) * 2) / 3], p: b });

/** `geo` with the nested deformers on what lies inside `lens` only, in the lens's coordinates; the same `geo` if nothing does. */
function bend(geo: Geometry, lens: Geometry, box: Bounds, softness: number, amount: number, ctx: ModifierContext): Geometry {
  const outline = contoursOf(lens), polys = outline.map((sp) => flatten(sp, 16));
  const area = bounds(lens), size = Math.max(area.width, area.height);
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
  const weight = (q: Vec2): number => {
    if (!(softness > 0)) return 1;
    let near = Infinity;
    for (const poly of polys) for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[j]!, b = poly[i]!, dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy;
      const t = len > 0 ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / len)) : 0;
      near = Math.min(near, Math.hypot(a[0] + dx * t - q[0], a[1] + dy * t - q[1]));
    }
    return smooth(Math.min(1, near / softness));
  };
  // The pieces inside, and the points they need moved.
  const points: Vec2[] = [], index = new Map<string, number>();
  const ask = (q: Vec2) => { const key = `${q[0]},${q[1]}`; if (!index.has(key)) { index.set(key, points.length); points.push(q); } };
  const inside = fine.shapes.map((shape) => shape.subpaths.map((sp) => {
    let p0 = sp.start;
    return sp.segs.map((s) => {
      const is = touches([p0, s.c1, s.c2, s.p]) && insidePolygons(polys, cubicAt(p0, s, 0.5));
      if (is) { ask(p0); ask(s.c1); ask(s.c2); ask(s.p); }
      p0 = s.p;
      return is;
    });
  }));
  if (!points.length) return geo;
  const to = through(points, box, geo, ctx);
  if (!to) return geo;
  const moved = points.map((q, i): Vec2 => { const w = weight(q) * amount; return [q[0] + (to[i]![0] - q[0]) * w, q[1] + (to[i]![1] - q[1]) * w]; });
  const go = (q: Vec2) => moved[index.get(`${q[0]},${q[1]}`)!]!;
  const shapes = fine.shapes.map((shape, k) => {
    // (What has nothing inside stays the very same.)
    if (!inside[k]!.some((list) => list.includes(true))) return geo.shapes[k]!;
    return { ...shape, subpaths: shape.subpaths.map((sp, m): SubPath => {
      const within = inside[k]![m]!;
      if (!within.includes(true)) return geo.shapes[k]!.subpaths[m]!;
      const start = within[0] ? go(sp.start) : sp.start, segs: Cubic[] = [];
      let p0 = sp.start, pen = start;
      // Where it goes in or out with a hard edge, a straight side joins what moved with what didn't.
      const join = (q: Vec2) => { if (Math.hypot(pen[0] - q[0], pen[1] - q[1]) > 1e-9 * size) segs.push(side(pen, q)); };
      sp.segs.forEach((s, i) => {
        join(within[i] ? go(p0) : p0);
        const next = within[i] ? { c1: go(s.c1), c2: go(s.c2), p: go(s.p) } : s;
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
 * the outline. The work is done on each of those objects, at the end of its stack (neighbours.ts); it is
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
    hide: { type: 'boolean', default: false, label: 'Hide self', animatable: false },
    amount: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Amount' },
  },
  apply(geo, p, ctx) {
    // (On the lens itself it does nothing: only its drawing, as it comes in here, is read by the others.)
    if (!ctx.linked?.half || !geo.shapes.length || !ctx.children.some((c) => c.enabled && c.def.kind === 'deformer')) return geo;
    const lens = ctx.target?.input?.(ctx.linked.owner, ctx.linked.effect);
    if (!lens) return geo;
    const there = invert(lens.matrix);
    const local = mapPoints(geo, (q) => at(there, q) as Vec2);
    const bent = bend(local, lens.own, lens.box, Math.max(0, p.softness), Math.max(0, Math.min(1, p.amount)), ctx);
    if (bent === local) return geo;
    const back = mapPoints(bent, (q) => at(lens.matrix, q) as Vec2);
    return { ...geo, shapes: back.shapes.map((shape, i) => (bent.shapes[i] === local.shapes[i] ? geo.shapes[i]! : shape)) };
  },
});
