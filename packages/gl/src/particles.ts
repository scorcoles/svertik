// Particles on the GPU: the engine's Particles (modifiers/particles.ts) as a compute shader, a step for every
// particle at once, so there may be hundreds of thousands. Each particle is a slot of a storage buffer (where it
// is and how fast it goes) that the particles' own vertex shader reads: the drawing is drawn once per slot, placed,
// turned, sized and faded there. Who is in a slot follows from the time alone (the engine's births, one every
// `interval`), and what is random about it from its birth's number, so nothing is kept but its motion. Same
// values as the engine's, not the same numbers; and unlike the engine's, they are carried by the air of a Wind
// before it, which needs the motion stepped instead of worked out from the age.
import { OUTLINE_SAMPLES, areaSamples, bounds, samplesInSpace, builtins, fromFraction, outlineSamples, parseColor, type FlowSpec, type Geometry, type ModifierDef, type Shape, type SubPath, type WindSpec } from '@svertik/engine';
import { Fn, If, abs, asin, atan, attribute, cos, cross, dot, exp, float, instanceIndex, instancedArray, length, max, min, mix, select, sin, smoothstep, sqrt, uint, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import { Vector2, Vector3, Vector4 } from 'three';
import { noiseNode, type NoiseTables } from './deform';
import { airNode, airUniforms, setAir } from './air';
import { createFluid, resetFluid, stepFluid, updateFluid, type Fluid } from './fluid';
import { createFluid3 } from './fluid3';
import { FLOW_CPU, fillable, unpainted } from './each';
import { tuning } from './tuning';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** The simulation's step (seconds); steps a frame takes at most while playing; the gap from which it starts again; and the steps it catches up with then, at most. */
const STEP = 1 / 60;
const LAG = 8;
const JUMP = 30;
const MAX_STEPS = 600;
/** Particles at most, and the triangles' worth of outline they may add up to. */
export const MAX_PARTICLES = 500000;
const MAX_POINTS = 6000000;
const EMITTERS = ['point', 'line', 'box', 'circle', 'object'];
/** Particle steps one fluid step may cover at most (its own step grows with them). */
const FLUID_STRIDE = 4;

/** Particles left to the GPU: what the painter needs to run and draw them. Lengths in the drawing's units, angles in radians. */
export interface ParticleSpec {
  /** The effect's id: its state is kept under it. */
  key: string;
  count: number;
  time: number;
  /** The effect's own Time (without the Prewarm): the same one twice is a scene standing still. */
  clock: number;
  seed: number;
  /** A birth every `interval` seconds (stream), or all at time 0 (burst). */
  stream: boolean;
  interval: number;
  lifetime: number;
  lifetimeRandom: number;
  origin: [number, number];
  area: [number, number];
  emitter: number;
  /** The part of a circle's radius where none are born (0–1). */
  hole: number;
  /** Direction is measured from the line out of the emitter's centre through each one's birthplace. */
  outward: boolean;
  direction: number;
  spread: number;
  speed: number;
  speedRandom: number;
  spin: number;
  gravity: number;
  drift: [number, number];
  drag: number;
  /** How far each one wanders on its own, and how fast (rad/s). */
  turbulence: number;
  frequency: number;
  swirl: number;
  align: boolean;
  stretch: number;
  /** What speeds are measured against (Stretch by speed). */
  reference: number;
  /** The drawing's scale as a particle, and its centre. */
  size: number;
  sizeRandom: number;
  rotationRandom: number;
  fade: number;
  fadeIn: number;
  sizeEnd: number;
  centre: [number, number];
  /** The drawing's larger side. */
  extent: number;
  wind: WindSpec | null;
  /** The fluid of a Flow before it (it takes the place of a Wind's air). */
  flow: FlowSpec | null;
  /** Emitter Object: points along that object's outline, with the way out of it (x, y, nx, ny each); with Depth, the rest of each after them all (z, nz, flat). */
  rim: Float32Array | null;
  /** In space: how far nearer and further they may go (0: flat), the launch's lean, how thick the emitter is, where the drawing's own view stands and how far; and how far from their drawing they get at most. */
  depth: number;
  rise: number;
  thickness: number;
  distance: number;
  wide: number;
}

/** What the shape that stands for the particles carries (`Shape.batch`). */
export interface ParticleBatch {
  kind: 'particles';
  spec: ParticleSpec;
  /** The particle: the source drawing, and what of it is painted. */
  drawing: Shape;
  fill: boolean;
  stroke: boolean;
  /** The standing shape as it was made (a box): how it is moved afterwards places the particles. */
  outline: SubPath[];
  /** The engine's particles, as shapes. */
  expand(): Geometry;
}

export const particleBatchOf = (shape: Shape | undefined): ParticleBatch | null => {
  const batch = shape?.batch as ParticleBatch | undefined;
  return batch?.kind === 'particles' ? batch : null;
};

const realParticles = builtins.find((d) => d.type === 'particles')!;
/** What may come after it and leave it on the GPU: filters (they work on the painted result), and the Wind or Flow that carries them (or a Cloth's Wind). */
const FILTERS = new Set([...builtins.filter((d) => d.kind === 'filter').map((d) => d.type), 'wind', 'flow']);
const rad = (a: number) => (a * Math.PI) / 180;
const unit = (v: number) => Math.min(1, Math.max(0, v));

/**
 * The engine's Particles, left to the GPU when nothing else reads them (`ctx.final`, compute shaders) and the
 * particle is one drawing in plain colours. Anything else (Impulse motion, Keep source, several shapes, a
 * gradient, an effect after it): the engine's shapes, 512 at most.
 */
export const deferredParticles: ModifierDef<any> = {
  ...realParticles,
  apply(geo, p, ctx) {
    const whole = (): Geometry => {
      const made = realParticles.apply(geo, p, ctx);
      // (A Flow in the stack carries only what the GPU runs: said on this effect's row.)
      if (!tuning.compute || !made.shapes.length || !(geo.shapes.some((shape) => shape.flow) || ctx.following?.includes('flow'))) return made;
      return { ...made, diagnostics: [...(made.diagnostics ?? []), { code: 'flow', effectId: ctx.id, message: FLOW_CPU }] };
    };
    const first = geo.shapes[0];
    if (!ctx.final || !tuning.compute || geo.shapes.length !== 1 || !first || p.keepSource) return whole();
    if (ctx.following?.some((type) => !FILTERS.has(type))) return whole();
    const stream = p.emission === 'stream';
    if (!stream && p.motion === 'impulse') return whole();
    if (first.batch || first.image || first.imageFill || first.deform?.length || first.softBody || first.packed) return whole();
    const style = first.style;
    const fill = !unpainted(style.fill), stroke = !!style.stroke && !unpainted(style.stroke) && Number.parseFloat(style['stroke-width'] ?? '1') > 0;
    if (!fill && !stroke) return whole();
    if ((fill && !parseColor(style.fill ?? '#000000')) || (stroke && !parseColor(style.stroke)) || (fill && !fillable(first.subpaths, style['fill-rule']))) return whole();
    const depth = Math.max(0, p.depth);
    const rim = p.emitter === 'object' && p.from ? (() => {
      const g = ctx.target?.(p.from);
      if (!g) return null;
      const flat = () => (p.within === 'inside' ? areaSamples(g, undefined, p.toward, p.falloff) : outlineSamples(g));
      return depth > 0 ? samplesInSpace(ctx.target!.space?.(p.from) ?? null, flat) : flat();
    })() : null;
    // (Emitter Object with nothing there yet: still on the GPU, those born now are left out of sight, so nothing
    // is made again the moment it appears.)
    const lifetime = Math.max(0.05, p.lifetime);
    const time = Math.max(0, p.time) + (stream && p.prewarm ? lifetime : 0);
    if (!stream && time >= lifetime) return whole();
    const size = p.referenceSize > 0 ? p.referenceSize : Math.max(ctx.bounds.width, ctx.bounds.height) || 1;
    const complexity = first.subpaths.reduce((n: number, path: SubPath) => n + path.segs.length + 1, 0);
    const count = Math.max(1, Math.min(MAX_PARTICLES, Math.floor(p.count), Math.floor(MAX_POINTS / Math.max(1, complexity))));
    const b = bounds(geo);
    if (!(b.width + b.height > 0)) return whole();
    const extent = Math.max(b.width, b.height);
    const spec: ParticleSpec = {
      key: ctx.id ?? 'particles', count, time, clock: Math.max(0, p.time), seed: p.seed, stream, interval: stream ? (p.rate > 0 ? 1 / p.rate : lifetime / count) : 0,
      lifetime, lifetimeRandom: unit(p.lifetimeRandom), origin: fromFraction(ctx.bounds, p.center),
      area: [Math.max(0, p.area[0]) * (p.referenceSize > 0 ? size : ctx.bounds.width), Math.max(0, p.area[1]) * (p.referenceSize > 0 ? size : ctx.bounds.height)],
      emitter: Math.max(0, EMITTERS.indexOf(p.emitter)), hole: unit(p.hole), outward: p.aim === 'outward', direction: rad(p.direction), spread: rad(Math.min(360, Math.max(0, p.spread))),
      speed: Math.max(0, p.speed) * size, speedRandom: unit(p.speedRandom), spin: rad(p.spin), gravity: Math.max(0, p.gravity) * size,
      drift: [p.wind[0] * size, p.wind[1] * size], drag: Math.max(0, p.drag), turbulence: Math.max(0, p.turbulence) * size,
      frequency: Math.max(0.05, p.turbulenceFrequency) * Math.PI * 2, swirl: rad(p.swirl), align: !!p.alignToMotion, stretch: Math.max(0, p.stretch), reference: size,
      size: (Math.max(0.001, p.size) * size) / extent, sizeRandom: unit(p.sizeRandom), rotationRandom: rad(p.rotationRandom), fade: unit(p.fade), fadeIn: unit(p.fadeIn),
      sizeEnd: Math.max(0, p.sizeEnd), centre: [b.x + b.width / 2, b.y + b.height / 2], extent, wind: first.wind?.[0] ?? null, flow: (depth > 0 ? first.flow?.deep?.(depth) : null) ?? first.flow ?? null, rim,
      depth, rise: rad(p.rise), thickness: Math.max(0, p.thickness), distance: depth * Math.max(1.1, p.perspective), wide: 0,
    };
    {
      const blown = (a: { velocity: readonly [number, number]; rise?: number } | null) => (a ? Math.hypot(a.velocity[0], a.velocity[1], a.rise ?? 0) * 1.5 : 0);
      const fast = spec.speed + Math.hypot(...spec.drift) + Math.max(blown(spec.wind), blown(spec.flow));
      spec.wide = Math.max(...spec.area) / 2 + (fast + (spec.gravity * lifetime) / 2) * lifetime + spec.turbulence * 2;
      if (rim) { const c = spec.centre; let far = 0; for (let i = 0; i < OUTLINE_SAMPLES; i += 16) far = Math.max(far, Math.hypot(rim[i * 4]! - c[0], rim[i * 4 + 1]! - c[1])); spec.wide += far; }
    }
    const corner = (x: number, y: number) => ({ c1: [x, y] as [number, number], c2: [x, y] as [number, number], p: [x, y] as [number, number] });
    const x0 = b.x, y0 = b.y, x1 = b.x + (b.width || 1), y1 = b.y + (b.height || 1);
    const outline: SubPath[] = [{ start: [x0, y0], closed: true, segs: [corner(x1, y0), corner(x1, y1), corner(x0, y1), corner(x0, y0)] } as SubPath];
    const batch: ParticleBatch = { kind: 'particles', spec, drawing: first, fill, stroke, outline, expand: whole };
    return { viewBox: geo.viewBox, shapes: [{ subpaths: outline, style, batch, roams: true }], ...(geo.filters ? { filters: geo.filters } : {}) };
  },
};

export interface Particles {
  key: string;
  count: number;
  /** x, y and the velocity, per slot; and the number of the birth each slot holds (in two halves). */
  state: N;
  born: N;
  /** With Depth: how near each is and how fast it comes nearer. */
  high: N;
  uniforms: Record<string, N>;
  /** One step of every particle. */
  node: N;
  time: number;
  started: string;
  /** What to run before this frame is drawn (the view runs it): a first pass that places the newborn, and steps. */
  place: boolean;
  steps: number;
  spec: ParticleSpec | null;
  /** The fluid of a Flow, when there was one as they were made. */
  fluid: Fluid | null;
  /** Emitter Object's points, and those last uploaded. */
  rim: N;
  held: Float32Array | null;
}

/** Who is in this slot now: its birth's number, its age, how long it lives, and whether it is alive. */
function tenant(u: Record<string, N>, count: number) {
  const slot: N = uint(instanceIndex).toVar();
  const last: N = uint(u.lastHigh).mul(uint(65536)).add(uint(u.lastLow)).toVar();
  const here: N = slot.lessThanEqual(last);
  // (The newest birth is in slot `last mod count`; the one in this slot, as many births back as slots apart.)
  const back: N = select(here, last.sub(slot).mod(uint(count)), uint(0)).toVar();
  const birth: N = last.sub(back).toVar();
  const age: N = u.lag.add(float(back).mul(u.interval)).toVar();
  const random = draws(u, birth);
  const life: N = max(float(0.05), u.lifetime.mul(float(1).sub(u.lifetimeRandom.mul(random(7))))).toVar();
  return { birth, age, life, alive: here.and(age.lessThan(life)), here, random };
}

/** Random numbers in 0…1 of a birth, by what they are for (a hash of the seed, the birth and that). */
const draws = (u: Record<string, N>, birth: N) => (k: number): N => {
  const h: N = uint(birth).mul(uint(747796405)).add(uint(u.seed).mul(uint(2891336453))).add(uint(((k + 1) * 0x9e3779b1) >>> 0)).toVar();
  h.assign(h.bitXor(h.shiftRight(uint(16))).mul(uint(0x7feb352d)));
  h.assign(h.bitXor(h.shiftRight(uint(15))).mul(uint(0x846ca68b)));
  return float(h.bitXor(h.shiftRight(uint(16))).shiftRight(uint(8))).div(16777216);
};

export function createParticles(key: string, count: number, tables: NoiseTables, grid: [number, number, number?] | null = null, deep = false): Particles {
  const state: N = instancedArray(new Float32Array(count * 4), 'vec4');
  const born: N = instancedArray(new Float32Array(count * 2).fill(-1), 'vec2');
  const high: N = deep ? instancedArray(new Float32Array(count * 2), 'vec2') : null;
  const rim: N = instancedArray(new Float32Array(OUTLINE_SAMPLES * (deep ? 8 : 4)), 'vec4');
  const fluid = grid ? (grid[2] ? createFluid3(grid[0], grid[1], grid[2], noiseNode(tables)) : createFluid(grid[0], grid[1], noiseNode(tables))) : null;
  const u: Record<string, N> = {
    ...airUniforms(), catch: uniform(0), time: uniform(0), dt: uniform(STEP), seed: uniform(0), lastHigh: uniform(0), lastLow: uniform(0), lag: uniform(0), interval: uniform(0),
    lifetime: uniform(1), lifetimeRandom: uniform(0), origin: uniform(new Vector2()), area: uniform(new Vector2()), emitter: uniform(0), hole: uniform(0), outward: uniform(0), direction: uniform(0), spread: uniform(0),
    speed: uniform(0), speedRandom: uniform(0), spin: uniform(0), gravity: uniform(0), drift: uniform(new Vector2()), drag: uniform(0), wander: uniform(0), frequency: uniform(1),
    swirl: uniform(0), align: uniform(0), stretch: uniform(0), reference: uniform(1), size: uniform(1), sizeRandom: uniform(0), rotationRandom: uniform(0), fade: uniform(0),
    fadeIn: uniform(0), sizeEnd: uniform(1), centre: uniform(new Vector2()), extent: uniform(1), flowCatch: uniform(0), rimmed: uniform(0),
    depth: uniform(0), rise: uniform(0), thickness: uniform(0),
  };
  const air = airNode(u, u.time, noiseNode(tables), deep);
  /** Born in space: where its thickness puts it, and launched within a cone about its way. */
  const bornDeep = (who: ReturnType<typeof tenant>, p: N, v: N, up: N, { off, speed, a, b }: Record<string, N>) => {
    const c: N = who.random(10).toVar(), thick: N = u.thickness.mul(0.5);
    const through: N = select(u.emitter.greaterThan(0.5), c.sub(0.5).mul(u.thickness), float(0));
    up.assign(vec2(through, 0));
    const out: N = vec3(off, up.x).toVar();
    // A circle with Thickness: a ball (Hole: a shell of it).
    If(u.emitter.greaterThan(2.5).and(u.emitter.lessThan(3.5)).and(u.thickness.greaterThan(0)), () => {
      const round: N = b.mul(Math.PI * 2), z: N = c.mul(2).sub(1).toVar(), flat: N = sqrt(max(float(0), float(1).sub(z.mul(z))));
      const far: N = mix(u.hole.mul(u.hole).mul(u.hole), float(1), a).pow(1 / 3).toVar();
      const shell: N = (vec3 as N)(cos(round).mul(flat).mul(u.area.x).mul(0.5), sin(round).mul(flat).mul(u.area.y).mul(0.5), z.mul(thick));
      out.assign(shell.mul(far));
      p.assign(u.origin.add(out.xy)); up.x.assign(out.z);
    });
    If(u.emitter.greaterThan(3.5), () => {
      const i: N = (min as N)(uint(a.mul(OUTLINE_SAMPLES)), uint(OUTLINE_SAMPLES - 1)).toVar(), q: N = rim.element(i.add(uint(OUTLINE_SAMPLES))).toVar();
      up.x.assign(q.x.add(c.sub(0.5).mul(u.thickness).mul(q.z)));
      out.assign(vec3(rim.element(i).zw, q.y));
    });
    const long: N = length(out).toVar(), aimed: N = u.outward.greaterThan(0.5).and(long.greaterThan(1e-6)).toVar();
    const way: N = u.direction.add(select(aimed.and(length(out.xy).greaterThan(1e-6)), atan(out.y, out.x), float(0))).toVar();
    const lean: N = u.rise.add(select(aimed, asin(out.z.div(max(long, float(1e-6))).clamp(-1, 1)), float(0))).toVar();
    const axis: N = vec3(cos(way).mul(cos(lean)), sin(way).mul(cos(lean)), sin(lean)).toVar(), side: N = vec3(sin(way).negate(), cos(way), 0).toVar();
    const open: N = (mix as N)(float(1), cos(u.spread.mul(0.5)), who.random(2)).toVar(), about: N = who.random(11).mul(Math.PI * 2).toVar();
    const launched: N = axis.mul(open).add(side.mul(cos(about)).add((cross as N)(axis, side).mul(sin(about))).mul(sqrt(max(float(0), float(1).sub(open.mul(open)))))).mul(speed).toVar();
    v.assign(launched.xy); up.y.assign(launched.z);
  };
  const node = Fn(() => {
    const who = tenant(u, count);
    If(who.here, () => {
      const me: N = state.element(instanceIndex);
      const p: N = me.xy.toVar(), v: N = me.zw.toVar(), dt: N = float(u.dt).toVar();
      // (Deep: how near it is, and how fast it comes nearer.)
      const up: N = deep ? high.element(instanceIndex).toVar() : null;
      // (The birth's number in two halves: a float holds 24 bits.)
      const mine: N = vec2(float(who.birth.shiftRight(uint(16))), float(who.birth.bitAnd(uint(65535)))).toVar();
      const held: N = born.element(instanceIndex).toVar();
      If(held.x.notEqual(mine.x).or(held.y.notEqual(mine.y)), () => {
        // Newborn: where the emitter puts it and how it is launched; it has lived only its age of this step.
        const a: N = who.random(0).toVar(), b: N = who.random(1).toVar();
        const round: N = b.mul(Math.PI * 2), far: N = sqrt(mix(u.hole.mul(u.hole), float(1), a)).mul(0.5);
        const circle: N = (vec2 as N)(cos(round).mul(far).mul(u.area.x), sin(round).mul(far).mul(u.area.y));
        const box: N = vec2(a.sub(0.5).mul(u.area.x), b.sub(0.5).mul(u.area.y));
        const off: N = (select as N)(u.emitter.greaterThan(2.5), circle, select(u.emitter.greaterThan(1.5), box, select(u.emitter.greaterThan(0.5), vec2(box.x, 0), vec2(0, 0)))).toVar();
        const out: N = select(u.outward.greaterThan(0.5).and(length(off).greaterThan(1e-9)), atan(off.y, off.x), float(0));
        const angle: N = u.direction.add(who.random(2).sub(0.5).mul(u.spread)).add(out).toVar();
        const speed: N = u.speed.mul(float(1).sub(u.speedRandom.mul(who.random(3))));
        p.assign(u.origin.add(off));
        // Emitter Object: a point of its outline, and Aim › Outward from the way out of it there.
        If(u.emitter.greaterThan(3.5), () => {
          const at: N = rim.element((min as N)(uint(a.mul(OUTLINE_SAMPLES)), uint(OUTLINE_SAMPLES - 1))).toVar();
          p.assign(select(u.rimmed.greaterThan(0.5), at.xy, vec2(1e7, 1e7)));
          angle.assign(u.direction.add(who.random(2).sub(0.5).mul(u.spread)).add(select(u.outward.greaterThan(0.5), atan(at.w, at.z), float(0))));
        });
        if (deep) bornDeep(who, p, v, up, { off, angle, speed, a, b }); else v.assign(vec2(cos(angle), sin(angle)).mul(speed));
        dt.assign(min(who.age, dt));
        born.element(instanceIndex).assign(mine);
      });
      // Drag, its weight, the turn of Swirl; and the air of a Wind, whose speed it takes Catch per second.
      v.mulAssign(exp(u.drag.mul(dt).negate()));
      v.addAssign(vec2(0, u.gravity.mul(dt)));
      const turn: N = u.swirl.mul(dt), c: N = cos(turn), s: N = sin(turn);
      v.assign(vec2(v.x.mul(c).sub(v.y.mul(s)), v.x.mul(s).add(v.y.mul(c))));
      if (deep) {
        up.y.mulAssign(exp(u.drag.mul(dt).negate()));
        const taken = (speed: N, hold: N) => { const all: N = mix(vec3(v, up.y), speed, float(1).sub(exp(hold.mul(dt).negate()))).toVar(); v.assign(all.xy); up.y.assign(all.z); };
        if (fluid) If(u.flowCatch.greaterThan(0), () => { taken(fluid.at(vec3(p, up.x)), u.flowCatch); });
        else If(u.catch.greaterThan(0), () => { taken(air(vec3(p, up.x)), u.catch); });
        high.element(instanceIndex).assign(vec2(up.x.add(up.y.mul(dt)), up.y));
      } else if (fluid) If(u.flowCatch.greaterThan(0), () => { v.assign(mix(v, fluid.at(p), float(1).sub(exp(u.flowCatch.mul(dt).negate())))); });
      else If(u.catch.greaterThan(0), () => { v.assign(mix(v, air(p), float(1).sub(exp(u.catch.mul(dt).negate())))); });
      state.element(instanceIndex).assign(vec4(p.add(v.add(u.drift).mul(dt)), v));
    });
  })().compute(count);
  return { key, count, state, born, high, uniforms: u, node, time: 0, started: '', place: false, steps: 0, spec: null, fluid, rim, held: null };
}

/** The clock's values at `time`: the newest birth's number (in two halves: a float holds 24 bits) and how long ago it was. */
function clock(particles: Particles, spec: ParticleSpec, time: number) {
  const u = particles.uniforms;
  const last = spec.stream ? Math.floor(time / spec.interval + 1e-9) : spec.count - 1;
  u.time.value = time;
  u.lastHigh.value = Math.floor(last / 65536); u.lastLow.value = last % 65536;
  u.lag.value = spec.stream ? time - last * spec.interval : time;
}

/** What decides where the particles are: how they are born and what moves them (the rest is only how they are drawn). */
const MOTION = ['lifetime', 'origin', 'area', 'emitter', 'hole', 'outward', 'direction', 'spread', 'speed', 'speedRandom', 'gravity', 'drift', 'drag', 'swirl', 'wind', 'flow', 'rim', 'rise', 'thickness'] as const;
/** Whether two values are the same, lists and objects by what they hold. */
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) || ArrayBuffer.isView(a)) {
    const x = a as ArrayLike<unknown>, y = b as ArrayLike<unknown>;
    if (x.length !== y.length) return false;
    for (let i = 0; i < x.length; i++) if (!same(x[i], y[i])) return false;
    return true;
  }
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>, names = Object.keys(x);
  return names.length === Object.keys(y).length && names.every((name) => same(x[name], y[name]));
}
/** Edited while the clock stands still: nobody is born to show it, so they are run again with the new values. */
export const editedStill = (was: ParticleSpec | null, now: ParticleSpec): boolean => !!was && was.clock === now.clock && !MOTION.every((name) => same(was[name], now[name]));

