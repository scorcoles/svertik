import { bounds, mapPoints, type Bounds, type Geometry } from '../geometry';
import { defineModifier, deg } from '../modifier';
import { noise2D, rng } from '../random';
import { perElement } from './each';

/** The simulation's step, in seconds: the same whatever the frame rate. */
const STEP = 1 / 60;
/** Steps taken at most to reach a time asked from the start (a jump far ahead): two minutes. */
const MAX_STEPS = 7200;

interface Flock {
  /** What it was started with: another number of elements or seed starts it again. */
  key: string;
  time: number;
  /** Where each element started (its centre), where it is, and where it heads (radians). */
  home: Float64Array;
  at: Float64Array;
  heading: Float64Array;
}

/** Each Swarm's elements between frames: the simulation only steps on from where it was. */
const flocks = new Map<string, Flock>();

/** What a Swarm needs of its settings (see the effect's parameters). */
export interface SwarmSettings { speed: number; turn: number; twitch: number; separation: number; time: number; seed: number }

/** Where the goals are now: the centres of those objects (the ones there are). */
export function swarmGoals(ids: unknown, target: ((id: string) => Geometry | null) | undefined): [number, number][] {
  const goals: [number, number][] = [];
  for (const id of new Set(Array.isArray(ids) ? (ids as string[]) : [])) {
    const other = target?.(id);
    if (!other?.shapes.length) continue;
    const b = bounds(other);
    goals.push([b.x + b.width / 2, b.y + b.height / 2]);
  }
  return goals;
}

/**
 * The Swarm `id` at its settings' time: stepped on from where it was (started from `centres`, x and y per element,
 * when it is new, has another number of elements or seed, or time went back). `home`: where each started; `at`:
 * where it is; `heading`: where it heads, in radians. For hosts that place the elements themselves (svertikGL).
 */
export function flockAt(id: string, centres: ArrayLike<number>, p: SwarmSettings, goals: [number, number][]): { home: Float64Array; at: Float64Array; heading: Float64Array } {
  const n = centres.length / 2;
  const key = `${n}|${p.seed}`;
  const time = Math.max(0, p.time);
  let flock = flocks.get(id);
  if (!flock || flock.key !== key || time < flock.time - 1e-9) {
    const random = rng(p.seed * 7919 + 13);
    const home = new Float64Array(n * 2), heading = new Float64Array(n);
    for (let i = 0; i < n; i++) { home[i * 2] = centres[i * 2]!; home[i * 2 + 1] = centres[i * 2 + 1]!; heading[i] = random() * 2 * Math.PI; }
    if (flocks.size > 64) flocks.clear();
    flocks.set(id, (flock = { key, time: 0, home, at: home.slice(), heading }));
  }
  const { home, at, heading } = flock;
  const noise = noise2D(p.seed);
  const turn = Math.min(1, Math.max(0, p.turn)), twitch = deg(p.twitch), reach = Math.max(0, p.separation);
  let steps = Math.min(MAX_STEPS, Math.floor((time - flock.time) / STEP + 1e-6));
  // (A jump further ahead than it can step: it gets as far as it gets, and the clock is taken as reached.)
  if ((time - flock.time) / STEP > MAX_STEPS) flock.time = time - MAX_STEPS * STEP;
  while (steps-- > 0) {
    flock.time += STEP;
    // Who is near whom: a grid of cells as wide as the separation.
    let cells: Map<number, number[]> | null = null;
    const cell = (x: number, y: number) => Math.floor(x / reach) * 73856093 + Math.floor(y / reach) * 19349663;
    if (reach > 0 && n > 1) {
      cells = new Map();
      for (let i = 0; i < n; i++) {
        const k = cell(at[i * 2]!, at[i * 2 + 1]!);
        const list = cells.get(k);
        if (list) list.push(i); else cells.set(k, [i]);
      }
    }
    for (let i = 0; i < n; i++) {
      const x = at[i * 2]!, y = at[i * 2 + 1]!;
      // The nearest goal; with none, its own place.
      let gx = home[i * 2]!, gy = home[i * 2 + 1]!, nearest = Infinity;
      for (const g of goals) {
        const d = Math.hypot(g[0] - x, g[1] - y);
        if (d < nearest) { nearest = d; gx = g[0]; gy = g[1]; }
      }
      let dx = gx - x, dy = gy - y;
      const far = Math.hypot(dx, dy) || 1;
      dx /= far; dy /= far;
      if (cells) {
        for (let cx = -1; cx <= 1; cx++) for (let cy = -1; cy <= 1; cy++) {
          for (const j of cells.get(cell(x + cx * reach, y + cy * reach)) ?? []) {
            if (j === i) continue;
            const ox = x - at[j * 2]!, oy = y - at[j * 2 + 1]!, d = Math.hypot(ox, oy);
            if (d >= reach || d < 1e-9) continue;
            const push = (2 * (1 - d / reach)) / d;
            dx += ox * push; dy += oy * push;
          }
        }
      }
      const wanted = Math.atan2(dy, dx) - heading[i]!;
      let rot = heading[i]! + turn * Math.atan2(Math.sin(wanted), Math.cos(wanted));
      // (As much as Twitch at each step, to one side or the other: a smooth wander, its own for each element.)
      rot += twitch * noise(i * 17.31, flock.time * 2.2);
      heading[i] = rot;
      at[i * 2] = x + Math.cos(rot) * p.speed * STEP;
      at[i * 2 + 1] = y + Math.sin(rot) * p.speed * STEP;
    }
  }
  return flock;
}

