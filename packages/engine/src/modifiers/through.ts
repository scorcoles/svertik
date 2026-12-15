// Single points through the deformers nested in an effect (Intersection, Overlap).
import type { Bounds, Geometry, Vec2 } from '../geometry';
import type { ModifierContext } from '../modifier';

/**
 * Where the nested deformers take each point, sent through them as loose points: all of them as the drawing's
 * (`box`), or those of one crossing, around it. Null if one of them doesn't keep its points.
 */
export function through(points: Vec2[], box: Bounds, geo: Geometry, ctx: ModifierContext): Vec2[] | null {
  const children = ctx.children.filter((c) => c.enabled && c.def.kind === 'deformer');
  let out: Geometry = { viewBox: geo.viewBox, shapes: [{ subpaths: points.map((q) => ({ start: q, segs: [], closed: false })), style: geo.shapes[0]!.style }] };
  // (`following`: svertikGL's Noise must move these points now, not leave them to the shader.)
  for (const c of children) out = c.def.apply(out, c.params as never, { ...ctx, id: c.id, bounds: box, children: c.children, final: false, following: ['through'] });
  const moved = out.shapes.flatMap((s) => s.subpaths.map((sp) => sp.start));
  return moved.length === points.length ? moved : null;
}