/** This frame's values, and what the particles owe; started again when they are new, another emission, edited while paused, or time went back or jumped. */
export function updateParticles(particles: Particles, spec: ParticleSpec, tables: NoiseTables): void {
  const u = particles.uniforms, time = Math.max(0, spec.time), started = `${spec.count}|${spec.seed}|${spec.stream}|${spec.interval}`;
  const edited = editedStill(particles.spec, spec);
  particles.spec = spec;
  u.catch.value = setAir(u, spec.wind, tables);
  u.seed.value = Math.abs(Math.round(spec.seed)) % 65536; u.interval.value = spec.interval; u.lifetime.value = spec.lifetime; u.lifetimeRandom.value = spec.lifetimeRandom;
  (u.origin.value as Vector2).set(spec.origin[0], spec.origin[1]); (u.area.value as Vector2).set(spec.area[0], spec.area[1]);
  u.emitter.value = spec.emitter; u.hole.value = spec.hole; u.outward.value = spec.outward ? 1 : 0; u.direction.value = spec.direction; u.spread.value = spec.spread; u.speed.value = spec.speed; u.speedRandom.value = spec.speedRandom;
  u.spin.value = spec.spin; u.gravity.value = spec.gravity; (u.drift.value as Vector2).set(spec.drift[0], spec.drift[1]); u.drag.value = spec.drag;
  u.wander.value = spec.turbulence; u.frequency.value = spec.frequency; u.swirl.value = spec.swirl; u.align.value = spec.align ? 1 : 0; u.stretch.value = spec.stretch;
  u.reference.value = spec.reference; u.size.value = spec.size; u.sizeRandom.value = spec.sizeRandom; u.rotationRandom.value = spec.rotationRandom; u.fade.value = spec.fade;
  u.fadeIn.value = spec.fadeIn; u.sizeEnd.value = spec.sizeEnd; (u.centre.value as Vector2).set(spec.centre[0], spec.centre[1]); u.extent.value = spec.extent;
  if (spec.rim && spec.rim !== particles.held) { (particles.rim.value.array as Float32Array).set(spec.rim); particles.rim.value.needsUpdate = true; }
  particles.held = spec.rim;
  u.rimmed.value = spec.rim ? 1 : 0;
  u.depth.value = spec.depth; u.rise.value = spec.rise; u.thickness.value = spec.thickness;
  const fluid = particles.fluid && spec.flow ? particles.fluid : null;
  u.flowCatch.value = fluid ? spec.flow!.catch : 0;
  if (fluid) updateFluid(fluid, spec.flow!, tables);
  particles.place = false;
  let steps = Math.floor((time - particles.time) / STEP + 1e-6);
  if (edited || particles.started !== started || time < particles.time - 1e-9 || steps > JUMP) {
    // From as far back as its oldest particle was born (or as far as it catches up): every slot is born again.
    (particles.born.value.array as Float32Array).fill(-1);
    particles.born.value.needsUpdate = true;
    particles.started = started;
    particles.time = Math.max(0, time - Math.min(spec.lifetime, MAX_STEPS * STEP));
    particles.place = true;
    if (fluid) resetFluid(fluid, spec.flow!);
    steps = Math.floor((time - particles.time) / STEP + 1e-6);
  } else if (steps > LAG) { particles.time = time - LAG * STEP; steps = LAG; }
  particles.steps = Math.max(0, steps);
  clock(particles, spec, particles.time);
}

