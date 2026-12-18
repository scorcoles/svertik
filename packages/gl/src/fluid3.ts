// Flow for what flies in depth (a Swarm with Depth): the fluid of fluid.ts in space, on a grid of cols × rows ×
// layers cells. The same steps (carried along by itself, its eddies kept turning, made to neither gather nor
// spread), with velocities and eddies in three numbers; the obstacles stand in it where they are.
import { Fn, cross, float, floor, instanceIndex, instancedArray, int, length, max, min, mix, select, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { Vector2, Vector3 } from 'three';
import type { Fluid } from './fluid';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export function createFluid3(cols: number, rows: number, layers: number, noise: (x: N, y: N, row: N) => N): Fluid {
  const cells = cols * rows * layers;
  const vectors = (): N => instancedArray(new Float32Array(cells * 4), 'vec4'), numbers = (): N => instancedArray(new Float32Array(cells), 'float');
  const velocity: [N, N] = [vectors(), vectors()], pressure: [N, N] = [numbers(), numbers()];
  const curl = vectors(), divergence = numbers(), solid = numbers();
  const u: Record<string, N> = {
    time: uniform(0), dt: uniform(1 / 60), cell: uniform(1), origin: uniform(new Vector2()), near: uniform(0), stream: uniform(new Vector3()),
    turbulence: uniform(0), vorticity: uniform(0), row: uniform(0),
  };
  const C = int(cols), R = int(rows), L = int(layers), imax: N = max, imin: N = min;
  const held = (i: N, most: N): N => imax(int(0), imin(i, most.sub(1)));
  const index = (i: N, j: N, k: N): N => held(k, L).mul(R).add(held(j, R)).mul(C).add(held(i, C));
  const where = () => { const c: N = int(instanceIndex).toVar(), slab: N = C.mul(R), k: N = c.div(slab).toVar(), rest: N = c.sub(k.mul(slab)).toVar(), j: N = rest.div(C).toVar(); return { c, i: rest.sub(j.mul(C)).toVar(), j, k }; };
  const edge = (i: N, j: N, k: N): N => i.lessThan(1).or(j.lessThan(1)).or(k.lessThan(1)).or(i.greaterThan(C.sub(2))).or(j.greaterThan(R.sub(2))).or(k.greaterThan(L.sub(2)));
  // The stream as it comes in at a cell of the edge: wavering in speed and to its sides.
  const inflow = (i: N, j: N, k: N): N => {
    const s: N = float(i.add(j)).mul(0.06), h: N = float(k).mul(0.06), t: N = u.time.mul(0.9), speed: N = length(u.stream);
    const along: N = noise(t.add(h), s, u.row), across: N = noise(s.add(17.3), t.add(5.1).add(h), u.row), lift: N = noise(s.sub(31.7), t.add(9.4).sub(h), u.row);
    const dir: N = u.stream.div(max(speed, float(1e-9))), flat: N = length(dir.xy);
    const side: N = select(flat.greaterThan(1e-6), vec3(dir.y.negate(), dir.x, 0).div(max(flat, float(1e-9))), vec3(0, 1, 0));
    return u.stream.mul(float(1).add(u.turbulence.mul(along))).add(side.mul(across).add(cross(dir, side).mul(lift)).mul(speed).mul(u.turbulence));
  };
  /** Velocity at a grid place (cell units), between the eight cells around it. */
  const sample = (field: N, g: N): N => {
    const x: N = g.x.clamp(0, cols - 1).toVar(), y: N = g.y.clamp(0, rows - 1).toVar(), z: N = g.z.clamp(0, layers - 1).toVar();
    const i: N = int(floor(x)).toVar(), j: N = int(floor(y)).toVar(), k: N = int(floor(z)).toVar(), fx: N = x.sub(float(i)).toVar(), fy: N = y.sub(float(j)).toVar(), fz: N = z.sub(float(k));
    const of = (a: number, b: number, c: number): N => field.element(index(i.add(a), j.add(b), k.add(c))).xyz;
    const blend = mix as unknown as (a: N, b: N, t: N) => N;
    const slab = (c: number): N => blend(blend(of(0, 0, c), of(1, 0, c), fx), blend(of(0, 1, c), of(1, 1, c), fx), fy);
    return blend(slab(0), slab(1), fz);
  };
  /** A velocity kept to the rules of its cell: nothing in an obstacle, the stream at the edges. */
  const ruled = (i: N, j: N, k: N, c: N, v: N): N => { const kept: N = select(solid.element(c).greaterThan(0.5), vec3(0, 0, 0), select(edge(i, j, k), inflow(i, j, k), v)); return vec4(kept, 0); };
  const step = (body: () => void): N => (Fn(body as never) as N)().compute(cells);
  const gradient = (read: (i: N, j: N, k: N) => N, i: N, j: N, k: N): N => vec3(
    read(i.add(1), j, k).sub(read(i.sub(1), j, k)), read(i, j.add(1), k).sub(read(i, j.sub(1), k)), read(i, j, k.add(1)).sub(read(i, j, k.sub(1))),
  );

  const [A, B] = velocity, [P, Q] = pressure;
  const advect = step(() => {
    const { c, i, j, k } = where();
    const back: N = vec3(float(i), float(j), float(k)).sub(A.element(c).xyz.mul(u.dt).div(u.cell)).toVar();
    B.element(c).assign(ruled(i, j, k, c, sample(A, back)));
  });
  const spin = step(() => {
    const { c, i, j, k } = where();
    const of = (a: number, b: number, d: number): N => B.element(index(i.add(a), j.add(b), k.add(d))).xyz;
    const dx: N = of(1, 0, 0).sub(of(-1, 0, 0)).toVar(), dy: N = of(0, 1, 0).sub(of(0, -1, 0)).toVar(), dz: N = of(0, 0, 1).sub(of(0, 0, -1)).toVar();
    const w: N = vec3(dy.z.sub(dz.y), dz.x.sub(dx.z), dx.y.sub(dy.x)).div(u.cell.mul(2)).toVar();
    // (How strong it is, kept beside it.)
    curl.element(c).assign(vec4(w, length(w)));
  });
  const confine = step(() => {
    const { c, i, j, k } = where();
    const g: N = gradient((a, b, d) => curl.element(index(a, b, d)).w, i, j, k).toVar();
    const force: N = cross(g.div(max(length(g), float(1e-6))), curl.element(c).xyz).mul(u.vorticity).mul(u.cell);
    A.element(c).assign(ruled(i, j, k, c, B.element(c).xyz.add(force.mul(u.dt))));
  });
  const diverge = step(() => {
    const { c, i, j, k } = where();
    const of = (a: number, b: number, d: number): N => A.element(index(i.add(a), j.add(b), k.add(d)));
    divergence.element(c).assign(of(1, 0, 0).x.sub(of(-1, 0, 0).x).add(of(0, 1, 0).y.sub(of(0, -1, 0).y)).add(of(0, 0, 1).z.sub(of(0, 0, -1).z)).div(u.cell.mul(2)));
  });
  const jacobi = (from: N, to: N) => step(() => {
    const { c, i, j, k } = where();
    const own: N = from.element(c).toVar();
    // (Next to an obstacle, its side takes this cell's pressure: no flow through it.)
    const side = (a: number, b: number, d: number): N => { const s: N = index(i.add(a), j.add(b), k.add(d)).toVar(); return select(solid.element(s).greaterThan(0.5), own, from.element(s)); };
    const sum: N = side(1, 0, 0).add(side(-1, 0, 0)).add(side(0, 1, 0)).add(side(0, -1, 0)).add(side(0, 0, 1)).add(side(0, 0, -1));
    to.element(c).assign(sum.sub(divergence.element(c).mul(u.cell).mul(u.cell)).div(6));
  });
  const project = step(() => {
    const { c, i, j, k } = where();
    A.element(c).assign(ruled(i, j, k, c, A.element(c).xyz.sub(gradient((a, b, d) => P.element(index(a, b, d)), i, j, k).div(u.cell.mul(2)))));
  });

  const at = (p: N): N => {
    const g: N = vec3(p.xy.sub(u.origin), p.z.sub(u.near)).div(u.cell).sub(0.5).toVar();
    const out: N = g.x.lessThan(0).or(g.y.lessThan(0)).or(g.z.lessThan(0)).or(g.x.greaterThan(cols - 1)).or(g.y.greaterThan(rows - 1)).or(g.z.greaterThan(layers - 1));
    // In an obstacle: out of it, at the stream's speed.
    const i: N = int(floor(g.x.add(0.5))).toVar(), j: N = int(floor(g.y.add(0.5))).toVar(), k: N = int(floor(g.z.add(0.5))).toVar();
    const away: N = gradient((a, b, d) => solid.element(index(a, b, d)), i, j, k).negate().toVar();
    const push: N = away.div(max(length(away), float(1e-6))).mul(max(length(u.stream), float(40)));
    return select(out, u.stream, select(solid.element(index(i, j, k)).greaterThan(0.5), push, sample(A, g)));
  };
  return { cols, rows, layers, velocity, pressure, solid, uniforms: u, steps: { advect, curl: spin, confine, divergence: diverge, jacobi: [jacobi(P, Q), jacobi(Q, P)], project }, held: null, at };
}
