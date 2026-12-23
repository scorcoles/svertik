import { mapDeformer } from '../geometry';
import { defineModifier, deg, fromFraction } from '../modifier';
import { bentSolid } from '../solidmesh';
import { isOneSolid, showSolid } from '../solidshape';

/** Concentric waves from a point, like a drop in water; they fade with the distance. A solid rises and falls along an axis, in rings round it. */
export const ripple = defineModifier({
  type: 'ripple',
  label: 'Ripple',
  kind: 'deformer',
  params: {
    amplitude: { type: 'number', default: 0.03, min: 0, max: 0.2, step: 0.005, unit: 'fraction' },
    wavelength: { type: 'number', default: 0.15, min: 0.02, max: 1, step: 0.01, unit: 'fraction', ramp: false },
    phase: { type: 'angle', default: 0, rate: 90 },
    decay: { type: 'number', default: 1, min: 0, max: 5, step: 0.1, ramp: false },
    center: { type: 'point', default: [0.5, 0.5], unit: 'fraction', in3d: 'flat' },
    along: { type: 'enum', default: 'y', options: ['x', 'y', 'z'] as const, label: 'Axis', animatable: false, in3d: 'solid' },
  },
  apply(geo, p, ctx) {
    const solid = geo.solid3d?.shapes === geo.shapes ? geo.solid3d : undefined;
    if (solid) {
      if (!(p.wavelength > 0) || (!p.amplitude && !isOneSolid(geo))) return geo;
      const k = p.along === 'x' ? 0 : p.along === 'z' ? 2 : 1;
      const made = bentSolid(solid, ({ size }) => Math.min(size / 90, (size * p.wavelength) / 16), ({ lo, hi, size }) => ({ type: 'ripple', values: [...lo.map((v, i) => (v + hi[i]!) / 2), p.amplitude * size, (2 * Math.PI) / (p.wavelength * size), deg(p.phase), p.decay / size, k] }));
      return { ...geo, ...showSolid(geo.viewBox, made, ctx.light, isOneSolid(geo)) };
    }
    const size = Math.max(ctx.bounds.width, ctx.bounds.height);
    const A = p.amplitude * size;
    const L = p.wavelength * size;
    if (A === 0 || L <= 0) return geo;
    const [cx, cy] = fromFraction(ctx.bounds, p.center);
    const ph = deg(p.phase);
    return mapDeformer(geo, ([x, y]) => {
      const dx = x - cx;
      const dy = y - cy;
      const r = Math.hypot(dx, dy);
      if (r === 0) return [x, y];
      const off = A * Math.sin((2 * Math.PI * r) / L - ph) * Math.exp((-p.decay * r) / size);
      return [x + (dx / r) * off, y + (dy / r) * off];
    }, ctx.resolution);
  },
});
