// What still has to be done to a solid's points (SolidBatch.bends), worked out in the vertex shader as the engine's bendsMove does.
import { LAYER_SHIFT, MOST_CUTS, MOST_LAMPS, NOISE_GAIN, type Lamp, type SolidBend } from '@svertik/engine';
import { DataTexture, FloatType, NearestFilter, RGBAFormat } from 'three';
import { abs, ceil, cos, cross, Fn, mat3, dot, exp, float, floor, int, ivec2, length, Loop, max, min, mix, normalize, select, sin, step, texture, uint, vec3 } from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** The bends a shader does, for its key: their kinds, and how many layers each noise has. */
export const bendLook = (bends: readonly SolidBend[] | undefined): string => (bends?.length ? `~${bends.map((b) => b.type === 'noise' ? `noise${b.values[7]}` : b.type).join('~')}` : '');
/** Reads that key back. */
const bendsOf = (look: string): { type: SolidBend['type']; layers: number }[] => look.split('~').slice(1).map((name) => ({ type: name.replace(/\d+$/, '') as SolidBend['type'], layers: Number(name.match(/\d+$/)?.[0] ?? 0) }));

/** The planes of the chisels drawn: a row each, the one unused for longest giving its own to a new one. */
const ROWS = 256;
let planes: DataTexture | null = null;
const rows = new Map<readonly number[], number>();
const planesTexture = (): DataTexture => {
  if (!planes) { planes = new DataTexture(new Float32Array(MOST_CUTS * ROWS * 4), MOST_CUTS, ROWS, RGBAFormat, FloatType); planes.magFilter = planes.minFilter = NearestFilter; planes.needsUpdate = true; }
  return planes;
};
function rowOf(own: readonly number[]): number {
  let row = rows.get(own);
  if (row !== undefined) rows.delete(own);
  else {
    const oldest = rows.size >= ROWS ? rows.entries().next().value! : null;
    row = oldest ? oldest[1] : rows.size;
    if (oldest) rows.delete(oldest[0]);
    const held = planesTexture();
    (held.image.data as Float32Array).set(own, row * MOST_CUTS * 4);
    held.needsUpdate = true;
  }
  rows.set(own, row);
  return row;
}
/** A bend's eight numbers as its shader reads them (a chisel's third: the row of its planes). */
export const bendValues = ({ values, planes: own }: SolidBend): number[] => (own ? [values[0]!, values[1]!, rowOf(own), 0, 0, 0, 0, 0] : values);

const constant = (n: number): N => uint(n >>> 0);
/** Three gradient noises in space at once (solidbend.ts, noise3). */
const noise3: (q: N, seed: N) => N = (Fn(([q, seed]: [N, N]) => {
  const base: N = floor(q).toVar(), at: N = q.sub(base).toVar(), t: N = at.mul(at).mul(at).mul(at.mul(at.mul(6).sub(15)).add(10)).toVar();
  const salt: N = seed.mul(constant(0x165667b1)), sum: N = vec3(0, 0, 0).toVar();
  for (let i = 0; i < 8; i++) {
    const p = i & 1, r = (i >> 1) & 1, s = i >> 2, whole = (n: N, by: number): N => uint(int(n).add(int(by)));
    const h: N = whole(base.x, p).mul(constant(0x8da6b343)).bitXor(whole(base.y, r).mul(constant(0xd8163841))).bitXor(whole(base.z, s).mul(constant(0xcb1ab31f))).bitXor(salt).toVar();
    h.assign(h.bitXor(h.shiftRight(uint(15))).mul(constant(0x2c1b3c6d)));
    h.assign(h.bitXor(h.shiftRight(uint(12))).mul(constant(0x297a2d39)));
    h.assign(h.bitXor(h.shiftRight(uint(15))));
    const k: N = (p ? t.x : t.x.oneMinus()).mul(r ? t.y : t.y.oneMinus()).mul(s ? t.z : t.z.oneMinus()).mul(NOISE_GAIN), d: N = at.sub(vec3(p, r, s)).toVar();
    const slope = (bit: number): N => float(h.shiftRight(uint(bit)).bitAnd(uint(7))).div(3.5).sub(1);
    sum.addAssign(vec3(...([0, 9, 18].map((b) => dot(vec3(slope(b), slope(b + 3), slope(b + 6)), d)) as [N, N, N])).mul(k));
  }
  return sum;
}) as N).setLayout({ name: 'solidNoise3', type: 'vec3', inputs: [{ name: 'q', type: 'vec3' }, { name: 'seed', type: 'uint' }] });

