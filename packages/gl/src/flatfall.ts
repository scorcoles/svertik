// Gravity on a Clone's copies of a flat drawing, on the GPU: the fall of solids (fall.ts) held in the plane. Each copy
// is a cluster of discs along its outline; where they are goes into the buffer a Swarm's copies are drawn from
// (flock.ts), so the Clone stays one draw; copies of several
// drawings (a group's, a Random Instance's) fall in one world, a draw each. What only the engine's Physics does (Bake, wind, impacts for Event,
// copies that change while they fall) is left to it.
import { bounds, coreOf, flatten, gravityPull, invert, multiply, solidOutlines, builtins, type FallWorld, type Geometry, type Mat, type ModifierContext, type ModifierDef, type SubPath } from '@svertik/engine';
import { asSeen, eachBatchOf } from './each';
import { MOST_WALLS } from './fall';
import type { FlockSpec } from './flock';
import { tuning } from './tuning';

const real = builtins.find((d) => d.type === 'gravity')!;
type P = readonly [number, number];

/** Discs a copy has at most, and all the copies together (fewer each in a very large Clone). */
const MOST = 32, LEAST = 8, ALL = 65536;
/** Frames in a row its copies change before it is taken as animated: those fall in the engine's world. */
const CHANGING = 3;

/** A drawing as a body: its centre, its discs about it (x, y, 0, radius) and its turning's inertia for a mass of 1 (px). */
export interface Discs { centre: P; discs: Float32Array; turning: number }

