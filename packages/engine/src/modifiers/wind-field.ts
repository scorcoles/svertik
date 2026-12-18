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

/**
 * A wind at a place: its mean velocity there, where to read its eddies and along which axis. A straight wind is
 * the same everywhere and its eddies travel with as much of it as pushes (Steady: at 0 the air only stirs, and
 * its eddies stay where they are, changing there instead); one that blows out of a point turns with the line out
 * of that point, and its eddies stay where they are (nothing carries them one way).
 */
function placed(wind: WindSpec, x: number, y: number, z: number, t: number): [number, number, number, number, number, number, number] {
  const [vx, vy] = wind.velocity, rise = wind.rise ?? 0;
  const carried = t * (wind.steady ?? 1);
  if (!wind.from) { const speed = Math.hypot(vx, vy); return [vx, vy, rise, x - vx * carried, y - vy * carried, speed > 1e-9 ? vx / speed : 1, speed > 1e-9 ? vy / speed : 0]; }
  const dx = x - wind.from[0], dy = y - wind.from[1], flat = Math.hypot(dx, dy), d = Math.hypot(flat, z);
  if (d < 1e-9) return [0, 0, rise, x, y, 1, 0];
  // (Away from the point in space; around it, in the plane.)
  const ax = flat > 1e-9 ? dx / flat : 0, ay = flat > 1e-9 ? dy / flat : 0;
  return [vx * (dx / d) - vy * ay, vx * (dy / d) + vy * ax, vx * (z / d) + rise, x, y, 1, 0];
}

/**
 * How far the eddies have changed where they are (in fields: 1 is a field of its own): what the wind doesn't carry
 * away (1 − Steady) changes in place instead, at the pace it would have travelled (half an eddy a second per eddy
 * size of speed). 0 with Steady 1: the eddies only travel.
 */
export const changeOf = (wind: WindSpec, speed: number, t: number) => t * (1 - (wind.steady ?? 1)) * 0.5 * speed / Math.max(wind.scale, 1e-9);
/** Two noise fields `change` apart, faded from one to the next and kept as strong through the fade. */
function evolving(n: (x: number, y: number) => number, x: number, y: number, change: number): number {
  if (change === 0) return n(x, y);
  const i = Math.floor(change), f = change - i, k = f * f * (3 - 2 * f);
  const a = n(x + i * 17.17, y + i * 31.31), b = n(x + (i + 1) * 17.17, y + (i + 1) * 31.31);
  return (a * (1 - k) + b * k) / Math.sqrt((1 - k) * (1 - k) + k * k);
}

/**
 * Adds the air of `winds` at (x, y) and time t (seconds) to `out`. With `z` (px towards the viewer), for what flies in
 * depth: the wind's Rise counts, its eddies change with how near the place is, and `out` takes a third number.
 */
export function airAt<T extends [number, number, ...number[]]>(winds: readonly WindSpec[], x: number, y: number, t: number, out: T, z?: number): T {
  const deep = z !== undefined;
  for (const wind of winds) {
    const speed = Math.hypot(wind.velocity[0], wind.velocity[1], deep ? wind.rise ?? 0 : 0);
    if (speed < 1e-9) continue;
    const [vx, vy, vz, px, py, bx, by] = placed(wind, x, y, z ?? 0, t);
    const n = noiseOf(Math.round(wind.seed));
    // Gusts: one curve over time, mostly above and below the mean, never backwards.
    const gust = Math.max(0, 1 + wind.gust * 1.6 * n(t * Math.max(0, wind.gustRate), 0.37));
    // Steady: how much of the mean velocity pushes (the eddies keep their strength, and travel with only that much).
    const steady = wind.steady ?? 1;
    let ax = vx * gust * steady, ay = vy * gust * steady, az = vz * gust * steady;
    if (wind.turbulence > 0 && wind.scale > 0) {
      // Eddies carried by the mean wind (so a pattern travels across), slowly changing as they go, and changing in
      // place for what the wind doesn't carry (Steady below 1). Nearer or further, they are others: an eddy's size away
      // in depth is a field of its own, as it is in time.
      const ux = vx / speed, uy = vy / speed, uz = deep ? vz / speed : 0, scale = wind.scale;
      const along = (px * bx + py * by) / scale, across = (-px * by + py * bx) / scale;
      const drift = t * 0.15, change = changeOf(wind, speed, t) + (deep ? (z - (wind.from ? 0 : vz * t * steady)) / scale : 0);
      const faster = evolving(n, along + 11.3 + drift, across - 4.1, change), aside = evolving(n, along - 7.9, across + 23.7 + drift, change);
      const k = wind.turbulence * speed * gust;
      if (!deep) {
        ax += (ux * faster - uy * aside * 1.2) * k;
        ay += (uy * faster + ux * aside * 1.2) * k;
      } else {
        // Along the wind, across it in the plane, and across both.
        const flat = Math.hypot(ux, uy), sx = flat > 1e-6 ? -uy / flat : 0, sy = flat > 1e-6 ? ux / flat : 1, size = Math.hypot(ux, uy, uz) || 1;
        const lift = evolving(n, along + 41.7, across - 13.9 - drift, change) * 1.2;
        ax += (ux * faster + (sx * aside * 1.2 - (uz * sy * lift)) * size) * k;
        ay += (uy * faster + (sy * aside * 1.2 + (uz * sx * lift)) * size) * k;
        az += (uz * faster + (ux * sy - uy * sx) * lift) * k;
      }
    }
    out[0] += ax; out[1] += ay;
    if (deep) out[2] = (out[2] ?? 0) + az;
  }
  return out;
}

/** The strongest catch (1/s) of `winds`: how fast what they carry takes the air's speed. */
export const catchOf = (winds: readonly WindSpec[]) => winds.reduce((most, wind) => Math.max(most, Math.max(0, wind.catch)), 0);