/**
 * Swarm: every element (Clone copy, letter, piece) travels at Speed towards the nearest goal (the Goals: other
 * objects, wherever they are now), turning towards it little by little (Turn) and wandering (Twitch); with
 * Separation they steer away from the ones closer than that. Without goals each one circles its own place. It is a
 * simulation: it steps on from the frame before, and a step back in time starts it again from the start.
 */
export const swarm = defineModifier({
  type: 'swarm',
  label: 'Swarm',
  kind: 'deformer',
  params: {
    goals: { type: 'nodes', default: [], label: 'Goals', animatable: false, random: false },
    speed: { type: 'number', default: 120, min: 0, max: 2000, step: 1, unit: 'px/s', label: 'Speed', ramp: false },
    turn: { type: 'number', display: 'percent', default: 0.06, min: 0, max: 1, step: 0.01, label: 'Turn', ramp: false },
    twitch: { type: 'angle', default: 12, min: 0, max: 180, label: 'Twitch', ramp: false },
    separation: { type: 'number', default: 0, min: 0, max: 500, step: 1, unit: 'px', label: 'Separation', ramp: false },
    orient: { type: 'boolean', default: true, label: 'Orient', animatable: false },
    time: { type: 'number', default: 0, defaultExpr: 'scene.time', min: 0, step: 0.01, unit: 's', label: 'Time', random: false },
    seed: { type: 'seed', default: 1, label: 'Random seed' },
  },
  apply(geo, p, ctx): Geometry {
    // The elements and their centres, as they come.
    const centres: number[] = [];
    perElement(geo, p.seed, (part) => { const b = bounds(part); centres.push(b.x + b.width / 2, b.y + b.height / 2); return part; });
    const n = centres.length / 2;
    if (!n) return geo;
    const { home, at, heading } = flockAt(ctx.id ?? 'swarm', centres, p, swarmGoals(p.goals, ctx.target));
    let i = 0;
    return perElement(geo, p.seed, (part) => {
      const k = i++;
      if (k >= n) return part;
      const hx = home[k * 2]!, hy = home[k * 2 + 1]!, x = at[k * 2]!, y = at[k * 2 + 1]!;
      const cos = p.orient ? Math.cos(heading[k]!) : 1, sin = p.orient ? Math.sin(heading[k]!) : 0;
      return mapPoints(part, ([px, py]) => [x + (px - hx) * cos - (py - hy) * sin, y + (px - hx) * sin + (py - hy) * cos]);
    });
  },
});
