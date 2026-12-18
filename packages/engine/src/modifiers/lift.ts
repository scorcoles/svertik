import { brightnessSampler } from '../brightness';
import { bounds, mapDeformer, type Vec2 } from '../geometry';
import { defineModifier, fromFraction } from '../modifier';
import { noise2D } from '../random';

/**
 * Lift: the drawing raised into a relief of smooth noise and seen tilted, as a sheet held in front of the camera
 * and leant back. Each point rises by `height` (a fraction of the drawing's size) times layered noise (`scale`,
 * `octaves`, `evolution`, `seed`); the sheet is then turned `tilt` degrees about a level line through `center`
 * (0: seen from straight above, flat; towards 90: seen edge on), along `turn`, with `perspective` making what comes
 * nearer larger. Points spread evenly over the sheet bunch up where it is seen edge on: a dust (Dust › Lift) shows
 * folds there, bright ridges that grow out of the relief by themselves; lines become a landscape of wire.
 * From Object: the height is the brightness of another object (`source`, as it is drawn now: it may be hidden, move,
 * be a gradient, a text, a picture), white the highest, its edges `softness` px soft (the noise's own values are then unused).
 */

/** Where Lift takes a point (svertikGL's `lifted` in batch.ts does the same: change them together). */
export interface LiftView {
  /** Height in px, frequency (1 / px), evolution, the box's corner, octaves. */
  height: number; frequency: number; evolution: number; x0: number; y0: number; octaves: number;
  /** How much of the noise is added (1 alone; Roughness over an object's map). */
  rough: number;
  /** Centre, tilt and turn (radians), perspective (0–1) and the drawing's size (px), which it is measured against. */
  cx: number; cy: number; tilt: number; turn: number; perspective: number; size: number;
}

/** Layered noise, −1…1 (each octave twice as fine and half as strong). */
export function liftHeight(n: (x: number, y: number) => number, a: number, b: number, octaves: number): number {
  let sum = 0, weight = 1, total = 0, f = 1;
  for (let k = 0; k < Math.max(1, Math.min(4, Math.round(octaves))); k++) { sum += n(a * f + k * 17.3, b * f + k * 31.7) * weight; total += weight; weight *= 0.5; f *= 2; }
  return sum / (total || 1);
}

export function liftPoint(v: LiftView, n: (x: number, y: number) => number, x: number, y: number, map?: ((q: Vec2) => number) | null): [number, number] {
  const rough = v.rough ? v.rough * liftHeight(n, (x - v.x0) * v.frequency + v.evolution, (y - v.y0) * v.frequency, v.octaves) : 0;
  const z = v.height * ((map ? map([x, y]) : 0) + rough);
  const ct = Math.cos(v.turn), st = Math.sin(v.turn), dx = x - v.cx, dy = y - v.cy;
  const u = dx * ct + dy * st, w = -dx * st + dy * ct;
  const c = Math.cos(v.tilt), s = Math.sin(v.tilt);
  const seen = w * c - z * s, near = w * s + z * c;
  const k = 1 / Math.max(0.1, 1 - (v.perspective * near) / (v.size || 1));
  const pu = u * k, pw = seen * k;
  return [v.cx + pu * ct - pw * st, v.cy + pu * st + pw * ct];
}

/**
 * A height read `radius` px around each point (the centre, and six taps on each of two rings): an object's edges
 * soft as wide as that, its insides as they are (svertikGL's lift does the same taps).
 */
export const LIFT_TAPS: readonly [number, number, number][] = [[0, 0, 2],
  ...Array.from({ length: 6 }, (_, k) => [Math.cos((k * Math.PI) / 3) * 0.5, Math.sin((k * Math.PI) / 3) * 0.5, 1.5] as [number, number, number]),
  ...Array.from({ length: 6 }, (_, k) => [Math.cos(((k + 0.5) * Math.PI) / 3), Math.sin(((k + 0.5) * Math.PI) / 3), 1] as [number, number, number])];

/** Where the soft slope lies: −1 inside the object (its outline stays low), 0 across it, 1 outside (its outline stays high). */
export const edgeOf = (edge: unknown): number => edge === 'outside' ? 1 : edge === 'inside' ? -1 : 0;