/** Presses a point flat by each plane of a chisel; `each`: told what way the plane it goes onto looks, when it does. */
function pressed(at: N, value: N, each?: (way: N, over: N) => void): void {
  const { x: count, y: depth, z: row } = value;
  Loop({ start: int(0), end: int(ceil(count)), type: 'int', condition: '<' } as never, ({ i }: { i: N }) => {
    const plane: N = (texture(planesTexture()) as N).load(ivec2(int(i), int(row))).toVar(), deep: N = length(plane.xyz).toVar(), way: N = plane.xyz.div(deep).toVar();
    const over: N = (dot(at, way) as N).sub(plane.w).add(depth.mul(deep).mul(min(1, count.sub(float(i))))).toVar();
    each?.(way, over);
    at.subAssign(way.mul(max(0, over)));
  });
}
/** Turns a point about an axis through the middle, more the further along it. */
function twisted(at: N, one: N, two: N): void {
  const v: N = at.sub(one.xyz).toVar(), along: N = dot(v, two.xyz).toVar(), turn: N = along.mul(one.w).toVar(), c: N = cos(turn).toVar();
  at.assign(one.xyz.add(v.mul(c)).add((cross(two.xyz, v) as N).mul(sin(turn))).add(two.xyz.mul(along.mul(c.oneMinus()))));
}
// The lights of each layer: a row of places and ranges and colours, two texels each.
const LAMP_ROWS = 32;
let lampRows: DataTexture | null = null;
const lampsKept = new Map<readonly Lamp[], number>();
const lampsTexture = (): DataTexture => {
  if (!lampRows) { lampRows = new DataTexture(new Float32Array(MOST_LAMPS * 2 * LAMP_ROWS * 4), MOST_LAMPS * 2, LAMP_ROWS, RGBAFormat, FloatType); lampRows.magFilter = lampRows.minFilter = NearestFilter; lampRows.needsUpdate = true; }
  return lampRows;
};
export function lampRow(own: readonly Lamp[]): number {
  let row = lampsKept.get(own);
  if (row !== undefined) lampsKept.delete(own);
  else {
    // (The row unused for longest: a frame has one per layer.)
    const oldest = lampsKept.size >= LAMP_ROWS ? lampsKept.entries().next().value! : null, held = lampsTexture();
    row = oldest ? oldest[1] : lampsKept.size;
    if (oldest) lampsKept.delete(oldest[0]);
    (held.image.data as Float32Array).set(own.flatMap((l) => [l.x, l.y, l.z, l.range, ...l.color, 0]), row * MOST_LAMPS * 8);
    held.needsUpdate = true;
  }
  lampsKept.set(own, row);
  return row;
}
/** Goes through a row's lights: `each` is given where one is, how far it reaches and its colour. */
export function eachLamp(row: N, count: N, each: (at: N, range: N, colour: N) => void): void {
  Loop({ start: int(0), end: int(count), type: 'int', condition: '<' } as never, ({ i }: { i: N }) => {
    const from = (k: number): N => (texture(lampsTexture()) as N).load(ivec2(int(i).mul(2).add(int(k)), int(row))), place: N = from(0).toVar(), colour: N = from(1).toVar();
    each(place.xyz, place.w, colour.xyz);
  });
}
/** Bends a point along one axis into an arc, its ends going one way. */
function arched(at: N, one: N, two: N): void {
  const axis: N = max(0, abs(vec3(two.w).sub(vec3(0, 1, 2))).oneMinus()).toVar(), v: N = at.sub(one.xyz).toVar(), along: N = dot(v, axis).toVar(), side: N = dot(v, two.xyz).toVar();
  const turn: N = along.mul(one.w).toVar(), half: N = sin(turn.mul(0.5)).toVar(), from: N = one.w.reciprocal().sub(side).toVar();
  at.addAssign(axis.mul(from.mul(sin(turn)).sub(along)).add(two.xyz.mul(half.mul(half).mul(2).mul(from))));
}
/** Narrows a point towards the axis, more the further along it. */
function tapered(at: N, one: N, two: N): void {
  const axis: N = max(0, abs(vec3(two.w).sub(vec3(0, 1, 2))).oneMinus()).toVar(), v: N = at.sub(one.xyz).toVar();
  const t: N = max(-0.01, min(1.01, (dot(at, axis) as N).sub(two.x).mul(two.y))).toVar(), f: N = max(0, one.w.mul(t).div(two.z.mul(t.oneMinus()).add(1)).oneMinus());
  at.assign(one.xyz.add(mix(v.mul(f), v, axis)));
}
/** Takes a point towards a ball round the middle, or away from it. */
function balled(at: N, one: N, two: N): void {
  const v: N = at.sub(one.xyz).toVar();
  at.assign(one.xyz.add(v.mul(max(0, one.w.div(max(length(v), 1e-3)).sub(1).mul(two.x).add(1)))));
}
/** Which of its numbers counts along an axis (0–2), as a vector. */
const axisOf = (k: N): N => max(0, abs(vec3(k).sub(vec3(0, 1, 2))).oneMinus());
/** Sways a point to one side, as a wave that runs along an axis. */
function waved(at: N, one: N, two: N): void {
  at.addAssign(two.xyz.mul(one.x.mul(sin((dot(at, axisOf(two.w)) as N).mul(one.y).add(one.z)))));
}
/** Raises and lowers a point along an axis, in rings round it that fade. */
function rippled(at: N, one: N, two: N): void {
  const axis: N = axisOf(two.w).toVar(), r: N = length(at.sub(one.xyz).mul(axis.oneMinus())).toVar();
  at.addAssign(axis.mul(one.w.mul(sin(r.mul(two.x).sub(two.y))).mul(exp(r.mul(two.z).negate()))));
}
function noised(at: N, one: N, two: N, layers: number): void {
  const seed: N = uint(two.z), q: N = at.sub(one.xyz).mul(one.w).add(vec3(two.y, 0, 0)).toVar(), amount: N = two.x;
  for (let i = 0; i < layers; i++) {
    at.addAssign(noise3(q, seed).mul(amount).mul(0.5 ** i));
    if (i + 1 < layers) q.assign(q.mul(2).add(vec3(...LAYER_SHIFT)));
  }
}

