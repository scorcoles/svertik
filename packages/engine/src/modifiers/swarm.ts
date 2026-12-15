import { bounds, mapPoints, type Bounds, type Geometry, type WindSpec } from '../geometry';
import { pointAt, polylines } from '../paths';
import { defineModifier, deg } from '../modifier';
import { noise2D, rng } from '../random';
import { elementsOf, perElement } from './each';
import { airAt, catchOf } from './wind-field';

/** The simulation's step, in seconds: the same whatever the frame rate. */
const STEP = 1 / 60;
/** Steps taken at most to reach a time asked from the start (a jump far ahead): five seconds, enough to gather. */
const MAX_STEPS = 300;
/** Steps a frame takes at most while playing (10 fps), and the gap from which it is a jump instead (half a second). */
const LAG = 6;
const JUMP = 30;
/** Neighbours looked at per cell, at most (the rest are skipped evenly). */
const CROWD = 6;

interface Flock {
  /** What it was started with: another number of elements or seed starts it again. */
  key: string;
  time: number;
  /** Its last frame was a jump ahead (the frame after it comes late for that alone: not another jump). */
  jumped?: boolean;
  /** Where each element started (its centre), where it is, and where it heads (radians). */
  home: Float64Array;
  at: Float64Array;
  heading: Float64Array;
  /** The speed the air of a Wind has given it (px/s). */
  carried: Float64Array;
}

/** Who is in which cell: the elements in cell order (`order`), and where each cell's start (`start`). */
interface Grid { order: Int32Array; start: Int32Array; cell: Int32Array; x: number; y: number; inv: number; cols: number; rows: number }
const gridFor = (n: number): Grid => ({ order: new Int32Array(n), start: new Int32Array(1), cell: new Int32Array(n), x: 0, y: 0, inv: 1, cols: 1, rows: 1 });

/** Sorts the elements into cells at least `size` wide (wider when they are spread out: 256 cells a side at most). */
function sortInto(grid: Grid, at: Float64Array, n: number, size: number): void {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = at[i * 2]!, y = at[i * 2 + 1]!;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const wide = Math.max(size, (x1 - x0) / 256, (y1 - y0) / 256, 1e-6);
  const cols = Math.floor((x1 - x0) / wide) + 1, rows = Math.floor((y1 - y0) / wide) + 1, cells = cols * rows;
  if (grid.start.length < cells + 1) grid.start = new Int32Array(cells + 1);
  const { start, cell, order } = grid, inv = 1 / wide;
  start.fill(0, 0, cells + 1);
  for (let i = 0; i < n; i++) {
    const k = Math.floor((at[i * 2 + 1]! - y0) * inv) * cols + Math.floor((at[i * 2]! - x0) * inv);
    cell[i] = k;
    start[k + 1]!++;
  }
  for (let k = 0; k < cells; k++) start[k + 1]! += start[k]!;
  // (Filled from each cell's end backwards, so `start` is left pointing at the cells' starts.)
  for (let i = n - 1; i >= 0; i--) order[--start[cell[i]! + 1]!] = i;
  // After that pass start[k + 1] is cell k's start: shift it back by one.
  for (let k = 0; k < cells; k++) start[k] = start[k + 1]!;
  start[cells] = n;
  grid.x = x0; grid.y = y0; grid.inv = inv; grid.cols = cols; grid.rows = rows;
}

/** Each Swarm's elements between frames: the simulation only steps on from where it was. */
const flocks = new Map<string, Flock>();

/** What a Swarm needs of its settings (see the effect's parameters). */
export interface SwarmSettings { speed: number; turn: number; twitch: number; separation: number; alignment?: number; cohesion?: number; range?: number; arrive?: number; clumps?: number; clearance?: number; time: number; seed: number }

/** Obstacles a Swarm takes at most (the GPU's buffer holds as many). */
export const SWARM_OBSTACLES = 1024;

/** Stretches of outline a Swarm keeps away from at most. */
export const SWARM_WALLS = 2048;
/** How near an outline an element gets with no Clearance, in px, and the room it takes at least to turn away. */
export const WALL_GAP = 0.5;
export const WALL_ROOM = 2;

