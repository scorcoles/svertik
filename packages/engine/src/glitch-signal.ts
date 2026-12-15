// Glitch signals shared by the glitch effects and svertikGL: the moment a pattern is in, and RGB Split's jumps.

/**
 * The moment a glitch is in: with Rate, a new pattern that many times a second (0: one for good), each from
 * its own seed, so a glitch flickers with no formula. Shared by Blocks, Streaks and RGB Split.
 */
export const glitchMoment = (time: number, rate: number) => (rate > 0 ? Math.floor(Math.max(0, time) * rate) : 0);
/** The hash svertikGL's filters use (the same sums of fractions), so SVG and the GPU pick the same bands. */
export function glitchHash(x: number, y: number, seed: number): number {
  const fr = (v: number) => v - Math.floor(v);
  const qx = x + seed, qy = y + seed;
  const a0 = fr(qx * 0.1031), a1 = fr(qy * 0.1031), a2 = fr(qx * 0.1031);
  const d = a0 * (a1 + 33.33) + a1 * (a2 + 33.33) + a2 * (a0 + 33.33);
  const b0 = a0 + d, b1 = a1 + d, b2 = a2 + d;
  return fr((b0 + b1) * b2);
}

/**
 * RGB Split's shift at a moment: Distance, plus Jitter at some moments (Chance) when the whole picture splits
 * as one (Band 0). With Band, each row of that height jumps on its own (see `rgbJump`).
 */
export function rgbShift(p: { distance: number; jitter: number; chance: number; rate: number; band: number; seed: number; time: number }): number {
  if (p.band > 0 || !(p.jitter > 0)) return p.distance;
  return p.distance + rgbJump(0, glitchMoment(p.time, p.rate), p);
}
/** The extra shift of band `k` at moment `w`: Jitter × (0.4–1) with Chance, else 0. */
export function rgbJump(k: number, w: number, p: { jitter: number; chance: number; seed: number }): number {
  if (glitchHash(k, w, p.seed) >= p.chance) return 0;
  return p.jitter * (0.4 + 0.6 * glitchHash(k + 0.5, w, p.seed + 3.7));
}

