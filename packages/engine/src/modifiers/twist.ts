import { mapDeformer } from '../geometry';
import { defineModifier, deg, fromFraction } from '../modifier';
import { bentSolid } from '../solidmesh';
import { isOneSolid, showSolid } from '../solidshape';

/** Whirl: turns more the closer to the centre; at the edge of the radius, nothing. A solid is wrung along an axis instead. */
export const twist = defineModifier({
  type: 'twist',
  label: 'Twist',
  kind: 'deformer',
  params: {
    center: { type: 'point', default: [0.5, 0.5], unit: 'fraction', group: 'Falloff', in3d: 'flat' },
    radius: { type: 'number', default: 0.6, min: 0, max: 2, step: 0.01, unit: 'fraction', group: 'Falloff', ramp: false, in3d: 'flat' },
    angle: { type: 'angle', default: 90 },
    axis: { type: 'enum', default: 'y', options: ['x', 'y', 'z'] as const, label: 'Axis', animatable: false, in3d: 'solid' },
  },
  apply(geo, p, ctx) {
    const solid = geo.solid3d?.shapes === geo.shapes ? geo.solid3d : undefined;
    if (solid) {
      if (!p.angle && !isOneSolid(geo)) return geo;
      const k = p.axis === 'x' ? 0 : p.axis === 'z' ? 2 : 1;
      // (Cut the same whatever the angle: it is what gets animated.)
      const made = bentSolid(solid, ({ size }) => size / 90, ({ lo, hi }) => ({ type: 'twist', values: [...lo.map((v, i) => (v + hi[i]!) / 2), deg(p.angle) / (hi[k]! - lo[k]! || Infinity), ...[0, 1, 2].map((i) => (i === k ? 1 : 0)), 0] }));
      return { ...geo, ...showSolid(geo.viewBox, made, ctx.light, isOneSolid(geo)) };
    }
    const [cx, cy] = fromFraction(ctx.bounds, p.center);
    const R = p.radius * Math.max(ctx.bounds.width, ctx.bounds.height);
    if (R <= 0 || p.angle === 0) return geo;
    const a = deg(p.angle);
    return mapDeformer(geo, ([x, y]) => {
      const dx = x - cx;
      const dy = y - cy;
      const r = Math.hypot(dx, dy);
      if (r >= R) return [x, y];
      const t = 1 - r / R;
      const th = a * t * t * (3 - 2 * t); // smoothed at the edge
      const c = Math.cos(th);
      const s = Math.sin(th);
      return [cx + dx * c - dy * s, cy + dx * s + dy * c];
    }, ctx.resolution);
  },
});