/** What a Swarm keeps away from (Avoid), as it is now. */
export interface SwarmObstacles {
  /** Places kept clear around (x, y each): the copies of another Swarm, or drawings too many to follow their outlines. */
  points: Float64Array;
  /** The drawings' outlines, as straight stretches (x, y, x, y each): the first `filled` enclose what is kept out of. */
  walls: Float64Array;
  filled: number;
}

/**
 * The obstacles in these drawings, besides the `points` already known: their outlines, as finely as SWARM_WALLS
 * allows; with too many of them, the centre of each element instead.
 */
export function obstaclesIn(drawings: readonly Geometry[], points: readonly number[] = []): SwarmObstacles {
  for (const samples of [12, 8, 5, 3, 2, 1]) {
    const filled: number[] = [], open: number[] = [];
    for (const geo of drawings) for (const shape of geo.shapes) {
      const full = !!shape.style.fill && shape.style.fill !== 'none';
      // (Drawn the same way round, so two drawings that overlap don't cancel out; a drawing's own holes do.)
      let area = 0;
      const mine: number[] = [];
      for (const line of polylines({ viewBox: geo.viewBox, shapes: [shape] }, samples)) {
        const { pts } = line, last = pts.length - 1;
        const put = (a: readonly number[], b: readonly number[]) => {
          if (a[0] === b[0] && a[1] === b[1]) return;
          mine.push(a[0]!, a[1]!, b[0]!, b[1]!);
          area += a[0]! * b[1]! - b[0]! * a[1]!;
        };
        for (let i = 0; i < last; i++) put(pts[i]!, pts[i + 1]!);
        // (A fill closes an open path.)
        if (full && !line.closed) put(pts[last]!, pts[0]!);
      }
      const into = full ? filled : open;
      for (let i = 0; i < mine.length; i += 4) {
        if (area < 0) into.push(mine[i + 2]!, mine[i + 3]!, mine[i]!, mine[i + 1]!);
        else into.push(mine[i]!, mine[i + 1]!, mine[i + 2]!, mine[i + 3]!);
      }
    }
    if (filled.length + open.length <= SWARM_WALLS * 4) return { points: Float64Array.from(points.slice(0, SWARM_OBSTACLES * 2)), walls: Float64Array.from([...filled, ...open]), filled: filled.length / 4 };
  }
  const centres = [...points];
  for (const geo of drawings) for (const element of elementsOf(geo, 1)) {
    if (centres.length >= SWARM_OBSTACLES * 2) break;
    const b = bounds({ viewBox: geo.viewBox, shapes: element.shapes });
    centres.push(b.x + b.width / 2, b.y + b.height / 2);
  }
  return { points: Float64Array.from(centres.slice(0, SWARM_OBSTACLES * 2)), walls: new Float64Array(0), filled: 0 };
}

/**
 * What a Swarm keeps away from (Avoid): the outlines of those objects as they are now. Null while objects are named
 * and none is there yet (as the goals: the flock waits).
 */
export function swarmObstacles(ids: unknown, target: ((id: string) => Geometry | null) | undefined): SwarmObstacles | null {
  const named = Array.isArray(ids) ? [...new Set(ids as string[])] : [];
  const drawings = named.map((id) => target?.(id)).filter((geo): geo is Geometry => !!geo?.shapes.length);
  return drawings.length || !named.length ? obstaclesIn(drawings) : null;
}

/**
 * The nearest point of the walls to x, y, written to `out` as where x, y is from it, how far, and 1 when x, y is
 * inside one of the filled drawings (by winding).
 */
