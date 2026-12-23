import { mapDeformer } from '../geometry';
import { defineModifier } from '../modifier';
import { bentSolid } from '../solidmesh';
import { isOneSolid, showSolid } from '../solidshape';

/** Narrows (or widens) one end: the width across the axis changes along it. A solid narrows all round. */
export const taper = defineModifier({
  type: 'taper',
  label: 'Taper',
  kind: 'deformer',
  params: {
    amount: { type: 'number', display: 'percent', default: 0.5, min: -1, max: 1, step: 0.01 },
    curve: { type: 'number', display: 'percent', default: 0, min: -1, max: 1, step: 0.01, random: [-0.5, 0.5] },
    axis: { type: 'enum', default: 'vertical', options: ['vertical', 'horizontal'] as const, animatable: false, in3d: 'flat' },
    along: { type: 'enum', default: 'y', options: ['x', 'y', 'z'] as const, label: 'Axis', animatable: false, in3d: 'solid' },
  },
  apply(geo, p, ctx) {
    const solid = geo.solid3d?.shapes === geo.shapes ? geo.solid3d : undefined;
    if (solid) {
      if (!p.amount && !isOneSolid(geo)) return geo;
      const k = p.along === 'x' ? 0 : p.along === 'z' ? 2 : 1;
      // (Bowed as much half way along as the flat one, whose curve starts too steep to be lit.)
      const bow = 2 * (2 ** (2 ** (-p.curve * 2) - 1) - 1);
      const made = bentSolid(solid, ({ size }) => size / 90, ({ lo, hi }) => ({ type: 'taper', values: [...lo.map((v, i) => (v + hi[i]!) / 2), p.amount, lo[k]!, 1 / (hi[k]! - lo[k]! || Infinity), bow, k] }));
      return { ...geo, ...showSolid(geo.viewBox, made, ctx.light, isOneSolid(geo)) };
    }
    if (p.amount === 0) return geo;
    const b = ctx.bounds;
    const vertical = p.axis !== 'horizontal';
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    return mapDeformer(geo, ([x, y]) => {
      // t ∈ [0, 1] along the axis; with amount > 0 it narrows towards the end.
      const t = vertical ? (y - b.y) / (b.height || 1) : (x - b.x) / (b.width || 1);
      const shaped = p.curve === 0 ? t : Math.pow(Math.max(0, t), Math.pow(2, -p.curve * 2));
      const f = Math.max(0, 1 - p.amount * shaped);
      return vertical ? [cx + (x - cx) * f, y] : [x, cy + (y - cy) * f];
    }, ctx.resolution);
  },
});
