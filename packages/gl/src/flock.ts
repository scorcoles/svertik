// Swarm on the GPU: the engine's simulation (modifiers/swarm.ts) as a compute shader, a step for every copy at
// once. Each copy's place and heading live in a storage buffer that the batch's vertex shader reads (batch.ts), so
// nothing comes back to the CPU. Same forces and the same values as the engine's, not the same numbers: each one
// looks at every other (or an even sample of them in a very large flock) instead of a grid's cells.
import { DEPTH_EDGE, DEPTH_START, rng, swarmDepths, swarmView, SWARM_OBSTACLES, SWARM_WALLS, WALL_GAP, WALL_ROOM, type FlowSpec, type SwarmObstacles, type WindSpec } from '@svertik/engine';
import { Fn, If, Loop, abs, atan, cos, dot, exp, float, floor, fract, instanceIndex, instancedArray, int, length, max, min, mix, select, sign, sin, sqrt, uint, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { Vector2 } from 'three';
import { airNode, airUniforms, setAir } from './air';
import { noiseNode, type NoiseTables } from './deform';
import { createFluid, resetFluid, stepFluid, updateFluid, type Fluid } from './fluid';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** The simulation's step, in seconds (the engine's). */
const STEP = 1 / 60;
/** Steps a frame takes at most while playing, the gap from which it is a jump instead, and a jump's steps at most. */
const LAG = 8;
const JUMP = 30;
const MAX_STEPS = 600;
/** Steps of the flock one step of the fluid that carries it may cover at most. */
const FLUID_STRIDE = 4;
/** Others each one looks at, at most: a larger flock is sampled evenly, another part of it every step. */
const LOOKS = 4096;
/** Goals the shader takes. */
export const MAX_GOALS = 8;

/** A Swarm left to the GPU: what the painter needs to run it (each.ts fills it in). */
export interface FlockSpec {
  /** The Swarm's id: its state is kept under it. */
  key: string;
  count: number;
  /** Each copy's centre as the Clone places it (x, y). */
  home: Float32Array;
  /** The goals' centres (x, y each), or null while they are not known yet (the flock waits). */
  goals: number[] | null;
  /** Aim Outline: each copy's own spot (x, y each), in place of the nearest goal. */
  spots?: Float64Array | null;
  /** Avoid: the obstacles, and how far each copy keeps from them (null while they are not there yet: it waits). */
  obstacles?: SwarmObstacles | null;
  clearance?: number;
  /** Three corners of the batch's box (x, y each) in the simulation's own coordinates: see `flockPlaces`. */
  anchors?: [number, number, number, number, number, number];
  time: number;
  seed: number;
  speed: number;
  turn: number;
  /** Radians. */
  twitch: number;
  separation: number;
  alignment: number;
  cohesion: number;
  range: number;
  arrive: number;
  clumps: number;
  orient: boolean;
  /** How far they fly nearer and further (px; 0: in the plane), and how far the camera stands, in times that. */
  depth?: number;
  perspective?: number;
  /** What carries them besides where they fly: the air of a Wind, or the fluid of a Flow (in its place). */
  wind?: WindSpec | null;
  flow?: FlowSpec | null;
}

export interface Flock {
  key: string;
  count: number;
  /**
   * x, y and the heading as a unit vector, per copy; and where each started. `deep`: they fly in depth too, and
   * `home` also holds how near each is (px) and how steeply it heads that way (radians).
   */
  deep: boolean;
  state: N;
  home: N;
  /** Each copy's own spot (Aim Outline), and whether it is used. */
  spots: N;
  /** The obstacles (Avoid): places, as many as `avoidCount` says, and stretches of outline, `wallCount`. */
  obstacles: N;
  walls: N;
  orient: N;
  /** The speed the air has given each (px/s), and the fluid of a Flow, when there was one as it was made. */
  carried: N;
  fluid: Fluid | null;
  flow: FlowSpec | null;
  /** What a step reads. */
  uniforms: Record<string, N> & { goals: N[] };
  /** One step of the simulation. */
  node: N;
  /** The time it has reached, what it was started with, and whether its last frame was a jump. */
  time: number;
  started: string;
  jumped: boolean;
  /** Steps to run before this frame is drawn (the view runs them). */
  steps: number;
}

