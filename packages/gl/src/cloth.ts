// Cloth: the sheet a drawing is printed on (filters.ts paints the drawing's picture on it). A grid of points in
// three dimensions (x, y in the document, z towards the viewer) stepped by compute shaders: position-based dynamics
// with many small steps, each solving every link once. Links are solved by colours (those solved at once share no
// point), so they write in place. No point may get further from where it hangs than the cloth is long, which keeps
// it from stretching however large it is.
import type { FilterStep, WindSpec } from '@svertik/engine';
import { Fn, If, Loop, atomicAdd, atomicLoad, atomicStore, attribute, clamp, cross, dot, float, floor, instanceIndex, instancedArray, int, ivec3, length, max, min, mix, normalize, pow, select, uint, uniform, uniformArray, varying, vec2, vec3, vec4 } from 'three/tsl';
import { BufferGeometry, Float32BufferAttribute, Vector2, Vector3, Vector4 } from 'three';
import { noiseNode, type NoiseTables } from './deform';
import { airNode, airUniforms, setAir } from './air';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
/** (TSL's types take whole numbers for something else.) */
const least: (a: N, b: N) => N = min as N, most: (a: N, b: N) => N = max as N;

/** Steps go by fours: the wind, the bodies and the clock move once for each four. */
const SMALL = 4;
const TICK = 1 / 120;
const STEP = TICK / SMALL;
/** The longest catch-up (a seek starts again, this long before). */
const MAX_ADVANCE = 1.5;
const WARMUP = 2.5;
export const MAX_BODIES = 24;
/** Pieces each cell is drawn with, along each side (on the smooth surface through the points). */
const PIECES = 3;
/** Its points by place, to find those of another fold nearby: how many places (a power of two), and points in each. */
const PLACES = 8192;
const ROOM = 8;

const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const unit = (v: unknown, fallback = 0) => Math.max(0, Math.min(1, num(v, fallback)));

/** How many points the sheet has each way: Detail cells along its longer side, about square. */
export function gridOf(s: FilterStep): { nx: number; ny: number } {
  const w = Math.hypot(...s.sheet!.across), h = Math.hypot(...s.sheet!.down), detail = Math.max(4, Math.min(96, Math.round(num(s.params.detail, 56))));
  const longest = Math.max(w, h, 1e-6);
  return { nx: Math.max(4, Math.round((w / longest) * detail)) + 1, ny: Math.max(4, Math.round((h / longest) * detail)) + 1 };
}

/**
 * The pleats of a gathered edge: for each of `n` points along it, how far along the edge as drawn it is (0–1,
 * drawn together about the middle) and how far out (in lengths of the edge), as a wave exactly as long as the edge
 * (below one pleat: a single swell).
 */
export function pleat(n: number, gather: number, pleats: number): [number, number][] {
  const g = Math.max(0, Math.min(0.95, gather)), waves = pleats < 1 ? 0.5 : Math.min(Math.round(pleats), Math.max(1, Math.floor((n - 1) / 4)));
  if (g < 1e-4) return Array.from({ length: n }, (_, i) => [i / (n - 1), 0]);
  const width = 1 - g, fine = Math.max(256, waves * 64);
  const y = (x: number, a: number) => a * Math.sin(2 * Math.PI * waves * x);
  const run = (a: number) => {
    const at = [0];
    for (let i = 1; i <= fine; i++) at.push(at[i - 1]! + Math.hypot(width / fine, y(i / fine, a) - y((i - 1) / fine, a)));
    return at;
  };
  let low = 0, high = 1;
  for (let k = 0; k < 30; k++) { const mid = (low + high) / 2; if (run(mid)[fine]! < 1) low = mid; else high = mid; }
  const at = run(low);
  let k = 0;
  return Array.from({ length: n }, (_, i) => {
    const want = (i / (n - 1)) * at[fine]!;
    while (k < fine - 1 && at[k + 1]! < want) k++;
    const x = (k + (want - at[k]!) / Math.max(1e-9, at[k + 1]! - at[k]!)) / fine;
    return [(1 - width) / 2 + x * width, y(x, low)];
  });
}

