import { mapDeformer } from '../geometry';
import { defineModifier, fromFraction } from '../modifier';
import { bentSolid } from '../solidmesh';
import { isOneSolid, showSolid } from '../solidshape';

/**
 * Bulges (strength > 0) or pinches (strength < 0) what falls inside a circle.
 * The circle's edge doesn't move, so there are no jumps with what is outside. At 100 % it is a sphere seen from the
 * front; beyond, a lens: the middle is magnified as many times more and the rest is squeezed against the edge.
 * A solid goes towards a ball round its middle (strength > 0) or away from it.
 */
/**
 * Where a point at `d` of the radius (0–1) goes, for a strength (signed). Up to 1 it is a mix of staying and the
 * sphere's profile; past 1 that profile is raised to the strength, away from the edge (bulge) or the centre (pinch).
 */
export function spherized(d: number, strength: number): number {
  const k = Math.abs(strength), turn = (d * Math.PI) / 2;
  const base = d + ((strength > 0 ? Math.sin(turn) : 1 - Math.cos(turn)) - d) * Math.min(1, k), power = Math.max(1, k);
  return strength > 0 ? 1 - (1 - base) ** power : base ** power;
}

export const spherize = defineModifier({
  type: 'spherize',
  label: 'Spherize',
  kind: 'deformer',
  params: {
    center: { type: 'point', default: [0.5, 0.5], unit: 'fraction', group: 'Falloff', in3d: 'flat' },
    radius: { type: 'number', default: 0.5, min: 0, max: 2, step: 0.01, unit: 'fraction', group: 'Falloff', ramp: false },
    strength: { type: 'number', display: 'percent', default: 0.5, min: -4, max: 4, step: 0.01 },
  },
  apply(geo, p, ctx) {
    const solid = geo.solid3d?.shapes === geo.shapes ? geo.solid3d : undefined;
    if (solid) {
      if (!p.strength && !isOneSolid(geo)) return geo;
      const made = bentSolid(solid, ({ size }) => size / 90, ({ lo, hi, size }) => ({ type: 'spherize', values: [...lo.map((v, i) => (v + hi[i]!) / 2), p.radius * size, p.strength, 0, 0, 0] }));
      return { ...geo, ...showSolid(geo.viewBox, made, ctx.light, isOneSolid(geo)) };
    }
    const [cx, cy] = fromFraction(ctx.bounds, p.center);
    const R = p.radius * Math.max(ctx.bounds.width, ctx.bounds.height);
    if (R <= 0 || p.strength === 0) return geo;
    const strength = Math.max(-4, Math.min(4, p.strength));
    // Radial profile: d ∈ [0, 1] → d' ∈ [0, 1], monotonic and with f(1) = 1 (gl: batch.ts `warped`, each.ts `warpPoint`).
    const profile = (d: number) => spherized(d, strength);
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