/**
 * Where the copies of a GPU Swarm are, for what reads them on the CPU (another Swarm's Avoid): read back from the
 * GPU after each frame's steps, for the Swarms asked for (one frame late), x, y and heading per copy.
 */
const placesRead = new Map<string, Float32Array>();
const placesWanted = new Set<string>();
/** The last places read of the Swarm `key` (null: none yet), and from now on read after each frame. */
export function flockPlaces(key: string): Float32Array | null {
  placesWanted.add(key);
  return placesRead.get(key) ?? null;
}
const reading = new Set<string>();
/** After a frame's steps (`read`: the renderer's read back of a buffer): the places of the Swarms asked for. */
export function readFlockPlaces(flocks: readonly Flock[], read: (buffer: unknown) => Promise<ArrayBuffer>): void {
  for (const flock of flocks) {
    if (!placesWanted.has(flock.key) || reading.has(flock.key)) continue;
    reading.add(flock.key);
    read(flock.state.value).then((buffer) => { placesRead.set(flock.key, new Float32Array(buffer)); }, () => { /* not this time */ }).finally(() => reading.delete(flock.key));
  }
}

/** Smooth noise in −1…1 from a lattice of hashes (x along the lattice, `row` apart for each one). */
const wander = (x: N, row: N): N => {
  const i: N = floor(x).toVar(), f: N = fract(x).toVar();
  const at = (k: N): N => fract(sin(k.mul(12.9898).add(row.mul(78.233))).mul(43758.5453));
  const u = f.mul(f).mul(float(3).sub(f.mul(2)));
  // (Less than the lattice's full swing: about as much as the engine's noise wanders.)
  return mix(at(i), at(i.add(1)), u).mul(2).sub(1).mul(0.45);
};
/** Smooth noise in 0…1 over the plane. */
const patches = (p: N, seed: N): N => {
  const i: N = floor(p).toVar(), f: N = fract(p).toVar();
  const at = (o: N): N => fract(sin(dot(i.add(o), vec2(127.1, 311.7)).add(seed)).mul(43758.5453));
  const u: N = f.mul(f).mul((vec2(3, 3) as N).sub(f.mul(2))).toVar();
  return mix(mix(at(vec2(0, 0)), at(vec2(1, 0)), u.x), mix(at(vec2(0, 1)), at(vec2(1, 1)), u.x), u.y);
};

