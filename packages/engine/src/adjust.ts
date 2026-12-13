// Image adjustments: colour corrections of a picture (brightness, contrast, saturation…), mostly the ones CSS and
// SVG filters document (W3C Filter Effects, "Shorthands"). Each is an effect of the stack (modifiers/adjust.ts)
// that adds its step to what the picture already has (composeAdjust); together they come down to a curve per
// channel, one colour matrix and a few steps after it (adjustPixel): SVG draws them as filter primitives on the
// <image>, svertikGL in the image's own shader (a few operations a pixel), Apply writes them into the pixels.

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
      const a = Math.max(0, Math.min(1, v)), c = rgb(extra.color);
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
    case 'tintbalance': return diag(1 + 0.1 * v, 1 - 0.2 * v, 1 + 0.1 * v);
    // Blacks lifted towards grey, whites kept: a matte, faded print.
    case 'fade': { const k = 0.3 * Math.max(0, Math.min(1, v)); return diag(1 - k, 1 - k, 1 - k, k); }
    case 'levels': {
      const black = Math.max(0, Math.min(0.95, v)), white = Math.max(black + 0.01, Math.min(1, Number(extra.white ?? 1)));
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

/** An adjustment that changes nothing. */
export const NO_ADJUST: ImageAdjust = { matrix: IDENTITY.flat(), gamma: 1, shadows: 0, highlights: 0, vibrance: 0, posterize: 0, threshold: -1 };

const clampTo = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * `a` with one more step (an adjustment effect's `type` and its values) after it: the matrix ones in the stack's
 * order, the curves before the matrix and the rest after it whatever their place (see ImageAdjust); a second
 * Posterize or Threshold takes the place of the first.
 */
export function composeAdjust(a: ImageAdjust | undefined, type: string, p: Record<string, unknown>): ImageAdjust {
  const out: ImageAdjust = { ...(a ?? NO_ADJUST) };
  const v = Number(p.amount ?? 0);
  switch (type) {
    case 'gamma': out.gamma = clampTo(out.gamma * clampTo(Number(p.gamma ?? 1), 0.2, 5), 0.04, 25); break;
    case 'shadows': case 'highlights': case 'vibrance': out[type] = clampTo(out[type] + v, -1, 1); break;
    case 'posterize': out.posterize = clampTo(Math.round(Number(p.levels ?? 4)), 2, 16); break;
    case 'threshold': out.threshold = clampTo(Number(p.level ?? 0.5), 0, 1); break;
    default: {
      const step = matrixOf(type, type === 'hue' ? Number(p.angle ?? 0) : type === 'levels' ? Number(p.black ?? 0) : v, p);
      if (step) out.matrix = then(step, unflat(out.matrix)).flat();
    }
  }
  return out;
}

const unflat = (m: number[]): M => [m.slice(0, 4), m.slice(4, 8), m.slice(8, 12)] as M;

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
