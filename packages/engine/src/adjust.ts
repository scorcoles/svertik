// Image adjustments: an image object's own colour corrections (brightness, contrast, saturation…), mostly the ones CSS
// and SVG filters document (W3C Filter Effects, "Shorthands"). They come down to a curve per channel, one colour
// matrix and a few steps after it (adjustPixel), worked out here once: SVG draws them as filter primitives on the
// <image>, svertikGL in the image's own shader (a few operations a pixel), Apply writes them into the pixels.
import type { ParamSpec } from './modifier';

/** The adjustments an image object may have (`ObjectNode.adjust`), each neutral at its default (but see ALWAYS). */
export const ADJUSTMENTS = {
  brightness: { type: 'number', display: 'percent', default: 0, min: -1, max: 1, step: 0.01, label: 'Brightness' },
  contrast: { type: 'number', display: 'percent', default: 0, min: -1, max: 1, step: 0.01, label: 'Contrast' },
  // Levels: what becomes black (this) and white (`levelsWhite`), the rest stretched between them.
  levels: { type: 'number', display: 'percent', default: 0, min: 0, max: 0.95, step: 0.01, label: 'Black point' },
  shadows: { type: 'number', display: 'percent', default: 0, min: -1, max: 1, step: 0.01, label: 'Shadows' },
  highlights: { type: 'number', display: 'percent', default: 0, min: -1, max: 1, step: 0.01, label: 'Highlights' },
  gamma: { type: 'number', default: 1, min: 0.2, max: 5, step: 0.01, label: 'Gamma' },
  fade: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Fade' },
  saturation: { type: 'number', display: 'percent', default: 0, min: -1, max: 1, step: 0.01, label: 'Saturation' },
  vibrance: { type: 'number', display: 'percent', default: 0, min: -1, max: 1, step: 0.01, label: 'Vibrance' },
  hue: { type: 'angle', default: 0, label: 'Hue' },
  temperature: { type: 'number', display: 'percent', default: 0, min: -1, max: 1, step: 0.01, label: 'Temperature' },
  tint: { type: 'number', display: 'percent', default: 0, min: -1, max: 1, step: 0.01, label: 'Tint' },
  sepia: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Sepia' },
  // Colorize: the picture as one colour (`colorizeColor`), each pixel as light as it was; how much of the way.
  colorize: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Colorize' },
  invert: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Invert' },
  posterize: { type: 'number', default: 4, min: 2, max: 16, step: 1, label: 'Posterize' },
  threshold: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Threshold' },
} satisfies Record<string, ParamSpec>;

/** Values that go with an adjustment (not adjustments themselves): added and removed with it, shown beside it. */
export const ADJUSTMENT_EXTRAS: Record<string, Record<string, ParamSpec>> = {
  levels: { levelsWhite: { type: 'number', display: 'percent', default: 1, min: 0.05, max: 1, step: 0.01, label: 'White point' } },
  colorize: { colorizeColor: { type: 'color', default: '#e0a060', label: 'Color' } },
};

/** What an adjustment starts at when it is added (its default, unless that would change nothing to see). */
export const ADJUSTMENT_ADDED: Record<string, number> = { colorize: 1 };

/** An adjustment's name where its first value's label isn't it (Levels: its first value is the Black point). */
export const ADJUSTMENT_NAMES: Record<string, string> = { levels: 'Levels' };

/** Adjustments that act whenever they are there, whatever their value (Posterize at 4 levels still posterizes). */
const ALWAYS = new Set(['levels', 'posterize', 'threshold']);

export type AdjustmentName = keyof typeof ADJUSTMENTS;

/**
 * What an image draws its colours through, in this order: a curve per channel (`gamma`, then `shadows` and
 * `highlights`), the colour `matrix` (3 rows of r, g, b, offset), `vibrance`, `posterize` (levels, 0 none) and
 * `threshold` (−1 none). See adjustPixel.
 */
export interface ImageAdjust { matrix: number[]; gamma: number; shadows: number; highlights: number; vibrance: number; posterize: number; threshold: number }

type Row = [number, number, number, number];
type M = [Row, Row, Row];

