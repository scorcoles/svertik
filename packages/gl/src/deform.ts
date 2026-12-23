// svertikGL's Noise on the GPU. The engine's Noise (modifiers/noise.ts) moves every point by 2D Perlin noise with a
// permutation per seed; here the same noise runs in the vertex shader, with the same permutation tables (a texture,
// one row per seed), so a shape looks as it would on the CPU while its points are never moved on the CPU: the
// engine is given a Noise that only marks shapes (`deferredNoise`, Shape.deform), and Clone copies stay instances.
import { builtins, NOISE_LAYER_SHIFT, noiseLayers, rng, type ModifierDef, type Shape } from '@svertik/engine';
import { DataTexture, FloatType, NearestFilter, RedFormat } from 'three';
import { clamp, exp2, float, floor, int, ivec2, Loop, select, texture, uint } from 'three/tsl';
import { tuning } from './tuning';

const realNoise = builtins.find((d) => d.type === 'noise')!;
/** The effects that may follow a Noise left to the GPU: they move a shape whole, copy it or work per element, and colour it. */
/** Styles that paint per pixel over the shape's own box. */
const PAINTED = new Set(['gradient', 'feather', 'imagefill', 'texture', 'relief']);
const KEEPS = new Set(['transform', 'rotate3d', 'clone', 'each', 'event', 'noise']);
const STYLES = new Set(builtins.filter((d) => d.kind === 'style' || d.kind === 'filter').map((d) => d.type));

/**
 * The engine's Noise, but marking shapes instead of moving their points (the GPU moves them). A shape already
 * marked keeps its first Noise only.
 */
export const deferredNoise: ModifierDef<any> = {
  ...realNoise,
  apply(geo, p, ctx) {
    // A solid's surface is moved in space, and stays a solid the GPU draws whole.
    if (geo.solid3d?.shapes === geo.shapes) return realNoise.apply(geo, p, ctx);
    // An effect after it that works on the points (Trim, Rope, Spherize…) needs them moved: the engine's Noise.
    if (ctx.following?.some((type) => !KEEPS.has(type) && !STYLES.has(type))) return realNoise.apply(geo, p, ctx);
    // A gradient, a pattern or a picture is laid on the shape as drawn, one shape at a time: the painter draws those without
    // the shader's noise (see itemOf in painter.ts), so the engine moves their points.
    if (ctx.following?.some((type) => PAINTED.has(type)) || geo.shapes.some((s: Shape) => s.image || s.imageFill || s.style.fill?.startsWith('url(') || s.style.stroke?.startsWith('url('))) return realNoise.apply(geo, p, ctx);
    const b = ctx.bounds;
    const size = Math.max(b.width, b.height);
    if (p.amount * size === 0 || size === 0) return geo;
    const params = { amount: p.amount, scale: p.scale, evolution: p.evolution, seed: p.seed, layers: noiseLayers(p.layers) } as Record<string, number>;
    return { ...geo, shapes: geo.shapes.map((s: Shape) => (s.deform?.length ? s : { ...s, deform: [{ type: 'noise', params, bounds: { ...b }, before: s.instance?.matrix ?? null }] })) };
  },
};



/** The permutation the engine's noise2D builds for `seed` (random.ts). */
export function permutation(seed: number): Uint8Array {
  const rand = rng(seed);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [p[i], p[j]] = [p[j]!, p[i]!];
  }
  return Uint8Array.from(p);
}

/** Permutation tables on the GPU: a row per seed, added as seeds appear. */
export interface NoiseTables {
  row(seed: number): number;
  readonly node: ReturnType<typeof texture>;
  dispose(): void;
}

/**
 * `most`: the most seeds it holds; past them the one unused for longest gives its row to the new one (for seeds that
 * go by with time, asked for every frame they are used in).
 */
export function createNoiseTables(most = Infinity): NoiseTables {
  let rows = 64;
  let data = new Float32Array(256 * rows);
  let tex = make();
  const index = new Map<number, number>();
  const node = texture(tex);
  function make() {
    const t = new DataTexture(data, 256, rows, RedFormat, FloatType);
    t.magFilter = t.minFilter = NearestFilter;
    t.needsUpdate = true;
    return t;
  }
  return {
    node,
    row(seed) {
      let r = index.get(seed);
      if (r !== undefined) {
        if (most < Infinity) { index.delete(seed); index.set(seed, r); }
        return r;
      }
      if (index.size >= most) {
        const [oldest, its] = index.entries().next().value!;
        index.delete(oldest);
        r = its;
      } else r = index.size;
      if (r >= rows) {
        rows *= 2;
        const grown = new Float32Array(256 * rows);
        grown.set(data);
        data = grown;
        tex.dispose();
        tex = make();
        node.value = tex;
      }
      data.set(permutation(seed), r * 256);
      tex.needsUpdate = true;
      index.set(seed, r);
      return r;
    },
    dispose() { tex.dispose(); },
  };
}