/** The points it hangs from, as indices of the grid. */
export function heldPoints(hold: unknown, points: unknown, nx: number, ny: number): number[] {
  if (hold === 'top') return Array.from({ length: nx }, (_, i) => i);
  if (hold === 'left') return Array.from({ length: ny }, (_, j) => j * nx);
  if (hold === 'corners') return [0, nx - 1];
  if (hold !== 'points' || !Array.isArray(points)) return [];
  const on = (v: unknown, n: number) => Math.round(unit(v) * (n - 1));
  return [...new Set(points.filter(Array.isArray).map((q) => on(q[1], ny) * nx + on(q[0], nx)))];
}

export interface Cloth {
  nx: number; ny: number;
  /** Each point now; one small step ago; the air's push; where it hangs from. */
  pos: N; prev: N; push: N; held: N; home: N;
  u: Record<string, N>;
  from: Vector4[]; to: Vector4[];
  /** Four small steps of everything, in order. */
  tick: unknown[];
  time: number;
  started: string; heldKey: string; homeKey: string;
  /** Steps owed for this frame. */
  ticks: number;
  wind: WindSpec | null;
  tables: NoiseTables;
  dispose(): void;
}

export function createCloth(nx: number, ny: number, tables: NoiseTables): Cloth {
  const total = nx * ny;
  const pos: N = instancedArray(new Float32Array(total * 4), 'vec4'), prev: N = instancedArray(new Float32Array(total * 4), 'vec4');
  const push: N = instancedArray(new Float32Array(total * 4), 'vec4');
  // Where a point hangs from: the held point nearest to it, across and down the grid (x, y), and in which place (z);
  // w: 1 free, 0 held. And where each one is held (as gathered).
  const held: N = instancedArray(new Float32Array(total * 4), 'vec4'), home: N = instancedArray(new Float32Array(total * 4), 'vec4');
  const shift: N = instancedArray(new Float32Array(total * 4), 'vec4');
  const from = Array.from({ length: MAX_BODIES }, () => new Vector4()), to = Array.from({ length: MAX_BODIES }, () => new Vector4());
  const bodyFrom: N = uniformArray(from, 'vec4'), bodyTo: N = uniformArray(to, 'vec4');
  const u: Record<string, N> = {
    ...airUniforms(), time: uniform(0), catch: uniform(0), gravity: uniform(0), keep: uniform(1),
    /** A cell's sides. */
    cell: uniform(new Vector2(1, 1)), slack: uniform(1), tight: uniform(1), shear: uniform(0.2), bend: uniform(0.1),
    /** How thick the cloth is against itself. */
    thick: uniform(1),
    /** Whether anything holds it. */
    hangs: uniform(1),
    /** Bodies: how many, how far on their way they are (this step and the one before), friction; how deep their centre is (radii). */
    count: uniform(0), along: uniform(1), before: uniform(0), grip: uniform(0), deep: uniform(0), skin: uniform(0),
    // To draw it.
    origin: uniform(new Vector2()), across: uniform(new Vector2(1, 0)), down: uniform(new Vector2(0, 1)), size: uniform(1),
    lamp: uniform(new Vector3(0, 0, 1)), shade: uniform(0), shine: uniform(0), lens: uniform(0),
  };
  const at = (i: N, j: N): N => pos.element(j.mul(nx).add(i));
  const me = () => { const k: N = int(instanceIndex); return { k, i: k.mod(nx).toVar() as N, j: k.div(nx).toVar() as N }; };
  const noise = noiseNode(tables), blow = airNode(u, u.time, noise);

  // The air: it pushes a sheet across its face, hardly along it. (Its third direction, towards the viewer, is made
  // of eddies of its own: a flat sheet would never start to wave otherwise.)
  const breeze = Fn(() => {
    const { k, i, j } = me();
    const p: N = pos.element(k).xyz.toVar();
    const right: N = at(least(i.add(1), int(nx - 1)), j).xyz.sub(at(most(i.sub(1), int(0)), j).xyz);
    const below: N = at(i, least(j.add(1), int(ny - 1))).xyz.sub(at(i, most(j.sub(1), int(0))).xyz);
    const n: N = cross(right, below).toVar();
    n.divAssign(max(length(n), float(1e-9)));
    const speed: N = length(u.wind).toVar(), v: N = blow(p.xy).toVar();
    const q: N = p.xy.sub(u.wind.mul(u.time).mul(u.steady)).div(u.eddy).toVar();
    const deep: N = noise(q.x.add(41.7).add(u.time.mul(0.35)), q.y.add(p.z.div(u.eddy)).sub(17.3), u.row).mul(speed).mul(u.turbulence.mul(0.8).add(0.35));
    const rel: N = vec3(v, deep).sub(p.sub(prev.element(k).xyz).div(STEP)).toVar();
    const facing: N = n.mul(dot(rel, n));
    const a: N = facing.add(rel.sub(facing).mul(0.06)).mul(u.catch).toVar();
    // The cloth's own friction: each point goes a little with those around it, which takes away the creases one
    // cell wide (the links across two cells don't feel them) and leaves the folds.
    If(i.greaterThan(0).and(i.lessThan(nx - 1)).and(j.greaterThan(0)).and(j.lessThan(ny - 1)), () => {
      const here: N = vec3(0, 0, 0).toVar(), was: N = vec3(0, 0, 0).toVar();
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const n: N = j.add(dj).mul(nx).add(i.add(di));
        here.addAssign(pos.element(n).xyz.mul(0.25)); was.addAssign(prev.element(n).xyz.mul(0.25));
      }
      const off: N = here.sub(p).toVar();
      // (Only their speeds: pulling their places together, worked out once every few steps, feeds it and it never rests.)
      a.addAssign(off.sub(was.sub(prev.element(k).xyz)).mul(18 / STEP));
    });
    push.element(k).assign(vec4(a, 0));
  })().compute(total);

  const advance = Fn(() => {
    const { k } = me();
    const p: N = pos.element(k).toVar(), was: N = prev.element(k).toVar();
    // (What hardly moves comes to rest: below a few px a second it loses its speed much sooner.)
    const pace: N = length(p.xyz.sub(was.xyz)).div(STEP);
    const calm: N = (mix as N)(float(0.985), float(1), clamp(pace.div(25), 0, 1));
    const move: N = p.xyz.sub(was.xyz).mul(u.keep).mul(calm).add(push.element(k).xyz.add(vec3(0, u.gravity, 0)).mul(STEP * STEP)).toVar();
    // (No point crosses more than a cell in a small step.)
    const far: N = length(move), reach: N = u.cell.x.add(u.cell.y).mul(0.5);
    move.mulAssign(min(float(1), reach.div(max(far, float(1e-9)))));
    prev.element(k).assign(p);
    const free: N = held.element(k).w.greaterThan(0.5);
    pos.element(k).assign(vec4((select as N)(free, p.xyz.add(move), home.element(k).xyz), 1));
  })().compute(total);

  // Links from (i, j) to (i + di, j + dj), those of one colour at once. `only`: they push apart, never together (folds).
  const links = (di: number, dj: number, colour: number, strength: N) => {
    // Along x by groups of |di| when the link goes across (or leans), along y otherwise.
    const sideways = di !== 0, step = sideways ? Math.abs(di) : dj, span = sideways ? nx : ny, other = sideways ? ny : nx;
    const perRow = Math.ceil(span / (step * 2)) * step;
    return Fn(() => {
      const k: N = int(instanceIndex), r: N = k.mod(perRow).toVar();
      const a: N = r.div(step).mul(step * 2).add(r.mod(step)).add(colour * step).toVar(), b: N = k.div(perRow).toVar();
      // (A link that leans back starts at its right end.)
      const i0: N = sideways ? a : b, j0: N = (sideways ? b : a).toVar();
      const i1: N = i0.add(Math.abs(di)).toVar(), j1: N = j0.add(dj).toVar();
      If(i1.lessThan(nx).and(j1.lessThan(ny)), () => {
        const first: N = (di < 0 ? j0.mul(nx).add(i1) : j0.mul(nx).add(i0)).toVar(), second: N = (di < 0 ? j1.mul(nx).add(i0) : j1.mul(nx).add(i1)).toVar();
        const p: N = pos.element(first).toVar(), q: N = pos.element(second).toVar();
        const wp: N = held.element(first).w.toVar(), wq: N = held.element(second).w.toVar();
        const rest: N = length(vec2(u.cell.x.mul(Math.abs(di)), u.cell.y.mul(dj)));
        const d: N = q.xyz.sub(p.xyz).toVar(), far: N = max(length(d), float(1e-6)).toVar();
        const pull: N = d.mul(far.sub(rest).div(far).mul(strength).div(max(wp.add(wq), float(1)))).toVar();
        pos.element(first).assign(vec4(p.xyz.add(pull.mul(wp)), 1));
        pos.element(second).assign(vec4(q.xyz.sub(pull.mul(wq)), 1));
      });
    })().compute(perRow * other);
  };
  const solve = [
    ...[0, 1].map((c) => links(2, 0, c, u.bend)), ...[0, 1].map((c) => links(0, 2, c, u.bend)),
    ...[0, 1].map((c) => links(1, 1, c, u.shear)), ...[0, 1].map((c) => links(-1, 1, c, u.shear)),
    ...[0, 1].map((c) => links(1, 0, c, u.tight)), ...[0, 1].map((c) => links(0, 1, c, u.tight)),
  ];

  // No further from where it hangs than the cloth is long; and out of the bodies.
  const limit = Fn(() => {
    const { k, i, j } = me();
    const p: N = pos.element(k).xyz.toVar(), h: N = held.element(k).toVar();
    If(h.w.greaterThan(0.5), () => {
      If(u.hangs.greaterThan(0.5), () => {
        const hook: N = home.element(int(h.z)).xyz.toVar();
        const longest: N = length(vec2(float(i).sub(h.x), float(j).sub(h.y)).mul(u.cell)).mul(u.slack).toVar();
        const d: N = p.sub(hook).toVar(), far: N = length(d).toVar();
        If(far.greaterThan(longest), () => { p.assign(hook.add(d.mul(longest.div(max(far, float(1e-9)))))); });
      });
      Loop({ start: int(0), end: int(u.count), type: 'int', condition: '<' }, ({ i: b }: { i: N }) => {
        const f: N = bodyFrom.element(b).toVar(), t: N = bodyTo.element(b).toVar(), body: N = (mix as N)(f, t, u.along).toVar();
        const r: N = body.w.add(u.skin).toVar(), centre: N = vec3(body.xy, body.w.mul(u.deep)).toVar();
        const d: N = p.sub(centre).toVar(), far: N = length(d).toVar();
        If(far.lessThan(r).and(body.w.greaterThan(0)), () => {
          const n: N = select(far.greaterThan(1e-6), d.div(max(far, float(1e-6))), vec3(0, 0, 1)).toVar();
          p.assign(centre.add(n.mul(r)));
          // Carried along with the body's skin: what it slides over it is taken away, as much as Friction.
          const was: N = prev.element(k).xyz.toVar();
          const slide: N = p.sub(was).sub(vec3(t.xy.sub(f.xy).mul(u.along.sub(u.before).div(SMALL)), 0)).toVar();
          slide.subAssign(n.mul(dot(slide, n)));
          prev.element(k).assign(vec4(was.add(slide.mul(u.grip)), 1));
        });
      });
      pos.element(k).assign(vec4(p, 1));
    });
  })().compute(total);

  // The cloth against itself: each point is put in the place where it is (a hash of its cube of space), and then
  // pushed away from the points nearby that aren't its neighbours in the cloth, half the way each.
  const filled: N = (instancedArray(PLACES, 'uint') as N).toAtomic(), room: N = instancedArray(PLACES * ROOM, 'uint');
  const cube = (p: N): N => (floor(p.div(u.thick)) as N).toInt();
  const placeOf = (c: N): N => {
    const h: N = uint(c.x).mul(uint(73856093)).bitXor(uint(c.y).mul(uint(19349663))).bitXor(uint(c.z).mul(uint(83492791)));
    return int(h.bitAnd(uint(PLACES - 1)));
  };
  const empty = Fn(() => { atomicStore(filled.element(instanceIndex), uint(0)); })().compute(PLACES);
  const sort = Fn(() => {
    const where: N = placeOf(cube(pos.element(instanceIndex).xyz)).toVar();
    const slot: N = (atomicAdd as N)(filled.element(where), uint(1)).toVar();
    If(slot.lessThan(uint(ROOM)), () => { room.element(where.mul(ROOM).add(int(slot))).assign(uint(instanceIndex)); });
  })().compute(total);
  const apart = Fn(() => {
    const { k, i, j } = me();
    const p: N = pos.element(k).xyz.toVar(), c: N = cube(p).toVar(), sum: N = vec3(0, 0, 0).toVar(), hits: N = float(0).toVar();
    const mine: N = p.sub(prev.element(k).xyz).toVar();
    Loop({ start: int(0), end: int(27), type: 'int', condition: '<' }, ({ i: n }: { i: N }) => {
      const where: N = placeOf(c.add((ivec3 as N)(n.mod(3), n.div(3).mod(3), n.div(9)).sub(int(1)))).toVar();
      const many: N = least(int((atomicLoad as N)(filled.element(where))), int(ROOM)).toVar();
      Loop({ start: int(0), end: many, type: 'int', condition: '<', name: 'slot' } as never, ({ slot }: N) => {
        const o: N = int(room.element(where.mul(ROOM).add(slot))).toVar();
        // (Neighbours in the cloth are kept apart by their links.)
        const near: N = o.mod(nx).sub(i).abs().lessThan(3).and(o.div(nx).sub(j).abs().lessThan(3));
        If(near.not(), () => {
          const d: N = p.sub(pos.element(o).xyz).toVar(), far: N = length(d).toVar();
          If(far.lessThan(u.thick).and(far.greaterThan(1e-4)), () => {
            sum.addAssign(d.mul(u.thick.sub(far).div(far).mul(0.25)));
            // They rub: each takes a little of the other's way.
            sum.addAssign(pos.element(o).xyz.sub(prev.element(o).xyz).sub(mine).mul(0.1));
            hits.addAssign(1);
          });
        });
      });
    });
    // (Kept apart from the places until all have looked.)
    shift.element(k).assign(vec4(sum.div(max(hits, float(1))).mul(min(hits, float(1.5))), 0));
  })().compute(total);
  const part = Fn(() => {
    const { k } = me();
    const free: N = held.element(k).w, move: N = shift.element(k).xyz.mul(free).toVar();
    pos.element(k).assign(vec4(pos.element(k).xyz.add(move), 1));
    // (Without a kick: where it was moves along, and what it was doing calms down while it touches.)
    const was: N = prev.element(k).xyz.add(move).toVar(), now: N = pos.element(k).xyz;
    prev.element(k).assign(vec4((mix as N)(was, now, (select as N)(length(move).greaterThan(1e-5), float(0.12), float(0))), 1));
  })().compute(total);

  const tick: unknown[] = [empty, sort, apart, part, breeze];
  for (let k = 0; k < SMALL; k++) tick.push(advance, ...solve, limit);
  const nodes = [empty, sort, apart, part, breeze, advance, limit, ...solve] as N[];
  return {
    nx, ny, pos, prev, push, held, home, u, from, to, tick, time: 0, started: '', heldKey: '', homeKey: '', ticks: 0, wind: null, tables,
    dispose() { for (const node of nodes) node.dispose?.(); for (const b of [pos, prev, push, held, home, shift, filled, room]) b.value?.dispose?.(); },
  };
}

