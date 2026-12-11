import { mapDeformer, type Bounds } from '../geometry';
import { defineModifier } from '../modifier';

/** A Fold's sheet, worked out from its settings and the drawing's box (shared with svertikGL). */
export interface FoldSheet {
  /** The middle of the box, the folds' direction (radians: across them), how many radians a pixel turns them, where they start and how much they squeeze. */
  cx: number; cy: number; angle: number; k: number; phase: number; squeeze: number;
  /** Sharp pleats (/\/\/\, an accordion's flat faces) instead of soft waves. */
  sharp?: boolean;
}

export function foldSheet(p: { folds: number; depth: number; angle: number; phase: number; profile?: string }, b: Bounds): FoldSheet | null {
  const a = (p.angle * Math.PI) / 180, across = Math.abs(b.width * Math.cos(a)) + Math.abs(b.height * Math.sin(a));
  const folds = Math.max(0.1, p.folds), squeeze = 0.9 * Math.max(0, Math.min(1, p.depth));
  if (!(across > 0) || !(squeeze > 0)) return null;
  return { cx: b.x + b.width / 2, cy: b.y + b.height / 2, angle: a, k: (2 * Math.PI * folds) / across, phase: (p.phase * Math.PI) / 180, squeeze, sharp: p.profile === 'sharp' };
}

/**
 * Where a point of the sheet is seen once folded: across the folds, the sheet's own length (`s`) is longer than
 * what it covers where it turns away (it is seen foreshortened) and shorter where it faces you. Seen from the
 * front, `x` solves x = s + squeeze / 2k · sin(2kx + 2·phase): squeezed by 1 + squeeze on the slopes, eased by
 * 1 − squeeze on the crests and troughs, as wide as it was over a whole fold.
 */
export function foldPoint(f: FoldSheet, x: number, y: number): [number, number] {
  const c = Math.cos(f.angle), s = Math.sin(f.angle), dx = x - f.cx, dy = y - f.cy;
  const u = dx * c + dy * s, v = -dx * s + dy * c, by = f.squeeze / (2 * f.k);
  let t = u;
  if (f.sharp) {
    // Flat faces, every other one turned away: seen narrower by 1 − squeeze, the ones facing you wider by 1 + squeeze.
    const turn = f.k * u + f.phase, at = turn - 2 * Math.PI * Math.floor(turn / (2 * Math.PI)), half = Math.PI / f.k;
    t = u - at / f.k + (at < Math.PI ? (at / f.k) * (1 - f.squeeze) : half * (1 - f.squeeze) + ((at - Math.PI) / f.k) * (1 + f.squeeze));
  } else for (let i = 0; i < 6; i++) t = u + by * Math.sin(2 * f.k * t + 2 * f.phase);
  return [f.cx + t * c - v * s, f.cy + t * s + v * c];
}

/**
 * Fold: the drawing as a sheet folded in pleats (a curtain, a fan, a folded poster): soft waves or sharp ones
 * (Profile: /\/\/\, an accordion). Folds is how many there are
 * across the drawing, Depth how deep (the sheet is seen foreshortened where it turns away), Angle which way they run
 * and Phase where they are (animate it to make them travel). svertikGL lights each pleat from Light: the side that
 * faces it lighter towards Highlight, the other darker towards Shadow, with Shine on the crests, as much as Lighting
 * says (0: the fold alone); SVG and the command line draw the folded shape alone.
 */
export const fold = defineModifier({
  type: 'fold',
  label: 'Fold',
  kind: 'deformer',
  params: {
    profile: { type: 'enum', default: 'soft', options: ['soft', 'sharp'] as const, label: 'Profile', animatable: false },
    folds: { type: 'number', default: 6, min: 0.5, max: 60, step: 0.5, label: 'Folds' },
    depth: { type: 'number', display: 'percent', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Depth' },
    angle: { type: 'angle', default: 0, label: 'Angle' },
    phase: { type: 'angle', default: 0, label: 'Phase' },
    light: { type: 'angle', default: 200, label: 'Light' },
    lighting: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Lighting' },
    shine: { type: 'number', display: 'percent', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Shine' },
    shadow: { type: 'color', default: '#000000', label: 'Shadow' },
    highlight: { type: 'color', default: '#ffffff', label: 'Highlight' },
  },
  apply(geo, p, ctx) {
    const f = foldSheet(p, ctx.bounds);
    if (!f) return geo;
    return mapDeformer(geo, ([x, y]) => foldPoint(f, x, y), ctx.resolution);
  },
});