/** What a bend that turns the solid (no small matter for its cuts, as a noise is) does to a point; null for the others. */
const turning = (type: SolidBend['type'], one: N, two: N): ((at: N) => void) | null => (type === 'twist' ? (at) => twisted(at, one, two) : type === 'bend' ? (at) => arched(at, one, two) : type === 'taper' ? (at) => tapered(at, one, two) : type === 'spherize' ? (at) => balled(at, one, two) : type === 'wave' ? (at) => waved(at, one, two) : type === 'ripple' ? (at) => rippled(at, one, two) : null);
/** A point and two beside it, `e` away along a surface that faces `n`. */
function beside(at: N, n: N, e: N): N[] {
  const side: N = mix(vec3(1, 0, 0), vec3(0, 1, 0), step(0.7, abs(n.x))), a: N = normalize(cross(n, side)).toVar(), b: N = cross(n, a);
  return [at, at.add(a.mul(e)), at.add(b.mul(e))].map((q: N) => q.toVar());
}
/** What way the surface through three such points faces; where a cut leaves a side no width, as it did. */
const facing = ([p, q, r]: N[], n: N, e: N): N => normalize((cross(q.sub(p), r.sub(p)) as N).div(e.mul(e)).add(n.mul(0.03)));

/**
 * The last chisel of a solid, whose edges are found at each pixel: where the point is and leans before it, the bends that
 * turn it after (worked out at the pixel too), and how much the noises after it lean it.
 */
