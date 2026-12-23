import type { Vec3 } from './modifiers/extrude';
import { rng } from './random';

/**
 * What moves the points of a solid's surface, in its own space: a kind and up to eight numbers, which the renderer
 * works out on the GPU (svertikGL, bends.ts) as `bendsMove` does here. Noise: least corner of its box (3), waves per px,
 * amount in px, evolution, seed (hashed to 24 bits), layers. Chisel: how many of its `planes` cut (the last one as deep as
 * what is left over a whole number) and how deep in px. Twist: the middle of its box (3), radians per px and the axis (3).
 * Bend: the middle of its box (3), radians per px (never 0), which way its ends go (3) and which axis is bent (0–2).
 * Taper: the middle of its box (3), amount, where it starts along the axis, one over its length, how bowed it is (0: straight)
 * and the axis (0–2). Spherize: the middle (3), the ball's radius in px and how much of the way to it.
 * Wave: how far it goes in px, radians per px, its phase, 0, which way it goes (3) and the axis it runs along (0–2). Ripple:
 * the middle (3), how far it goes in px, radians per px, its phase, how fast it fades per px and the axis it goes round (0–2).
 */
export interface SolidBend { type: 'noise' | 'chisel' | 'twist' | 'bend' | 'taper' | 'spherize' | 'wave' | 'ripple'; values: number[]; /** Four numbers each: which way it looks, as long as how deep it goes of the depth asked for (0–1), and how far out the solid reaches that way. The same array while they are the same. */ planes?: number[] }

/** The most planes a Chisel cuts with. */
export const MOST_CUTS = 64;
/** Planes round a solid whose corners are `at`, each looking away from those before it, so that few already go all round. */
export function cutPlanes(at: ArrayLike<number>, seed: number): number[] {
  const rand = rng(seed), ways: Vec3[] = [], out: number[] = [];
  for (let i = 0; i < MOST_CUTS; i++) {
    let best: Vec3 = [0, 0, 1], least = Infinity;
    for (let k = 0; k < 10; k++) {
      const z = rand() * 2 - 1, turn = rand() * Math.PI * 2, r = Math.sqrt(1 - z * z), n: Vec3 = [r * Math.cos(turn), r * Math.sin(turn), z];
      const near = ways.reduce((m, w) => Math.max(m, w[0] * n[0] + w[1] * n[1] + w[2] * n[2]), -1);
      if (near < least) { least = near; best = n; }
    }
    ways.push(best);
    const deep = 0.4 + 0.6 * rand();
    let reach = -Infinity;
    for (let k = 0; k < at.length; k += 3) reach = Math.max(reach, at[k]! * best[0] + at[k + 1]! * best[1] + at[k + 2]! * best[2]);
    out.push(best[0] * deep, best[1] * deep, best[2] * deep, reach);
  }
  return out;
}

/** A seed as a whole number the GPU's floats hold exactly. */
export const bendSeed = (seed: number): number => { let h = Math.imul(Math.floor(seed) ^ 0x9e3779b9, 0x2c1b3c6d); h ^= h >>> 15; h = Math.imul(h, 0x297a2d39); return (h ^ (h >>> 16)) & 0xffffff; };

/** How far each layer of noise lies from the one before, so that they don't line up. */
export const LAYER_SHIFT: Vec3 = [17.3, 5.1, 9.7];
/** Takes gradients of eight steps a side to about [-1, 1]. */
export const NOISE_GAIN = 1.25;

const at = new Float64Array(3);
/** Three gradient noises in space at once (into `at`): one number per corner of the lattice gives the slopes of the three. */
function noise3(x: number, y: number, z: number, seed: number): void {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), a = x - X, b = y - Y, c = z - Z;
  const u = a * a * a * (a * (a * 6 - 15) + 10), v = b * b * b * (b * (b * 6 - 15) + 10), w = c * c * c * (c * (c * 6 - 15) + 10);
  at[0] = at[1] = at[2] = 0;
  for (let i = 0; i < 8; i++) {
    const p = i & 1, q = (i >> 1) & 1, r = i >> 2;
    let h = Math.imul(X + p, 0x8da6b343) ^ Math.imul(Y + q, 0xd8163841) ^ Math.imul(Z + r, 0xcb1ab31f) ^ Math.imul(seed, 0x165667b1);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); h ^= h >>> 15;
    const k = (p ? u : 1 - u) * (q ? v : 1 - v) * (r ? w : 1 - w) * NOISE_GAIN, dx = a - p, dy = b - q, dz = c - r;
    for (let n = 0; n < 3; n++) { const g = h >>> (n * 9); at[n]! += k * (((g & 7) / 3.5 - 1) * dx + (((g >>> 3) & 7) / 3.5 - 1) * dy + (((g >>> 6) & 7) / 3.5 - 1) * dz); }
  }
}

