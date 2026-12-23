// Texture › Through: a pattern worked out in space, at each point of what a solid is made of, so its surface shows a cut
// through it: the veins of a block, whichever way it is hewn. The same patterns, sizes and colours as the flat ones (texture.ts).
import { abs, dFdx, dFdy, dot, float, floor, Fn, fract, If, int, length, Loop, max, min, mix, mx_worley_noise_float, pow, select, sin, smoothstep, sqrt, vec2, vec3 } from 'three/tsl';
import { bandAt, contrasted, customValue, entry, noise1, ramp, type TextureLook, type TextureUniforms } from './texture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

const hash = (p: N): N => fract(sin(dot(p, vec3(127.1, 311.7, 74.7))).mul(43758.5453));
const scattered = (p: N): N => fract(sin(vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)))).mul(43758.5453));

/** Smooth noise in space, 0–1, that changes in place as `t` goes on (still: half the work). */
const noise4: (p: N, t: N) => N = (Fn(([p, t]: [N, N]) => {
  const i: N = floor(p).toVar(), f: N = fract(p).toVar(), s: N = f.mul(f).mul(f.mul(-2).add(3)).toVar(), k: N = floor(t).toVar(), into: N = fract(t).toVar();
  const at = (when: N): N => {
    const j: N = i.add(vec3(when.mul(17), when.mul(5), when.mul(29))).toVar();
    const x = (b: number, c: number): N => mix(hash(j.add(vec3(0, b, c))), hash(j.add(vec3(1, b, c))), s.x);
    return mix(mix(x(0, 0), x(1, 0), s.y), mix(x(0, 1), x(1, 1), s.y), s.z);
  };
  const out: N = at(k).toVar();
  If(into.greaterThan(0), () => { out.assign(mix(out, at(k.add(1)), into.mul(into).mul(into.mul(-2).add(3)))); });
  return out;
}) as N).setLayout({ name: 'throughNoise', type: 'float', inputs: [{ name: 'p', type: 'vec3' }, { name: 't', type: 'float' }] });

/** That noise layered finer and finer, 0–1. */
function fbm(p: N, t: N, octaves: number): N {
  const at: N = vec3(p).toVar(), sum: N = float(0).toVar(), weight: N = float(0.5).toVar();
  Loop({ start: int(0), end: int(octaves), type: 'int', condition: '<' } as never, ({ i }: { i: N }) => {
    sum.addAssign(noise4(at, t.mul(float(i).mul(0.35).add(1))).mul(weight));
    weight.mulAssign(0.5);
    // (Each layer turned from the one before, or their grids would show.)
    at.assign(vec3(dot(at, vec3(0, 0.8, 0.6)), dot(at, vec3(-0.8, 0.36, -0.48)), dot(at, vec3(-0.6, -0.48, 0.64))).mul(2.03).add(vec3(3.1, 7.7, 1.3)));
  });
  return sum.div(1 - 0.5 ** octaves);
}

/** The nearest and next nearest of points scattered one per cell of space (moving with Evolution), and the nearest one's id. */
function voronoi(q: N, u: TextureUniforms, t: N): { d1: N; d2: N; id: N } {
  const cell: N = floor(q).toVar(), f: N = fract(q).toVar(), d1: N = float(9).toVar(), d2: N = float(9).toVar(), near: N = vec3(0, 0, 0).toVar();
  Loop({ start: int(0), end: int(27), type: 'int', condition: '<' } as never, ({ i }: { i: N }) => {
    const n: N = float(i), o: N = vec3(n.mod(3), floor(n.div(3)).mod(3), floor(n.div(9))).sub(1).toVar();
    const dist: N = o.add(0.5).add(sin(scattered(cell.add(o)).mul(6.2831).add(t)).mul(0.5).mul(u.jitter)).sub(f).length().toVar(), closer: N = dist.lessThan(d1).toVar();
    d2.assign(select(closer, d1, min(d2, dist)));
    near.assign(select(closer, o, near));
    d1.assign(min(d1, dist));
  });
  return { d1, d2, id: hash(cell.add(near).add(vec3(3.7, 1.3, 8.1))) };
}

