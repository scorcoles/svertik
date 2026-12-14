import { mapDeformer } from '../geometry';
import { defineModifier, deg, fromFraction } from '../modifier';

/**
 * Tunnel's numbers from its parameters and the drawing's box: centre x, y; Radius; radians per px across; the
 * drawing's middle across and down (moved by Shift); Turn (radians); for Disc the drawing's height, 0 for Tunnel.
 * Eight at most: svertikGL's warp has eight numbers (each.ts and batch.ts read them in this order).
 */
export function tunnelValues(p: { center: [number, number]; radius: number; sweep: number; width: number; shift: number; turn: number; profile: string }, b: { x: number; y: number; width: number; height: number }): number[] | null {
  if (!(b.width > 0) || !(b.height > 0) || !(p.radius > 0) || !p.sweep) return null;
  const [cx, cy] = fromFraction(b as never, p.center);
  const around = p.width > 0 ? p.width : b.width;
  return [cx, cy, p.radius, deg(p.sweep) / around, b.x + b.width / 2, b.y + b.height / 2 - p.shift, deg(p.turn), p.profile === 'disc' ? b.height : 0];
}

/** Where Tunnel takes a point, from its numbers (tunnelValues). */
export function tunnelPoint(u: readonly number[], x: number, y: number): [number, number] {
  const [cx, cy, radius, k, x0, y0, turn, disc] = u as [number, number, number, number, number, number, number, number];
  const theta = turn + k * (x - x0) - Math.PI / 2;
  // (Disc: from Radius at the top edge, half its height above the middle, to the centre at the bottom.)
  const r = disc > 0 ? radius * Math.max(0, 0.5 - (y - y0) / disc) : radius * Math.exp(-k * (y - y0));
  return [cx + r * Math.cos(theta), cy + r * Math.sin(theta)];
}

/**
 * Tunnel: the drawing wrapped around a centre. Across it is around (Width px cover Sweep degrees, clockwise, its
 * middle at the top; Width 0: the drawing's own width), and down it is in: Profile Tunnel takes it towards the centre
 * ever faster, so that each shape keeps its proportions (a grid of squares becomes rings of squares growing smaller
 * towards the middle: a tunnel; it never reaches the centre), its middle row Radius px from the centre; Disc takes it
 * in evenly, its top edge at Radius and its bottom edge at the centre. Shift moves the drawing down before it is
 * wrapped (animate it: a flight into the tunnel), Turn turns it. Drawings with the same middle and Width wrap alike,
 * whatever their size: tiles of several sizes in the same grid stay nested.
 */
export const tunnel = defineModifier({
  type: 'tunnel',
  label: 'Tunnel',
  kind: 'deformer',
  params: {
    profile: { type: 'enum', default: 'tunnel', options: ['tunnel', 'disc'] as const, label: 'Profile', animatable: false },
    radius: { type: 'number', default: 800, min: 1, max: 4000, step: 1, unit: 'px', label: 'Radius', sliderCurve: 'quadratic', random: [300, 1200] },
    sweep: { type: 'angle', default: 360, label: 'Sweep', ramp: false },
    width: { type: 'number', default: 0, min: 0, max: 20000, step: 1, unit: 'px', label: 'Width', sliderCurve: 'quadratic', ramp: false },
    shift: { type: 'number', default: 0, step: 1, unit: 'px', label: 'Shift' },
    turn: { type: 'angle', default: 0, label: 'Turn', random: [-180, 180] },
    center: { type: 'point', default: [0.5, 0.5], unit: 'fraction', label: 'Center' },
  },
  apply(geo, p, ctx) {
    const u = tunnelValues(p, ctx.bounds);
    if (!u) return geo;
    // (Fine enough pieces for the curves: a 24th of the length that turns a radian.)
    const piece = Math.abs(1 / u[3]!) / 24;
    return mapDeformer(geo, ([x, y]) => tunnelPoint(u, x, y), ctx.resolution > 0 ? Math.min(ctx.resolution, piece) : piece);
  },
});
