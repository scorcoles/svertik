// Swarm on the GPU: the engine's simulation (modifiers/swarm.ts) as a compute shader, a step for every copy at
// once. Each copy's place and heading live in a storage buffer that the batch's vertex shader reads (batch.ts), so
// nothing comes back to the CPU. Same forces and the same values as the engine's, not the same numbers: each one
// looks at every other (or an even sample of them in a very large flock) instead of a grid's cells.
import { DEPTH_EDGE, DEPTH_START, rng, swarmDepths, swarmView, SWARM_OBSTACLES, SWARM_SOLIDS, SWARM_WALLS, FIELD_CELLS, flownOver, type FallSpec, WALL_GAP, WALL_ROOM, type FlowSpec, type SolidField, type SwarmObstacles, type WindSpec } from '@svertik/engine';
import { Break, Fn, If, Loop, abs, atan, cos, dot, exp, float, floor, fract, instanceIndex, instancedArray, int, length, max, min, mix, select, sign, sin, sqrt, uint, uniform, uniformArray, vec2, vec3, vec4 } from 'three/tsl';
import { Vector2, Vector3, type BufferAttribute } from 'three';
import { airNode, airUniforms, setAir } from './air';
import { createFall, restart, stepFall, updateFall, type Fall } from './fall';
import { noiseNode, type NoiseTables } from './deform';
import { createFluid3 } from './fluid3';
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
/** And all of them together in a step: the larger the flock, the fewer each looks at (a different share each time). */
const PAIRS = 2 ** 24;
const looksOf = (count: number) => Math.min(count, LOOKS, Math.ceil(PAIRS / count));
/** With Depth: where the solids start among the walls (six places each: how it stands and its field's box) and, after them, their fields. */
const SOLIDS_AT = SWARM_WALLS * 2;
const SOLID_ROWS = 6;
const FIELDS_AT = SOLIDS_AT + SWARM_SOLIDS * SOLID_ROWS;
/** Goals the shader takes. */
export const MAX_GOALS = 32;

/** A Swarm left to the GPU: what the painter needs to run it (each.ts fills it in). */
export interface FlockSpec {
  /** The Swarm's id: its state is kept under it. */
  key: string;
  count: number;
  /** Each copy's centre as the Clone places it (x, y). */
  home: Float32Array;
  /** The goals' centres (x, y, z each), or null while they are not known yet (the flock waits). */
  goals: number[] | null;
  /** Aim Outline: each copy's own spot (x, y, z each), in place of the nearest goal. */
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
  /** Not a flock but bodies that fall (Gravity on flat copies, flatfall.ts): `home` is each one's centre. */
  fall?: FallSpec;
}

