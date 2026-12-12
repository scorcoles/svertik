// The air of a Wind in a shader: the engine's airAt (modifiers/wind-field.ts) in TSL, for the simulations that run
// on the GPU (ropes.ts, particles.ts).
import type { WindSpec } from '@svertik/engine';
import { float, floor, length, max, mix, sqrt, uniform, vec2 } from 'three/tsl';
import { Vector2 } from 'three';
import type { NoiseTables } from './deform';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** What the air reads: the Wind's values, and the row of its seed in the noise tables. */
export const airUniforms = (): Record<string, N> => ({ wind: uniform(new Vector2()), steady: uniform(1), gust: uniform(0), gustRate: uniform(0), turbulence: uniform(0), eddy: uniform(1), row: uniform(0), from: uniform(new Vector2()), radial: uniform(0) });

/** The air's velocity at a place, at `time` (inside a Fn). */
export function airNode(u: Record<string, N>, time: N, noise: (x: N, y: N, row: N) => N): (p: N) => N {
  return (p: N): N => {
    // A wind out of a point: its velocity turns with the line out of that point, and its eddies stay in place.
    const off: N = p.sub(u.from).toVar(), out: N = (mix as N)(vec2(1, 0), off.div(max(length(off), float(1e-6))), u.radial).toVar();
    const v: N = vec2(u.wind.x.mul(out.x).sub(u.wind.y.mul(out.y)), u.wind.x.mul(out.y).add(u.wind.y.mul(out.x))).toVar(), speed: N = max(length(u.wind), float(1e-9)).toVar();
    const gust: N = max(float(0), float(1).add(u.gust.mul(1.6).mul(noise(time.mul(u.gustRate), float(0.37), u.row)))).toVar();
    const dir: N = v.div(speed).toVar(), axis: N = (mix as N)(dir, vec2(1, 0), u.radial).toVar();
    // The eddies travel with as much of the wind as pushes (Steady); what it doesn't carry changes them in place.
    const q: N = p.sub(v.mul(time).mul(u.steady).mul(float(1).sub(u.radial))).toVar();
    const along: N = q.x.mul(axis.x).add(q.y.mul(axis.y)).div(u.eddy).toVar(), across: N = q.y.mul(axis.x).sub(q.x.mul(axis.y)).div(u.eddy).toVar();
    const drift: N = time.mul(0.15);
    const change: N = time.mul(float(1).sub(u.steady)).mul(0.5).mul(speed).div(max(u.eddy, float(1e-9))).toVar();
    const i: N = floor(change).toVar(), f: N = change.sub(i), fade: N = f.mul(f).mul(float(3).sub(f.mul(2))).toVar();
    const norm: N = sqrt(float(1).sub(fade).mul(float(1).sub(fade)).add(fade.mul(fade))).toVar();
    // Two noise fields a step apart, faded from one to the next and kept as strong through the fade (wind-field.ts).
    const evolving = (x: N, y: N): N => mix(noise(x.add(i.mul(17.17)), y.add(i.mul(31.31)), u.row), noise(x.add(i.add(1).mul(17.17)), y.add(i.add(1).mul(31.31)), u.row), fade).div(norm);
    const faster: N = evolving(along.add(11.3).add(drift), across.sub(4.1)).toVar(), aside: N = evolving(along.sub(7.9), across.add(23.7).add(drift)).mul(1.2).toVar();
    const k: N = u.turbulence.mul(speed).mul(gust);
    return v.mul(gust).mul(u.steady).add(vec2(dir.x.mul(faster).sub(dir.y.mul(aside)), dir.y.mul(faster).add(dir.x.mul(aside))).mul(k));
  };
}

/** Where the Wind blows from, if it blows out of a point. */
export function placeAir(u: Record<string, N>, wind: WindSpec): void {
  u.radial.value = wind.from ? 1 : 0;
  if (wind.from) (u.from.value as Vector2).set(wind.from[0], wind.from[1]);
}

/** This frame's Wind into the uniforms; returns its Catch (0: no air). */
export function setAir(u: Record<string, N>, wind: WindSpec | null, tables: NoiseTables): number {
  if (!wind || !(Math.hypot(wind.velocity[0], wind.velocity[1]) > 1e-9)) return 0;
  (u.wind.value as Vector2).set(wind.velocity[0], wind.velocity[1]);
  u.steady.value = wind.steady ?? 1;
  u.gust.value = wind.gust; u.gustRate.value = Math.max(0, wind.gustRate);
  u.turbulence.value = wind.scale > 0 ? Math.max(0, wind.turbulence) : 0; u.eddy.value = wind.scale > 0 ? wind.scale : 1;
  u.row.value = tables.row(Math.round(wind.seed));
  placeAir(u, wind);
  return Math.max(0, wind.catch);
}
