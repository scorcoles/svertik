// Flow on the GPU: the engine's Flow (modifiers/flow.ts) as a fluid on a grid, stepped with the particles it
// carries (particles.ts). Each step: the velocity is carried along by itself (semi-Lagrangian advection), its
// eddies are kept turning (vorticity confinement), and it is made to neither gather nor spread (a pressure
// solved by Jacobi passes, whose gradient is taken away). The obstacles' cells hold no velocity; every edge of
// the grid takes the stream, wavering by Turbulence, which is what sets the eddies going behind the obstacles.
import type { FlowSpec } from '@svertik/engine';
import { Fn, abs, float, floor, instanceIndex, instancedArray, int, length, max, min, mix, select, uniform, vec2 } from 'three/tsl';
import { Vector2, type Vector3 } from 'three';
import type { NoiseTables } from './deform';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Jacobi passes a step (an even number: the pressure ends where it began), and while catching up. */
const PASSES = 24;
const QUICK = 8;

export interface Fluid {
  cols: number;
  rows: number;
  /** In space (fluid3.ts): how many cells deep it is. */
  layers?: number;
  velocity: [N, N];
  pressure: [N, N];
  solid: N;
  uniforms: Record<string, N>;
  steps: { advect: N; curl: N; confine: N; divergence: N; jacobi: [N, N]; project: N };
  /** The obstacles last uploaded. */
  held: Uint8Array | null;
  /** The fluid's velocity at a point of the drawing (inside a Fn). */
  at(p: N): N;
}

export const fluidFits = (fluid: Fluid | null, spec: FlowSpec | null) => !spec ? !fluid : !!fluid && fluid.cols === spec.cols && fluid.rows === spec.rows && fluid.layers === spec.layers;

export function createFluid(cols: number, rows: number, noise: (x: N, y: N, row: N) => N): Fluid {
  const cells = cols * rows;
  const velocity: [N, N] = [instancedArray(new Float32Array(cells * 2), 'vec2'), instancedArray(new Float32Array(cells * 2), 'vec2')];
  const pressure: [N, N] = [instancedArray(new Float32Array(cells), 'float'), instancedArray(new Float32Array(cells), 'float')];
  const curl: N = instancedArray(new Float32Array(cells), 'float');
  const divergence: N = instancedArray(new Float32Array(cells), 'float');
  const solid: N = instancedArray(new Float32Array(cells), 'float');
  const u: Record<string, N> = {
    time: uniform(0), dt: uniform(1 / 60), cell: uniform(1), origin: uniform(new Vector2()), stream: uniform(new Vector2()),
    turbulence: uniform(0), vorticity: uniform(0), row: uniform(0),
  };
  const C = int(cols), R = int(rows);
  // (Integer max and min: the typings know them for floats only.)
  const imax: N = max, imin: N = min;
  const index = (i: N, j: N): N => imax(int(0), imin(j, R.sub(1))).mul(C).add(imax(int(0), imin(i, C.sub(1))));
  const where = () => { const c: N = int(instanceIndex); return { c, i: c.mod(C), j: c.div(C) }; };
  const edge = (i: N, j: N): N => i.lessThan(1).or(j.lessThan(1)).or(i.greaterThan(C.sub(2))).or(j.greaterThan(R.sub(2)));
  // The stream as it comes in at a cell of the edge: wavering in speed and across, from place to place and in time.
  const inflow = (i: N, j: N): N => {
    const s: N = float(i.add(j)).mul(0.06), t: N = u.time.mul(0.9);
    const along: N = noise(t, s, u.row), across: N = noise(s.add(17.3), t.add(5.1), u.row);
    const dir: N = u.stream.div(max(length(u.stream), float(1e-9)));
    return u.stream.mul(float(1).add(u.turbulence.mul(along))).add(vec2(dir.y.negate(), dir.x).mul(length(u.stream).mul(u.turbulence).mul(across)));
  };
  /** Velocity at a grid place (cell units), between the four cells around it. */
  const sample = (field: N, g: N): N => {
    const x: N = g.x.clamp(0, cols - 1), y: N = g.y.clamp(0, rows - 1);
    const i0: N = int(floor(x)), j0: N = int(floor(y)), fx: N = x.sub(float(i0)), fy: N = y.sub(float(j0));
    const a: N = field.element(index(i0, j0)), b: N = field.element(index(i0.add(1), j0)), c: N = field.element(index(i0, j0.add(1))), d: N = field.element(index(i0.add(1), j0.add(1)));
    return mix(mix(a, b, fx), mix(c, d, fx), fy);
  };
  /** A velocity kept to the rules of its cell: nothing in an obstacle, the stream at the edges. */
  const ruled = (i: N, j: N, c: N, v: N): N => select(solid.element(c).greaterThan(0.5), vec2(0, 0), select(edge(i, j), inflow(i, j), v));

  const [A, B] = velocity;
  const advect = Fn(() => {
    const { c, i, j } = where();
    const back: N = vec2(float(i), float(j)).sub(A.element(c).mul(u.dt).div(u.cell));
    B.element(c).assign(ruled(i, j, c, sample(A, back)));
  })().compute(cells);
  const spin = Fn(() => {
    const { c, i, j } = where();
    const r: N = B.element(index(i.add(1), j)), l: N = B.element(index(i.sub(1), j)), t: N = B.element(index(i, j.add(1))), b: N = B.element(index(i, j.sub(1)));
    curl.element(c).assign(r.y.sub(l.y).sub(t.x.sub(b.x)).div(u.cell.mul(2)));
  })().compute(cells);
  const confine = Fn(() => {
    const { c, i, j } = where();
    const w: N = curl.element(c);
    const g: N = vec2(abs(curl.element(index(i.add(1), j))).sub(abs(curl.element(index(i.sub(1), j)))), abs(curl.element(index(i, j.add(1)))).sub(abs(curl.element(index(i, j.sub(1)))))).toVar();
    const n: N = g.div(max(length(g), float(1e-6)));
    const force: N = vec2(n.y.mul(w), n.x.mul(w).negate()).mul(u.vorticity).mul(u.cell);
    A.element(c).assign(ruled(i, j, c, B.element(c).add(force.mul(u.dt))));
  })().compute(cells);
  const diverge = Fn(() => {
    const { c, i, j } = where();
    const r: N = A.element(index(i.add(1), j)), l: N = A.element(index(i.sub(1), j)), t: N = A.element(index(i, j.add(1))), b: N = A.element(index(i, j.sub(1)));
    divergence.element(c).assign(r.x.sub(l.x).add(t.y.sub(b.y)).div(u.cell.mul(2)));
  })().compute(cells);
  const jacobi = (from: N, to: N) => Fn(() => {
    const { c, i, j } = where();
    const own: N = from.element(c);
    // (Next to an obstacle, its side takes this cell's pressure: no flow through it.)
    const side = (x: N, y: N): N => { const k: N = index(x, y); return select(solid.element(k).greaterThan(0.5), own, from.element(k)); };
    const sum: N = side(i.add(1), j).add(side(i.sub(1), j)).add(side(i, j.add(1))).add(side(i, j.sub(1)));
    to.element(c).assign(sum.sub(divergence.element(c).mul(u.cell).mul(u.cell)).mul(0.25));
  })().compute(cells);
  const [P, Q] = pressure;
  const project = Fn(() => {
    const { c, i, j } = where();
    const gradient: N = vec2(P.element(index(i.add(1), j)).sub(P.element(index(i.sub(1), j))), P.element(index(i, j.add(1))).sub(P.element(index(i, j.sub(1))))).div(u.cell.mul(2));
    A.element(c).assign(ruled(i, j, c, A.element(c).sub(gradient)));
  })().compute(cells);

  const at = (p: N): N => {
    const g: N = p.sub(u.origin).div(u.cell).sub(0.5).toVar();
    const out: N = g.x.lessThan(0).or(g.y.lessThan(0)).or(g.x.greaterThan(cols - 1)).or(g.y.greaterThan(rows - 1));
    // In an obstacle (a particle born on its outline): out of it, at the stream's speed.
    const k: N = index(int(floor(g.x.add(0.5))), int(floor(g.y.add(0.5))));
    const ki: N = int(floor(g.x.add(0.5))), kj: N = int(floor(g.y.add(0.5)));
    const away: N = vec2(solid.element(index(ki.sub(1), kj)).sub(solid.element(index(ki.add(1), kj))), solid.element(index(ki, kj.sub(1))).sub(solid.element(index(ki, kj.add(1)))));
    const push: N = away.div(max(length(away), float(1e-6))).mul(max(length(u.stream), float(40)));
    return select(out, u.stream, select(solid.element(k).greaterThan(0.5), push, sample(A, g)));
  };
  return { cols, rows, velocity, pressure, solid, uniforms: u, steps: { advect, curl: spin, confine, divergence: diverge, jacobi: [jacobi(P, Q), jacobi(Q, P)], project }, held: null, at };
}