const write = (buffer: N, data: Float32Array) => { (buffer.value.array as Float32Array).set(data); buffer.value.needsUpdate = true; };

/** This frame's values, and how many steps it owes; started again when it is new or time went back or jumped. */
export function updateCloth(cloth: Cloth, s: FilterStep, tables: NoiseTables): void {
  const { nx, ny, u } = cloth, p = s.params, sheet = s.sheet!;
  const wide = Math.max(1e-3, Math.hypot(...sheet.across)), high = Math.max(1e-3, Math.hypot(...sheet.down)), size = Math.max(wide, high);
  const hold = p.hold, total = nx * ny;
  const heldKey = `${hold}|${JSON.stringify(hold === 'points' ? p.points : 0)}`;
  if (cloth.heldKey !== heldKey) {
    const hooks = heldPoints(hold, p.points, nx, ny), data = new Float32Array(total * 4), on = new Set(hooks);
    for (let k = 0; k < total; k++) {
      const i = k % nx, j = Math.floor(k / nx);
      let best = -1, near = Infinity;
      for (const hook of hooks) {
        const d = Math.hypot(((hook % nx) - i) * (wide / (nx - 1)), (Math.floor(hook / nx) - j) * (high / (ny - 1)));
        if (d < near) { near = d; best = hook; }
      }
      data.set([best < 0 ? 0 : best % nx, best < 0 ? 0 : Math.floor(best / nx), Math.max(0, best), on.has(k) ? 0 : 1], k * 4);
    }
    write(cloth.held, data);
    u.hangs!.value = hooks.length ? 1 : 0;
    cloth.heldKey = heldKey;
  }
  // Where everything is as gathered, before gravity: what is held stays there; a new sheet starts there.
  const gather = hold === 'points' || hold === 'none' ? 0 : unit(p.gather, 0.2);
  const homeKey = `${hold}|${gather}|${p.pleats}|${[...sheet.at, ...sheet.across, ...sheet.down].join()}`;
  if (cloth.homeKey !== homeKey) {
    const data = cloth.home.value.array as Float32Array, down = hold === 'left';
    // (From its corners it isn't pleated: it swells towards the viewer, and folds as it falls.)
    const rail = pleat(down ? ny : nx, gather, hold === 'corners' ? 0.5 : num(p.pleats, 7));
    for (let k = 0; k < total; k++) {
      const i = k % nx, j = Math.floor(k / nx);
      const [along, out] = rail[down ? j : i]!;
      const fx = down ? i / (nx - 1) : along, fy = down ? along : j / (ny - 1);
      data[k * 4] = sheet.at[0] + sheet.across[0] * fx + sheet.down[0] * fy;
      data[k * 4 + 1] = sheet.at[1] + sheet.across[1] * fx + sheet.down[1] * fy;
      data[k * 4 + 2] = out * (down ? high : wide);
      data[k * 4 + 3] = 1;
    }
    cloth.home.value.needsUpdate = true;
    cloth.homeKey = homeKey;
  }
  (u.cell!.value as Vector2).set(wide / (nx - 1), high / (ny - 1));
  (u.origin!.value as Vector2).set(...(sheet.at as [number, number]));
  (u.across!.value as Vector2).set(...(sheet.across as [number, number]));
  (u.down!.value as Vector2).set(...(sheet.down as [number, number]));
  u.thick!.value = Math.max(wide / (nx - 1), high / (ny - 1));
  u.size!.value = size;
  const stretch = unit(p.stretch), stiff = unit(p.stiffness, 0.3);
  u.slack!.value = 1.005 + stretch;
  u.tight!.value = 1 - 0.97 * Math.sqrt(stretch);
  u.shear!.value = 0.08 + 0.5 * stiff;
  u.bend!.value = 0.004 + 0.6 * stiff ** 2.5;
  u.gravity!.value = num(p.gravity, 900);
  u.keep!.value = Math.exp(-Math.max(0, num(p.damping, 0.8)) * STEP);
  u.deep!.value = 2 * unit(p.press, 0.4) - 1;
  u.grip!.value = unit(p.friction, 0.3);
  u.skin!.value = (size / Math.max(nx, ny)) * 0.35;
  const turn = (num(p.light, -130) * Math.PI) / 180;
  (u.lamp!.value as Vector3).set(Math.cos(turn) * 0.64, Math.sin(turn) * 0.64, 0.768);
  u.shade!.value = unit(p.shade, 0.7); u.shine!.value = unit(p.shine, 0.2); u.lens!.value = unit(p.perspective, 0.4);

  const time = Math.max(0, num(p.time)), started = `${hold}|${JSON.stringify(hold === 'points' ? p.points : 0)}`;
  const bodies = (s.bodies ?? []).slice(0, MAX_BODIES);
  const fresh = cloth.started !== started || time < cloth.time - TICK || time - cloth.time > MAX_ADVANCE;
  if (fresh) {
    const start = cloth.home.value.array as Float32Array;
    write(cloth.pos, start); write(cloth.prev, start);
    cloth.started = started;
    cloth.time = Math.max(0, time - WARMUP);
  }
  // (A body that wasn't there before comes in where it is.)
  const had = fresh ? 0 : (u.count!.value as number);
  bodies.forEach((b, k) => {
    if (k >= had) cloth.from[k]!.set(b[0], b[1], 0, b[2]); else cloth.from[k]!.copy(cloth.to[k]!);
    cloth.to[k]!.set(b[0], b[1], 0, b[2]);
  });
  u.count!.value = bodies.length;
  cloth.wind = s.wind ?? null;
  u.catch!.value = setAir(u, cloth.wind, tables);
  cloth.ticks = Math.max(0, Math.floor((time - cloth.time) / TICK + 1e-6));
  // (Owed less than a step: the bodies wait where they were, to move with the next one.)
  if (!cloth.ticks) bodies.forEach((_, k) => cloth.to[k]!.copy(cloth.from[k]!));
}