/** The colour of the pattern at the point `p` of space (px, from the solid's middle) and its height there (call it inside a Fn). */
export function throughSample(look: TextureLook, u: TextureUniforms, p: N): { colour: N; height: N } {
  const d: N = p.sub(vec3(u.offset, 0)).toVar(), c: N = u.rotation.cos().toVar(), s: N = sin(u.rotation).toVar(), t: N = u.evolution;
  // (A hair aside: a side that runs right between two cells would show now one and now the other.)
  const cells: N = vec3(d.x.mul(c).add(d.y.mul(s)), d.y.mul(c).sub(d.x.mul(s)), d.z).div(max(u.size, float(1e-3))).add(0.0013).toVar(), q: N = vec3(cells).toVar();
  If(u.warp.greaterThan(0), () => {
    const w: N = cells.mul(u.warpScale).add(vec3(u.seed.mul(5.3), u.seed.mul(2.9), u.seed.mul(4.1))).toVar(), slow: N = t.mul(0.3);
    q.addAssign(vec3(noise4(w, slow), noise4(w.add(vec3(31.7, 11.3, 5.9)), slow), noise4(w.add(vec3(7.3, 43.1, 19.7)), slow)).sub(0.5).mul(u.warp.mul(2)));
  });
  const aa: N = max(max(length(dFdx(cells)), length(dFdy(cells))), float(1e-4)).toVar();
  const seeded: N = q.add(vec3(u.seed.mul(13.17), u.seed.mul(7.31), u.seed.mul(3.73))).toVar(), first: N = entry(u, float(0));
  const others = (i: N): N => { const n: N = max(u.count.sub(1), float(1)); return select(u.count.greaterThan(1.5), entry(u, float(1).add(i.sub(n.mul(floor(i.div(n)))))), first); };
  const run = (value: N): { colour: N; height: N } => { const v: N = contrasted(u, value).toVar(); return { colour: ramp(u, v), height: v }; };
  switch (look.pattern) {
    case 'checker': {
      const k: N = floor(q), f: N = fract(q).toVar(), in3: N = min(f, f.oneMinus()).toVar();
      // (How far from the nearest side that cuts the surface: where it runs along one, that one doesn't count.)
      const steep: N = abs(dFdx(q)).add(abs(dFdy(q))).toVar(), runs: N = vec3(steep.lessThan(max(steep.x, max(steep.y, steep.z)).mul(0.02))).mul(9);
      const e: N = in3.add(runs).toVar();
      return { colour: mix(entry(u, float(0)), entry(u, float(1)), fract(k.x.add(k.y).add(k.z).mul(0.5)).mul(2)), height: smoothstep(0, 0.18, min(e.x, min(e.y, e.z))) };
    }
    case 'noise': return run(noise4(seeded, t.mul(0.5)).mul(0.65).add(noise4(seeded.mul(2.03).add(5.1), t.mul(0.85)).mul(0.35)));
    case 'smoke': return run(fbm(seeded, t.mul(0.4), 5));
    case 'bubbles': return run(min((mx_worley_noise_float(seeded.add(vec3(0, 0, t.mul(0.5))), u.jitter, 0) as N).mul(1.4), float(1)));
    case 'marble': {
      const n: N = fbm(seeded.mul(0.5), t.mul(0.3), 5).toVar();
      return run(pow(abs(sin(q.x.mul(2).add(n.mul(7)).mul(Math.PI))).oneMinus(), float(5)).add(n.mul(0.35)));
    }
    case 'wood': {
      // A trunk along x: rings where it is cut across, long flames where it is cut along.
      const n: N = fbm(seeded.mul(vec3(0.35, 1.4, 1.4)), t.mul(0.2), 4), rings: N = fract(length(vec3(q.y, q.z, q.x.mul(0.08))).add(n.mul(1.4)));
      return run(smoothstep(0, 0.8, rings).mul(0.75).add(noise4(seeded.mul(vec3(0.6, 24, 24)), t).mul(0.25)));
    }
    case 'strata': {
      const flat: N = u.strata.z.mul(0.95).oneMinus(), level: N = noise4(seeded.mul(vec3(1, flat, flat)), t).toVar();
      const slope: N = max(abs(dFdx(level)), abs(dFdy(level))).toVar();
      const layer = (times: number, weight: N | number, k: number): N => {
        const f: N = u.strata.x.mul(times).toVar();
        return noise1(level.mul(f), u.seed.mul(3.7).add(k)).sub(0.5).mul(weight).mul(smoothstep(0.35, 1, slope.mul(f)).oneMinus());
      };
      return run(layer(1 / 3, 0.7, 1.3).add(layer(2, 0.4, 5.1)).add(layer(6.6, u.strata.y.mul(0.8), 9.7)).add(layer(16.6, u.strata.y.mul(0.56), 17.9)).add(0.5));
    }
    case 'stripes':
    case 'rings': {
      // Slabs across x, or shells round the middle.
      const along: N = (look.pattern === 'stripes' ? q.x : length(q)).toVar(), f: N = abs(fract(along).sub(0.5)).mul(2).toVar(), at: N = floor(along).toVar(), into: N = along.sub(at).toVar(), half: N = aa.mul(0.5).toVar();
      const before: N = smoothstep(half.negate(), half, into).oneMinus().toVar(), after: N = smoothstep(half.oneMinus(), half.add(1), into).toVar(), band = (n: number): N => others(at.add(n).add(u.seed));
      return { colour: mix(first, band(0).mul(before.oneMinus().sub(after)).add(band(-1).mul(before)).add(band(1).mul(after)), bandAt(u.amount, aa, f)), height: smoothstep(0, max(u.amount, float(1e-3)), f).oneMinus() };
    }
    case 'dots': {
      // A ball in every cell, cut where the surface goes through it.
      const dist: N = length(fract(q).sub(0.5)).toVar(), r: N = mix(aa.negate(), float(0.5), u.amount).toVar(), inside: N = smoothstep(r.sub(aa), r.add(aa), dist).oneMinus().toVar();
      return { colour: mix(first, others(floor(hash(floor(q).add(u.seed)).mul(97))), inside), height: sqrt(max(pow(dist.div(max(r, float(1e-3))), float(2)).oneMinus(), float(0))).mul(inside) };
    }
    case 'caustics': {
      const a = voronoi(seeded, u, t.mul(1.3)), b = voronoi(seeded.mul(1.7).add(vec3(4.1, 2.7, 6.3)), u, t.mul(-0.9).add(2)), width: N = u.amount.mul(0.35).add(0.03).toVar();
      const v: N = pow(smoothstep(0, width, a.d2.sub(a.d1)).oneMinus().mul(0.6).add(smoothstep(0, width, b.d2.sub(b.d1)).oneMinus().mul(0.4)), float(1.6)).toVar();
      return { colour: ramp(u, v), height: v };
    }
    case 'glitter': {
      const cell: N = floor(seeded).toVar(), h: N = hash(cell).toVar(), spark: N = pow(sin(t.mul(3).add(h.mul(40))).mul(0.5).add(0.5), float(8));
      const flake: N = smoothstep(0.2, 0.55, length(fract(seeded).sub(scattered(cell.add(5.1)).mul(0.5).add(0.25)))).oneMinus().mul(select(h.greaterThan(u.amount.oneMinus()), float(1), float(0))).mul(spark.mul(0.75).add(0.25)).toVar();
      return { colour: mix(first, others(floor(hash(cell.add(1.7)).mul(97))), flake), height: flake };
    }
    case 'custom': return run(look.formula ? customValue(look.formula, q, t) : float(0.5));
    default: {
      const { d1, d2, id } = voronoi(seeded, u, t), gap: N = d2.sub(d1).toVar();
      const fill: N = select(u.count.greaterThan(1.5), entry(u, float(1).add(id.mul(u.count.sub(1)))), entry(u, float(0)));
      const width: N = u.edge.div(max(u.size, float(1e-3))).mul(0.5), soft: N = float(1).div(max(u.size, float(1)));
      return { colour: mix(fill, entry(u, float(0)), select(u.edge.greaterThan(0), smoothstep(width, width.add(soft), gap.mul(0.5)).oneMinus(), float(0))), height: smoothstep(0, 0.45, gap) };
    }
  }
}
