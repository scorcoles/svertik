import { contoursOf, crossingsOf, cutContour, isStraight, sealed } from '../crossings';
import { invert, type Mat, apply as at } from '../matrix';
import { linkId } from '../neighbours';
import { mapPoints, subdivide, type Bounds, type Cubic, type Geometry, type SubPath, type Vec2 } from '../geometry';
import { defineModifier, type ModifierContext } from '../modifier';
import { smooth } from './weighted';

/** The drawing's contours with a point on each crossing, and where the crossings are. */
function pointed(geo: Geometry, others: readonly SubPath[], itself: boolean): { geo: Geometry; at: number[][]; points: Vec2[] } {
  const { points, cuts } = crossingsOf(contoursOf(geo), others, itself);
  const marks: number[][] = [];
  let i = 0;
  const shapes = geo.shapes.map((shape) => {
    let changed = false;
    const subpaths = shape.subpaths.map((sp) => {
      const here = cuts[i++]!;
      if (!here.length) { marks.push([]); return sp; }
      const cut = cutContour(sealed(sp), here);
      marks.push(cut.at);
      changed = true;
      return cut.path;
    });
    return changed ? { ...shape, subpaths } : shape;
  });
  return { geo: { ...geo, shapes }, at: marks, points };
}

/**
 * Where the nested deformers take each point, sent through them as loose points: all of them as the drawing's
 * (`box`), or those of each crossing apart, around it. Null if one of them doesn't keep its points.
 */
function through(points: Vec2[], box: Bounds, geo: Geometry, ctx: ModifierContext): Vec2[] | null {
  const children = ctx.children.filter((c) => c.enabled && c.def.kind === 'deformer');
  let out: Geometry = { viewBox: geo.viewBox, shapes: [{ subpaths: points.map((q) => ({ start: q, segs: [], closed: false })), style: geo.shapes[0]!.style }] };
  // (`following`: svertikGL's Noise must move these points now, not leave them to the shader.)
  for (const c of children) out = c.def.apply(out, c.params as never, { ...ctx, id: c.id, bounds: box, children: c.children, final: false, following: ['intersection'] });
  const moved = out.shapes.flatMap((s) => s.subpaths.map((sp) => sp.start));
  return moved.length === points.length ? moved : null;
}

interface Params { act: string; radius: number; smooth: boolean; amount: number }