/** Runs what the particles owe (`compute`: the renderer's), their clock moving on with each step. */
export function stepParticles(particles: Particles, compute: (node: unknown) => void): void {
  const { spec, uniforms: u } = particles;
  if (!spec) return;
  if (particles.place) {
    u.dt.value = 0;
    clock(particles, spec, particles.time);
    compute(particles.node);
    particles.place = false;
  }
  u.dt.value = STEP;
  const fluid = particles.fluid && spec.flow ? particles.fluid : null;
  // The fluid takes a step every `stride` of theirs, as long as all of them: once a frame while playing (a slow
  // frame doesn't make the next one slower), a few times a frame while catching up.
  const stride = Math.max(1, Math.min(FLUID_STRIDE, Math.ceil(particles.steps / (particles.steps > LAG ? 150 : 1))));
  for (let k = 0; k < particles.steps; k++) {
    particles.time += STEP;
    if (fluid && k % stride === 0) stepFluid(fluid, particles.time, STEP * Math.min(stride, particles.steps - k), particles.steps > LAG, compute);
    clock(particles, spec, particles.time);
    compute(particles.node);
  }
  particles.steps = 0;
}

/** What changes per frame in how they are drawn. */
export interface ParticleUniforms { depth: N; width: N; fill: N; stroke: N; fillOpacity: N; strokeOpacity: N; /** Screen pixels per unit of the drawing. */ scale: N;
  /** With Depth: the camera (as a Swarm's, batch.ts), the drawing's turn, the depths of its slice and the nearness they cover, the copies drawn and the greys of a blur map. */
  space: { rows: [N, N, N]; centre: N; distance: N; turn: N; slice: N; reach: N; between: N; tone: N } }