const IDENTITY: M = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]];
const diag = (r: number, g: number, b: number, o = 0): M => [[r, 0, 0, o], [0, g, 0, o], [0, 0, b, o]];
const linear = (m: number[][]): M => m.map((row) => [row[0]!, row[1]!, row[2]!, 0]) as M;

/** `a` after `b`: what `b` gives, through `a`. */
function then(a: M, b: M): M {
  return a.map((row) => [0, 1, 2, 3].map((j) => row[0] * b[0][j]! + row[1] * b[1][j]! + row[2] * b[2][j]! + (j === 3 ? row[3] : 0))) as M;
}

/** A colour as 0–1 r, g, b (orange if not understood). */
function rgb(color: unknown): [number, number, number] {
  const hex = /^#?([0-9a-f]{6})/i.exec(String(color ?? ''))?.[1];
  if (!hex) return [0.88, 0.63, 0.38];
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
}

/** One adjustment's matrix (W3C Filter Effects' matrices for hue, saturation and sepia); `extra`, its other values. */
function matrixOf(name: string, v: number, extra: Record<string, unknown> = {}): M | null {
  switch (name) {
    case 'colorize': {
      // The pixel's luminance, as twice the colour at mid grey (white goes past it towards white, as far as it can).
      const a = Math.max(0, Math.min(1, v)), c = rgb(extra.colorizeColor);
      const lum = [0.2126, 0.7152, 0.0722];
      return [0, 1, 2].map((r) => [0, 1, 2].map((k) => (1 - a) * (r === k ? 1 : 0) + a * 2 * c[r]! * lum[k]!).concat(0)) as M;
    }
    case 'brightness': return diag(1 + v, 1 + v, 1 + v);
    case 'contrast': { const k = 1 + v; return diag(k, k, k, 0.5 - 0.5 * k); }
    case 'saturation': {
      const s = Math.max(0, 1 + v);
      return linear([[0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s], [0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s], [0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s]]);
    }
    case 'hue': {
      const a = (v * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
      return linear([
        [0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928],
        [0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283],
        [0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072],
      ]);
    }
    // Warmer: more red and less blue; cooler, the other way.
    case 'temperature': return diag(1 + 0.25 * v, 1, 1 - 0.25 * v);
    // Magenta (more red and blue, less green) or green.
    case 'tint': return diag(1 + 0.1 * v, 1 - 0.2 * v, 1 + 0.1 * v);
    // Blacks lifted towards grey, whites kept: a matte, faded print.
    case 'fade': { const k = 0.3 * Math.max(0, Math.min(1, v)); return diag(1 - k, 1 - k, 1 - k, k); }
    case 'levels': {
      const black = Math.max(0, Math.min(0.95, v)), white = Math.max(black + 0.01, Math.min(1, Number(extra.levelsWhite ?? 1)));
      const k = 1 / (white - black);
      return diag(k, k, k, -black * k);
    }
    case 'sepia': {
      const k = 1 - Math.max(0, Math.min(1, v));
      return linear([[0.393 + 0.607 * k, 0.769 - 0.769 * k, 0.189 - 0.189 * k], [0.349 - 0.349 * k, 0.686 + 0.314 * k, 0.168 - 0.168 * k], [0.272 - 0.272 * k, 0.534 - 0.534 * k, 0.131 + 0.869 * k]]);
    }
    case 'invert': { const a = Math.max(0, Math.min(1, v)); return diag(1 - 2 * a, 1 - 2 * a, 1 - 2 * a, a); }
    default: return null;
  }
}

/**
 * An image object's adjustments (numbers, formulas already worked out): the matrix ones in the order they were
 * added, the curves and the rest in a fixed order (see ImageAdjust). Null when they change nothing.
 */
export function imageAdjust(adjust: Record<string, unknown> | undefined): ImageAdjust | null {
  if (!adjust) return null;
  const a: ImageAdjust = { matrix: [], gamma: 1, shadows: 0, highlights: 0, vibrance: 0, posterize: 0, threshold: -1 };
  let m = IDENTITY, changed = false;
  for (const [name, raw] of Object.entries(adjust)) {
    const v = Number(raw);
    const spec = (ADJUSTMENTS as Record<string, ParamSpec>)[name];
    if (!spec || !Number.isFinite(v) || (v === (spec as { default: number }).default && !ALWAYS.has(name))) continue;
    changed = true;
    if (name === 'gamma') a.gamma = Math.max(0.2, Math.min(5, v));
    else if (name === 'shadows' || name === 'highlights' || name === 'vibrance') a[name] = Math.max(-1, Math.min(1, v));
    else if (name === 'posterize') a.posterize = Math.max(2, Math.min(16, Math.round(v)));
    else if (name === 'threshold') a.threshold = Math.max(0, Math.min(1, v));
    else {
      const step = matrixOf(name, v, adjust);
      if (step) m = then(step, m);
    }
  }
  return changed ? { ...a, matrix: m.flat() } : null;
}

const LUM = [0.2126, 0.7152, 0.0722] as const;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** A channel through the curves: the gamma, then shadows lifted (or sunk) and highlights brought down (or up). */
export function adjustCurve(a: ImageAdjust, c: number): number {
  const g = Math.pow(clamp01(c), 1 / a.gamma);
  return clamp01(g + 1.5 * g * (1 - g) * (a.shadows * (1 - g) + a.highlights * g));
}

/** One pixel (0–1 r, g, b, not premultiplied) through an adjustment, as SVG and svertikGL draw it. */
export function adjustPixel(a: ImageAdjust, r: number, g: number, b: number): [number, number, number] {
  const c = [adjustCurve(a, r), adjustCurve(a, g), adjustCurve(a, b)];
  const m = a.matrix;
  let o = [0, 1, 2].map((i) => clamp01(m[i * 4]! * c[0]! + m[i * 4 + 1]! * c[1]! + m[i * 4 + 2]! * c[2]! + m[i * 4 + 3]!));
  if (a.vibrance) {
    // Duller colours saturated more than vivid ones.
    const l = LUM[0] * o[0]! + LUM[1] * o[1]! + LUM[2] * o[2]!, k = 1 + a.vibrance * (1 - (Math.max(...o) - Math.min(...o)));
    o = o.map((v) => clamp01(l + (v - l) * k));
  }
  if (a.posterize) { const n = a.posterize; o = o.map((v) => Math.floor(Math.min(v * n, n - 1)) / (n - 1)); }
  if (a.threshold >= 0) { const l = LUM[0] * o[0]! + LUM[1] * o[1]! + LUM[2] * o[2]!; o = [0, 1, 2].map(() => (l >= a.threshold ? 1 : 0)); }
  return o as [number, number, number];
}

/**
 * The SVG filter primitives for an adjustment, in adjustPixel's order: the curves as a table, the matrix, Vibrance
 * as a plain saturation (SVG can't weigh it by how vivid each pixel is), Posterize and Threshold as discrete tables.
 */
export function adjustMarkup(a: ImageAdjust): string {
  const r = (v: number) => String(Math.round(v * 1e5) / 1e5);
  const funcs = (type: string, values: number[]) => `<feComponentTransfer>${['R', 'G', 'B'].map((c) => `<feFunc${c} type="${type}" tableValues="${values.map(r).join(' ')}"/>`).join('')}</feComponentTransfer>`;
  let out = '';
  if (a.gamma !== 1 || a.shadows || a.highlights) out += funcs('table', Array.from({ length: 65 }, (_, i) => adjustCurve(a, i / 64)));
  const [m0, m1, m2, m3, m4, m5, m6, m7, m8, m9, m10, m11] = a.matrix.map(r);
  out += `<feColorMatrix type="matrix" values="${m0} ${m1} ${m2} 0 ${m3} ${m4} ${m5} ${m6} 0 ${m7} ${m8} ${m9} ${m10} 0 ${m11} 0 0 0 1 0"/>`;
  if (a.vibrance) out += `<feColorMatrix type="saturate" values="${r(Math.max(0, 1 + 0.5 * a.vibrance))}"/>`;
  if (a.posterize) out += funcs('discrete', Array.from({ length: a.posterize }, (_, i) => i / (a.posterize - 1)));
  if (a.threshold >= 0) {
    const l = LUM.map(r).join(' ');
    out += `<feColorMatrix type="matrix" values="${l} 0 0 ${l} 0 0 ${l} 0 0 0 0 0 1 0"/>` + funcs('discrete', Array.from({ length: 100 }, (_, i) => ((i + 0.5) / 100 >= a.threshold ? 1 : 0)));
  }
  return out;
}