/** The drawing with a point on each crossing and the nested effects applied to those points. */
function act(geo: Geometry, others: readonly SubPath[], itself: boolean, p: Params, box: Bounds, ctx: ModifierContext): Geometry {
  const cut = pointed(geo, others, itself);
  if (!cut.points.length) return geo;
  const amount = Math.max(0, Math.min(1, p.amount)), radius = Math.max(0, p.radius);
  if (!(amount > 0) || !ctx.children.some((c) => c.enabled && c.def.kind === 'deformer')) return { ...cut.geo, marks: cut.points };
  const reach = radius > 0 ? radius : Math.max(box.width, box.height) / 2 || 1;
  const around = (q: Vec2): Bounds => ({ x: q[0] - reach, y: q[1] - reach, width: 2 * reach, height: 2 * reach });
  // What moves: points to send (`of`: the crossing each one is sent with), and then where they went.
  const send = (points: Vec2[], of: number[]): Vec2[] | null => {
    if (!points.length) return points;
    if (p.act !== 'each') return through(points, box, geo, ctx);
    const groups = new Map<number, number[]>();
    of.forEach((k, i) => { const list = groups.get(k); if (list) list.push(i); else groups.set(k, [i]); });
    const out: Vec2[] = [...points];
    for (const [k, list] of groups) {
      const moved = through(list.map((i) => points[i]!), around(cut.points[k]!), geo, ctx);
      if (!moved) return null;
      list.forEach((i, j) => { out[i] = moved[j]!; });
    }
    return out;
  };
  const marksTo = send(cut.points, cut.points.map((_, k) => k));
  if (!marksTo) return { ...cut.geo, marks: cut.points };
  const marks = cut.points.map((q, k): Vec2 => [q[0] + (marksTo[k]![0] - q[0]) * amount, q[1] + (marksTo[k]![1] - q[1]) * amount]);

  if (radius > 0) {
    // Around each crossing, less and less up to the radius: the path cut finely enough there to bend.
    const near = (q: Vec2, r: number) => cut.points.some((k) => Math.hypot(k[0] - q[0], k[1] - q[1]) < r);
    const span = (a: Vec2, s: Cubic) => Math.max(Math.hypot(s.c1[0] - a[0], s.c1[1] - a[1]), Math.hypot(s.c2[0] - a[0], s.c2[1] - a[1]), Math.hypot(s.p[0] - a[0], s.p[1] - a[1]));
    const fine = subdivide(cut.geo, Math.max(radius / 12, box.width / 2000, box.height / 2000), (a, s) => near(a, radius + span(a, s)));
    const points: Vec2[] = [], of: number[] = [], pulls: { q: Vec2; w: number; i: number }[][] = [];
    const keyed = new Map<string, number>();
    mapPoints(fine, (q) => {
      const key = `${q[0]},${q[1]}`;
      if (keyed.has(key)) return q;
      const here: { q: Vec2; w: number; i: number }[] = [];
      cut.points.forEach((k, n) => {
        const d = Math.hypot(k[0] - q[0], k[1] - q[1]);
        if (d >= radius) return;
        here.push({ q, w: smooth(1 - d / radius), i: points.length });
        points.push(q); of.push(n);
      });
      keyed.set(key, pulls.length);
      pulls.push(here);
      return q;
    });
    const to = send(points, of);
    if (!to) return { ...cut.geo, marks: cut.points };
    const moved = mapPoints(fine, (q) => {
      const here = pulls[keyed.get(`${q[0]},${q[1]}`)!]!;
      if (!here.length) return q;
      // (Where two crossings reach, both pull, never more than in full.)
      const full = Math.max(1, here.reduce((sum, h) => sum + h.w, 0));
      let [x, y] = q;
      for (const h of here) { x += ((to[h.i]![0] - q[0]) * h.w * amount) / full; y += ((to[h.i]![1] - q[1]) * h.w * amount) / full; }
      return [x, y];
    });
    return { ...moved, marks };
  }

  // The points alone, each with its handles: the rest of the path stays, and its sides follow.
  const points: Vec2[] = [], of: number[] = [];
  const add = (q: Vec2, k: number) => { points.push(q); of.push(k); return points.length - 1; };
  let i = 0;
  const plans = cut.geo.shapes.map((shape) => shape.subpaths.map((sp) => {
    const at = cut.at[i++]!;
    if (!at.length) return null;
    return {
      start: at[0]! >= 0 ? add(sp.start, at[0]!) : -1,
      segs: sp.segs.map((s, n) => ({
        c1: at[n]! >= 0 ? add(s.c1, at[n]!) : -1,
        c2: at[n + 1]! >= 0 ? add(s.c2, at[n + 1]!) : -1,
        p: at[n + 1]! >= 0 ? add(s.p, at[n + 1]!) : -1,
      })),
    };
  }));
  const to = send(points, of);
  if (!to) return { ...cut.geo, marks: cut.points };
  const go = (q: Vec2, n: number): Vec2 => (n < 0 ? q : [q[0] + (to[n]![0] - q[0]) * amount, q[1] + (to[n]![1] - q[1]) * amount]);
  const shapes = cut.geo.shapes.map((shape, n) => {
    if (plans[n]!.every((plan) => !plan)) return shape;
    return { ...shape, subpaths: shape.subpaths.map((sp, m): SubPath => {
      const plan = plans[n]![m];
      if (!plan) return sp;
      const start = go(sp.start, plan.start);
      let was = sp.start, from = start;
      const segs = sp.segs.map((s, k): Cubic => {
        const q = plan.segs[k]!, end = go(s.p, q.p);
        // Not smooth: a straight side stays straight, with a corner at the point.
        const next: Cubic = !p.smooth && isStraight(was, s)
          ? { c1: [from[0] + (end[0] - from[0]) / 3, from[1] + (end[1] - from[1]) / 3], c2: [from[0] + ((end[0] - from[0]) * 2) / 3, from[1] + ((end[1] - from[1]) * 2) / 3], p: end }
          : { c1: go(s.c1, q.c1), c2: go(s.c2, q.c2), p: end };
        was = s.p; from = end;
        return next;
      });
      return { start, segs, closed: sp.closed };
    }) };
  });
  return { ...cut.geo, shapes, marks };
}