function nearestWall({ walls, filled }: SwarmObstacles, x: number, y: number, out: Float64Array): void {
  let best = Infinity, bx = 0, by = 0, winding = 0;
  for (let k = 0, n = walls.length; k < n; k += 4) {
    const ax = walls[k]!, ay = walls[k + 1]!, ex = walls[k + 2]! - ax, ey = walls[k + 3]! - ay, px = x - ax, py = y - ay;
    const t = Math.min(1, Math.max(0, (px * ex + py * ey) / (ex * ex + ey * ey))), ox = px - ex * t, oy = py - ey * t, d2 = ox * ox + oy * oy;
    if (d2 < best) { best = d2; bx = ox; by = oy; }
    if (k < filled * 4) {
      const side = ex * py - ey * px;
      if (py >= 0 && py < ey && side > 0) winding++;
      else if (py < 0 && py >= ey && side < 0) winding--;
    }
  }
  out[0] = bx; out[1] = by; out[2] = Math.sqrt(best); out[3] = winding !== 0 ? 1 : 0;
}

/**
 * Where the goals are now: the centres of those objects (the ones there are). Null when goals are named and none
 * is there yet (the first pass of a frame, before the objects after this one are known): the flock waits.
 */
export function swarmGoals(ids: unknown, target: ((id: string) => Geometry | null) | undefined): [number, number][] | null {
  const goals: [number, number][] = [];
  for (const id of new Set(Array.isArray(ids) ? (ids as string[]) : [])) {
    const other = target?.(id);
    if (!other?.shapes.length) continue;
    const b = bounds(other);
    goals.push([b.x + b.width / 2, b.y + b.height / 2]);
  }
  return goals.length || !(Array.isArray(ids) && ids.length) ? goals : null;
}

/**
 * Aim Outline: a spot of its own on the goals' outlines for each element, spread evenly along them (one after
 * another, as long as they are) and moved `flow` px along them. Who goes where is by angle around the outlines'
 * middle, from where they start (`homes`), so each heads to the part of the outline on its side and none cross.
 * Null while goals are named and none is there yet; empty with no goals.
 */
export function swarmSpots(ids: unknown, target: ((id: string) => Geometry | null) | undefined, homes: ArrayLike<number>, flow: number): Float64Array | null {
  const lines: ReturnType<typeof polylines> = [];
  const named = Array.isArray(ids) ? [...new Set(ids as string[])] : [];
  for (const id of named) { const other = target?.(id); if (other?.shapes.length) lines.push(...polylines(other, 12)); }
  if (!lines.length) return named.length ? null : new Float64Array(0);
  const n = homes.length / 2, total = lines.reduce((a, l) => a + l.length, 0);
  const at = (s: number, out: Float64Array, k: number) => {
    let rest = ((s % total) + total) % total;
    for (const l of lines) {
      if (rest <= l.length || l === lines[lines.length - 1]) { const { p } = pointAt(l, Math.min(rest, l.length)); out[k * 2] = p[0]; out[k * 2 + 1] = p[1]; return; }
      rest -= l.length;
    }
  };
  const base = new Float64Array(n * 2);
  for (let k = 0; k < n; k++) at(((k + 0.5) / n) * total, base, k);
  let cx = 0, cy = 0;
  for (let k = 0; k < n; k++) { cx += base[k * 2]!; cy += base[k * 2 + 1]!; }
  cx /= n || 1; cy /= n || 1;
  const byAngle = (xy: ArrayLike<number>) => Array.from({ length: n }, (_, i) => i).sort((a, b) => Math.atan2(xy[a * 2 + 1]! - cy, xy[a * 2]! - cx) - Math.atan2(xy[b * 2 + 1]! - cy, xy[b * 2]! - cx));
  const spots = byAngle(base), elements = byAngle(homes), out = new Float64Array(n * 2), shift = flow;
  for (let r = 0; r < n; r++) at(((spots[r]! + 0.5) / n) * total + shift, out, elements[r]!);
  return out;
}

/**
 * The Swarm `id` at its settings' time: stepped on from where it was (started from `centres`, x and y per element,
 * when it is new, has another number of elements or seed, or time went back). `home`: where each started; `at`:
 * where it is; `heading`: where it heads, in radians. For hosts that place the elements themselves (svertikGL).
 */
