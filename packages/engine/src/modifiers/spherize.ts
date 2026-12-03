import { mapDeformer } from '../geometry';
import { defineModifier, fromFraction } from '../modifier';

/**
 * Bulges (strength > 0) or pinches (strength < 0) what falls inside a circle.
 * The circle's edge doesn't move, so there are no jumps with what is outside.
 */
export const spherize = defineModifier({
  type: 'spherize',
  label: 'Spherize',
  kind: 'deformer',
  params: {
    center: { type: 'point', default: [0.5, 0.5], unit: 'fraction', group: 'Falloff' },
    radius: { type: 'number', default: 0.5, min: 0, max: 2, step: 0.01, unit: 'fraction', group: 'Falloff', ramp: false },
    strength: { type: 'number', display: 'percent', default: 0.5, min: -1, max: 1, step: 0.01 },
  },
  apply(geo, p, ctx) {
    const [cx, cy] = fromFraction(ctx.bounds, p.center);
    const R = p.radius * Math.max(ctx.bounds.width, ctx.bounds.height);
    if (R <= 0 || p.strength === 0) return geo;
    const k = Math.min(1, Math.abs(p.strength));
    // Radial profile: d ∈ [0, 1] → d' ∈ [0, 1], monotonic and with f(1) = 1.
    const profile =
      p.strength > 0
        ? (d: number) => d + (Math.sin((d * Math.PI) / 2) - d) * k
        : (d: number) => d + (1 - Math.cos((d * Math.PI) / 2) - d) * k;
    return mapDeformer(geo, ([x, y]) => {
      const dx = x - cx;
      const dy = y - cy;
      const r = Math.hypot(dx, dy);
      if (r === 0 || r >= R) return [x, y];
      const f = (profile(r / R) * R) / r;
      return [cx + dx * f, cy + dy * f];
    }, ctx.resolution, (p0, s) => {
      // A segment whose hull's box misses the circle doesn't move: no need to cut it.
      const xs = [p0[0], s.c1[0], s.c2[0], s.p[0]], ys = [p0[1], s.c1[1], s.c2[1], s.p[1]];
      const nx = Math.max(Math.min(...xs), Math.min(cx, Math.max(...xs))), ny = Math.max(Math.min(...ys), Math.min(cy, Math.max(...ys)));
      return Math.hypot(nx - cx, ny - cy) < R;
    });
  },
});
