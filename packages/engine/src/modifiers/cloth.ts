import type { ClothMaterial } from '../geometry';
import { defineModifier } from '../modifier';

/**
 * Cloth: the drawing becomes a sheet of cloth for the next simulation (a following Gravity, or the Physics of
 * an enclosing group). A mesh of Resolution cells fills each element; it resists stretching (Stiffness) and
 * bending (Bending) and folds in depth, towards and away from the viewer, so it hangs, drapes and flaps instead
 * of keeping its shape like Soft Body. Everything drawn on it (fills, strokes, text) is carried by the mesh.
 * Depth makes the folds that come towards the viewer grow (perspective). Weight is how heavy it is against
 * what hits it: light cloth gives way. Shade (off by default) darkens the folds that turn away from a light at the
 * top left and lightens those that face it. Pin holds it; Wind blows it (across
 * its surface, which is what makes a flag flap). It only adds metadata: without a simulation after it,
 * nothing moves. On a shape with Soft Body too, Cloth wins.
 */
export const cloth = defineModifier({
  type: 'cloth',
  label: 'Cloth',
  kind: 'deformer',
  params: {
    cells: { type: 'number', default: 16, min: 4, max: 48, step: 1, label: 'Resolution', animatable: false, ramp: false },
    stiffness: { type: 'number', display: 'percent', default: 0.9, min: 0, max: 1, step: 0.01, label: 'Stiffness', ramp: false },
    bending: { type: 'number', display: 'percent', default: 0.02, min: 0, max: 1, step: 0.01, label: 'Bending', ramp: false },
    damping: { type: 'number', display: 'percent', default: 0.02, min: 0, max: 1, step: 0.01, label: 'Damping', ramp: false },
    depth: { type: 'number', display: 'percent', default: 0.4, min: 0, max: 1, step: 0.01, label: 'Depth', ramp: false },
    shade: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Shade', ramp: false },
    weight: { type: 'number', default: 0.25, min: 0.05, max: 1, step: 0.01, label: 'Weight', ramp: false },
  },
  apply(geo, p, ctx) {
    const material: ClothMaterial = {
      sheet: ctx.id ?? 'cloth',
      cells: Math.max(4, Math.min(48, Math.round(p.cells))), stiffness: Math.max(0, Math.min(1, p.stiffness)),
      bending: Math.max(0, Math.min(1, p.bending)), damping: Math.max(0, Math.min(1, p.damping)), depth: Math.max(0, Math.min(1, p.depth)), weight: Math.max(0.05, Math.min(1, p.weight)), shade: Math.max(0, Math.min(1, p.shade)),
    };
    return { ...geo, shapes: geo.shapes.map((shape) => ({ ...shape, cloth: material })) };
  },
});