export interface Cut { at: N; normal: N; after: N; value: N; size: N; turns: ((at: N) => void)[] }
/** A point and what way its surface faces there, after the bends of `look`; `values`: two vec4 for each. */
export function bent(look: string, values: readonly N[], point: N, normal: N, size: N): { at: N; normal: N; cut: Cut | null } {
  const bends = bendsOf(look), last = bends.reduce((found, { type }, b) => (type === 'chisel' ? b : found), -1);
  // (Columns: where it goes and what way it leans; the same before the last chisel, and how it would lean with no noise after it.)
  const [all, more] = [0, 1].map((which) => (Fn(() => {
    // (Where two points beside it along the surface go says how it leans now; where a cut leaves a side no width, it leans as it did.)
    const n: N = normalize(normal).toVar(), e: N = size.mul(0.004).toVar(), points = beside(point, n, e), leaning = (): N => facing(points, n, e).toVar();
    const kept: N[] = [];
    bends.forEach(({ type, layers }, k) => {
      // (After it, without the noises: what they add is the difference.)
      if (which && k > last && type === 'noise') return;
      if (which && k === last) kept.push(points[0].toVar(), leaning());
      for (const q of points) if (type === 'chisel') pressed(q, values[k * 2]!); else if (type !== 'noise') turning(type, values[k * 2]!, values[k * 2 + 1]!)!(q); else noised(q, values[k * 2]!, values[k * 2 + 1]!, layers);
    });
    return which ? mat3(kept[0], kept[1], leaning()) : mat3(points[0], leaning(), vec3(0, 0, 0));
  }) as N));
  const both: N = all!();
  if (last < 0) return { at: both.element(0), normal: both.element(1), cut: null };
  const before: N = more!();
  return { at: both.element(0), normal: both.element(1), cut: { at: before.element(0), normal: before.element(1), after: bends.slice(last + 1).some(({ type }) => type === 'noise') ? both.element(1).sub(before.element(2)) : null, value: values[last * 2]!, size, turns: bends.flatMap(({ type }, k) => (k > last ? turning(type, values[k * 2]!, values[k * 2 + 1]!) ?? [] : [])) } };
}

/** Where a point is after the first `count` of the bends of `look`. */
export function bentUpTo(look: string, values: readonly N[], point: N, count: number): N {
  const bends = bendsOf(look).slice(0, count);
  if (!bends.length) return point;
  return (Fn(() => {
    const q: N = vec3(point).toVar();
    bends.forEach(({ type, layers }, k) => { if (type === 'chisel') pressed(q, values[k * 2]!); else if (type === 'noise') noised(q, values[k * 2]!, values[k * 2 + 1]!, layers); else turning(type, values[k * 2]!, values[k * 2 + 1]!)!(q); });
    return q;
  }) as N)();
}

/** What way a chiselled solid leans at a pixel: as the last plane that cuts there, or as it did before (call it inside a Fn). */
export function cutNormal({ value, size, turns }: Cut, at: N, normal: N, after: N): N {
  const q: N = at.toVar(), n: N = normalize(normal).toVar();
  pressed(q, value, (way, over) => { n.assign(select(over.greaterThan(0), way, n)); });
  if (turns.length) {
    const e: N = size.mul(0.004).toVar(), points = beside(q, n, e);
    for (const turn of turns) points.forEach(turn);
    n.assign(facing(points, n, e));
  }
  return after ? n.add(after) : n;
}
