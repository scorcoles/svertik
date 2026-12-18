import { bounds, mapDeformer, mapPoints, type Geometry, type Vec2 } from '../geometry';
import { defineModifier, type ModifierContext, type ResolvedModifier } from '../modifier';

const smoothstep = (edge: number, x: number) => {
  const t = Math.max(0, Math.min(1, x / edge));
  return t * t * (3 - 2 * t);
};

/**
 * The nested deformers, one after another, as they would run in the stack. Never the last effect: their result is
 * read here (svertikGL's would otherwise leave it to the GPU).
 */
function applyChildren(geo: Geometry, children: ResolvedModifier[], ctx: ModifierContext): Geometry {
  let out = geo;
  for (const c of children) out = c.def.apply(out, c.params as never, { ...ctx, id: c.id, children: c.children, final: false });
  return out;
}

/**
 * Keep Bounds: the deformers nested in it act inside the drawing's box and never past it. Edges: their movement
 * fades out towards the box, so its outline stays where it is (a twist that turns the middle and leaves the
 * border pinned). Box: they act in full and the result is stretched back into the box it had.
 */
export const keepbounds = defineModifier({
  type: 'keepbounds',
  label: 'Keep Bounds',
  kind: 'deformer',
  holds: true,
  params: {
    mode: { type: 'enum', default: 'edges', options: ['edges', 'box'] as const, label: 'Keep', animatable: false },
    softness: { type: 'number', display: 'percent', default: 1, min: 0.01, max: 1, step: 0.01, label: 'Softness', ramp: false, showIf: { mode: ['edges'] } },
  },
  apply(geo, p, ctx) {
    const children = ctx.children.filter((c) => c.enabled && c.def.kind === 'deformer');
    if (!children.length || !geo.shapes.length) return geo;

    if (p.mode === 'box') {
      const before = bounds(geo);
      const moved = applyChildren(geo, children, ctx);
      const after = bounds(moved);
      if (!(after.width > 0) || !(after.height > 0) || !(before.width > 0) || !(before.height > 0)) return moved;
      const sx = before.width / after.width, sy = before.height / after.height;
      return mapPoints(moved, ([x, y]) => [before.x + (x - after.x) * sx, before.y + (y - after.y) * sy]);
    }

    const b = ctx.bounds;
    if (!(b.width > 0) || !(b.height > 0)) return geo;
    const soft = Math.max(0.01, Math.min(1, p.softness));
    // 0 on the box's outline (and outside it), 1 from `softness` of the way to the middle.
    const weight = ([x, y]: Vec2) => {
      const u = (x - b.x) / b.width, v = (y - b.y) / b.height;
      return smoothstep(soft, 1 - Math.abs(2 * u - 1)) * smoothstep(soft, 1 - Math.abs(2 * v - 1));
    };
    return weighedDeformers(geo, children, ctx, weight);
  },
});

/**
 * The deformers `children` applied to `geo`, each point going only `weight(point)` of the way they take it (0: stays,
 * 1: all of it): Keep Bounds' edges and Field's Points.
 */
export function weighedDeformers(geo: Geometry, children: ResolvedModifier[], ctx: ModifierContext, weight: (q: Vec2) => number): Geometry {
    // Where the children take each point, sent through them as loose points of their own (nothing to subdivide
    // or follow), so any deformer that moves points by where they are answers for it. First, the points the
    // deformation asks for: each the weight reaches moved a hair (as it will be), so a piece marked rigid asks
    // for the few it needs and no more.
    const asked: Vec2[] = [];
    mapDeformer(geo, (q) => (asked.push(q), weight(q) > 0 ? [q[0] + 1e-3, q[1]] : q), ctx.resolution);
    const through = (points: Vec2[]): Vec2[] | null => {
      const probe: Geometry = { viewBox: geo.viewBox, shapes: [{ subpaths: points.map((q) => ({ start: q, segs: [], closed: false })), style: geo.shapes[0]!.style }] };
      const out = applyChildren(probe, children, ctx).shapes.flatMap((s) => s.subpaths.map((sp) => sp.start));
      return out.length === points.length ? out : null;
    };
    const answered = through(asked);
    // A deformer that adds or drops points can't be read that way: it acts as it would on its own.
    if (!answered) return applyChildren(geo, children, ctx);
    const to = new Map<number, Map<number, Vec2>>();
    const remember = (q: Vec2, d: Vec2) => { let row = to.get(q[0]); if (!row) to.set(q[0], (row = new Map())); row.set(q[1], d); };
    asked.forEach((q, i) => remember(q, answered[i]!));
    return mapDeformer(geo, (q) => {
      const w = weight(q);
      if (!(w > 0)) return q;
      let d = to.get(q[0])?.get(q[1]);
      // (One the first pass didn't ask for: a rigid piece that looked further.)
      if (!d) remember(q, (d = through([q])?.[0] ?? q));
      return [q[0] + (d[0] - q[0]) * w, q[1] + (d[1] - q[1]) * w];
    }, ctx.resolution);
}