/** The discs of a closed drawing: a round one's own, otherwise a row inside its outline and the largest that fits in it. */
export function discsOf(paths: readonly SubPath[], most = MOST): Discs | null {
  if (!paths.length || paths.some((path) => !path.closed)) return null;
  const rings = paths.map((path) => ringOf(flatten(path))).filter((ring) => ring.length > 2);
  if (!rings.length) return null;
  const all = rings.flat(), xs = all.map((q) => q[0]), ys = all.map((q) => q[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0, size = Math.max(w, h);
  if (!(w > 0 && h > 0)) return null;
  const inside = (x: number, y: number) => {
    let odd = false;
    for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i]!, b = ring[j]!; if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) odd = !odd; }
    return odd;
  };
  const clearance = (x: number, y: number) => {
    let least = Infinity;
    for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[j]!, b = ring[i]!, dx = b[0] - a[0], dy = b[1] - a[1], t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
      least = Math.min(least, Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y));
    }
    return least;
  };
  // Its middle, how hard it is to turn and the largest disc inside, from points all over it.
  const N = 32, within: [number, number][] = [];
  let widest = { x: x0 + w / 2, y: y0 + h / 2, r: 0 };
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const x = x0 + (w * (i + 0.5)) / N, y = y0 + (h * (j + 0.5)) / N;
    if (!inside(x, y)) continue;
    within.push([x, y]);
    const r = clearance(x, y);
    if (r > widest.r) widest = { x, y, r };
  }
  if (!within.length) return null;
  const cx = within.reduce((a, q) => a + q[0], 0) / within.length, cy = within.reduce((a, q) => a + q[1], 0) / within.length;
  const turning = within.reduce((a, q) => a + (q[0] - cx) ** 2 + (q[1] - cy) ** 2, 0) / within.length;
  // (A circle, by the area it fills and how far its points are.)
  if (rings.length === 1) {
    const far = rings[0]!.map((q) => Math.hypot(q[0] - x0 - w / 2, q[1] - y0 - h / 2)), r = Math.max(...far);
    if (rings[0]!.length > 10 && Math.min(...far) > r * 0.97) return { centre: [x0 + w / 2, y0 + h / 2], discs: new Float32Array([0, 0, 0, r]), turning: (r * r) / 2 };
  }
  const discs: [number, number, number][] = [];
  const row = (spacing: number) => {
    discs.length = 0;
    discs.push([widest.x, widest.y, widest.r]);
    const target = Math.max(size / 8, spacing * 0.9);
    for (const ring of rings) for (const side of sidesOf(ring)) {
      const lengths = side.slice(1).map((q, i) => Math.hypot(q[0] - side[i]![0], q[1] - side[i]![1])), long = lengths.reduce((a, l) => a + l, 0);
      const inset = Math.min(target, widest.r, long / 2), steps = Math.max(0, Math.round((long - 2 * inset) / spacing));
      for (let k = 0; k <= steps; k++) {
        let along = steps ? inset + ((long - 2 * inset) * k) / steps : long / 2, i = 0;
        while (i < lengths.length - 1 && along > lengths[i]!) along -= lengths[i++]!;
        const a = side[i]!, b = side[i + 1]!, l = lengths[i]! || 1, nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
        const px = a[0] + ((b[0] - a[0]) * along) / l, py = a[1] + ((b[1] - a[1]) * along) / l;
        const way = inside(px + nx * size * 1e-3, py + ny * size * 1e-3) ? 1 : -1;
        // As large as fits touching the outline there.
        for (let r = Math.min(target, widest.r); r > size * 0.01; r *= 0.75) {
          const x = px + nx * way * r, y = py + ny * way * r;
          if (!inside(x, y) || clearance(x, y) < r * 0.97) continue;
          if (!discs.some((d) => Math.hypot(d[0] - x, d[1] - y) < r * 0.3 && d[2] >= r * 0.97)) discs.push([x, y, r]);
          break;
        }
      }
    }
    return discs.length;
  };
  const around = rings.reduce((a, ring) => a + ring.reduce((l, q, i) => { const n = ring[(i + 1) % ring.length]!; return l + Math.hypot(n[0] - q[0], n[1] - q[1]); }, 0), 0);
  let spacing = around / Math.max(1, most - 1);
  for (let k = 0; k < 12 && row(spacing) > most; k++) spacing *= 1.2;
  if (discs.length > most) discs.length = most;
  return { centre: [cx, cy], discs: new Float32Array(discs.flatMap(([x, y, r]) => [x - cx, y - cy, 0, r])), turning };
}
/** A closed outline's points, none twice in a row. */
function ringOf(points: readonly P[]): P[] {
  const out: P[] = [];
  for (const q of points) { const l = out[out.length - 1]; if (!l || Math.hypot(q[0] - l[0], q[1] - l[1]) > 1e-6) out.push(q); }
  while (out.length > 1 && Math.hypot(out[0]![0] - out[out.length - 1]![0], out[0]![1] - out[out.length - 1]![1]) <= 1e-6) out.pop();
  return out;
}
/** An outline cut at its corners (turns of over 30°), so that a disc sits in each. */
function sidesOf(ring: readonly P[]): P[][] {
  const n = ring.length, corner = (i: number) => {
    const a = ring[(i + n - 1) % n]!, b = ring[i]!, c = ring[(i + 1) % n]!;
    const turn = Math.atan2((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]));
    return Math.abs(turn) > Math.PI / 6;
  };
  const cuts = ring.map((_, i) => i).filter(corner);
  if (!cuts.length) cuts.push(0);
  return cuts.map((from, k) => {
    const to = cuts[(k + 1) % cuts.length]!, count = ((to - from + n) % n) || n;
    return Array.from({ length: count + 1 }, (_, i) => ring[(from + i) % n]!);
  });
}

type Settings = { gravity: number; floorAt: string; floor: [number, number]; rotation: number; collisions: boolean; friction: number; bounce: number; settle: number };
/** A drawing and where its copies are, six numbers each. */
interface Drawn { source: SubPath[]; placed: Float64Array }
/** Copies that fall as one kind of body. */
interface Kind { body: Discs; placed: Float64Array; count: number }
interface Kept { drawn: Drawn[]; like: string; world: FallWorld; /** Each kind's centres. */ homes: Float32Array[]; time: number; /** Its Solids' outlines as first seen, by object. */ solids: Map<string, Outline>; changes: number; animated: boolean }
const kept = new Map<string, Kept>();
const bodies = new WeakMap<SubPath[], Map<number, Discs | null>>();
/** Bodies of several drawings together, by the first of them: the others, and how they lie to it. */
const joined = new WeakMap<SubPath[], { others: SubPath[][]; key: string; body: Discs | null }>();

