import { mapDeformer } from '../geometry';
import { defineModifier, deg } from '../modifier';
import { bentSolid } from '../solidmesh';
import { isOneSolid, showSolid } from '../solidshape';

/**
 * Curves the drawing like a sheet: the chosen axis becomes an arc of `angle` degrees.
 * Positive angle: the ends go down (∩); negative: they go up (∪).
 * A solid is bent whole, in space, along one of its axes and towards any side.
 */
export const bend = defineModifier({
  type: 'bend',
  label: 'Bend',
  kind: 'deformer',
  params: {
    angle: { type: 'angle', default: 90 },
    axis: { type: 'enum', default: 'horizontal', options: ['horizontal', 'vertical'] as const, animatable: false, in3d: 'flat' },
    along: { type: 'enum', default: 'y', options: ['x', 'y', 'z'] as const, label: 'Axis', animatable: false, in3d: 'solid' },
    direction: { type: 'angle', default: 0, label: 'Direction', in3d: 'solid' },
  },
  apply(geo, p, ctx) {
    const theta = deg(p.angle);
    const solid = geo.solid3d?.shapes === geo.shapes ? geo.solid3d : undefined;
    if (solid) {
      if (!p.angle && !isOneSolid(geo)) return geo;
      const k = p.along === 'x' ? 0 : p.along === 'z' ? 2 : 1, c = Math.cos(deg(p.direction)), s = Math.sin(deg(p.direction));
      // (Cut the same whatever the angle, which is what gets animated; and never quite straight, so that its circle has a radius.)
      const made = bentSolid(solid, ({ size }) => size / 90, ({ lo, hi }) => {
        const rate = theta / (hi[k]! - lo[k]! || Infinity);
        return { type: 'bend', values: [...lo.map((v, i) => (v + hi[i]!) / 2), Math.abs(rate) < 1e-7 ? 1e-7 : rate, ...(k === 0 ? [0, c, s] : k === 1 ? [c, 0, s] : [s, c, 0]), k] };
      });
      return { ...geo, ...showSolid(geo.viewBox, made, ctx.light, isOneSolid(geo)) };
    }
    if (Math.abs(theta) < 1e-6) return geo;
    const b = ctx.bounds;
    const horizontal = p.axis !== 'vertical';
    const L = horizontal ? b.width : b.height;
    const R = L / theta;
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    return mapDeformer(geo, ([x, y]) => {
      // u: along the axis; v: across it.
      const u = horizontal ? x - cx : y - cy;
      const v = horizontal ? y - cy : cx - x;
      const phi = u / R;
      const r = R - v;
      const nu = r * Math.sin(phi);
      const nv = R - r * Math.cos(phi);
      return horizontal ? [cx + nu, cy + nv] : [cx - nv, cy + nu];
    }, ctx.resolution);
  },
});
