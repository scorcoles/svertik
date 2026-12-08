// The air of a Wind in a shader: the engine's airAt (modifiers/wind-field.ts) in TSL, for the simulations that run
// on the GPU (ropes.ts, particles.ts).
import type { WindSpec } from '@svertik/engine';
import { float, length, max, uniform, vec2 } from 'three/tsl';
import { Vector2 } from 'three';
import type { NoiseTables } from './deform';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** What the air reads: the Wind's values, and the row of its seed in the noise tables. */
export const airUniforms = (): Record<string, N> => ({ wind: uniform(new Vector2()), steady: uniform(1), gust: uniform(0), gustRate: uniform(0), turbulence: uniform(0), eddy: uniform(1), row: uniform(0) });

/** The air's velocity at a place, at `time` (inside a Fn). */
export function airNode(u: Record<string, N>, time: N, noise: (x: N, y: N, row: N) => N): (p: N) => N {
  return (p: N): N => {
    const v: N = u.wind, speed: N = max(length(v), float(1e-9)).toVar();
    const gust: N = max(float(0), float(1).add(u.gust.mul(1.6).mul(noise(time.mul(u.gustRate), float(0.37), u.row)))).toVar();
    const dir: N = v.div(speed).toVar();
    const q: N = p.sub(v.mul(time)).toVar();
    const along: N = q.x.mul(dir.x).add(q.y.mul(dir.y)).div(u.eddy).toVar(), across: N = q.y.mul(dir.x).sub(q.x.mul(dir.y)).div(u.eddy).toVar();
    const drift: N = time.mul(0.15);
    const faster: N = noise(along.add(11.3).add(drift), across.sub(4.1), u.row).toVar(), aside: N = noise(along.sub(7.9), across.add(23.7).add(drift), u.row).mul(1.2).toVar();
    const k: N = u.turbulence.mul(speed).mul(gust);
    return v.mul(gust).mul(u.steady).add(vec2(dir.x.mul(faster).sub(dir.y.mul(aside)), dir.y.mul(faster).add(dir.x.mul(aside))).mul(k));
  };
}

/** This frame's Wind into the uniforms; returns its Catch (0: no air). */
export function setAir(u: Record<string, N>, wind: WindSpec | null, tables: NoiseTables): number {
  if (!wind || !(Math.hypot(wind.velocity[0], wind.velocity[1]) > 1e-9)) return 0;
  (u.wind.value as Vector2).set(wind.velocity[0], wind.velocity[1]);
  u.steady.value = wind.steady ?? 1;
  u.gust.value = wind.gust; u.gustRate.value = Math.max(0, wind.gustRate);
  u.turbulence.value = wind.scale > 0 ? Math.max(0, wind.turbulence) : 0; u.eddy.value = wind.scale > 0 ? wind.scale : 1;
  u.row.value = tables.row(Math.round(wind.seed));
  return Math.max(0, wind.catch);
}