/** A drawing as a body, worked out once. */
function bodyOf(source: SubPath[], most: number): Discs | null {
  let made = bodies.get(source);
  if (!made) bodies.set(source, (made = new Map()));
  if (!made.has(most)) made.set(most, discsOf(source, most));
  return made.get(most)!;
}
/** The drawings of a Clone's copy as one body, in the first one's coordinates: what they cover together. */
function togetherOf(drawn: readonly Drawn[], most: number): Discs | null {
  const first = drawn[0]!, back = invert(matrixAt(first.placed, 0));
  if (!back) return null;
  const lie = drawn.map(({ placed }) => multiply(back, matrixAt(placed, 0)));
  const key = JSON.stringify([most, lie.map((m) => m.map((v) => Math.round(v * 1e4) / 1e4))]), had = joined.get(first.source);
  if (had && had.key === key && had.others.length === drawn.length && had.others.every((other, i) => other === drawn[i]!.source)) return had.body;
  const shapes = drawn.map(({ source }, i) => ({ subpaths: source.map((path) => movedPath(path, lie[i]!)), style: { fill: '#000' } }));
  let body: Discs | null = null;
  // (As the engine's bodies: a line that encloses nothing isn't part of one.)
  if (shapes.every((shape) => shape.subpaths.every((path) => path.closed))) {
    const b = bounds({ viewBox: [0, 0, 0, 0], shapes }), size = Math.max(b.width, b.height) || 1;
    const rings = solidOutlines({ viewBox: [0, 0, 0, 0], shapes }, size * 2e-3).flat();
    body = discsOf(rings.map((ring): SubPath => ({ start: [ring[0]![0], ring[0]![1]], closed: true, segs: [...ring.slice(1), ring[0]!].map(([x, y]) => ({ c1: [x, y], c2: [x, y], p: [x, y] })) }) as SubPath), most);
  }
  joined.set(first.source, { others: drawn.map((one) => one.source), key, body });
  return body;
}
const matrixAt = (placed: Float64Array, i: number) => Array.from(placed.subarray(i * 6, i * 6 + 6)) as unknown as Mat;
const movedPath = (path: SubPath, m: Mat): SubPath => {
  const at = ([x, y]: P): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  return { ...path, start: at(path.start), segs: path.segs.map((s) => ({ ...s, c1: at(s.c1), c2: at(s.c2), p: at(s.p) })) };
};

/** Any copies left to the GPU before it, as the engine's shapes. */
const unbatched = (geo: Geometry): Geometry => { const first = geo.shapes.map(eachBatchOf).find(Boolean); return first ? first.expand() : geo; };