export function flockAt(id: string, centres: ArrayLike<number>, p: SwarmSettings, goals: [number, number][] | null, spots?: Float64Array | null, obstacles?: SwarmObstacles | null, winds?: WindSpec[]): { home: Float64Array; at: Float64Array; heading: Float64Array } {
  const n = centres.length / 2;
  const key = `${n}|${p.seed}`;
  const time = Math.max(0, p.time);
  let flock = flocks.get(id);
  if (!flock || flock.key !== key || time < flock.time - 1e-9) {
    const random = rng(p.seed * 7919 + 13);
    const home = new Float64Array(n * 2), heading = new Float64Array(n);
    for (let i = 0; i < n; i++) { home[i * 2] = centres[i * 2]!; home[i * 2 + 1] = centres[i * 2 + 1]!; heading[i] = random() * 2 * Math.PI; }
    if (flocks.size > 64) flocks.clear();
    flocks.set(id, (flock = { key, time: 0, home, at: home.slice(), heading, carried: new Float64Array(n * 2) }));
  }
  const { home, at, heading, carried } = flock;
  // Its goals not known yet: it stays where it was, and steps when they are (never towards nothing).
  if (!goals || spots === null || obstacles === null) return flock;
  const own = spots && spots.length === n * 2 ? spots : null;
  const noise = noise2D(p.seed);
  const turn = Math.min(1, Math.max(0, p.turn)), twitch = deg(p.twitch), reach = Math.max(0, p.separation);
  let steps = Math.floor((time - flock.time) / STEP + 1e-6);
  // A player that falls behind (a frame took longer than LAG steps) doesn't make up for it: the flock slows down
  // instead, or each late frame would cost more than the one before. A jump ahead runs MAX_STEPS at most, and the
  // clock is taken as reached either way.
  const jump = steps > JUMP && !flock.jumped;
  const most = jump ? MAX_STEPS : LAG;
  // (A frame is asked more than once, the later times with nothing to step: those say nothing.)
  if (steps > 0) flock.jumped = jump;
  if (steps > most) { flock.time = time - most * STEP; steps = most; }
  const align = Math.min(1, Math.max(0, p.alignment ?? 0)), cohere = Math.min(1, Math.max(0, p.cohesion ?? 0));
  const range = align > 0 || cohere > 0 ? Math.max(0, p.range ?? 0) : 0;
  // Who is near whom: a grid of cells as wide as the Separation, and another as wide as the Range.
  const range2 = range * range;
  const close = reach > 0 && n > 1 ? gridFor(n) : null, around = range > 0 && n > 1 ? gridFor(n) : null;
  const arrive = Math.max(0, p.arrive ?? 0), clumps = reach > 0 ? Math.min(1, Math.max(0, p.clumps ?? 0)) : 0;
  // (Clumps: patches some twenty Separations wide, drifting, where they fly closer.)
  const patch = 1 / Math.max(120, reach * 20), field = clumps > 0 ? noise2D(p.seed + 101) : null;
  const hx = new Float64Array(n), hy = new Float64Array(n);
  const pace0 = p.speed * STEP;
  const clear = Math.max(0, p.clearance ?? 0), clear2 = clear * clear, points = obstacles?.points, posts = clear > 0 && points ? points.length / 2 : 0;
  const walled = obstacles?.walls.length ? obstacles : null, room = Math.max(WALL_ROOM, clear), wall = new Float64Array(4);
  // (The air carries them besides where they fly, each taking its speed at Catch.)
  const taken = winds?.length ? 1 - Math.exp(-catchOf(winds) * STEP) : 0, air: [number, number] = [0, 0];
  while (steps-- > 0) {
    flock.time += STEP;
    if (close) sortInto(close, at, n, reach);
    if (around) sortInto(around, at, n, range);
    // (Where each one heads as the step starts: what its neighbours copy.)
    for (let i = 0; i < n; i++) { hx[i] = Math.cos(heading[i]!); hy[i] = Math.sin(heading[i]!); }
    for (let i = 0; i < n; i++) {
      const x = at[i * 2]!, y = at[i * 2 + 1]!;
      // The nearest goal; with none, its own place.
      let dx = home[i * 2]! - x, dy = home[i * 2 + 1]! - y, nearest = Infinity;
      if (own) { dx = own[i * 2]! - x; dy = own[i * 2 + 1]! - y; }
      else for (let g = 0; g < goals.length; g++) {
        const ex = goals[g]![0] - x, ey = goals[g]![1] - y, d = ex * ex + ey * ey;
        if (d < nearest) { nearest = d; dx = ex; dy = ey; }
      }
      const far = Math.sqrt(dx * dx + dy * dy) || 1;
      dx /= far; dy /= far;
      // Avoid: away from every obstacle closer than the Clearance, the harder the nearer (at its centre, eight
      // times the goal's pull), so they leave a clear round space around each.
      for (let w = 0; w < posts; w++) {
        const ox = x - points![w * 2]!, oy = y - points![w * 2 + 1]!, d2 = ox * ox + oy * oy;
        if (d2 >= clear2 || d2 < 1e-18) continue;
        const d = Math.sqrt(d2), push = (8 * (1 - d / clear)) / d;
        dx += ox * push; dy += oy * push;
      }
      // And from the nearest outline likewise; inside a drawing, out by the shortest way.
      if (walled) {
        nearestWall(walled, x, y, wall);
        const d = wall[2]!, push = d < 1e-9 ? 0 : wall[3] ? -8 / d : d < room ? (8 * (1 - d / room)) / d : 0;
        dx += wall[0]! * push; dy += wall[1]! * push;
      }
      if (close) {
        // How close it lets the others come: less inside a clump.
        const own = field ? reach * (1 - 0.8 * clumps * (0.5 + 0.5 * field(x * patch + flock.time * 0.07, y * patch))) : reach, own2 = own * own;
        const { start, order, cols, rows } = close;
        const c0 = Math.floor((x - close.x) * close.inv), r0 = Math.floor((y - close.y) * close.inv);
        for (let r = Math.max(0, r0 - 1); r <= r0 + 1 && r < rows; r++) for (let c = Math.max(0, c0 - 1); c <= c0 + 1 && c < cols; c++) {
          const from = start[r * cols + c]!, to = start[r * cols + c + 1]!, length = to - from;
          // (A cell packed far tighter than the Separation allows: a few of them push as well as all would.)
          const skip = length > CROWD ? Math.ceil(length / CROWD) : 1;
          for (let q = from + (skip > 1 ? i % skip : 0); q < to; q += skip) {
            const j = order[q]!;
            if (j === i) continue;
            const ox = x - at[j * 2]!, oy = y - at[j * 2 + 1]!, d2 = ox * ox + oy * oy;
            if (d2 >= own2 || d2 < 1e-18) continue;
            const d = Math.sqrt(d2), push = (2 * skip * (1 - d / own)) / d;
            dx += ox * push; dy += oy * push;
          }
        }
      }
      if (around) {
        // Its neighbours within Range: where they head (Alignment) and where they are (Cohesion). A bird looks at
        // a handful of them, not at every one in a dense flock (CROWD per cell, taken evenly).
        let ax = 0, ay = 0, mx = 0, my = 0;
        const { start, order, cols, rows } = around;
        const c0 = Math.floor((x - around.x) * around.inv), r0 = Math.floor((y - around.y) * around.inv);
        for (let r = Math.max(0, r0 - 1); r <= r0 + 1 && r < rows; r++) for (let c = Math.max(0, c0 - 1); c <= c0 + 1 && c < cols; c++) {
          const from = start[r * cols + c]!, to = start[r * cols + c + 1]!, length = to - from;
          const skip = length > CROWD ? Math.ceil(length / CROWD) : 1;
          for (let q = from + (skip > 1 ? i % skip : 0); q < to; q += skip) {
            const j = order[q]!;
            if (j === i) continue;
            const ox = x - at[j * 2]!, oy = y - at[j * 2 + 1]!;
            if (ox * ox + oy * oy >= range2) continue;
            ax += hx[j]!; ay += hy[j]!; mx -= ox; my -= oy;
          }
        }
        // (Each as a direction of its own weight: 1 pulls four times as hard as the goal does.)
        const al = Math.sqrt(ax * ax + ay * ay), ml = Math.sqrt(mx * mx + my * my);
        if (align > 0 && al > 1e-9) { dx += (4 * align * ax) / al; dy += (4 * align * ay) / al; }
        if (cohere > 0 && ml > 1e-9) { dx += (4 * cohere * mx) / ml; dy += (4 * cohere * my) / ml; }
      }
      // (The angle from where it heads to where it wants to go: the shorter way round.)
      const cos = hx[i]!, sin = hy[i]!;
      let rot = heading[i]! + turn * Math.atan2(cos * dy - sin * dx, cos * dx + sin * dy);
      // (As much as Twitch at each step, to one side or the other: a smooth wander, its own for each element.)
      if (twitch) rot += twitch * noise(i * 17.31, flock.time * 2.2);
      heading[i] = rot;
      // (Arrive: slower the nearer its goal, so they gather around it instead of circling it.)
      const pace = arrive > 0 ? pace0 * Math.max(0.12, Math.min(1, far / arrive)) : pace0;
      let vx = Math.cos(rot) * pace, vy = Math.sin(rot) * pace;
      if (taken > 0) {
        air[0] = air[1] = 0;
        airAt(winds!, x, y, flock.time, air);
        vx += (carried[i * 2]! += (air[0] - carried[i * 2]!) * taken) * STEP;
        vy += (carried[i * 2 + 1]! += (air[1] - carried[i * 2 + 1]!) * taken) * STEP;
      }
      // (One that turns too late to miss an outline slides along it.)
      if (walled && !wall[3] && wall[2]! > 1e-9) {
        const nx = wall[0]! / wall[2]!, ny = wall[1]! / wall[2]!, into = WALL_GAP - wall[2]! - (vx * nx + vy * ny);
        if (into > 0) { vx += nx * into; vy += ny * into; }
      }
      at[i * 2] = x + vx;
      at[i * 2 + 1] = y + vy;
    }
  }
  return flock;
}

