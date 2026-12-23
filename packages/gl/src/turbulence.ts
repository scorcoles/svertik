// SVG's feTurbulence (fractal noise), for svertikGL's filters: the lattice and gradients the specification builds
// from a seed, as a small table the shader reads. Same algorithm as the browsers follow; a browser's own
// arithmetic may differ in the last bits, so a grain has the same character and size, not the same pixels.
import { DataTexture, FloatType, NearestFilter, RGBAFormat } from 'three';
import { cos, float, floor, int, ivec2, mix, sin, vec2, vec4 } from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

const SIZE = 256;
/** Rows of the table: the lattice (in x), then each channel pair's gradients (r g: x y of one, b a: of the next). */
const ROWS = 3;

/** The specification's random numbers (Park & Miller). */
const next = (seed: number) => {
  const result = 16807 * (seed % 127773) - 2836 * Math.floor(seed / 127773);
  return result <= 0 ? result + 2147483647 : result;
};

/** The lattice and the four channels' gradients for a seed, as the specification's `init` leaves them. */
export function turbulenceTable(seed: number): Float32Array {
  let s = Math.round(seed);
  if (s <= 0) s = -(s % 2147483646) + 1;
  if (s > 2147483646) s = 2147483646;
  const lattice = Array.from({ length: SIZE }, (_, i) => i);
  const gradient: [number, number][][] = [];
  for (let k = 0; k < 4; k++) {
    const channel: [number, number][] = [];
    for (let i = 0; i < SIZE; i++) {
      const g: [number, number] = [0, 0];
      for (let j = 0; j < 2; j++) g[j] = (((s = next(s)) % (SIZE + SIZE)) - SIZE) / SIZE;
      const length = Math.hypot(g[0], g[1]) || 1;
      channel.push([g[0] / length, g[1] / length]);
    }
    gradient.push(channel);
  }
  for (let i = SIZE - 1; i > 0; i--) {
    const j = (s = next(s)) % SIZE;
    [lattice[i], lattice[j]] = [lattice[j]!, lattice[i]!];
  }
  const data = new Float32Array(SIZE * ROWS * 4);
  for (let i = 0; i < SIZE; i++) {
    data[i * 4] = lattice[i]!;
    for (let pair = 0; pair < 2; pair++) {
      const o = ((1 + pair) * SIZE + i) * 4;
      data[o] = gradient[pair * 2]![i]![0]; data[o + 1] = gradient[pair * 2]![i]![1];
      data[o + 2] = gradient[pair * 2 + 1]![i]![0]; data[o + 3] = gradient[pair * 2 + 1]![i]![1];
    }
  }
  return data;
}

/** The specification's noise on the CPU, from a table (for tests): the four channels' fractal noise at a point, 0–1. */
export function turbulenceAt(table: Float32Array, x: number, y: number, frequency: number, octaves: number): [number, number, number, number] {
  const lattice = (i: number) => table[(i & 255) * 4]!;
  const sum = [0, 0, 0, 0];
  let ratio = 1;
  for (let octave = 0; octave < octaves; octave++) {
    const tx = x * frequency * ratio + 4096, ty = y * frequency * ratio + 4096;
    const bx0 = Math.floor(tx) & 255, bx1 = (bx0 + 1) & 255, rx0 = tx - Math.floor(tx), rx1 = rx0 - 1;
    const by0 = Math.floor(ty) & 255, by1 = (by0 + 1) & 255, ry0 = ty - Math.floor(ty), ry1 = ry0 - 1;
    const i = lattice(bx0), j = lattice(bx1);
    const b00 = lattice(i + by0), b10 = lattice(j + by0), b01 = lattice(i + by1), b11 = lattice(j + by1);
    const sx = rx0 * rx0 * (3 - 2 * rx0), sy = ry0 * ry0 * (3 - 2 * ry0);
    for (let c = 0; c < 4; c++) {
      const g = (b: number) => { const o = ((1 + (c >> 1)) * SIZE + (b & 255)) * 4 + (c & 1) * 2; return [table[o]!, table[o + 1]!] as const; };
      const dot = (b: number, px: number, py: number) => { const [gx, gy] = g(b); return gx * px + gy * py; };
      const a = dot(b00, rx0, ry0) + sx * (dot(b10, rx1, ry0) - dot(b00, rx0, ry0));
      const b = dot(b01, rx0, ry1) + sx * (dot(b11, rx1, ry1) - dot(b01, rx0, ry1));
      sum[c]! += (a + sy * (b - a)) / ratio;
    }
    ratio *= 2;
  }
  return sum.map((v) => Math.min(1, Math.max(0, (v + 1) / 2))) as [number, number, number, number];
}