// TSL's node types are too strict to write the noise with; it works on untyped nodes.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** The engine's noise2D in TSL: (x, y) through the permutation in row `row` of the tables. */
export function noiseNode(tables: NoiseTables): (x: N, y: N, row: N) => N {
  const perm = (i: N, row: N): N => (tables.node as N).load(ivec2(int(i).bitAnd(255), int(row))).x;
  // Without tables (tuning.fastNoise): a corner's number from its coordinates and the seed's row.
  const fast = tuning.fastNoise;
  const hashed = (X: N, Y: N, row: N): N => {
    const h: N = uint(X).mul(uint(374761393)).add(uint(Y).mul(uint(668265263))).add(uint(row).mul(uint(2246822519))).toVar();
    h.assign(h.bitXor(h.shiftRight(uint(13))).mul(uint(1274126177)));
    return h.bitXor(h.shiftRight(uint(16)));
  };
  const grad = (h: N, x: N, y: N) => {
    const hi = int(h).bitAnd(7);
    const s1 = select(hi.bitAnd(1).equal(0), float(1), float(-1));
    const s2 = select(hi.bitAnd(2).equal(0), float(1), float(-1));
    const low = x.mul(s1).add(y.mul(s2));
    const high = select(hi.bitAnd(2).equal(0), x, y).mul(s1);
    return select(hi.bitAnd(4).equal(0), low, high);
  };
  const fade = (t: N) => t.mul(t).mul(t).mul(t.mul(t.mul(6).sub(15)).add(10));
  return (x: N, y: N, row: N) => {
    const xi = floor(x), yi = floor(y);
    const X = int(xi).bitAnd(255), Y = int(yi).bitAnd(255);
    const xf = x.sub(xi), yf = y.sub(yi);
    const u = fade(xf), v = fade(yf);
    let aa: N, ab: N, ba: N, bb: N;
    if (fast) {
      aa = hashed(X, Y, row); ab = hashed(X, Y.add(1), row); ba = hashed(X.add(1), Y, row); bb = hashed(X.add(1), Y.add(1), row);
    } else {
      const pX = perm(X, row), pX1 = perm(X.add(1), row);
      aa = perm(int(pX).add(Y), row); ab = perm(int(pX).add(Y).add(1), row);
      ba = perm(int(pX1).add(Y), row); bb = perm(int(pX1).add(Y).add(1), row);
    }
    const g1 = grad(aa, xf, yf), g2 = grad(ba, xf.sub(1), yf);
    const g3 = grad(ab, xf, yf.sub(1)), g4 = grad(bb, xf.sub(1), yf.sub(1));
    const x1 = g1.add(u.mul(g2.sub(g1)));
    const x2 = g3.add(u.mul(g4.sub(g3)));
    return x1.add(v.mul(x2.sub(x1)));
  };
}

/**
 * The engine's layeredNoise2D: `layers` noises, each twice as fine and half as strong. A plain number is written out;
 * a node is a loop that runs as many as it says (at least one). Call it inside a shader function.
 */
export function layeredNoiseNode(tables: NoiseTables, layers: N | number): (x: N, y: N, row: N) => N {
  const noise = noiseNode(tables);
  if (layers === 1) return noise;
  const [sx, sy] = NOISE_LAYER_SHIFT;
  return (x, y, row) => {
    const sum: N = float(0).toVar();
    if (typeof layers === 'number') {
      for (let k = 0, f = 1; k < layers; k++, f *= 2) sum.addAssign(noise(x.mul(f).add(k * sx), y.mul(f).add(k * sy), row).div(f));
      return sum;
    }
    Loop({ start: int(0), end: int(clamp(layers.add(0.5), 1, 6)), type: 'int', condition: '<' } as never, ({ i }: { i: N }) => {
      const k: N = float(i).toVar(), f: N = exp2(k).toVar();
      sum.addAssign(noise(x.mul(f).add(k.mul(sx)).toVar(), y.mul(f).add(k.mul(sy)).toVar(), row).div(f));
    });
    return sum;
  };
}