/**
 * Swarm: every element (Clone copy, letter, piece) travels at Speed towards the nearest goal (the Goals: other
 * objects, wherever they are now), turning towards it little by little (Turn) and wandering (Twitch); with
 * Separation they steer away from the ones closer than that; Alignment makes each head the way its neighbours
 * within Range do and Cohesion draws it to where they are (a flock that turns together); Arrive slows them near
 * their goal (they fill a cloud around it) and Clumps lets them fly closer in drifting patches (denser zones). Avoid
 * keeps them out of other objects, Clearance px away from their outlines (from the centre of another Swarm's copies). Aim Outline sends each to a spot of its own on the goals' outlines, spread evenly (a ring, a word), which Flow moves along them. Without goals each one circles its own place. A Wind before it (and in svertikGL a Flow)
 * carries them besides: without goals, Speed is then how hard each pulls back to its place. It is a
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
    alignment: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Alignment', ramp: false },
    cohesion: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Cohesion', ramp: false },
    range: { type: 'number', default: 60, min: 0, max: 1000, step: 1, unit: 'px', label: 'Range', ramp: false },
    arrive: { type: 'number', default: 0, min: 0, max: 2000, step: 1, unit: 'px', label: 'Arrive', ramp: false },
    clumps: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Clumps', ramp: false },
    avoid: { type: 'nodes', default: [], label: 'Avoid', animatable: false, random: false, group: 'Avoid', asDrawn: true },
    clearance: { type: 'number', default: 40, min: 0, max: 1000, step: 1, unit: 'px', label: 'Clearance', ramp: false, group: 'Avoid' },
    aim: { type: 'enum', default: 'centre', options: ['centre', 'outline'] as const, label: 'Aim', animatable: false },
    flow: { type: 'number', default: 0, min: -2000, max: 2000, step: 1, unit: 'px/s', label: 'Flow', ramp: false },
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
    const spots = p.aim === 'outline' ? swarmSpots(p.goals, ctx.target, centres, p.flow * Math.max(0, p.time)) : undefined;
    const { home, at, heading } = flockAt(ctx.id ?? 'swarm', centres, p, swarmGoals(p.goals, ctx.target), spots, swarmObstacles(p.avoid, ctx.target), geo.shapes.find((shape) => shape.wind?.length)?.wind);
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