export const deferredGravity: ModifierDef<any> = {
  ...real,
  batches: true,
  apply(geo, p, ctx): Geometry {
    if (!geo.shapes.some((shape) => eachBatchOf(shape))) return real.apply(geo, p, ctx);
    const history = ctx.history && { ...ctx.history, at: (t: number) => { const then = ctx.history!.at(t); return then ? { ...then, geo: unbatched(then.geo) } : null; } };
    const whole = () => real.apply(unbatched(geo), p, { ...ctx, ...(history ? { history } : {}) });
    const froms = geo.shapes.map((shape) => eachBatchOf(shape));
    if (!tuning.compute || ctx.inWorld || ctx.baked || ctx.following?.includes('event')) return whole();
    const drawn: Drawn[] = [];
    for (const [i, from] of froms.entries()) {
      const shape = geo.shapes[i]!, placed = from?.binding.layout.placed;
      if (!from || !placed || !from.plain || from.warps?.length || from.pre?.length || from.tints?.length || from.flock || from.ropes || from.rigid) return whole();
      if (shape.wind?.length || shape.flow || shape.walls) return whole();
      drawn.push({ source: from.binding.layout.drawing.subpaths, placed });
    }
    // Several drawings: a Random Instance's, each with copies of its own, or the parts of every copy of a Clone.
    const apart = froms.length > 1 && froms.every((from) => from!.binding.layout.apart), counts = froms.map((from) => from!.binding.layout.count);
    if (!apart && counts.some((n) => n !== counts[0])) return whole();
    const count = apart ? counts.reduce((n, c) => n + c, 0) : counts[0]!, most = Math.max(LEAST, Math.min(MOST, Math.floor(ALL / count)));
    if (!(p.time > 0)) return geo;
    const kinds: Kind[] = [];
    for (const [i, one] of (apart ? drawn : drawn.slice(0, 1)).entries()) {
      const body = apart || drawn.length === 1 ? bodyOf(one.source, most) : togetherOf(drawn, most);
      if (!body) return whole();
      kinds.push({ body, placed: one.placed, count: counts[i]! });
    }

    const key = ctx.id ?? 'gravity', { acceleration, plane } = gravityPull(p as unknown as Settings, ctx), core = coreOf(p.towards, ctx);
    // (Pulled to an object: no floor, only the document's edges if they are walls.)
    const planes = p.towards ? planesOf(plane!, ctx).slice(1) : planesOf(plane!, ctx);
    const like = JSON.stringify([planes, p.collisions, p.friction, p.bounce, p.settle, counts, apart]);
    let held = kept.get(key);
    if (held && p.time < held.time - 1e-9) { held.changes = 0; held.animated = false; }
    const same = !!held && held.drawn.length === drawn.length && held.drawn.every((was, i) => { const now = drawn[i]!; return was.source === now.source && was.placed.length === now.placed.length && was.placed.every((v, k) => v === now.placed[k]); });
    if (held && !same && p.time > held.time) { held.changes++; if (held.changes >= CHANGING) held.animated = true; }
    else if (held && same && p.time > held.time) held.changes = 0;
    if (held) held.time = p.time;
    if (held?.animated) return whole();
    if (!held || !same || held.like !== like) {
      held = { drawn: drawn.map(({ source, placed }) => ({ source, placed: placed.slice() })), like, ...worldOf(kinds, planes, p as unknown as Settings, ctx), time: p.time, solids: held?.solids ?? new Map(), changes: held?.changes ?? 0, animated: false };
      kept.delete(key);
      kept.set(key, held);
      if (kept.size > 32) kept.delete(kept.keys().next().value!);
    }
    const { world, homes } = held, solid = [...new Set([...((p.solids as string[] | undefined) ?? []), ...(core ? [p.towards as string] : [])])], walls = solid.length ? wallsOf(solid, ctx, world.unit, held.solids) : null;
    const falling = p.towards && !core ? 0 : 1;
    let first = 0;
    const shapes = geo.shapes.map((shape, i) => {
      const from = froms[i]!, flock: FlockSpec = {
        key: froms.length > 1 ? `${key}|${i}` : key, count: counts[i]!, home: homes[apart ? i : 0]!, goals: [], time: p.time, seed: 0, speed: 0, turn: 0, twitch: 0, separation: 0, alignment: 0, cohesion: 0, range: 0, arrive: 0, clumps: 0, orient: true,
        fall: { key, kind: 0, world, time: p.time, gravity: 0, pull: [(falling * acceleration[0]) / world.unit, (falling * acceleration[1]) / world.unit], ...(core ? { core: { at: [core.at[0] / world.unit, core.at[1] / world.unit, 0], radius: 0 } } : {}), ...(walls ? { walls } : {}), ...(froms.length > 1 ? { from: apart ? first : 0 } : {}) },
      };
      first += counts[i]!;
      const [a, b, c] = [shape.subpaths[0]?.start, shape.subpaths[0]?.segs[0]?.p, shape.subpaths[0]?.segs[1]?.p];
      if (a && b && c) flock.anchors = [a[0], a[1], b[0], b[1], c[0], c[1]];
      return { ...shape, batch: { ...from, flock, expand: whole } };
    });
    return { viewBox: geo.viewBox, shapes };
  },
};

