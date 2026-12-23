import { mapDeformer } from '../geometry';
import { defineModifier, deg } from '../modifier';
import { bentSolid } from '../solidmesh';
import { isOneSolid, showSolid } from '../solidshape';

/** Makes the drawing wavy: moves each point across the direction of the wave. In a solid it runs along an axis, towards any side. */
export const wave = defineModifier({
  type: 'wave',
  label: 'Wave',
  kind: 'deformer',
  params: {
    amplitude: { type: 'number', default: 0.05, min: 0, max: 0.5, step: 0.005, unit: 'fraction' },
    wavelength: { type: 'number', default: 0.5, min: 0.01, max: 2, step: 0.01, unit: 'fraction', ramp: false },
    phase: { type: 'angle', default: 0, rate: 90 },
    direction: { type: 'angle', default: 0, in3d: 'flat' },
    along: { type: 'enum', default: 'y', options: ['x', 'y', 'z'] as const, label: 'Axis', animatable: false, in3d: 'solid' },
    towards: { type: 'angle', default: 0, label: 'Towards', in3d: 'solid' },
  },
  apply(geo, p, ctx) {
    const solid = geo.solid3d?.shapes === geo.shapes ? geo.solid3d : undefined;
    if (solid) {
      if (!(p.wavelength > 0) || (!p.amplitude && !isOneSolid(geo))) return geo;
      const k = p.along === 'x' ? 0 : p.along === 'z' ? 2 : 1, c = Math.cos(deg(p.towards)), s = Math.sin(deg(p.towards));
      // (Cut fine enough for its crests; from the middle, so that a wavelength that changes opens both ways.)
      const made = bentSolid(solid, ({ size }) => Math.min(size / 90, (size * p.wavelength) / 16), ({ lo, hi, size }) => {
        const rate = (2 * Math.PI) / (p.wavelength * size);
        return { type: 'wave', values: [p.amplitude * size, rate, deg(p.phase) - (rate * (lo[k]! + hi[k]!)) / 2, 0, ...(k === 0 ? [0, c, s] : k === 1 ? [c, 0, s] : [s, c, 0]), k] };
      });
      return { ...geo, ...showSolid(geo.viewBox, made, ctx.light, isOneSolid(geo)) };
    }
    const size = Math.max(ctx.bounds.width, ctx.bounds.height);
    const A = p.amplitude * size;
    const lambda = p.wavelength * size;
    if (A === 0 || lambda <= 0) return geo;
    const dir = deg(p.direction);
    const ux = Math.cos(dir);
    const uy = Math.sin(dir);
    const ph = deg(p.phase);
    return mapDeformer(geo, ([x, y]) => {
      const s = x * ux + y * uy;
      const off = A * Math.sin((2 * Math.PI * s) / lambda + ph);
      return [x - uy * off, y + ux * off];
    }, ctx.resolution);
  },
});