/** Runs what it owes (`compute`: the renderer's, which takes a list in one go). */
export function stepCloth(cloth: Cloth, compute: (nodes: unknown) => void): void {
  for (let k = 1; k <= cloth.ticks; k++) {
    cloth.time += TICK;
    cloth.u.time!.value = cloth.time;
    cloth.u.along!.value = k / cloth.ticks;
    cloth.u.before!.value = (k - 1) / cloth.ticks;
    compute(cloth.tick);
  }
  cloth.ticks = 0;
}

/** The sheet as drawn: PIECES × PIECES squares a cell. `position`: where in the grid (in cells). */
export function clothGeometry(nx: number, ny: number): BufferGeometry {
  const w = (nx - 1) * PIECES, h = (ny - 1) * PIECES;
  const position = new Float32Array((w + 1) * (h + 1) * 3), index: number[] = [];
  for (let j = 0; j <= h; j++) for (let i = 0; i <= w; i++) position.set([i / PIECES, j / PIECES, 0], (j * (w + 1) + i) * 3);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const a = j * (w + 1) + i; index.push(a, a + 1, a + w + 1, a + 1, a + w + 2, a + w + 1); }
  const out = new BufferGeometry();
  out.setAttribute('position', new Float32BufferAttribute(position, 3));
  out.setIndex(index);
  return out;
}