/** The softened height moved to that side: across the outline as it is, or wholly outside or inside it. */
export const toEdge = (h: number, edge: number): number => edge > 0 ? Math.min(1, h * 2) : edge < 0 ? Math.max(0, h * 2 - 1) : h;

export function softened(map: (q: Vec2) => number, radius: number, edge = 0): (q: Vec2) => number {
  if (!(radius > 0)) return map;
  const total = LIFT_TAPS.reduce((t, [, , w]) => t + w, 0);
  return ([x, y]) => { let sum = 0; for (const [dx, dy, w] of LIFT_TAPS) sum += map([x + dx * radius, y + dy * radius]) * w; return toEdge(sum / total, edge); };
}

export const lift = defineModifier({
  type: 'lift',
  label: 'Lift',
  kind: 'deformer',
  params: {
    from: { type: 'enum', default: 'noise', options: ['noise', 'object'] as const, label: 'From', animatable: false },
    source: { type: 'node', default: '', label: 'Object', showIf: { from: ['object'] } },
    softness: { type: 'number', default: 12, min: 0, max: 400, step: 1, unit: 'px', label: 'Softness', showIf: { from: ['object'] } },
    edge: { type: 'enum', default: 'center', options: ['center', 'outside', 'inside'] as const, label: 'Edge', animatable: false, showIf: { from: ['object'] } },
    height: { type: 'number', default: 0.15, min: 0, max: 1, step: 0.005, unit: 'fraction', label: 'Height' },
    scale: { type: 'number', default: 3, min: 0.1, max: 40, step: 0.1, label: 'Frequency', ramp: false, showIf: { from: ['noise'] } },
    octaves: { type: 'number', default: 3, min: 1, max: 4, step: 1, label: 'Detail', ramp: false, showIf: { from: ['noise'] } },
    tilt: { type: 'angle', default: 60, min: 0, max: 89, label: 'Tilt', group: 'View' },
    turn: { type: 'angle', default: 0, label: 'Turn', group: 'View' },
    perspective: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Perspective', group: 'View' },
    center: { type: 'point', default: [0.5, 0.5], unit: 'fraction', label: 'Center', group: 'View' },
    evolution: { type: 'number', default: 0, step: 0.01, group: 'Variation', rate: 0.3, showIf: { from: ['noise'] } },
    seed: { type: 'seed', default: 1, group: 'Variation', showIf: { from: ['noise'] } },
  },
  apply(geo, p, ctx) {
    const view = liftView(p, ctx.bounds);
    if (!view) return geo;
    const n = noise2D(p.seed);
    // (Its brightness worked out once on a grid and read from it.)
    const other = p.from === 'object' && p.source ? ctx.target?.(p.source, true) : null;
    const sharp = other?.shapes.length ? brightnessSampler(other, bounds(other)) : null;
    const map = sharp ? softened(sharp, Math.max(0, p.softness ?? 0), edgeOf(p.edge)) : null;
    return mapDeformer(geo, ([x, y]) => liftPoint(view, n, x, y, map), Math.max(ctx.resolution, view.size / (Math.max(0.1, p.scale) * 8 * 2 ** (view.octaves - 1))));
  },
});

/** Lift's values over a box, or null when it leaves the drawing as it is. */
export function liftView(p: { from?: string; height: number; scale: number; octaves: number; tilt: number; turn: number; perspective: number; center: [number, number]; evolution: number }, b: { x: number; y: number; width: number; height: number }): LiftView | null {
  const size = Math.max(b.width, b.height);
  if (!(size > 0) || !p.tilt) return null;
  const [cx, cy] = fromFraction(b, p.center);
  return { height: p.height * size, frequency: Math.max(0.1, p.scale) / size, evolution: p.evolution, x0: b.x, y0: b.y, rough: p.from === 'object' ? 0 : 1, octaves: Math.max(1, Math.min(4, Math.round(p.octaves))),
    cx, cy, tilt: (Math.min(89, Math.max(0, p.tilt)) * Math.PI) / 180, turn: (p.turn * Math.PI) / 180, perspective: Math.max(0, Math.min(1, p.perspective)), size };
}