/** The floor and, with Document → Walls, the document's edges: each facing in, and how far along that it stands (px). */
function planesOf(floor: { point: P; normal: P }, ctx: ModifierContext): [number, number, number][] {
  const out: [number, number, number][] = [[-floor.normal[0], -floor.normal[1], -(floor.point[0] * floor.normal[0] + floor.point[1] * floor.normal[1])]];
  const m = ctx.scene?.edges, f = ctx.scene?.frame;
  if (!m || !f) return out;
  const at = (x: number, y: number): P => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const corners = [at(f.x, f.y), at(f.x + f.width, f.y), at(f.x + f.width, f.y + f.height), at(f.x, f.y + f.height)], mid = at(f.x + f.width / 2, f.y + f.height / 2);
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % 4]!, l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    let n: P = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
    if (n[0] * (mid[0] - a[0]) + n[1] * (mid[1] - a[1]) < 0) n = [-n[0], -n[1]];
    out.push([n[0], n[1], n[0] * a[0] + n[1] * a[1]]);
  });
  return out;
}

/** A Solid as it was when its outline was worked out: that object, its points then, and the outline's stretches (px). */
interface Outline { geo: Geometry; points: number[]; walls: number[] }
const pointsOf = (geo: Geometry): number[] => { const out: number[] = []; for (const shape of geo.shapes) for (const path of shape.subpaths) { out.push(path.start[0], path.start[1]); for (const s of path.segs) out.push(s.c1[0], s.c1[1], s.c2[0], s.c2[1], s.p[0], s.p[1]); } return out; };

/**
 * The outlines of the Solids now (units). One that has only moved, turned or grown keeps its stretches, one by one, so
 * that how fast each goes is known; one that has changed its shape has its outline worked out again.
 */
function wallsOf(ids: readonly string[], ctx: ModifierContext, unit: number, known: Map<string, Outline>): Float32Array {
  const out: number[] = [];
  for (const id of new Set(ids)) {
    const target = ctx.target?.(id);
    if (!target?.shapes.length) continue;
    let one = known.get(id), m: readonly number[] | null = one?.geo === target ? [1, 0, 0, 1, 0, 0] : null;
    if (!m) {
      const seen = asSeen(target), points = pointsOf(seen);
      m = one ? moveOf(one.points, points) : null;
      if (!m) {
        // (As finely as what falls asks for, and in as many stretches as there is room for.)
        let walls: number[] = [];
        for (let detail = Math.max(0.25, unit * 0.02), k = 0; k < 6; k++, detail *= 2) { walls = stretchesOf(solidOutlines(seen, detail)); if (walls.length / 4 <= MOST_WALLS / ids.length) break; }
        known.set(id, (one = { geo: target, points, walls }));
        m = [1, 0, 0, 1, 0, 0];
      }
    }
    const w = one!.walls;
    for (let i = 0; i < w.length; i += 2) out.push((m[0]! * w[i]! + m[2]! * w[i + 1]! + m[4]!) / unit, (m[1]! * w[i]! + m[3]! * w[i + 1]! + m[5]!) / unit);
  }
  return Float32Array.from(out.length > MOST_WALLS * 4 ? out.slice(0, MOST_WALLS * 4) : out);
}
/** Regions as stretches (from, to), outlines one way round and holes the other. */
function stretchesOf(regions: readonly (readonly (readonly P[])[])[]): number[] {
  const out: number[] = [];
  for (const region of regions) region.forEach((ring, k) => {
    const area = ring.reduce((a, q, i) => { const n = ring[(i + 1) % ring.length]!; return a + q[0] * n[1] - n[0] * q[1]; }, 0);
    const way = area > 0 === (k === 0) ? ring : [...ring].reverse();
    way.forEach((q, i) => { const n = way[(i + 1) % way.length]!; out.push(q[0], q[1], n[0], n[1]); });
  });
  return out;
}
/** The move (a, b, c, d, e, f) that takes some points to others, or null when they are not the same ones moved. */
export function moveOf(from: readonly number[], to: readonly number[]): [number, number, number, number, number, number] | null {
  const n = from.length / 2;
  if (!n || to.length !== from.length) return null;
  let fx = 0, fy = 0, tx = 0, ty = 0;
  for (let i = 0; i < n; i++) { fx += from[i * 2]! / n; fy += from[i * 2 + 1]! / n; tx += to[i * 2]! / n; ty += to[i * 2 + 1]! / n; }
  let xx = 0, xy = 0, yy = 0, ax = 0, ay = 0, bx = 0, by = 0;
  for (let i = 0; i < n; i++) {
    const x = from[i * 2]! - fx, y = from[i * 2 + 1]! - fy, u = to[i * 2]! - tx, v = to[i * 2 + 1]! - ty;
    xx += x * x; xy += x * y; yy += y * y; ax += u * x; ay += u * y; bx += v * x; by += v * y;
  }
  const det = xx * yy - xy * xy;
  if (!(det > 1e-9 * (xx + yy) ** 2)) return null;
  const a = (ax * yy - ay * xy) / det, c = (ay * xx - ax * xy) / det, b = (bx * yy - by * xy) / det, d = (by * xx - bx * xy) / det;
  const e = tx - a * fx - c * fy, f = ty - b * fx - d * fy, near = Math.max(0.05, Math.sqrt((xx + yy) / n) * 2e-3);
  // (Mirrored or gone flat, its outline would run the other way round.)
  if (a * d - b * c < 1e-6) return null;
  for (let i = 0; i < n; i++) { const x = from[i * 2]!, y = from[i * 2 + 1]!; if (Math.hypot(a * x + c * y + e - to[i * 2]!, b * x + d * y + f - to[i * 2 + 1]!) > near) return null; }
  return [a, b, c, d, e, f];
}