/** What counts as opaque (its opacity, 0–1). */
const SOLID = 0.99;

/**
 * The sheet's corners and its colours, in two goes: `solid`, what is opaque, which hides what lies behind; then
 * `soft`, the rest (the drawing's smoothed edges, what is translucent), laid over it and hiding nothing: the edge of
 * a fold would otherwise keep the fold behind from being painted, and leave a dark line. `picture`: the drawing's colour at a place of the document; `place`: a place
 * of the document and a depth (0 near – 1 far) on the target.
 */
export function clothNodes(cloth: Cloth, picture: (place: N) => N, place: (p: N, z: N) => N): { position: N; solid: N; soft: N } {
  const { nx, ny, pos, u } = cloth;
  // The surface through the points (a cubic B-spline, 4 × 4 of them), and its slopes: it smooths
  // the small creases from one point to the next, which are the grid's and not the cloth's.
  const weights = (t: N): N[] => {
    const t2: N = t.mul(t), t3: N = t2.mul(t), o: N = float(1).sub(t);
    return [o.mul(o).mul(o).div(6), t3.mul(3).sub(t2.mul(6)).add(4).div(6), t3.mul(-3).add(t2.mul(3)).add(t.mul(3)).add(1).div(6), t3.div(6)];
  };
  const slopes = (t: N): N[] => {
    const t2: N = t.mul(t), o: N = float(1).sub(t);
    return [o.mul(o).mul(-0.5), t2.mul(1.5).sub(t.mul(2)), t2.mul(-1.5).add(t).add(0.5), t2.mul(0.5)];
  };
  const normal: N = varying(vec3(0, 0, 1), 'clothNormal'), dip: N = varying(float(0), 'clothDip'), where: N = varying(vec2(0, 0), 'clothPlace');
  const position = Fn(() => {
    const g: N = (attribute('position', 'vec3') as N).xy.toVar();
    const i: N = int(min(floor(g.x), float(nx - 2))).toVar(), j: N = int(min(floor(g.y), float(ny - 2))).toVar();
    const tx: N = g.x.sub(float(i)).toVar(), ty: N = g.y.sub(float(j)).toVar();
    const wx = weights(tx), wy = weights(ty), sx = slopes(tx), sy = slopes(ty);
    const p: N = vec3(0, 0, 0).toVar(), du: N = vec3(0, 0, 0).toVar(), dv: N = vec3(0, 0, 0).toVar();
    const get = (a: N, b: N): N => pos.element(b.clamp(0, ny - 1).mul(nx).add(a.clamp(0, nx - 1))).xyz;
    // (Past an edge, straight on: the surface ends where the cloth does.)
    const row4 = (b: N, c: N): N => {
      const before: N = get(c.sub(1), b), p0: N = get(c, b).toVar(), p1: N = get(c.add(1), b).toVar(), after: N = get(c.add(2), b);
      return [(select as N)(c.lessThan(1), p0.mul(2).sub(p1), before).toVar(), p0, p1, (select as N)(c.greaterThan(nx - 3), p1.mul(2).sub(p0), after).toVar()];
    };
    const rows = [row4(j.sub(1), i), row4(j, i), row4(j.add(1), i), row4(j.add(2), i)];
    for (let a = 0; a < 4; a++) {
      rows[0][a] = (select as N)(j.lessThan(1), rows[1][a].mul(2).sub(rows[2][a]), rows[0][a]).toVar();
      rows[3][a] = (select as N)(j.greaterThan(ny - 3), rows[2][a].mul(2).sub(rows[1][a]), rows[3][a]).toVar();
    }
    for (let b = 0; b < 4; b++) {
      const row: N = vec3(0, 0, 0).toVar(), rise: N = vec3(0, 0, 0).toVar();
      for (let a = 0; a < 4; a++) {
        const q: N = rows[b][a];
        row.addAssign(q.mul(wx[a])); rise.addAssign(q.mul(sx[a]));
      }
      p.addAssign(row.mul(wy[b])); du.addAssign(rise.mul(wy[b])); dv.addAssign(row.mul(sy[b]));
    }
    normal.assign(cross(du, dv));
    // How deep it lies between the folds around it (in cells): where little light gets.
    const R = 3;
    const around: N = get(i.add(R), j).z.add(get(i.sub(R), j).z).add(get(i, j.add(R)).z).add(get(i, j.sub(R)).z).mul(0.25);
    dip.assign(around.sub(p.z).div(u.cell.x.add(u.cell.y).mul(R / 2)));
    where.assign(u.origin.add(u.across.mul(g.x.div(nx - 1))).add(u.down.mul(g.y.div(ny - 1))));
    // Seen from in front of the middle of the drawing: what comes out is larger.
    const middle: N = u.origin.add(u.across.mul(0.5)).add(u.down.mul(0.5));
    const eye: N = u.size.mul(2.2);
    const grow: N = eye.div(max(eye.sub(p.z.mul(u.lens)), eye.mul(0.2)));
    return place(middle.add(p.xy.sub(middle).mul(grow)), clamp(float(0.5).sub(p.z.div(u.size.mul(6))), 0.001, 0.999));
  })();
  const color = (solid: boolean): N => Fn(() => {
    const ink: N = picture(where).toVar();
    (solid ? ink.a.lessThan(SOLID) : ink.a.lessThan(0.004).or(ink.a.greaterThanEqual(SOLID))).discard();
    const n: N = normalize(normal).toVar();
    const behind: N = n.z.lessThan(0).toVar();
    n.assign(select(behind, n.negate(), n));
    const lit: N = max(dot(n, u.lamp), float(0)).toVar();
    // Flat cloth keeps its colours: slopes away from the light darken them, those towards it lift them a little.
    const day: N = lit.div(u.lamp.z).toVar();
    const tone: N = mix(float(0.22), float(1), min(day, float(1))).add(max(day.sub(1), float(0)).mul(0.35)).toVar();
    tone.mulAssign(float(1).sub(clamp(dip.mul(0.75), 0, 0.6)));
    tone.mulAssign(select(behind, float(0.8), float(1)));
    const half: N = normalize(u.lamp.add(vec3(0, 0, 1)));
    const gleam: N = pow(max(dot(n, half), float(0)), float(28)).sub(pow(half.z, float(28))).max(0).mul(u.shine);
    const rgb: N = ink.xyz.mul(mix(float(1), tone, u.shade)).add(ink.a.mul(gleam)).clamp(0, 1);
    return vec4(min(rgb, vec3(ink.a, ink.a, ink.a)), ink.a);
  })();
  return { position, solid: color(true), soft: color(false) };
}
