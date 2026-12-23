// Azar determinista: misma semilla, mismo resultado.

/** mulberry32 generator: fast and good enough for visual effects. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 2D gradient noise (Perlin-like), in about [-1, 1]. */
// Built noise functions by seed: a permutation table is 256 shuffles, and Noise asks for the same seeds every
// frame (two per Clone copy). Bounded so a seed animated over time can't grow it without end.
const noiseCache = new Map<number, (x: number, y: number) => number>();

export function noise2D(seed: number): (x: number, y: number) => number {
  const hit = noiseCache.get(seed);
  if (hit) return hit;
  const fn = buildNoise2D(seed);
  if (noiseCache.size >= 4096) noiseCache.delete(noiseCache.keys().next().value!);
  noiseCache.set(seed, fn);
  return fn;
}

/** noise2D with finer noise over it: `layers` of them, each twice as fine and half as strong (1: noise2D itself). */
export function layeredNoise2D(seed: number, layers = 1): (x: number, y: number) => number {
  const n = noise2D(seed);
  if (!(layers > 1)) return n;
  return (x, y) => {
    let sum = 0;
    for (let k = 0, f = 1; k < layers; k++, f *= 2) sum += n(x * f + k * NOISE_LAYER_SHIFT[0], y * f + k * NOISE_LAYER_SHIFT[1]) / f;
    return sum;
  };
}

/** How many layers of noise a Layers value asks for (1–6). */
export const noiseLayers = (value: unknown): number => Math.max(1, Math.min(6, Math.round(Number(value) || 1)));

/** How far each layer of 2D noise lies from the one before, so that they don't line up. */
export const NOISE_LAYER_SHIFT = [17.3, 31.7] as const;

function buildNoise2D(seed: number): (x: number, y: number) => number {
  const rand = rng(seed);
  const perm = new Uint8Array(512);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [p[i], p[j]] = [p[j]!, p[i]!];
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255]!;

  const grad = (h: number, x: number, y: number) => {
    switch (h & 7) {
      case 0: return x + y;
      case 1: return -x + y;
      case 2: return x - y;
      case 3: return -x - y;
      case 4: return x;
      case 5: return -x;
      case 6: return y;
      default: return -y;
    }
  };
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const X = xi & 255;
    const Y = yi & 255;
    const xf = x - xi;
    const yf = y - yi;
    const u = fade(xf);
    const v = fade(yf);
    const aa = perm[perm[X]! + Y]!;
    const ab = perm[perm[X]! + Y + 1]!;
    const ba = perm[perm[X + 1]! + Y]!;
    const bb = perm[perm[X + 1]! + Y + 1]!;
    const x1 = grad(aa, xf, yf) + u * (grad(ba, xf - 1, yf) - grad(aa, xf, yf));
    const x2 = grad(ab, xf, yf - 1) + u * (grad(bb, xf - 1, yf - 1) - grad(ab, xf, yf - 1));
    return x1 + v * (x2 - x1);
  };
}