function worldOf(kinds: readonly Kind[], planes: [number, number, number][], p: Settings, ctx: ModifierContext): { world: FallWorld; homes: Float32Array[] } {
  const count = kinds.reduce((n, kind) => n + kind.count, 0);
  const reaches = kinds.map(({ body }) => { let reach = 0; for (let i = 0; i < body.discs.length; i += 4) reach = Math.max(reach, Math.hypot(body.discs[i]!, body.discs[i + 1]!) + body.discs[i + 3]!); return reach; });
  // The world's unit: a copy's usual size.
  let usual = 0;
  kinds.forEach(({ placed, count: n }, k) => { for (let i = 0; i < n; i++) usual += (reaches[k]! * 2 * Math.sqrt(Math.abs(placed[i * 6]! * placed[i * 6 + 3]! - placed[i * 6 + 1]! * placed[i * 6 + 2]!))) / count; });
  const unit = usual || 1, size = Math.max(ctx.bounds.width, ctx.bounds.height) || 1;
  const starts = new Float32Array(count * 12), linear = new Float32Array(count * 4), kindOf = new Uint32Array(count), homes: Float32Array[] = [];
  let at = 0;
  const made = kinds.map(({ body, placed, count: n }, k) => {
    const home = new Float32Array(n * 2), offset = at;
    for (let i = 0; i < n; i++, at++) {
      const [a, b, c, d, e, f] = placed.subarray(i * 6, i * 6 + 6) as unknown as [number, number, number, number, number, number];
      const x = a * body.centre[0] + c * body.centre[1] + e, y = b * body.centre[0] + d * body.centre[1] + f;
      home.set([x, y], i * 2);
      kindOf[at] = k;
      linear.set([a, b, c, d], at * 4);
      starts.set([1, 0, 0, 0, 1, 0, 0, 0, 1, x / unit, y / unit, 0], at * 12);
    }
    homes.push(home);
    return { centre: [0, 0, 0] as [number, number, number], half: [reaches[k]!, reaches[k]!, 0] as [number, number, number], count: n, offset, spheres: body.discs.map((v) => v / unit), turning: body.turning / (unit * unit) };
  });
  return {
    homes,
    world: { like: '', unit, size, kindOf, starts, linear, room: null, planes: planes.map(([x, y, w]) => [x, y, 0, w / unit]), kinds: made, collisions: p.collisions, friction: p.friction, bounce: p.bounce, settle: p.settle },
  };
}