const moveGeo = (geo: Geometry, m: Mat): Geometry => mapPoints(geo, (q) => at(m, q) as Vec2);

/**
 * Intersection: puts a point on the path wherever it crosses what With says (itself, the objects above or below it,
 * any of them, or the ones chosen), and the deformers nested in it act on those points only. Radius 0: the points
 * alone, each with its handles, as when they are dragged by hand; more: the path around each one too, less and less
 * up to that far. Act: together, as points of one drawing (a Transform's scale spreads them from its centre), or
 * each around itself. Moves: this drawing; the others, where this one crosses them (a frame passing over a text), while
 * this one stays as it is; or both, so the paths stay joined.
 * The crossings are those of the drawings as they come into it, so nothing chases what it has itself moved.
 */
export const intersection = defineModifier({
  type: 'intersection',
  label: 'Intersection',
  kind: 'deformer',
  holds: true,
  params: {
    with: { type: 'enum', default: 'any', options: ['any', 'itself', 'below', 'above', 'objects'] as const, label: 'With', animatable: false },
    objects: { type: 'nodes', default: [], label: 'Objects', animatable: false, random: false, showIf: { with: ['objects'] } },
    moves: { type: 'enum', default: 'this', options: ['this', 'others', 'both'] as const, label: 'Moves', animatable: false, showIf: { with: ['any', 'below', 'above', 'objects'] } },
    act: { type: 'enum', default: 'together', options: ['together', 'each'] as const, label: 'Act', animatable: false },
    radius: { type: 'number', default: 0, min: 0, max: 1000, step: 1, unit: 'px', label: 'Radius', sliderCurve: 'quadratic' },
    smooth: { type: 'boolean', default: true, label: 'Smooth', animatable: false },
    amount: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Amount' },
  },
  apply(geo, p, ctx) {
    if (!geo.shapes.length) return geo;
    // The other half of a linked one (neighbours.ts): the same points and the same moves, worked out as its owner does.
    const linked = ctx.linked;
    if (linked?.half) {
      const first = ctx.target?.input?.(linked.owner, linked.effect);
      if (!first) return geo;
      const there = invert(first.matrix);
      const moved = act(moveGeo(geo, there), contoursOf(first.own), false, p, first.box, ctx);
      const back = moveGeo(moved, first.matrix);
      // (What crosses nothing stays the very same.)
      return moved.marks ? { ...geo, shapes: back.shapes } : geo;
    }
    const others = p.with === 'itself' ? [] : p.objects.flatMap((id) => {
      const other = (p.moves !== 'this' && linked ? ctx.target?.input?.(id, linkId(linked.owner, linked.effect))?.geo : null) ?? ctx.target?.(id);
      return other ? contoursOf(other) : [];
    });
    // (Others: this drawing stays as it is, and only shows where the points went.)
    if (p.moves === 'others' && p.with !== 'itself') {
      const { marks } = act(geo, others, false, p, ctx.bounds, ctx);
      return marks ? { ...geo, marks } : geo;
    }
    return act(geo, others, p.with === 'itself' || p.with === 'any', p, ctx.bounds, ctx);
  },
  guides: (_p, b) => ({ lines: [], points: (b as Bounds & { marks?: Vec2[] }).marks ?? [] }),
});
