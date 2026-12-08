import type { WindSpec } from '../geometry';
import { noise2D } from '../random';

// The air of a Wind effect at a place and a time: its mean velocity, scaled by gusts (smooth noise over
// time) and bent by eddies (smooth noise over space that drifts with the wind). Deterministic: the same
// seed, place and time give the same air.

const fields = new Map<number, (x: number, y: number) => number>();
const noiseOf = (seed: number) => {
  let field = fields.get(seed);
  if (!field) { fields.set(seed, field = noise2D(seed)); if (fields.size > 64) fields.delete(fields.keys().next().value!); }
  return field;
};

/** Adds the air of `winds` at (x, y) and time t (seconds) to `out`. */
export function airAt(winds: readonly WindSpec[], x: number, y: number, t: number, out: [number, number]): [number, number] {
  for (const wind of winds) {
    const [vx, vy] = wind.velocity, speed = Math.hypot(vx, vy);
    if (speed < 1e-9) continue;
    const n = noiseOf(Math.round(wind.seed));
    // Gusts: one curve over time, mostly above and below the mean, never backwards.
    const gust = Math.max(0, 1 + wind.gust * 1.6 * n(t * Math.max(0, wind.gustRate), 0.37));
    // Steady: how much of the mean velocity pushes (the eddies keep their strength and still travel with it).
    const steady = wind.steady ?? 1;
    let ax = vx * gust * steady, ay = vy * gust * steady;
    if (wind.turbulence > 0 && wind.scale > 0) {
      // Eddies carried by the mean wind (so a pattern travels across), and slowly changing as they go.
      const ux = vx / speed, uy = vy / speed, scale = wind.scale;
      const along = ((x - vx * t) * ux + (y - vy * t) * uy) / scale, across = (-(x - vx * t) * uy + (y - vy * t) * ux) / scale;
      const drift = t * 0.15;
      const faster = n(along + 11.3 + drift, across - 4.1), aside = n(along - 7.9, across + 23.7 + drift);
      const k = wind.turbulence * speed * gust;
      ax += (ux * faster - uy * aside * 1.2) * k;
      ay += (uy * faster + ux * aside * 1.2) * k;
    }
    out[0] += ax; out[1] += ay;
  }
  return out;
}

/** The strongest catch (1/s) of `winds`: how fast what they carry takes the air's speed. */
export const catchOf = (winds: readonly WindSpec[]) => winds.reduce((most, wind) => Math.max(most, Math.max(0, wind.catch)), 0);

/**
 * The air's speed in depth (towards the viewer) at (x, y) and time t: only eddies make it, as much as they
 * bend the wind in the plane. A sheet facing the viewer catches nothing else, so this is what starts a
 * flag flapping.
 */
export function airDepthAt(winds: readonly WindSpec[], x: number, y: number, t: number): number {
  let z = 0;
  for (const wind of winds) {
    const [vx, vy] = wind.velocity, speed = Math.hypot(vx, vy);
    if (speed < 1e-9 || !(wind.turbulence > 0) || !(wind.scale > 0)) continue;
    const n = noiseOf(Math.round(wind.seed));
    const gust = Math.max(0, 1 + wind.gust * 1.6 * n(t * Math.max(0, wind.gustRate), 0.37));
    const ux = vx / speed, uy = vy / speed;
    const along = ((x - vx * t) * ux + (y - vy * t) * uy) / wind.scale, across = (-(x - vx * t) * uy + (y - vy * t) * ux) / wind.scale;
    z += n(along + 41.7, across + 5.3 + t * 0.15) * wind.turbulence * speed * gust;
  }
  return z;
}