export function createFlock(key: string, count: number, tables: NoiseTables, grid: [number, number] | null = null, deep = false): Flock {
  // (Deep: the third of `carried` is where each started in depth, −1…1 of it.)
  const carried: N = deep ? instancedArray(new Float32Array(count * 4), 'vec4') : instancedArray(new Float32Array(count * 2), 'vec2');
  const fluid = grid ? createFluid(grid[0], grid[1], noiseNode(tables)) : null;
  const state: N = instancedArray(new Float32Array(count * 4), 'vec4');
  const home: N = deep ? instancedArray(new Float32Array(count * 4), 'vec4') : instancedArray(new Float32Array(count * 2), 'vec2');
  const spots: N = instancedArray(new Float32Array(count * 2), 'vec2');
  const obstacles: N = instancedArray(new Float32Array(SWARM_OBSTACLES * 2), 'vec2');
  const walls: N = instancedArray(new Float32Array(SWARM_WALLS * 4), 'vec4');
  const u: Record<string, N> & { goals: N[] } = {
    ...airUniforms(), catch: uniform(0),
    spotted: uniform(0), avoidCount: uniform(0, 'int'), clearance: uniform(0), wallCount: uniform(0, 'int'), wallFilled: uniform(0, 'int'), looks: uniform(0, 'int'),
    goals: Array.from({ length: MAX_GOALS }, () => uniform(new Vector2())) as N[],
    goalCount: uniform(0), speed: uniform(0), turn: uniform(0), twitch: uniform(0), reach: uniform(0), align: uniform(0), cohere: uniform(0),
    range: uniform(0), arrive: uniform(0), clumps: uniform(0), time: uniform(0), seed: uniform(0), phase: uniform(0),
    depth: uniform(0), distance: uniform(1), mid: uniform(new Vector2()),
  };
  const air = fluid ? fluid.at : airNode(u, u.time, noiseNode(tables));
  const looks = Math.min(count, LOOKS), stride = Math.ceil(count / looks);
  const node = Fn(() => {
    const me: N = state.element(instanceIndex);
    const p: N = me.xy.toVar(), h: N = me.zw.toVar();
    // The nearest goal; with none, its own place.
    const mine: N = home.element(instanceIndex).toVar(), z: N = deep ? mine.z.toVar() : null, pitch: N = deep ? mine.w.toVar() : null;
    const to: N = mine.xy.sub(p).toVar(), best: N = float(1e30).toVar();
    u.goals.forEach((goal, k) => {
      const e: N = goal.sub(p).toVar(), d: N = dot(e, e).toVar();
      If(u.goalCount.greaterThan(k + 0.5).and(d.lessThan(best)), () => { best.assign(d); to.assign(e); });
    });
    If(u.spotted.greaterThan(0.5), () => { to.assign(spots.element(instanceIndex).sub(p)); });
    // (Deep: goals are in the drawing's own plane; without any, each has its own place in depth too.)
    const toZ: N = deep ? select(u.goalCount.greaterThan(0.5).or(u.spotted.greaterThan(0.5)), float(0), carried.element(instanceIndex).z.mul(u.depth).mul(DEPTH_START)).sub(z).toVar() : null;
    const far: N = max(deep ? length(vec3(to, toZ)) : length(to), float(1e-6)).toVar();
    const dir: N = to.div(far).toVar(), dirZ: N = deep ? toZ.div(far).toVar() : null;
    // (Near the end of the Depth it is turned back, the harder the nearer to it.)
    if (deep) dirZ.subAssign(sign(z).mul(8).mul(max(float(0), abs(z).sub(u.depth.mul(DEPTH_EDGE))).div(max(u.depth.mul(1 - DEPTH_EDGE), float(1e-6)))));
    // Avoid: away from every obstacle closer than the Clearance, the harder the nearer (the engine's).
    const clear: N = max(u.clearance, float(1e-6)).toVar();
    Loop({ start: int(0), end: u.avoidCount, type: 'int', condition: '<' }, ({ i }: { i: N }) => {
      const o: N = p.sub(obstacles.element(i)).toVar(), d2: N = dot(o, o).toVar();
      If(d2.lessThan(clear.mul(clear)).and(d2.greaterThan(1e-12)), () => {
        const d: N = sqrt(d2).toVar();
        dir.addAssign(o.mul(float(8).mul(float(1).sub(d.div(clear))).div(d)));
      });
    });
    // And from the nearest outline likewise; inside a drawing (by winding), out by the shortest way.
    const off: N = vec2(0, 0).toVar(), near: N = float(1e30).toVar(), winding: N = int(0).toVar();
    Loop({ start: int(0), end: u.wallCount, type: 'int', condition: '<' }, ({ i }: { i: N }) => {
      const w: N = walls.element(i).toVar(), e: N = w.zw.sub(w.xy).toVar(), q: N = p.sub(w.xy).toVar();
      const o: N = q.sub(e.mul(dot(q, e).div(max(dot(e, e), float(1e-12))).clamp(0, 1))).toVar(), d2: N = dot(o, o).toVar();
      If(d2.lessThan(near), () => { near.assign(d2); off.assign(o); });
      If(i.lessThan(u.wallFilled), () => {
        const side: N = e.x.mul(q.y).sub(e.y.mul(q.x)).toVar();
        If(q.y.greaterThanEqual(0).and(q.y.lessThan(e.y)).and(side.greaterThan(0)), () => { winding.addAssign(1); });
        If(q.y.lessThan(0).and(q.y.greaterThanEqual(e.y)).and(side.lessThan(0)), () => { winding.subAssign(1); });
      });
    });
    const gap: N = sqrt(near).toVar(), away: N = off.div(max(gap, float(1e-6))).toVar(), inside: N = winding.notEqual(int(0)).toVar();
    If(u.wallCount.greaterThan(int(0)), () => {
      const room: N = max(u.clearance, float(WALL_ROOM));
      dir.addAssign(away.mul(select(inside, float(-8), max(float(0), float(1).sub(gap.div(room))).mul(8))));
    });
    // How close it lets the others come: less inside a clump (patches some twenty Separations wide, drifting).
    const patch: N = float(1).div(max(float(120), u.reach.mul(20)));
    const own: N = u.reach.mul(float(1).sub(u.clumps.mul(0.8).mul(patches(vec2(p.x.mul(patch).add(u.time.mul(0.07)), p.y.mul(patch)), u.seed)))).toVar();
    const own2: N = own.mul(own).toVar(), range2: N = u.range.mul(u.range).toVar();
    const headed: N = vec3(0, 0, 0).toVar(), middle: N = vec3(0, 0, 0).toVar();
    const first: N = stride > 1 ? uint(u.phase).add(instanceIndex).mod(uint(stride)) : uint(0);
    Loop({ start: int(0), end: u.looks, type: 'int', condition: '<' }, ({ i }: { i: N }) => {
      const j: N = uint(i).mul(uint(stride)).add(first).toVar();
      If(j.lessThan(uint(count)).and(j.notEqual(instanceIndex)), () => {
        const other: N = state.element(j);
        const past: N = deep ? home.element(j).toVar() : null;
        const o: N = p.sub(other.xy).toVar(), oz: N = deep ? z.sub(past.z).toVar() : float(0), d2: N = (deep ? dot(o, o).add(oz.mul(oz)) : dot(o, o)).toVar();
        If(d2.lessThan(own2).and(d2.greaterThan(1e-12)), () => {
          const d: N = sqrt(d2).toVar();
          const push: N = float(2 * stride).mul(float(1).sub(d.div(own))).div(d).toVar();
          dir.addAssign(o.mul(push));
          if (deep) dirZ.addAssign(oz.mul(push));
        });
        If(d2.lessThan(range2), () => { headed.addAssign(deep ? vec3((other.zw as N).mul(cos(past.w)), sin(past.w)) : vec3(other.zw, 0)); middle.subAssign(vec3(o, oz)); });
      });
    });
    // (Each as a direction of its own weight: 1 pulls four times as hard as the goal does.)
    const hl: N = length(headed).toVar(), ml: N = length(middle).toVar();
    If(hl.greaterThan(1e-9), () => { const k: N = u.align.mul(4).div(hl).toVar(); dir.addAssign(headed.xy.mul(k)); if (deep) dirZ.addAssign(headed.z.mul(k)); });
    If(ml.greaterThan(1e-9), () => { const k: N = u.cohere.mul(4).div(ml).toVar(); dir.addAssign(middle.xy.mul(k)); if (deep) dirZ.addAssign(middle.z.mul(k)); });
    // The angle from where it heads to where it wants to go, the shorter way round; and its own wander.
    const cross: N = h.x.mul(dir.y).sub(h.y.mul(dir.x)), along: N = h.x.mul(dir.x).add(h.y.mul(dir.y));
    const safe: N = select(abs(cross).add(abs(along)).greaterThan(1e-12), atan(cross, along), float(0));
    const by: N = u.turn.mul(safe).add(u.twitch.mul(wander(u.time.mul(2.2), float(instanceIndex).mul(0.731).add(u.seed)))).toVar();
    const c: N = cos(by).toVar(), s: N = sin(by).toVar();
    const turned: N = vec2(h.x.mul(c).sub(h.y.mul(s)), h.x.mul(s).add(h.y.mul(c))).toVar();
    const unit: N = turned.div(max(length(turned), float(1e-6))).toVar();
    // (Arrive: slower the nearer its goal, so they gather around it instead of circling it.)
    const pace: N = u.speed.mul(STEP).mul(select(u.arrive.greaterThan(0), max(float(0.12), min(float(1), far.div(max(u.arrive, float(1e-6))))), float(1)));
    const move: N = unit.mul(pace).toVar();
    if (deep) {
      // Towards the viewer or away: how steeply, turned little by little as its heading is, with a wander of its own.
      const row: N = float(instanceIndex).mul(0.731).add(u.seed).add(5000);
      const up: N = pitch.add(u.turn.mul(atan(dirZ, length(dir)).sub(pitch))).add(u.twitch.mul(wander(u.time.mul(2.2), row))).clamp(-1.3, 1.3).toVar();
      move.assign(unit.mul(pace.mul(cos(up))));
      home.element(instanceIndex).assign(vec4(mine.xy, z.add(sin(up).mul(pace)).clamp(u.depth.negate(), u.depth), up));
    }
    // Carried: each takes the air's speed at its Catch, besides where it flies.
    If(u.catch.greaterThan(0), () => {
      const speed: N = mix(carried.element(instanceIndex).xy, air(p), float(1).sub(exp(u.catch.mul(-STEP)))).toVar();
      carried.element(instanceIndex).assign(deep ? vec4(speed, carried.element(instanceIndex).z, 0) : speed);
      move.addAssign(speed.mul(STEP));
    });
    // (One that turns too late to miss an outline slides along it.)
    If(u.wallCount.greaterThan(int(0)).and(inside.not()), () => { move.addAssign(away.mul(max(float(0), float(WALL_GAP).sub(gap).sub(dot(move, away))))); });
    state.element(instanceIndex).assign(vec4(p.add(move), unit));
  })().compute(count);
  return { deep, key, count, state, home, spots, obstacles, walls, orient: uniform(1), carried, fluid, flow: null, uniforms: u, node, time: 0, started: '', jumped: false, steps: 0 };
}