/** Tables by seed, as textures (a few are kept). */
export function createTurbulenceTables() {
  const made = new Map<number, DataTexture>();
  return {
    of(seed: number): DataTexture {
      const key = Math.round(seed);
      let t = made.get(key);
      if (!t) {
        t = new DataTexture(turbulenceTable(key), SIZE, ROWS, RGBAFormat, FloatType);
        t.magFilter = t.minFilter = NearestFilter;
        t.needsUpdate = true;
        if (made.size >= 32) { const [old, texture] = made.entries().next().value!; texture.dispose(); made.delete(old); }
        made.set(key, t);
      }
      return t;
    },
    dispose() { for (const t of made.values()) t.dispose(); made.clear(); },
  };
}

/**
 * The four channels' fractal noise (0–1) at `point` (document units), read from `table` (a texture node whose
 * value is a table of createTurbulenceTables): `frequency` per unit, `octaves` a fixed number. `turn` (radians): the
 * noise changes in its place, each gradient turning on itself, half of them one way and half the other, and the finer
 * octaves faster by whole turns: at 2π it is the noise at 0 again.
 */
export function turbulenceNode(table: N, point: N, frequency: N, octaves: number, turn?: N): N {
  const at = (i: N, row: number): N => table.load(ivec2(int(i).bitAnd(255), row));
  const lattice = (i: N): N => at(i, 0).x;
  let sum: N = vec4(0, 0, 0, 0);
  for (let octave = 0, ratio = 1; octave < octaves; octave++, ratio *= 2) {
    const t = point.mul(frequency).mul(ratio).add(4096).toVar();
    const b0: N = floor(t).toVar(), r0: N = t.sub(b0).toVar(), r1: N = r0.sub(1).toVar();
    const i = lattice(b0.x).toVar(), j = lattice(b0.x.add(1)).toVar();
    const b00 = lattice(i.add(b0.y)).toVar(), b10 = lattice(j.add(b0.y)).toVar(), b01 = lattice(i.add(b0.y).add(1)).toVar(), b11 = lattice(j.add(b0.y).add(1)).toVar();
    const s = r0.mul(r0).mul(float(3).sub(r0.mul(2))).toVar();
    const c: N = turn && cos(turn.mul(octave + 1)).toVar(), w: N = turn && sin(turn.mul(octave + 1)).toVar();
    // Two channels per row: their gradients' dot products with the offset, both at once.
    const pair = (row: number): N => {
      const dots = (b: N, p: N): N => {
        let g = at(b, row).toVar();
        if (turn) {
          const s: N = w.mul(float(1).sub(float(int(b).bitAnd(1)).mul(2))).toVar();
          g = vec4(g.x.mul(c).sub(g.y.mul(s)), g.x.mul(s).add(g.y.mul(c)), g.z.mul(c).sub(g.w.mul(s)), g.z.mul(s).add(g.w.mul(c))).toVar();
        }
        return vec2(g.x.mul(p.x).add(g.y.mul(p.y)), g.z.mul(p.x).add(g.w.mul(p.y)));
      };
      const a = mix(dots(b00, vec2(r0.x, r0.y)), dots(b10, vec2(r1.x, r0.y)), s.x);
      const b = mix(dots(b01, vec2(r0.x, r1.y)), dots(b11, vec2(r1.x, r1.y)), s.x);
      return mix(a, b, s.y);
    };
    const rg = pair(1), ba = pair(2);
    sum = sum.add(vec4(rg.x, rg.y, ba.x, ba.y).div(ratio));
  }
  return sum.add(1).div(2).clamp(0, 1);
}