export const particleUniforms = (): ParticleUniforms => ({ depth: uniform(0), width: uniform(1), fill: uniform(new Vector3()), stroke: uniform(new Vector3()), fillOpacity: uniform(1), strokeOpacity: uniform(1), scale: uniform(1),
  space: { rows: [uniform(new Vector4()), uniform(new Vector4()), uniform(new Vector4())], centre: uniform(new Vector2()), distance: uniform(1), turn: uniform(0), slice: uniform(new Vector2()), reach: uniform(new Vector2(0, 1e9)), between: uniform(new Vector2(-1e9, 1e9)), tone: uniform(new Vector2()) } });

/**
 * The position, colour and opacity nodes of the particles, for the drawing's `copyGeometry`: each slot's drawing
 * about its own centre, sized, turned and stretched as the engine does, where its slot says it is.
 */
export function particleNodes(particles: Particles, uniforms: ParticleUniforms, toned = false): { position: N; color: N; opacity: N } {
  const { state, high, uniforms: u, count } = particles;
  const own = uniforms as unknown as Record<string, N>, cam = uniforms.space;
  // Its own wander (the engine's Turbulence): a sway that grows from nothing as it is born.
  const swayed = (who: ReturnType<typeof tenant>, k: number, rate: number): N => { const at: N = who.random(k).mul(Math.PI * 2).toVar(); return sin(u.frequency.mul(who.age).mul(rate).add(at)).sub(sin(at)).mul(u.wander).mul(float(1).sub(exp(u.frequency.mul(who.age).negate()))); };
  /** With Depth: where the camera has it, how near that is (1 / its distance), how much larger it is seen, and its height. */
  const placed = (who: ReturnType<typeof tenant>) => {
    const me: N = state.element(instanceIndex), z: N = high.element(instanceIndex).x.add(swayed(who, 12, 0.63)).toVar();
    const p: N = vec4(me.x.add(swayed(who, 8, 1)), me.y.add(swayed(who, 9, 0.79)), z, 1).toVar(), [a, b, c] = cam.rows;
    const q: N = vec3(dot(a, p), dot(b, p), dot(c, p)).toVar(), near: N = float(1).div(max(cam.distance.sub(q.z), cam.distance.mul(0.05))).toVar();
    const seen: N = near.mul(cam.distance).toVar();
    return { q, z, near, seen, grown: seen.mul(length(a.xyz)).toVar() };
  };
  /** 0 on the fill's vertices, 1 on the stroke's. */
  const layer: N = (attribute('push', 'vec3') as N).z;
  // A particle's scale, and how large that makes it on the screen (pixels across). One smaller than a pixel is drawn
  // a pixel across and as much fainter as it is smaller: drawn as it is it would light a pixel or none, by chance,
  // and a cloud of them would thin out and flicker as the scene is seen smaller.
  const sized = (who: ReturnType<typeof tenant>, grown: N = float(1)) => {
    const progress: N = who.age.div(who.life).clamp(0, 1);
    const scale: N = u.size.mul(float(1).sub(u.sizeRandom.mul(who.random(5)))).mul(float(1).add(u.sizeEnd.sub(1).mul(progress))).mul(grown).toVar();
    const across: N = max(scale.mul(u.extent).mul(own.scale), float(1e-6)).toVar();
    return { scale, across };
  };
  const position = Fn(() => {
    const who = tenant(u, count);
    const where: N = attribute('position', 'vec3'), push: N = attribute('push', 'vec3');
    const me: N = state.element(instanceIndex);
    const at: N = me.xy.toVar(), v: N = me.zw.add(u.drift).toVar();
    const stood = high ? placed(who) : null;
    if (stood) {
      // Seen by the camera: a picture facing it, and how it moves across the view.
      const speed: N = vec3(v, high.element(instanceIndex).y).toVar(), [a, b, c] = cam.rows, dz: N = dot(c.xyz, speed).mul(stood.near).toVar();
      v.assign(vec2(dot(a.xyz, speed).add(stood.q.x.mul(dz)), dot(b.xyz, speed).add(stood.q.y.mul(dz))).mul(stood.seen));
      at.assign(cam.centre.add(stood.q.xy.mul(stood.seen)));
    }
    const size = sized(who, stood?.grown);
    const scale: N = size.scale.mul(max(float(1), float(1).div(size.across))).toVar();
    const fast: N = length(v).toVar(), way: N = select(fast.greaterThan(1e-6), v.div(max(fast, float(1e-9))), vec2(1, 0)).toVar();
    const heading: N = select(u.align.greaterThan(0.5).and(fast.greaterThan(1e-6)), atan(v.y, v.x), float(0));
    const turn: N = u.rotationRandom.mul(who.random(6).sub(0.5)).add(u.spin.mul(who.random(4).mul(2).sub(1)).mul(who.age)).add(stood ? select(u.align.greaterThan(0.5), heading, cam.turn) : heading).toVar();
    const c: N = cos(turn).mul(scale).toVar(), s: N = sin(turn).mul(scale).toVar();
    // (The stroke's vertices are pushed across the outline as wide as it is; it grows and shrinks with the particle.)
    const src: N = where.xy.add(push.xy.mul(own.width)).sub(u.centre).toVar();
    const local: N = vec2(src.x.mul(c).sub(src.y.mul(s)), src.x.mul(s).add(src.y.mul(c))).toVar();
    // Stretch by speed: longer along the way it goes only.
    const longer: N = u.stretch.mul(fast).div(u.reference);
    local.addAssign(way.mul(local.x.mul(way.x).add(local.y.mul(way.y)).mul(longer)));
    if (stood) {
      const there: N = who.alive.and(abs(stood.z).lessThan(u.depth)).and(stood.z.greaterThanEqual(cam.between.x)).and(stood.z.lessThan(cam.between.y));
      return vec3(at.add(select(there, local, vec2(0, 0))), own.depth.add(cam.slice.x).add(stood.near.clamp(cam.reach.x, cam.reach.y).mul(cam.slice.y)));
    }
    const sway: N = vec2(swayed(who, 8, 1), swayed(who, 9, 0.79));
    // (A slot with no one alive: all its vertices at one point, nothing drawn.)
    const xy: N = at.add(select(who.alive, sway.add(local), vec2(0, 0)));
    return vec3(xy, own.depth);
  })();
  const faded: N = varying(Fn(() => {
    const who = tenant(u, count);
    const out: N = select(u.fade.greaterThan(0), who.life.sub(who.age).div(who.life.mul(max(u.fade, float(1e-6)))).clamp(0, 1), float(1));
    const into: N = select(u.fadeIn.greaterThan(0), who.age.div(who.life.mul(max(u.fadeIn, float(1e-6)))).clamp(0, 1), float(1));
    const stood = high ? placed(who) : null, across: N = min(sized(who, stood?.grown).across, float(1));
    const lit: N = out.mul(into).mul(across.mul(across)).toVar();
    // (Past the Depth they are gone: they fade as they come to it.)
    if (stood) lit.mulAssign(float(1).sub(smoothstep(u.depth.mul(0.8), u.depth, abs(stood.z))));
    return select(who.alive, lit, float(0));
  })());
  // (In a blur map, the grey of how blurred it is: geometry.ts Shape.tone.)
  const grey: N = toned ? varying(Fn(() => vec3(1, 1, 1).mul(cam.tone.x.add(placed(tenant(u, count)).near.mul(cam.tone.y)).clamp(0, 1)))()) : null;
  return { position, color: grey ?? (mix as N)(own.fill, own.stroke, layer), opacity: (mix as N)(own.fillOpacity, own.strokeOpacity, layer).mul(faded) };
}