/** This frame's values, and how many steps to take; started again when it is new, reseeded or time went back. */
export function updateFlock(flock: Flock, spec: FlockSpec, tables: NoiseTables): void {
  const u = flock.uniforms, time = Math.max(0, spec.time), started = `${spec.count}|${spec.seed}`;
  flock.orient.value = spec.orient ? 1 : 0;
  flock.steps = 0;
  flock.flow = flock.fluid ? spec.flow ?? null : null;
  if (flock.fluid && flock.flow) { updateFluid(flock.fluid, flock.flow, tables); u.catch.value = Math.max(0, flock.flow.catch); }
  else u.catch.value = setAir(u, spec.wind ?? null, tables);
  if (flock.started !== started || time < flock.time - 1e-9) {
    const random = rng(spec.seed * 7919 + 13);
    const state = flock.state.value.array as Float32Array, home = flock.home.value.array as Float32Array;
    const each = flock.deep ? 4 : 2, depths = flock.deep ? swarmDepths(spec.count, spec.seed) : null, carried = flock.carried.value.array as Float32Array;
    for (let i = 0; i < spec.count; i++) {
      const angle = random() * 2 * Math.PI;
      home[i * each] = spec.home[i * 2]!; home[i * each + 1] = spec.home[i * 2 + 1]!;
      if (depths) { home[i * 4 + 2] = depths.start[i]! * DEPTH_START * (spec.depth ?? 0); home[i * 4 + 3] = depths.pitch[i]!; carried[i * 4 + 2] = depths.start[i]!; }
      state[i * 4] = home[i * each]!; state[i * 4 + 1] = home[i * each + 1]!; state[i * 4 + 2] = Math.cos(angle); state[i * 4 + 3] = Math.sin(angle);
    }
    flock.state.value.needsUpdate = true;
    flock.home.value.needsUpdate = true;
    flock.carried.value.needsUpdate = true; // (At rest: its array holds no speed.)
    if (flock.fluid && flock.flow) resetFluid(flock.fluid, flock.flow);
    flock.started = started;
    flock.time = 0;
    flock.jumped = false;
  }
  if (flock.deep) {
    const { mid, distance } = swarmView(spec.home, spec.depth ?? 0, spec.perspective ?? 2);
    u.depth.value = spec.depth ?? 0; u.distance.value = distance; (u.mid.value as Vector2).set(mid[0], mid[1]);
  }
  // Its goals not known yet: it stays where it was.
  if (!spec.goals) return;
  const goals = Math.min(MAX_GOALS, spec.goals.length / 2);
  for (let k = 0; k < goals; k++) (u.goals[k].value as Vector2).set(spec.goals[k * 2]!, spec.goals[k * 2 + 1]!);
  u.goalCount.value = goals;
  // Aim Outline: each its own spot (null: the goals are not there yet, it waits).
  if (spec.spots === null) return;
  const spotted = !!spec.spots && spec.spots.length === spec.count * 2;
  u.spotted.value = spotted ? 1 : 0;
  if (spotted) { (flock.spots.value.array as Float32Array).set(spec.spots!); flock.spots.value.needsUpdate = true; }
  if (spec.obstacles === null) return;
  // Avoid: the obstacles where they are now.
  const { points, walls, filled } = spec.obstacles ?? { points: [], walls: [], filled: 0 };
  const posts = (spec.clearance ?? 0) > 0 ? Math.min(SWARM_OBSTACLES, points.length / 2) : 0;
  u.avoidCount.value = posts;
  u.wallCount.value = Math.min(SWARM_WALLS, walls.length / 4);
  u.wallFilled.value = filled;
  u.clearance.value = Math.max(0, spec.clearance ?? 0);
  if (posts) { (flock.obstacles.value.array as Float32Array).set(spec.obstacles!.points.subarray(0, posts * 2)); flock.obstacles.value.needsUpdate = true; }
  if (walls.length) { (flock.walls.value.array as Float32Array).set(walls); flock.walls.value.needsUpdate = true; }
  u.speed.value = spec.speed; u.turn.value = Math.min(1, Math.max(0, spec.turn)); u.twitch.value = spec.twitch;
  u.reach.value = Math.max(0, spec.separation);
  u.align.value = Math.min(1, Math.max(0, spec.alignment)); u.cohere.value = Math.min(1, Math.max(0, spec.cohesion));
  u.range.value = u.align.value > 0 || u.cohere.value > 0 ? Math.max(0, spec.range) : 0;
  // (Nothing that depends on the others: none is looked at, which is what costs.)
  u.looks.value = u.reach.value > 0 || u.range.value > 0 ? Math.min(spec.count, LOOKS) : 0;
  u.arrive.value = Math.max(0, spec.arrive); u.clumps.value = u.reach.value > 0 ? Math.min(1, Math.max(0, spec.clumps)) : 0;
  u.seed.value = spec.seed % 1000;
  let steps = Math.floor((time - flock.time) / STEP + 1e-6);
  if (steps <= 0) return;
  // (As the engine's: a late frame is not made up for, and the frame after a jump is late for that alone.)
  const jump = steps > JUMP && !flock.jumped;
  const most = jump ? MAX_STEPS : LAG;
  flock.jumped = jump;
  if (steps > most) { flock.time = time - most * STEP; steps = most; }
  flock.steps = steps;
}

/** Runs the steps a flock owes (`compute`: the renderer's), its clock moving on with each. */
export function stepFlock(flock: Flock, compute: (node: unknown) => void): void {
  // The fluid that carries it takes a step every few of its own, as long as all of them (as for Particles): once a
  // frame while playing.
  const { fluid, flow, steps } = flock;
  const stride = Math.max(1, Math.min(FLUID_STRIDE, Math.ceil(steps / (steps > LAG ? 150 : 1))));
  for (let k = 0; k < steps; k++) {
    flock.time += STEP;
    if (fluid && flow && k % stride === 0) stepFluid(fluid, flock.time, STEP * Math.min(stride, steps - k), steps > LAG, compute);
    flock.uniforms.time.value = flock.time;
    flock.uniforms.phase.value = Math.round(flock.time / STEP);
    compute(flock.node);
  }
  flock.steps = 0;
}
