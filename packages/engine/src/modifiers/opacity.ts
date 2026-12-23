import { defineModifier } from '../modifier';
import { repaintedSolid } from '../liquid3d';

/** Opacity: makes the drawing transparent. With Range or Field, letters or pieces that appear or fade away. */
export const opacity = defineModifier({
  type: 'opacity',
  label: 'Opacity',
  kind: 'style',
  params: {
    // Neutral 1 (opaque): with Range/Field, weight 0 = as it was; weight 1 = this opacity.
    opacity: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, neutral: 1, label: 'Opacity' },
  },
  apply(geo, p, ctx) {
    const k = Math.max(0, Math.min(1, p.opacity));
    if (k >= 1) return geo;
    // A solid stays one for what follows (a Clone 3D, a 3D camera).
    const solid = geo.solid3d?.shapes === geo.shapes ? geo.solid3d : undefined;
    if (solid) return repaintedSolid(geo, solid, ctx.light, (base) => ({ ...base, style: { ...base.style, opacity: String(Number(base.style.opacity ?? 1) * k) } }), undefined, `opacity${k}`);
    return {
      viewBox: geo.viewBox,
      shapes: geo.shapes.map((s) => ({ ...s, style: { ...s.style, opacity: String(Number(s.style.opacity ?? 1) * k) } })),
    };
  },
});