/** Where a solid's bends, one after another, take a point of it. */
export function bendsMove(bends: readonly SolidBend[]): (x: number, y: number, z: number) => Vec3 {
  return (x, y, z) => {
    for (const { type, values, planes } of bends) {
      if (type === 'chisel') {
        const [count, depth] = values as [number, number];
        for (let i = 0; i < count; i++) {
          // (What stands out of the plane is pressed flat onto it.)
          const o = i * 4, a = planes![o]!, b = planes![o + 1]!, c = planes![o + 2]!, deep = Math.hypot(a, b, c);
          const over = (x * a + y * b + z * c) / deep - planes![o + 3]! + depth * deep * Math.min(1, count - i);
          if (over > 0) { x -= (a / deep) * over; y -= (b / deep) * over; z -= (c / deep) * over; }
        }
        continue;
      }
      if (type === 'twist') {
        const [mx, my, mz, rate, kx, ky, kz] = values as [number, number, number, number, number, number, number];
        const a = x - mx, b = y - my, c = z - mz, along = a * kx + b * ky + c * kz, cos = Math.cos(along * rate), sin = Math.sin(along * rate), still = along * (1 - cos);
        x = mx + a * cos + (ky * c - kz * b) * sin + kx * still; y = my + b * cos + (kz * a - kx * c) * sin + ky * still; z = mz + c * cos + (kx * b - ky * a) * sin + kz * still;
        continue;
      }
      if (type === 'bend') {
        const [mx, my, mz, rate, dx, dy, dz, axis] = values as [number, number, number, number, number, number, number, number];
        const a = x - mx, b = y - my, c = z - mz, along = axis === 0 ? a : axis === 1 ? b : c, side = a * dx + b * dy + c * dz, turn = along * rate, sin = Math.sin(turn), half = Math.sin(turn / 2);
        // (How much further along the axis it goes, and how much further to the side its ends go to.)
        const on = sin / rate - side * sin - along, out = 2 * half * half * (1 / rate - side);
        x += dx * out + (axis === 0 ? on : 0); y += dy * out + (axis === 1 ? on : 0); z += dz * out + (axis === 2 ? on : 0);
        continue;
      }
      if (type === 'taper') {
        const [mx, my, mz, amount, from, scale, curve, axis] = values as [number, number, number, number, number, number, number, number];
        // (A little past its ends too, so that they are lit as the rest.)
        const t = Math.max(-0.01, Math.min(1.01, ((axis === 0 ? x : axis === 1 ? y : z) - from) * scale)), f = Math.max(0, 1 - (amount * t) / (curve * (1 - t) + 1));
        if (axis !== 0) x = mx + (x - mx) * f;
        if (axis !== 1) y = my + (y - my) * f;
        if (axis !== 2) z = mz + (z - mz) * f;
        continue;
      }
      if (type === 'spherize') {
        const [mx, my, mz, radius, strength] = values as [number, number, number, number, number];
        const f = Math.max(0, 1 + strength * (radius / Math.max(1e-3, Math.hypot(x - mx, y - my, z - mz)) - 1));
        x = mx + (x - mx) * f; y = my + (y - my) * f; z = mz + (z - mz) * f;
        continue;
      }
      if (type === 'wave') {
        const [far, rate, phase, , dx, dy, dz, axis] = values as [number, number, number, number, number, number, number, number];
        const by = far * Math.sin((axis === 0 ? x : axis === 1 ? y : z) * rate + phase);
        x += dx * by; y += dy * by; z += dz * by;
        continue;
      }
      if (type === 'ripple') {
        const [mx, my, mz, far, rate, phase, fade, axis] = values as [number, number, number, number, number, number, number, number];
        const r = Math.hypot(axis === 0 ? 0 : x - mx, axis === 1 ? 0 : y - my, axis === 2 ? 0 : z - mz), by = far * Math.sin(r * rate - phase) * Math.exp(-fade * r);
        if (axis === 0) x += by; else if (axis === 1) y += by; else z += by;
        continue;
      }
      const [x0, y0, z0, f, amount, evolution, seed, layers] = values;
      let u = (x - x0!) * f! + evolution!, v = (y - y0!) * f!, w = (z - z0!) * f!, a = amount!;
      for (let i = 0; i < layers!; i++) { noise3(u, v, w, seed!); x += at[0]! * a; y += at[1]! * a; z += at[2]! * a; u = u * 2 + LAYER_SHIFT[0]; v = v * 2 + LAYER_SHIFT[1]; w = w * 2 + LAYER_SHIFT[2]; a /= 2; }
    }
    return [x, y, z];
  };
}
