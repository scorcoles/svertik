import { mapDeformer, type Bounds } from '../geometry';
import { defineModifier } from '../modifier';

/** A Fold's sheet, worked out from its settings and the drawing's box (shared with svertikGL). */
export interface FoldSheet {
  /** Where it folds towards (its origin), the pleats' direction (radians, across them), radians a pixel of sheet turns them, where they start. */
  ox: number; oy: number; angle: number; k: number; phase: number;
  /** Sharp pleats (/\/\/, an accordion's flat faces) instead of soft waves. */
  sharp: boolean;
  /** How far each face turns away at most (radians: 90° is closed), and how wide the sheet is seen (its cosine). */
  turn: number; seen: number;
  /** Soft pleats: the waves' terms (J2, J4, J6 over J0 of `turn`), so the sheet's length becomes what is seen. */
  terms: [number, number, number];
  /** Perspective: how much nearer the crests are than the creases, as a share of a sheet seen at its distance (0: none). */
  near: number;
}

/** Bessel function of the first kind, order m (its series: enough up to 90°). */
function bessel(m: number, x: number): number {
  let sum = 0, term = Math.pow(x / 2, m);
  for (let f = 1; f <= m; f++) term /= f;
  for (let j = 0; j < 12; j++) {
    sum += term;
    term *= -(x * x / 4) / ((j + 1) * (j + 1 + m));
  }
  return sum;
}

export function foldSheet(p: { folds: number; amount: number; angle: number; phase: number; profile?: string; origin?: unknown; perspective?: number }, b: Bounds): FoldSheet | null {
  const a = (p.angle * Math.PI) / 180, across = Math.abs(b.width * Math.cos(a)) + Math.abs(b.height * Math.sin(a));
  // (Negative: folded the other way, each crest a crease and each crease a crest: the pleats half a wave along.)
  const amount = Math.min(1, Math.abs(p.amount)), back = p.amount < 0 ? Math.PI : 0;
  if (!(across > 0) || !(amount > 0)) return null;
  const o = Array.isArray(p.origin) ? p.origin as number[] : [0.5, 0.5];
  // Amount is how much narrower it is seen across the pleats (50 %: half as wide): each face turns as far as that takes.
  const turn = Math.acos(1 - amount), j0 = bessel(0, turn), folds = Math.max(1, Math.round(p.folds));
  return {
    ox: b.x + (o[0] ?? 0.5) * b.width, oy: b.y + (o[1] ?? 0.5) * b.height, angle: a,
    // Folds creases across the drawing: Folds + 1 faces, the Origin on a crease when they are odd, mid-face when even.
    k: (Math.PI * (folds + 1)) / across, phase: (p.phase * Math.PI) / 180 + (folds % 2 ? 0 : Math.PI / 2) + back, sharp: p.profile === 'sharp',
    turn, seen: 1 - amount, terms: [bessel(2, turn) / j0, bessel(4, turn) / j0, bessel(6, turn) / j0],
    near: 0.12 * Math.max(0, Math.min(1, p.perspective ?? 0)) * Math.sin(turn),
  };
}

/**
 * How far along a sheet `s` (across the pleats, from the origin) is seen once folded. Each bit of sheet turns
 * away by turn·sin(ks + phase) (soft) or ±turn (sharp) and is seen that much shorter: sharp faces all alike, soft
 * waves squeezed most on their slopes (the series of that length, scaled so a whole pleat is seen as wide as a
 * sharp one).
 */
export function foldAlong(f: FoldSheet, s: number): number {
  if (f.sharp) return f.seen * s;
  let wave = 0;
  for (let n = 1; n <= 3; n++) wave += f.terms[n - 1]! * (Math.sin(2 * n * (f.k * s + f.phase)) - Math.sin(2 * n * f.phase)) / (n * f.k);
  return f.seen * (s + wave);
}

/**
 * How much larger the sheet at `s` is seen for being nearer (a crest) or smaller for being further (a crease):
 * its height over the pleat's middle, from −1 in a crease to 1 on a crest, through the perspective.
 */
export function foldNear(f: FoldSheet, s: number): number {
  if (!f.near) return 1;
  const turn = f.k * s + f.phase, at = turn - 2 * Math.PI * Math.floor(turn / (2 * Math.PI));
  const height = f.sharp ? (2 * Math.abs(at - Math.PI)) / Math.PI - 1 : Math.cos(at);
  return 1 / (1 - f.near * height);
}

/** Where a point of the sheet is seen once folded (towards the origin across the pleats; along them, where it was). */
export function foldPoint(f: FoldSheet, x: number, y: number): [number, number] {
  const c = Math.cos(f.angle), s = Math.sin(f.angle), dx = x - f.ox, dy = y - f.oy;
  const u = dx * c + dy * s, v = (-dx * s + dy * c) * foldNear(f, u), t = foldAlong(f, u);
  return [f.ox + t * c - v * s, f.oy + t * s + v * c];
}

/**
 * Fold: the drawing as a sheet folded in pleats (a curtain, a fan, a folded poster), soft waves or sharp ones
 * (Profile: /\/\/\, an accordion). Amount is how folded it is, as how much narrower it is seen across the pleats
 * (0 flat, 50 % half as wide, 1 closed up into its Origin: nothing to see). Perspective makes the crests, nearer, look
 * taller and the creases shorter (its edges zigzag).
 * Folds is how many creases there are across the drawing (1: folded once, through the Origin), Angle which way they run and Phase where they are (animate
 * it to make them travel). svertikGL lights each pleat from Light: the side that faces it lighter towards
 * Highlight, the other darker towards Shadow, with Shine on the crests, as much as Lighting says (0: the fold
 * alone); SVG and the command line draw the folded shape alone.
 */
export const fold = defineModifier({
  type: 'fold',
  label: 'Fold',
  kind: 'deformer',
  params: {
    profile: { type: 'enum', default: 'soft', options: ['soft', 'sharp'] as const, label: 'Profile', animatable: false },
    amount: { type: 'number', display: 'percent', default: 0.5, min: -1, max: 1, step: 0.01, label: 'Amount' },
    origin: { type: 'point', default: [0.5, 0.5], unit: 'fraction', label: 'Origin' },
    folds: { type: 'number', default: 6, min: 1, max: 60, step: 1, label: 'Folds' },
    perspective: { type: 'number', display: 'percent', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Perspective' },
    angle: { type: 'angle', default: 0, label: 'Angle' },
    phase: { type: 'angle', default: 0, rate: 90, label: 'Phase' },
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