/** This frame's Flow into the fluid: its values, and its obstacles when they changed. */
export function updateFluid(fluid: Fluid, spec: FlowSpec, tables: NoiseTables): void {
  const u = fluid.uniforms;
  u.cell.value = spec.box[2] / spec.cols;
  (u.origin.value as Vector2).set(spec.box[0], spec.box[1]);
  if (fluid.layers) { (u.stream.value as Vector3).set(spec.velocity[0], spec.velocity[1], spec.rise ?? 0); u.near.value = spec.near ?? 0; }
  else (u.stream.value as Vector2).set(spec.velocity[0], spec.velocity[1]);
  u.turbulence.value = spec.turbulence; u.vorticity.value = spec.vorticity;
  u.row.value = tables.row(Math.round(spec.seed));
  const solid = spec.solid;
  if (solid !== fluid.held && !(solid && fluid.held && solid.length === fluid.held.length && solid.every((v, k) => v === fluid.held![k]))) {
    const cells = fluid.solid.value.array as Float32Array;
    if (solid) for (let k = 0; k < cells.length; k++) cells[k] = solid[k] ?? 0; else cells.fill(0);
    fluid.solid.value.needsUpdate = true;
  }
  fluid.held = solid;
}

/** The fluid at rest in the stream, as it starts again. */
export function resetFluid(fluid: Fluid, spec: FlowSpec): void {
  for (const v of fluid.velocity) {
    const cells = v.value.array as Float32Array;
    for (let k = 0, each = fluid.layers ? 4 : 2; k < cells.length; k += each) { cells[k] = spec.velocity[0]; cells[k + 1] = spec.velocity[1]; if (each > 2) cells[k + 2] = spec.rise ?? 0; }
    v.value.needsUpdate = true;
  }
  for (const p of fluid.pressure) { (p.value.array as Float32Array).fill(0); p.value.needsUpdate = true; }
}

/** One step of the fluid at `time` (`quick`: fewer pressure passes, while catching up). */
export function stepFluid(fluid: Fluid, time: number, dt: number, quick: boolean, compute: (node: unknown) => void): void {
  fluid.uniforms.time.value = time;
  fluid.uniforms.dt.value = dt;
  const s = fluid.steps;
  // All its passes in one go: one submission to the GPU instead of one each.
  const passes = quick ? QUICK : PASSES;
  compute([s.advect, s.curl, s.confine, s.divergence, ...Array.from({ length: passes }, (_, k) => s.jacobi[k % 2]), s.project]);
}