export interface Flock {
  /** What moves them instead of its own steps, when they fall. */
  falling?: Fall;
  /** The homes it was given, when what moves it is a fall it shares with other drawings. */
  cast?: Float32Array;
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
  /** The solids' fields its walls hold (with Depth). */
  fields: SolidField[];
  orient: N;
  /** The speed the air has given each (px/s), and the fluid of a Flow, when there was one as it was made. */
  carried: N;
  fluid: Fluid | null;
  flow: FlowSpec | null;
  /** What a step reads. */
  uniforms: Record<string, N>;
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
/** The same for those that fly in depth: x, y, how near (px) and how steeply they head that way, per copy. */
export function flockDepths(key: string): Float32Array | null {
  placesWanted.add(`${key}|z`);
  return placesRead.get(`${key}|z`) ?? null;
}
const reading = new Set<string>();
/** After a frame's steps (`read`: the renderer's read back of a buffer): the places of the Swarms asked for. */
export function readFlockPlaces(flocks: readonly Flock[], read: (buffer: unknown) => Promise<ArrayBuffer>): void {
  const ask = (key: string, buffer: unknown) => {
    if (!placesWanted.has(key) || reading.has(key)) return;
    reading.add(key);
    read(buffer).then((data) => { placesRead.set(key, new Float32Array(data)); }, () => { /* not this time */ }).finally(() => reading.delete(key));
  };
  for (const flock of flocks) { ask(flock.key, flock.state.value); if (flock.deep) ask(`${flock.key}|z`, flock.home.value); }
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

export function createFlock(key: string, count: number, tables: NoiseTables, grid: [number, number, number?] | null = null, deep = false): Flock {
  // (Deep: the third of `carried` is where each started in depth, −1…1 of it; the fourth, its speed that way.)
  const carried: N = deep ? instancedArray(new Float32Array(count * 4), 'vec4') : instancedArray(new Float32Array(count * 2), 'vec2');
  const fluid = grid ? (grid[2] ? createFluid3(grid[0], grid[1], grid[2], noiseNode(tables)) : createFluid(grid[0], grid[1], noiseNode(tables))) : null;
  const state: N = instancedArray(new Float32Array(count * 4), 'vec4');
  const home: N = deep ? instancedArray(new Float32Array(count * 4), 'vec4') : instancedArray(new Float32Array(count * 2), 'vec2');
  // (Deep: spots and places with how near each is; each stretch of outline followed by how near its sheet is, whether
  // it encloses, whether it is its sheet's last and whether the sheet can be flown over; and then the
  // solids and their fields. All in the buffers there are: a shader takes eight.)
  const spots: N = deep ? instancedArray(new Float32Array(count * 4), 'vec4') : instancedArray(new Float32Array(count * 2), 'vec2');
  const obstacles: N = deep ? instancedArray(new Float32Array(SWARM_OBSTACLES * 4), 'vec4') : instancedArray(new Float32Array(SWARM_OBSTACLES * 2), 'vec2');
  const walls: N = instancedArray(new Float32Array((deep ? FIELDS_AT + FIELD_CELLS : SWARM_WALLS) * 4), 'vec4');
  const u: Record<string, N> = {
    ...airUniforms(), catch: uniform(0),
    spotted: uniform(0), avoidCount: uniform(0, 'int'), clearance: uniform(0), wallCount: uniform(0, 'int'), wallFilled: uniform(0, 'int'), looks: uniform(0, 'int'),
    goals: uniformArray(Array.from({ length: MAX_GOALS }, () => new Vector3()), 'vec3'),
    solidCount: uniform(0, 'int'),
    goalCount: uniform(0, 'int'), speed: uniform(0), turn: uniform(0), twitch: uniform(0), reach: uniform(0), align: uniform(0), cohere: uniform(0),
    range: uniform(0), arrive: uniform(0), clumps: uniform(0), time: uniform(0), seed: uniform(0), phase: uniform(0),
    depth: uniform(0), distance: uniform(1), mid: uniform(new Vector2()),
  };
  const air = fluid ? fluid.at : airNode(u, u.time, noiseNode(tables), deep);
  const looks = looksOf(count), stride = Math.ceil(count / looks);
  const node = Fn(() => {
    const me: N = state.element(instanceIndex);
    const p: N = me.xy.toVar(), h: N = me.zw.toVar();
    // The nearest goal; with none, its own place.
    const mine: N = home.element(instanceIndex).toVar(), z: N = deep ? mine.z.toVar() : null, pitch: N = deep ? mine.w.toVar() : null;
    const to: N = mine.xy.sub(p).toVar(), best: N = float(1e30).toVar();
    // (Deep: each has its own place in depth too.)
    const toZ: N = deep ? carried.element(instanceIndex).z.mul(u.depth).mul(DEPTH_START).sub(z).toVar() : null;
    Loop({ start: int(0), end: u.goalCount, type: 'int', condition: '<' }, ({ i }: { i: N }) => {
      const goal: N = u.goals.element(i).toVar();
      const e: N = (deep ? goal.sub(vec3(p, z)) : goal.xy.sub(p)).toVar(), d: N = dot(e, e).toVar();
      If(d.lessThan(best), () => { best.assign(d); to.assign(e.xy); if (deep) toZ.assign(e.z); });
    });
    If(u.spotted.greaterThan(0.5), () => { const spot: N = spots.element(instanceIndex).toVar(); to.assign(spot.xy.sub(p)); if (deep) toZ.assign(spot.z.sub(z)); });
    const far: N = max(deep ? length(vec3(to, toZ)) : length(to), float(1e-6)).toVar();
    const dir: N = to.div(far).toVar(), dirZ: N = deep ? toZ.div(far).toVar() : null;
    // (Near the end of the Depth it is turned back, the harder the nearer to it.)
    if (deep) dirZ.subAssign(sign(z).mul(8).mul(max(float(0), abs(z).sub(u.depth.mul(DEPTH_EDGE))).div(max(u.depth.mul(1 - DEPTH_EDGE), float(1e-6)))));
    // Avoid: away from every obstacle closer than the Clearance, the harder the nearer (the engine's).
    const clear: N = max(u.clearance, float(1e-6)).toVar();
    Loop({ start: int(0), end: u.avoidCount, type: 'int', condition: '<' }, ({ i }: { i: N }) => {
      const o: N = (deep ? vec3(p, z).sub(obstacles.element(i).xyz) : p.sub(obstacles.element(i))).toVar(), d2: N = dot(o, o).toVar();
      If(d2.lessThan(clear.mul(clear)).and(d2.greaterThan(1e-12)), () => {
        const d: N = sqrt(d2).toVar();
        const k: N = float(8).mul(float(1).sub(d.div(clear))).div(d).toVar();
        dir.addAssign(o.xy.mul(k));
        if (deep) dirZ.addAssign(o.z.mul(k));
      });
    });
    // And from the nearest outline likewise; inside a drawing (by winding), out by the shortest way.
    const off: N = (deep ? vec3(0, 0, 0) : vec2(0, 0)).toVar(), near: N = float(1e30).toVar(), winding: N = int(0).toVar();
    // (Deep: inside a solid, or a drawing that can't be flown over.)
    const within: N = int(0).toVar();
    if (!deep) Loop({ start: int(0), end: u.wallCount, type: 'int', condition: '<' }, ({ i }: { i: N }) => {
      const w: N = walls.element(i).toVar(), e: N = w.zw.sub(w.xy).toVar(), q: N = p.sub(w.xy).toVar();
      const o: N = q.sub(e.mul(dot(q, e).div(max(dot(e, e), float(1e-12))).clamp(0, 1))).toVar(), d2: N = dot(o, o).toVar();
      If(d2.lessThan(near), () => { near.assign(d2); off.assign(o); });
      If(i.lessThan(u.wallFilled), () => {
        const side: N = e.x.mul(q.y).sub(e.y.mul(q.x)).toVar();
        If(q.y.greaterThanEqual(0).and(q.y.lessThan(e.y)).and(side.greaterThan(0)), () => { winding.addAssign(1); });
        If(q.y.lessThan(0).and(q.y.greaterThanEqual(e.y)).and(side.lessThan(0)), () => { winding.subAssign(1); });
      });
    });
    else {
      // Sheet by sheet (the engine's nearestWall): over or under one that can be flown over, straight away from it.
      const sheetNear: N = float(1e30).toVar(), sheetOff: N = vec3(0, 0, 0).toVar();
      Loop({ start: int(0), end: u.wallCount, type: 'int', condition: '<' }, ({ i }: { i: N }) => {
        const w: N = walls.element(i.mul(2)).toVar(), info: N = walls.element(i.mul(2).add(1)).toVar(), e: N = w.zw.sub(w.xy).toVar(), q: N = p.sub(w.xy).toVar();
        const dz: N = z.sub(info.x).mul(info.w).toVar();
        const o: N = vec3(q.sub(e.mul(dot(q, e).div(max(dot(e, e), float(1e-12))).clamp(0, 1))), dz).toVar(), d2: N = dot(o, o).toVar();
        If(d2.lessThan(sheetNear), () => { sheetNear.assign(d2); sheetOff.assign(o); });
        If(info.y.greaterThan(0.5), () => {
          const side: N = e.x.mul(q.y).sub(e.y.mul(q.x)).toVar();
          If(q.y.greaterThanEqual(0).and(q.y.lessThan(e.y)).and(side.greaterThan(0)), () => { winding.addAssign(1); });
          If(q.y.lessThan(0).and(q.y.greaterThanEqual(e.y)).and(side.lessThan(0)), () => { winding.subAssign(1); });
        });
        If(info.z.greaterThan(0.5), () => {
          const over: N = winding.notEqual(int(0)).toVar();
          If(over.and(info.w.greaterThan(0.5)), () => { sheetOff.assign(vec3(0, 0, select(abs(dz).lessThan(1e-4), float(1e-4), dz))); sheetNear.assign(dot(sheetOff, sheetOff)); });
          If(over.and(info.w.lessThan(0.5)).and(within.equal(int(0))), () => { within.assign(1); near.assign(sheetNear); off.assign(sheetOff); });
          If(within.equal(int(0)).and(sheetNear.lessThan(near)), () => { near.assign(sheetNear); off.assign(sheetOff); });
          sheetNear.assign(1e30); winding.assign(0);
        });
      });
      // The solids: how far their surface is, read from each one's field in its own space (the engine's fromSolid).
      Loop({ start: int(0), end: u.solidCount, type: 'int', condition: '<' }, ({ i }: { i: N }) => {
        If(within.notEqual(int(0)), () => { Break(); });
        const k: N = i.mul(SOLID_ROWS).add(SOLIDS_AT).toVar(), me4: N = vec4(p, z, 1).toVar();
        const r0: N = walls.element(k).toVar(), r1: N = walls.element(k.add(1)).toVar(), r2: N = walls.element(k.add(2)).toVar();
        const box: N = walls.element(k.add(3)).toVar(), size: N = walls.element(k.add(4)).toVar(), scale: N = walls.element(k.add(5)).x.toVar();
        const own: N = vec3(dot(r0, me4), dot(r1, me4), dot(r2, me4)).sub(box.xyz).div(box.w).toVar();
        const held: N = max(vec3(0, 0, 0), min(size.xyz.sub(1.001), own)).toVar(), base: N = floor(held).toVar(), f: N = held.sub(base).toVar();
        // (Each place holds its corner and the next ones across and down; the layer above, the other four.)
        const at: N = int(size.w).add(int(base.x)).add(int(size.x).mul(int(base.y).add(int(size.y).mul(int(base.z))))).toVar();
        const low: N = walls.element(at).toVar(), high: N = walls.element(at.add(int(size.x).mul(int(size.y)))).toVar();
        const q: N = mix(low, high, f.z).toVar(), e: N = high.sub(low).toVar();
        const far: N = mix(mix(q.x, q.y, f.x), mix(q.z, q.w, f.x), f.y).toVar();
        const slope: N = vec3(mix(q.y.sub(q.x), q.w.sub(q.z), f.y), mix(q.z.sub(q.x), q.w.sub(q.y), f.x), mix(mix(e.x, e.y, f.x), mix(e.z, e.w, f.x), f.y)).toVar();
        const o: N = slope.mul(far.div(max(length(slope), float(1e-9)))).add(own.sub(held).mul(box.w)).mul(scale).mul(scale).toVar();
        const back: N = r0.xyz.mul(o.x).add(r1.xyz.mul(o.y)).add(r2.xyz.mul(o.z)).toVar(), d2: N = dot(back, back).toVar();
        If(far.lessThan(0).or(d2.lessThan(near)), () => { near.assign(d2); off.assign(back); });
        If(far.lessThan(0), () => { within.assign(1); });
      });
    }
    const gap: N = sqrt(near).toVar(), away: N = off.div(max(gap, float(1e-6))).toVar(), inside: N = (deep ? within : winding).notEqual(int(0)).toVar();
    const walled: N = deep ? near.lessThan(1e29) : u.wallCount.greaterThan(int(0));
    If(walled, () => {
      const room: N = max(u.clearance, float(WALL_ROOM));
      const push: N = select(inside, float(-8), max(float(0), float(1).sub(gap.div(room))).mul(8)).toVar();
      dir.addAssign(away.xy.mul(push));
      if (deep) dirZ.addAssign(away.z.mul(push));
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
    const across: N = h.x.mul(dir.y).sub(h.y.mul(dir.x)), along: N = h.x.mul(dir.x).add(h.y.mul(dir.y));
    const safe: N = select(abs(across).add(abs(along)).greaterThan(1e-12), atan(across, along), float(0));
    const by: N = u.turn.mul(safe).add(u.twitch.mul(wander(u.time.mul(2.2), float(instanceIndex).mul(0.731).add(u.seed)))).toVar();
    const c: N = cos(by).toVar(), s: N = sin(by).toVar();
    const turned: N = vec2(h.x.mul(c).sub(h.y.mul(s)), h.x.mul(s).add(h.y.mul(c))).toVar();
    const unit: N = turned.div(max(length(turned), float(1e-6))).toVar();
    // (Arrive: slower the nearer its goal, so they gather around it instead of circling it.)
    const pace: N = u.speed.mul(STEP).mul(select(u.arrive.greaterThan(0), max(float(0.12), min(float(1), far.div(max(u.arrive, float(1e-6))))), float(1)));
    const move: N = unit.mul(pace).toVar(), moveZ: N = float(0).toVar();
    let steep: N = null;
    if (deep) {
      // Towards the viewer or away: how steeply, turned little by little as its heading is, with a wander of its own.
      const row: N = float(instanceIndex).mul(0.731).add(u.seed).add(5000);
      const up: N = pitch.add(u.turn.mul(atan(dirZ, length(dir)).sub(pitch))).add(u.twitch.mul(wander(u.time.mul(2.2), row))).clamp(-1.3, 1.3).toVar();
      move.assign(unit.mul(pace.mul(cos(up))));
      moveZ.assign(sin(up).mul(pace));
      steep = up;
    }
    // Carried: each takes the air's speed at its Catch, besides where it flies.
    If(u.catch.greaterThan(0), () => {
      const held: N = carried.element(instanceIndex), taken: N = float(1).sub(exp(u.catch.mul(-STEP))).toVar();
      if (!deep) {
        const speed: N = mix(held.xy, air(p), taken).toVar();
        held.assign(speed);
        move.addAssign(speed.mul(STEP));
        return;
      }
      // (How it starts in depth stays in the third.)
      const speed: N = mix(held.xyw, air(vec3(p, z)), taken).toVar();
      held.assign(vec4(speed.xy, held.z, speed.z));
      move.addAssign(speed.xy.mul(STEP));
      moveZ.addAssign(speed.z.mul(STEP));
    });
    // (One that turns too late to miss an outline slides along it.)
    If(walled.and(inside.not()), () => {
      const into: N = max(float(0), float(WALL_GAP).sub(gap).sub(deep ? dot(vec3(move, moveZ), away) : dot(move, away))).toVar();
      move.addAssign(away.xy.mul(into));
      if (deep) moveZ.addAssign(away.z.mul(into));
    });
    if (deep) home.element(instanceIndex).assign(vec4(mine.xy, z.add(moveZ).clamp(u.depth.negate(), u.depth), steep));
    state.element(instanceIndex).assign(vec4(p.add(move), unit));
  })().compute(count);
  return { deep, key, count, state, home, spots, obstacles, walls, fields: [], orient: uniform(1), carried, fluid, flow: null, uniforms: u, node, time: 0, started: '', jumped: false, steps: 0 };
}

const NOTHING: SwarmObstacles = { points: new Float64Array(0), walls: new Float64Array(0), sheets: [], solids: [] };
/** Only this part of a buffer goes to the GPU (the first time, all of it). */
const upload = (buffer: BufferAttribute, start: number, count: number) => {
  if (!buffer.updateRanges.some((r) => r.start === start && r.count >= count)) buffer.addUpdateRange(start, count);
  buffer.needsUpdate = true;
};
/** A field as the shader reads it: at each corner its distance, the next one's across, the next one's down and the one after both. */
function packField({ size: [nx, ny, nz], data }: SolidField, into: Float32Array, at: number): void {
  for (let z = 0, i = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, i++, at += 4) {
    const across = x < nx - 1 ? 1 : 0, down = y < ny - 1 ? nx : 0;
    into[at] = data[i]!; into[at + 1] = data[i + across]!; into[at + 2] = data[i + down]!; into[at + 3] = data[i + across + down]!;
  }
}
/** Places (x, y, z each) into a buffer of `each` numbers a place. */
const repack = (from: ArrayLike<number>, to: Float32Array, each: number, count: number) => {
  for (let i = 0; i < count; i++) { to[i * each] = from[i * 3]!; to[i * each + 1] = from[i * 3 + 1]!; if (each > 2) to[i * each + 2] = from[i * 3 + 2]!; }
};

/** This frame's values, and how many steps to take; started again when it is new, reseeded or time went back. */
export function updateFlock(flock: Flock, spec: FlockSpec, tables: NoiseTables): void {
  const u = flock.uniforms, time = Math.max(0, spec.time), started = `${spec.count}|${spec.seed}`;
  flock.orient.value = spec.orient ? 1 : 0;
  if (spec.fall) {
    // (One of several drawings in one world: the painter runs that world and has it write these places, `castOf`.)
    if (spec.fall.from !== undefined) {
      if (flock.cast !== spec.home) { flock.cast = spec.home; (flock.home.value.array as Float32Array).set(spec.home); flock.home.value.needsUpdate = true; }
      flock.steps = 0;
      return;
    }
    if (!flock.falling || flock.falling.world !== spec.fall.world) {
      if (!flock.falling || !restart(flock.falling, spec.fall.world)) flock.falling = createFall(spec.fall.key, spec.fall.world, flock.state);
      (flock.home.value.array as Float32Array).set(spec.home);
      flock.home.value.needsUpdate = true;
    }
    updateFall(flock.falling, spec.fall);
    flock.steps = flock.falling.steps;
    return;
  }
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
      if (depths) { home[i * 4 + 2] = depths.start[i]! * DEPTH_START * (spec.depth ?? 0); home[i * 4 + 3] = depths.pitch[i]!; carried[i * 4] = carried[i * 4 + 1] = carried[i * 4 + 3] = 0; carried[i * 4 + 2] = depths.start[i]!; }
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
  const goals = Math.min(MAX_GOALS, spec.goals.length / 3);
  for (let k = 0; k < goals; k++) (u.goals.array[k] as Vector3).set(spec.goals[k * 3]!, spec.goals[k * 3 + 1]!, spec.goals[k * 3 + 2]!);
  u.goalCount.value = goals;
  // Aim Outline: each its own spot (null: the goals are not there yet, it waits).
  if (spec.spots === null) return;
  const spotted = !!spec.spots && spec.spots.length === spec.count * 3;
  u.spotted.value = spotted ? 1 : 0;
  if (spotted) { repack(spec.spots!, flock.spots.value.array as Float32Array, flock.deep ? 4 : 2, spec.count); flock.spots.value.needsUpdate = true; }
  if (spec.obstacles === null) return;
  // Avoid: the obstacles where they are now.
  const { points, walls, sheets, solids } = spec.obstacles ?? NOTHING, depth = flock.deep ? spec.depth ?? 0 : 0;
  const posts = (spec.clearance ?? 0) > 0 ? Math.min(SWARM_OBSTACLES, points.length / 3) : 0;
  u.avoidCount.value = posts;
  u.wallCount.value = Math.min(SWARM_WALLS, walls.length / 4);
  u.wallFilled.value = sheets[0]?.filled ?? 0;
  u.clearance.value = Math.max(0, spec.clearance ?? 0);
  if (posts) { repack(points, flock.obstacles.value.array as Float32Array, flock.deep ? 4 : 2, posts); flock.obstacles.value.needsUpdate = true; }
  const into = flock.walls.value.array as Float32Array;
  if (!flock.deep) { if (walls.length) { into.set(walls); flock.walls.value.needsUpdate = true; } }
  else {
    const clear = Math.max(WALL_ROOM, u.clearance.value);
    let at = 0;
    for (const { z, filled, count } of sheets) {
      const over = flownOver(z, depth, clear) ? 1 : 0;
      for (let k = 0; k < count; k++, at++) {
        for (let c = 0; c < 4; c++) into[at * 8 + c] = walls[at * 4 + c]!;
        into[at * 8 + 4] = z; into[at * 8 + 5] = k < filled ? 1 : 0; into[at * 8 + 6] = k === count - 1 ? 1 : 0; into[at * 8 + 7] = over;
      }
    }
    if (walls.length) upload(flock.walls.value, 0, at * 8);
    // The solids where they are now; their fields only when they are others (they turn and move as they are).
    const stand = solids.slice(0, SWARM_SOLIDS), fields = [...new Set(stand.map((s) => s.field))], starts = new Map<SolidField, number>();
    let next = FIELDS_AT;
    for (const field of fields) { starts.set(field, next); next += field.data.length; }
    if (fields.length !== flock.fields.length || fields.some((field, k) => field !== flock.fields[k])) {
      for (const field of fields) packField(field, into, starts.get(field)! * 4);
      flock.fields = fields;
      upload(flock.walls.value, FIELDS_AT * 4, (next - FIELDS_AT) * 4);
    }
    stand.forEach(({ field, into: rows, scale }, k) => into.set([...rows, ...field.origin, field.cell, ...field.size, starts.get(field)!, scale, 0, 0, 0], (SOLIDS_AT + k * SOLID_ROWS) * 4));
    u.solidCount.value = stand.length;
    if (stand.length) upload(flock.walls.value, SOLIDS_AT * 4, stand.length * SOLID_ROWS * 4);
  }
  u.speed.value = spec.speed; u.turn.value = Math.min(1, Math.max(0, spec.turn)); u.twitch.value = spec.twitch;
  u.reach.value = Math.max(0, spec.separation);
  u.align.value = Math.min(1, Math.max(0, spec.alignment)); u.cohere.value = Math.min(1, Math.max(0, spec.cohesion));
  u.range.value = u.align.value > 0 || u.cohere.value > 0 ? Math.max(0, spec.range) : 0;
  // (Nothing that depends on the others: none is looked at, which is what costs.)
  u.looks.value = u.reach.value > 0 || u.range.value > 0 ? looksOf(spec.count) : 0;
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
export function stepFlock(flock: Flock, compute: (nodes: unknown) => void): void {
  if (flock.falling) { stepFall(flock.falling, compute); flock.steps = 0; return; }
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
