// Gravity on solids on the GPU: the engine's fall (modifiers/gravity3d.ts) as compute shaders, every body at once.
// Each body is a cluster of balls (one for a ball, a grid of them for anything else) that pushes on the floor, the
// room's walls and the other bodies' balls with springs (a discrete element method), and the sums of those pushes move
// and turn it. Each copy's three rows live in buffers that the solid's vertex shader reads as its copy rows
// (solids.ts), so nothing comes back to the CPU: the engine only says where they started.
import { tuning } from './tuning';
import { FALL_SOLIDS, inverseRows, type FallSpec, type FallWorld, type SolidField } from '@svertik/engine';
import { packField, readField } from './field';
import { Break, Fn, mix, vec2, If, Loop, cross, dot, float, instanceIndex, instancedArray, int, length, max, min, normalize, sqrt, uniform, uniformArray, vec3, vec4 } from 'three/tsl';
import { Vector3, Vector4 } from 'three';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** The simulation's step (the engine's), and the steps it is cut into: springs need short ones. */
const STEP = 1 / 60;
const SUB = 12;
const DT = STEP / SUB;
/** How fast a ball's spring swings (radians per second): a third of a radian a step keeps it steady. */
const W0 = 0.35 / DT;
/** Steps a frame takes at most while playing, the gap from which it is a jump instead, and a jump's steps at most. */
const LAG = 8;
const JUMP = 30;
const MAX_STEPS = 600;
/** Bodies' steps a frame takes when it may leave the rest for the next ones (`tuning.patient`): the GPU is never held for long. */
const PATIENT = 16_000;
/** Others a body looks at in a step, at most: those its reach may come to in that time. */
const NEAR = 40;
/** Stretches of the Solids' outlines a flat fall takes. */
export const MOST_WALLS = 1024;
/** How fast a Solid pushes out what it has deep inside it (units a second): it isn't thrown. */
const EASE_OUT = 3;
/** Bodies drawn into each other: how much speed a push between them gives at most in a step (units a second), and how deep (of a ball) they still are so. */
const NUDGE = 0.5, INTO = 0.1;
/** Pulled to an object, bodies lose this much of their speed a second: they gather round it instead of swinging past for ever. */
const AIR = 0.4;
/** Places each solid in the way takes in their buffer: how it stands and its field's box (readField), and how fast each place of it goes. */
const SOLID_ROWS = 9;
/** Planes of the room: the floor, four walls and the ceiling. */
const PLANES = 6;
/** Bodies spinning down by this much a second, as air would slow them. */
const SPIN_DRAG = 0.3;

export interface Fall {
  key: string;
  world: FallWorld;
  bodies: number;
  parts: number;
  /** Per solid: its copies' rows, the buffers its mesh reads as `copy0`…`copy2`. */
  rows: N[][];
  buffers: Record<'pos' | 'rot' | 'vel' | 'spin' | 'info' | 'inv' | 'local' | 'pvel' | 'wasPos' | 'wasRot', N>;
  uniforms: Record<string, N>;
  /** One step's passes: where each ball is, what pushes it, and how its body moves; then the rows of each solid. */
  near: N; places: N; forces: N; hits: N | null; moves: N; placings: N[];
  /** Before a frame's last step: where each body is kept, to be drawn between that and where it ends. */
  keeps: N;
  /** Before a frame's first step and after each part of one: how long is left of the frame. */
  sets: N; ticks: N;
  /** Flat copies of several drawings: what writes each drawing's places. */
  casts: WeakMap<object, N>;
  /** The Solids' outlines (flat drawings): each stretch where it will be at the frame's end, and its ends' speeds. */
  outlines: N | null;
  /** Solids in the way (and what pulls to its surface): made when there are any, with room for their fields. */
  surfaces: { node: N; buffer: N; room: number; fields: SolidField[]; into: number[][]; moving: boolean; /** Its fields have been handed to the GPU. */ sent: boolean } | null;
  surfaceOf: (buffer: N) => N;
  /** Where they were at the last frame's end. */
  walls: Float32Array | null;
  /** They moved in the last frame: their speeds are to be taken off if they stop. */
  moving?: boolean;
  /** Where what pulls them was at the last frame's end. */
  core: readonly number[] | null;
  /** The time its last step reaches (up to a step past the frame's), and that of the last frame it was asked for. */
  time: number;
  asked: number;
  /** The pull of its last steps: when it changes, whatever was at rest wakes. */
  pull: string | null;
  jumped: boolean;
  /** Reaching its time over several frames (`tuning.patient`). */
  catching: boolean;
  /** Steps to run before this frame is drawn (the view runs them). */
  steps: number;
  frame: number;
}

const falls = new Map<string, Fall>();

/** A turn (quaternion) applied to a direction, and the turn back. */
const rotate = (q: N, v: N): N => v.add(cross(q.xyz, cross(q.xyz, v).add(v.mul(q.w))).mul(2));
const unrotate = (q: N, v: N): N => rotate(vec4(q.xyz.negate(), q.w), v);

/** Where a body is at the frame's own time, between its last two steps (`along`: 0 the one before, 1 the last). */
const between = ({ pos, rot, wasPos, wasRot }: Fall['buffers'], along: N, b: N): { at: N; turn: N } => {
  const now: N = rot.element(b).toVar(), was: N = wasRot.element(b).toVar();
  // (A turn and its opposite are the same one: the near way round.)
  const near: N = was.mul(dot(was, now).lessThan(0).select(float(-1), float(1)));
  return { at: mix(wasPos.element(b).xyz, pos.element(b).xyz, along).toVar(), turn: normalize(near.add(now.sub(near).mul(along))).toVar() };
};

/** Where flat bodies are (x, y, and their turn's cosine and sine), written for `count` copies as a Swarm's (flock.ts), from body `from` on. */
const placing = (state: N, buffers: Fall['buffers'], { unit, along }: Record<string, N>, from: number, count: number): N => Fn(() => {
  // (Held in the plane: its turn is about the axis that looks at the viewer.)
  const { at, turn: q } = between(buffers, along, int(instanceIndex).add(from));
  state.element(instanceIndex).assign(vec4(at.xy.mul(unit), float(1).sub(q.z.mul(q.z).mul(2)), q.z.mul(q.w).mul(2)));
})().compute(Math.max(1, count));

/** `state`: flat copies' places, as a Swarm's (flock.ts), instead of rows. Flat copies of several drawings: none, each drawing's are written by `castOf`. */
export function createFall(key: string, world: FallWorld, state?: N): Fall {
  const bodies = world.kindOf.length, parts = world.kinds.reduce((n, kind) => n + kind.count * (kind.spheres.length / 4), 0);
  const vec4s = (n: number): N => instancedArray(new Float32Array(Math.max(1, n) * 4), 'vec4');
  const buffers = {
    // (A shader reads eight buffers at most. pos.w: drawn overlapping others, they only ease out of each other until it is clear of
    // them; vel.w: how long it has been calm; spin.w: at rest. info: its first ball, how many, how far they reach from
    // its centre and each one's mass, and after the last body's how long is left of the frame (`back`); inv: its turning's ease about each of its axes, and how large a solid's copy is. A ball's speed's w: its body.)
    pos: vec4s(bodies), rot: vec4s(bodies), vel: vec4s(bodies), spin: vec4s(bodies), info: vec4s(bodies + 1), inv: vec4s(bodies),
    local: vec4s(parts), pvel: vec4s(parts),
    // (Where it was and how it was turned a step before: it is drawn between both.)
    wasPos: vec4s(bodies), wasRot: vec4s(bodies),
  };
  // (A ball's push; its w: 1 if it is well into another body's, 2 more if one that came at it woke its body.)
  const ppos = vec4s(parts), force = vec4s(parts);
  // (Each body's neighbours, −1 after the last: found once a step, so a ball only looks at those.)
  const nearby: N = instancedArray(new Int32Array(Math.max(1, bodies) * NEAR), 'int');
  const u: Record<string, N> = {
    pull: uniform(new Vector3()), friction: uniform(0), damping: uniform(0), collisions: uniform(0), settle: uniform(0), calm: uniform(0), wake: uniform(0), fastest: uniform(1e9),
    wallCount: uniform(0, 'int'), wallBox: uniform(new Vector4()), back: uniform(0), held: uniform(0), core: uniform(new Vector4()), coreGoing: uniform(new Vector3()), towards: uniform(0), air: uniform(0), tug: uniform(0), solidCount: uniform(0, 'int'), pullers: uniform(0, 'int'), along: uniform(1),
    bodies: uniform(0, 'int'), planeCount: uniform(0, 'int'), unit: uniform(1),
    planes: uniformArray(Array.from({ length: PLANES }, () => new Vector4()), 'vec4'),
  };
  const { pos, rot, vel, spin, info, inv, local, pvel, wasPos, wasRot } = buffers;

  // How long before the frame's end this part of a step is: counted down by the GPU itself, so that all a frame's
  // passes go to it at once (a value set between them would need each sent on its own, which is slow on a phone).
  const back: N = info.element(int(bodies)).x;
  const sets = Fn(() => { info.element(int(bodies)).assign(vec4(u.back, 0, 0, 0)); })().compute(1);
  const ticks = Fn(() => { info.element(int(bodies)).assign(vec4(back.sub(DT), 0, 0, 0)); })().compute(1);

  const keeps = Fn(() => {
    wasPos.element(instanceIndex).assign(pos.element(instanceIndex));
    wasRot.element(instanceIndex).assign(rot.element(instanceIndex));
  })().compute(Math.max(1, bodies));

  const near = Fn(() => {
    const b: N = int(instanceIndex).toVar(), p: N = pos.element(b).xyz.toVar(), reach: N = info.element(b).z.toVar(), fast: N = length(vel.element(b).xyz).toVar();
    const found: N = int(0).toVar(), first: N = b.mul(NEAR).toVar();
    If(u.collisions.greaterThan(0.5), () => {
      Loop({ start: int(0), end: u.bodies, type: 'int', condition: '<' }, ({ i }: { i: N }) => {
        const j: N = i.toVar();
        If(j.notEqual(b).and(found.lessThan(NEAR)), () => {
          const to: N = pos.element(j).xyz.sub(p).toVar();
          // (As far as both may go in the step, and what gravity and a push may add.)
          const far: N = reach.add(info.element(j).z).mul(1.05).add(fast.add(length(vel.element(j).xyz)).mul(STEP * 1.5)).toVar();
          If(dot(to, to).lessThan(far.mul(far)), () => { nearby.element(first.add(found)).assign(j); found.addAssign(1); });
        });
      });
    });
    If(found.lessThan(NEAR), () => { nearby.element(first.add(found)).assign(int(-1)); });
  })().compute(Math.max(1, bodies));

  const places = Fn(() => {
    const owner: N = pvel.element(instanceIndex).w.toVar(), b: N = int(owner).toVar(), q: N = rot.element(b).toVar(), l: N = local.element(instanceIndex).toVar();
    const r: N = rotate(q, l.xyz).toVar();
    ppos.element(instanceIndex).assign(vec4(pos.element(b).xyz.add(r), l.w));
    pvel.element(instanceIndex).assign(vec4(vel.element(b).xyz.add(cross(spin.element(b).xyz, r)), owner));
  })().compute(Math.max(1, parts));

  // A spring between two balls (or a ball and a wall) as heavy as both together, damped by how hard they meet
  // (the bounce) and rubbing along each other (the friction).
  // (`eased`: bodies drawn into each other, not thrown apart.)
  const pushing = (F: N) => (n: N, overlap: N, rel: N, mass: N, eased?: N) => {
    const k: N = mass.mul(W0 * W0), along: N = dot(rel, n).toVar();
    const fn: N = max(float(0), k.mul(overlap).sub(u.damping.mul(mass).mul(W0).mul(along))).toVar();
    if (eased) If(eased, () => { fn.assign(along.greaterThan(EASE_OUT).select(float(0), min(fn, mass.mul(NUDGE / DT)))); });
    F.addAssign(n.mul(fn));
    const slide: N = rel.sub(n.mul(along)).toVar(), s: N = length(slide).toVar();
    If(s.greaterThan(1e-6), () => { F.subAssign(slide.div(s).mul(min(u.friction.mul(fn), mass.mul(W0 * 0.5).mul(s)))); });
  };

  const forces = Fn(() => {
    const me: N = ppos.element(instanceIndex).toVar(), mv: N = pvel.element(instanceIndex).toVar(), v: N = mv.xyz.toVar();
    const b: N = int(mv.w).toVar(), mine: N = info.element(b).w.toVar(), ghost: N = pos.element(b).w.toVar();
    const F: N = vec3(0, 0, 0).toVar(), touched: N = float(0).toVar(), woken: N = float(0).toVar(), push = pushing(F);
    // The floor and the room: each plane faces in, `w` how far along its facing it stands. (What starts well into one
    // is drawn out of it, not thrown.)
    Loop({ start: int(0), end: u.planeCount, type: 'int', condition: '<' }, ({ i }: { i: N }) => {
      const plane: N = u.planes.element(i).toVar(), overlap: N = me.w.sub(dot(me.xyz, plane.xyz).sub(plane.w)).toVar();
      If(overlap.greaterThan(0), () => { push(plane.xyz, min(overlap, me.w.mul(2)), v, mine, overlap.greaterThan(me.w)); });
    });
    // What pulls them, as a ball: they pile up on it, and it carries them as it moves (out of its middle, not thrown).
    If(u.core.w.greaterThan(0), () => {
      const e: N = me.xyz.sub(u.core.xyz.sub(u.coreGoing.mul(back))).toVar(), d: N = max(length(e), float(1e-6)).toVar(), overlap: N = u.core.w.add(me.w).sub(d).toVar();
      If(overlap.greaterThan(0), () => {
        push(e.div(d), min(overlap, me.w), v.sub(u.coreGoing), mine, overlap.greaterThan(me.w));
        If(length(u.coreGoing).greaterThan(u.calm), () => { woken.assign(1); });
      });
    });
    // The other bodies' balls, of those whose reach it is within.
    If(u.collisions.greaterThan(0.5), () => {
      Loop({ start: int(0), end: int(NEAR), type: 'int', condition: '<' }, ({ i }: { i: N }) => {
        const j: N = nearby.element(b.mul(NEAR).add(i)).toVar();
        If(j.lessThan(0), () => { Break(); });
        If(j.greaterThanEqual(0), () => {
          const at: N = info.element(j).toVar(), to: N = pos.element(j).xyz.sub(me.xyz).toVar(), reach: N = at.z.add(me.w);
          If(dot(to, to).lessThan(reach.mul(reach)), () => {
            const theirs: N = at.w, mass: N = mine.mul(theirs).div(mine.add(theirs)).toVar(), apart: N = max(ghost, pos.element(j).w).toVar();
            const first: N = int(at.x).toVar();
            Loop({ start: first, end: first.add(int(at.y)), type: 'int', condition: '<' }, ({ i: k }: { i: N }) => {
              const o: N = ppos.element(k).toVar(), e: N = o.xyz.sub(me.xyz).toVar(), d2: N = dot(e, e).toVar(), rr: N = o.w.add(me.w).toVar();
              If(d2.lessThan(rr.mul(rr)).and(d2.greaterThan(1e-12)), () => {
                const d: N = sqrt(d2).toVar(), n: N = e.div(d).toVar();
                If(rr.sub(d).greaterThan(min(o.w, me.w).mul(INTO)), () => { touched.assign(1); });
                push(n.negate(), rr.sub(d), v.sub(pvel.element(k).xyz), mass, apart.greaterThan(0.5));
                If(apart.lessThan(0.5), () => {
                  // (A body at rest is woken by one that comes at it.)
                  If(spin.element(j).w.lessThan(0.5).and(length(vel.element(j).xyz).greaterThan(u.calm)), () => { woken.assign(1); });
                });
              });
            });
          });
        });
      });
    });
    force.element(instanceIndex).assign(vec4(F, touched.add(woken.mul(2))));
  })().compute(Math.max(1, parts));

  // The Solids: out of the nearest stretch of their outlines, as they stand (and move) at this moment of the frame.
  const outlines: N = world.linear ? vec4s(MOST_WALLS * 2) : null;
  const hits = outlines && Fn(() => {
    const me: N = ppos.element(instanceIndex).toVar(), r: N = me.w;
    If(me.x.greaterThan(u.wallBox.x.sub(r)).and(me.y.greaterThan(u.wallBox.y.sub(r))).and(me.x.lessThan(u.wallBox.z.add(r))).and(me.y.lessThan(u.wallBox.w.add(r))), () => {
      const best: N = float(1e30).toVar(), off: N = vec2(0, 0).toVar(), going: N = vec2(0, 0).toVar(), side: N = vec2(0, 0).toVar(), winding: N = int(0).toVar();
      Loop({ start: int(0), end: u.wallCount, type: 'int', condition: '<' }, ({ i }: { i: N }) => {
        const w: N = outlines.element(i.mul(2)).toVar(), s: N = outlines.element(i.mul(2).add(1)).toVar();
        const a: N = w.xy.sub(s.xy.mul(back)).toVar(), e: N = w.zw.sub(s.zw.mul(back)).sub(a).toVar(), p: N = me.xy.sub(a).toVar();
        const t: N = dot(p, e).div(max(dot(e, e), float(1e-12))).clamp(0, 1).toVar(), o: N = p.sub(e.mul(t)).toVar(), d2: N = dot(o, o).toVar();
        If(d2.lessThan(best), () => { best.assign(d2); off.assign(o); going.assign(mix(s.xy, s.zw, t)); side.assign(e); });
        const turn: N = e.x.mul(p.y).sub(e.y.mul(p.x)).toVar();
        If(p.y.greaterThanEqual(0).and(p.y.lessThan(e.y)).and(turn.greaterThan(0)), () => { winding.addAssign(1); });
        If(p.y.lessThan(0).and(p.y.greaterThanEqual(e.y)).and(turn.lessThan(0)), () => { winding.subAssign(1); });
      });
      const d: N = sqrt(best).toVar(), within: N = winding.notEqual(int(0)).toVar();
      const overlap: N = within.select(r.add(d), r.sub(d)).toVar();
      If(overlap.greaterThan(0), () => {
        // (Right on the outline, away from it is across it: the solid lies to the side its outline turns about.)
        const l: N = max(length(side), float(1e-9)), across: N = vec2(side.y, side.x.negate()).div(l);
        const n: N = d.greaterThan(1e-5).select(off.div(max(d, float(1e-9))).mul(within.select(float(-1), float(1))), across).toVar();
        const v: N = pvel.element(instanceIndex).toVar(), body: N = info.element(int(v.w)).toVar(), mass: N = body.w;
        const rel: N = v.xy.sub(going).toVar(), along: N = dot(rel, n).toVar();
        const fn: N = max(float(0), mass.mul(W0 * W0).mul(min(overlap, r)).sub(u.damping.mul(mass).mul(W0).mul(along))).toVar();
        If(within.and(overlap.greaterThan(r.mul(1.5))).and(along.greaterThan(EASE_OUT)), () => { fn.assign(0); });
        const F: N = n.mul(fn).toVar(), slide: N = rel.sub(n.mul(along)).toVar(), s: N = length(slide).toVar();
        If(s.greaterThan(1e-6), () => { F.subAssign(slide.div(s).mul(min(u.friction.mul(fn), mass.mul(W0 * 0.5).mul(s)))); });
        const was: N = force.element(instanceIndex).toVar(), woken: N = max(was.w.greaterThanEqual(2).select(float(2), float(0)), length(going).greaterThan(u.calm).select(float(2), float(0)));
        force.element(instanceIndex).assign(vec4(was.xy.add(F), was.z, was.w.mod(2).add(woken)));
      });
    });
  })().compute(Math.max(1, parts));

  // Solids by their real surface, as they stand (and move, and turn) at this moment of the frame; and the pull to the
  // nearest place of those that pull, on each ball, so that what is long lies down on them.
  const surfaceOf = (buffer: N): N => Fn(() => {
    const me: N = ppos.element(instanceIndex).toVar(), mv: N = pvel.element(instanceIndex).toVar(), r: N = me.w, mine: N = info.element(int(mv.w)).w.toVar();
    const F: N = vec3(0, 0, 0).toVar(), woken: N = float(0).toVar(), nearest: N = float(1e30).toVar(), to: N = vec3(0, 0, 0).toVar(), push = pushing(F);
    Loop({ start: int(0), end: u.solidCount, type: 'int', condition: '<' }, ({ i }: { i: N }) => {
      const k: N = i.mul(SOLID_ROWS).toVar(), here: N = vec4(me.xyz, 1).toVar();
      const going: N = vec3(dot(buffer.element(k.add(6)), here), dot(buffer.element(k.add(7)), here), dot(buffer.element(k.add(8)), here)).toVar();
      const { back: off, far, slope } = readField(buffer, k, me.xyz.add(going.mul(back)));
      const d: N = length(off).mul(far.lessThan(0).select(float(-1), float(1))).toVar();
      // (Right on the surface, the way out is its slope's.)
      const n: N = d.abs().greaterThan(1e-4).select(off.div(d), slope.div(max(length(slope), float(1e-9)))).toVar();
      If(i.lessThan(u.pullers).and(d.abs().lessThan(nearest)), () => { nearest.assign(d.abs()); to.assign(n.mul(d.div(r.mul(0.5)).clamp(-1, 1).negate())); });
      const overlap: N = r.sub(d).toVar();
      If(overlap.greaterThan(0), () => {
        push(n, min(overlap, r), mv.xyz.sub(going), mine, overlap.greaterThan(r.mul(1.5)));
        If(length(going).greaterThan(u.calm), () => { woken.assign(1); });
      });
    });
    const was: N = force.element(instanceIndex).toVar();
    force.element(instanceIndex).assign(vec4(was.xyz.add(F).add(to.mul(u.tug).mul(mine)), was.w.mod(2).add(max(was.w.greaterThanEqual(2).select(float(1), float(0)), woken).mul(2))));
  })().compute(Math.max(1, parts));

  const moves = Fn(() => {
    const b: N = instanceIndex;
    const at: N = info.element(b).toVar(), p: N = pos.element(b).toVar(), q: N = rot.element(b).toVar(), w: N = spin.element(b).toVar(), v: N = vel.element(b).toVar();
    const F: N = vec3(0, 0, 0).toVar(), T: N = vec3(0, 0, 0).toVar(), touched: N = float(0).toVar(), woken: N = float(0).toVar();
    const first: N = int(at.x).toVar();
    Loop({ start: first, end: first.add(int(at.y)), type: 'int', condition: '<' }, ({ i }: { i: N }) => {
      const f: N = force.element(i).toVar();
      F.addAssign(f.xyz);
      T.addAssign(cross(ppos.element(i).xyz.sub(p.xyz), f.xyz));
      touched.assign(max(touched, f.w.mod(2)));
      woken.assign(max(woken, f.w.greaterThanEqual(2).select(float(1), float(0))));
    });
    // (Drawn overlapping: it eases out of the others while it is still well into one.)
    const ghost: N = p.w.mul(touched);
    If(w.w.greaterThan(0.5).and(woken.lessThan(0.5)).and(u.wake.lessThan(0.5)), () => {
      pos.element(b).assign(vec4(p.xyz, ghost));
    }).Else(() => {
      // (Its weight: its balls' together.)
      F.divAssign(at.w.mul(at.y)); T.divAssign(at.w.mul(at.y));
      // The pushes speed it up, the less the heavier it is, and so does gravity.
      // (Towards an object: that much from every side, less within a body's size of its middle.)
      const to: N = u.core.xyz.sub(u.coreGoing.mul(back)).sub(p.xyz).toVar();
      const pull: N = u.towards.greaterThan(0).select(to.div(max(length(to), float(1))).mul(u.towards), u.pull);
      const speed: N = v.xyz.add(F.add(pull).mul(DT)).mul(u.air.greaterThan(0).select(float(1 - AIR * DT), float(1))).toVar();
      const fast: N = length(speed).toVar();
      If(fast.greaterThan(u.fastest), () => { speed.mulAssign(u.fastest.div(fast)); });
      // Turned about its own axes, as easily as its shape lets it about each.
      const own: N = unrotate(q, w.xyz).add(unrotate(q, T).mul(inv.element(b).xyz).mul(DT));
      const turn: N = rotate(q, own).div(1 + SPIN_DRAG * DT).toVar();
      // (In one plane they stay in it.)
      turn.assign(vec3(turn.xy.mul(u.held.oneMinus()), turn.z)); speed.assign(vec3(speed.xy, speed.z.mul(u.held.oneMinus())));
      const placed: N = p.xyz.add(speed.mul(DT));
      const turned: N = normalize(q.add(vec4(turn.mul(q.w).add(cross(turn, q.xyz)), dot(turn, q.xyz).negate()).mul(DT * 0.5)));
      // Rest after: calm long enough, it stops until another comes at it.
      const calm: N = v.w.mul(float(1).sub(u.wake)).toVar(), rest: N = float(0).toVar();
      If(u.settle.greaterThan(0), () => {
        If(length(speed).lessThan(u.calm).and(length(turn).lessThan(0.6)), () => { calm.addAssign(DT); }).Else(() => { calm.assign(0); });
        If(calm.greaterThanEqual(u.settle), () => { rest.assign(1); });
      });
      pos.element(b).assign(vec4(placed, ghost));
      rot.element(b).assign(turned);
      vel.element(b).assign(vec4(speed.mul(float(1).sub(rest)), calm));
      spin.element(b).assign(vec4(turn.mul(float(1).sub(rest)), rest));
    });
  })().compute(Math.max(1, bodies));

  // Each solid's copies where their bodies are: the turn, and the centre placed less the solid's own centre turned.
  const rows = world.linear ? [] : world.kinds.map((kind) => [0, 1, 2].map(() => vec4s(kind.count)));
  const placings = state ? [placing(state, buffers, u, 0, bodies)] : world.linear ? [] : world.kinds.map((kind, k) => Fn(() => {
    const { at, turn: q } = between(buffers, u.along!, int(instanceIndex).add(kind.offset)), P: N = at.mul(u.unit).toVar();
    const x: N = rotate(q, vec3(1, 0, 0)).toVar(), y: N = rotate(q, vec3(0, 1, 0)).toVar(), z: N = rotate(q, vec3(0, 0, 1)).toVar();
    const by: N = buffers.inv.element(int(instanceIndex).add(kind.offset)).w.toVar();
    x.mulAssign(by); y.mulAssign(by); z.mulAssign(by);
    const c: N = rotate(q, vec3(...kind.centre)).mul(by).toVar(), o: N = P.sub(c).toVar();
    rows[k]![0]!.element(instanceIndex).assign(vec4(x.x, y.x, z.x, o.x));
    rows[k]![1]!.element(instanceIndex).assign(vec4(x.y, y.y, z.y, o.y));
    rows[k]![2]!.element(instanceIndex).assign(vec4(x.z, y.z, z.z, o.z));
  })().compute(Math.max(1, kind.count)));

  const fall: Fall = { key, world, bodies, parts, rows, buffers, uniforms: u, near, places, forces, keeps, sets, ticks, hits, outlines, surfaces: null, surfaceOf, walls: null, core: null, moves, placings, casts: new WeakMap(), time: 0, asked: 0, pull: null, jumped: false, catching: false, steps: 0, frame: -1 };
  start(fall);
  return fall;
}

/** Every body back where it started, still; those drawn overlapping another apart from it until they are clear. */
function start(fall: Fall): void {
  const { world, buffers: B } = fall, arr = (n: N) => n.value.array as Float32Array;
  const pos = arr(B.pos), rot = arr(B.rot), vel = arr(B.vel), spin = arr(B.spin), info = arr(B.info), inv = arr(B.inv), local = arr(B.local), pvel = arr(B.pvel);
  const reach = world.kinds.map((kind) => { let most = 0; for (let i = 0; i < kind.spheres.length; i += 4) most = Math.max(most, Math.hypot(kind.spheres[i]!, kind.spheres[i + 1]!, kind.spheres[i + 2]!) + kind.spheres[i + 3]!); return most; });
  // (Its turning's ease: of its balls, each a ball of its own, about its centre.)
  const ease = world.kinds.map((kind) => {
    const n = kind.spheres.length / 4, m = 1 / n, I: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < kind.spheres.length; i += 4) {
      const [x, y, z, r] = [kind.spheres[i]!, kind.spheres[i + 1]!, kind.spheres[i + 2]!, kind.spheres[i + 3]!], own = 0.4 * r * r;
      I[0] += m * (y * y + z * z + own); I[1] += m * (x * x + z * z + own); I[2] += m * (x * x + y * y + own);
    }
    if (kind.turning) I[2] = kind.turning;
    return I.map((v) => 1 / Math.max(v, 1e-6));
  });
  let part = 0;
  for (let b = 0; b < fall.bodies; b++) {
    const kind = world.kindOf[b]!, spheres = world.kinds[kind]!.spheres, s = world.starts.subarray(b * 12, b * 12 + 12);
    pos.set([s[9]!, s[10]!, s[11]!, 0], b * 4);
    rot.set(quatOf(s), b * 4);
    vel.fill(0, b * 4, b * 4 + 4); spin.fill(0, b * 4, b * 4 + 4);
    const n = spheres.length / 4;
    // (A flat copy: its discs as its own matrix has them, and turned only in the plane.)
    const l = world.linear?.subarray(b * 4, b * 4 + 4), grown = l ? Math.sqrt(Math.abs(l[0]! * l[3]! - l[1]! * l[2]!)) : world.scales?.[b] ?? 1, first = part;
    let far = l ? 0 : reach[kind]! * grown;
    for (let i = 0; i < n; i++, part++) {
      const [x, y, z, r] = spheres.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
      local.set(l ? [l[0]! * x + l[2]! * y, l[1]! * x + l[3]! * y, 0, r * grown] : [x * grown, y * grown, z * grown, r * grown], part * 4);
      if (l) far = Math.max(far, Math.hypot(local[part * 4]!, local[part * 4 + 1]!) + r * grown);
      pvel.set([0, 0, 0, b], part * 4);
    }
    info.set([first, n, far, (world.masses?.[b] ?? 1) / n], b * 4);
    inv.set(l ? [0, 0, 1 / Math.max((world.kinds[kind]!.turning ?? 1) * grown * grown, 1e-6), 0] : [...ease[kind]!.map((v) => v / (grown * grown)), grown], b * 4);
  }
  // Drawn overlapping (closer than their reach, and some balls into each other): apart until clear.
  if (fall.bodies <= 3000 && world.collisions) {
    const ball = (b: number, i: number) => { const s = world.starts.subarray(b * 12, b * 12 + 12), at = (info[b * 4]! + i) * 4, x = local[at]!, y = local[at + 1]!, z = local[at + 2]!; return [s[0]! * x + s[1]! * y + s[2]! * z + s[9]!, s[3]! * x + s[4]! * y + s[5]! * z + s[10]!, s[6]! * x + s[7]! * y + s[8]! * z + s[11]!, local[at + 3]!] as const; };
    for (let a = 0; a < fall.bodies; a++) for (let b = a + 1; b < fall.bodies; b++) {
      const ra = info[a * 4 + 2]!, rb = info[b * 4 + 2]!, d = Math.hypot(pos[a * 4]! - pos[b * 4]!, pos[a * 4 + 1]! - pos[b * 4 + 1]!, pos[a * 4 + 2]! - pos[b * 4 + 2]!);
      if (d >= ra + rb) continue;
      const na = info[a * 4 + 1]!, nb = info[b * 4 + 1]!;
      let into = false;
      for (let i = 0; i < na && !into; i++) { const p = ball(a, i); for (let j = 0; j < nb; j++) { const q = ball(b, j); if (Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < (p[3] + q[3]) * 0.98) { into = true; break; } } }
      if (into) { pos[a * 4 + 3] = 1; pos[b * 4 + 3] = 1; }
    }
  }
  arr(B.wasPos).set(pos); arr(B.wasRot).set(rot);
  for (const n of Object.values(B)) n.value.needsUpdate = true;
  fall.time = 0;
  fall.asked = 0;
  fall.pull = null;
  fall.walls = null;
  fall.core = null;
  if (fall.surfaces) fall.surfaces.into = [];
  fall.jumped = false;
  fall.catching = false;
}

/** A turn (quaternion x, y, z, w) from the rows of a rotation matrix. */
function quatOf(m: ArrayLike<number>): [number, number, number, number] {
  const [a, b, c, d, e, f, g, h, i] = [m[0]!, m[1]!, m[2]!, m[3]!, m[4]!, m[5]!, m[6]!, m[7]!, m[8]!];
  const t = a + e + i;
  let q: [number, number, number, number];
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(h - f) / s, (c - g) / s, (d - b) / s, s / 4]; }
  else if (a > e && a > i) { const s = Math.sqrt(1 + a - e - i) * 2; q = [s / 4, (b + d) / s, (c + g) / s, (h - f) / s]; }
  else if (e > i) { const s = Math.sqrt(1 + e - a - i) * 2; q = [(b + d) / s, s / 4, (f + h) / s, (c - g) / s]; }
  else { const s = Math.sqrt(1 + i - a - e) * 2; q = [(c + g) / s, (f + h) / s, s / 4, (d - b) / s]; }
  const l = Math.hypot(...q) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

/**
 * Another world of as many bodies (a Clone's spacing being dragged): the same passes and buffers from its start, as
 * making new ones takes far longer. False if it needs its own.
 */
export function restart(fall: Fall, world: FallWorld): boolean {
  const was = fall.world;
  if (world.kindOf.length !== was.kindOf.length || !world.linear !== !was.linear || world.kinds.length !== was.kinds.length) return false;
  if (!world.kinds.every((kind, k) => { const old = was.kinds[k]!; return kind.count === old.count && kind.offset === old.offset && kind.spheres.length === old.spheres.length && (!!world.linear || kind.centre.every((v, i) => v === old.centre[i])); })) return false;
  fall.world = world;
  start(fall);
  return true;
}

/**
 * The fall a solid's copies take part in (`frame`: this painting's, so its values are set once a frame however many
 * solids share it), and how many steps it owes; started again when its world is new or time went back.
 */
export function fallOf(spec: FallSpec, frame: number): { fall: Fall; fresh: boolean } {
  let fall = falls.get(spec.key);
  if (!fall) {
    // (A key begins with what the scene is: once edited it is another one, and the same effect's fall goes on with it.)
    const own = (key: string) => key.slice(key.indexOf('|') + 1), last = [...falls.values()].find((one) => one.frame !== frame && own(one.key) === own(spec.key));
    if (last) { falls.delete(last.key); last.key = spec.key; falls.set(spec.key, last); fall = last; if (last.world === spec.world) start(last); }
  }
  if (fall && fall.world !== spec.world) restart(fall, spec.world) || (fall = undefined);
  if (!fall) {
    fall = createFall(spec.key, spec.world);
    falls.set(spec.key, fall);
    if (falls.size > 16) falls.delete(falls.keys().next().value!);
  }
  if (fall.frame === frame) return { fall, fresh: false };
  fall.frame = frame;
  if (fall.world.linear) fall.placings = [];
  updateFall(fall, spec);
  return { fall, fresh: true };
}

/** One of several flat drawings that fall together, drawn this frame: `state` gets its `count` copies' places (see fallOf). */
export function castOf(fall: Fall, state: N, from: number, count: number): void {
  let node = fall.casts.get(state);
  if (!node) fall.casts.set(state, (node = placing(state, fall.buffers, fall.uniforms, from, count)));
  if (!fall.placings.includes(node)) fall.placings.push(node);
}

/** This frame's values, and how many steps it owes. */
export function updateFall(fall: Fall, spec: FallSpec): void {
  const { world } = fall, u = fall.uniforms, time = Math.max(0, spec.time);
  if (time < fall.asked - 1e-9) start(fall);
  fall.asked = time;
  const pull = spec.pull ?? [0, spec.gravity];
  (u.pull.value as Vector3).set(pull[0]!, pull[1]!, 0);
  u.unit.value = world.unit;
  u.held.value = world.held ? 1 : 0;
  u.collisions.value = world.collisions ? 1 : 0;
  u.friction.value = Math.max(0, world.friction);
  // (The bounce as the springs' damping: a ratio of the critical one that loses that much of the speed it met with.)
  const e = Math.min(0.95, Math.max(0.02, world.bounce)), ln = Math.log(e);
  u.damping.value = (-2 * ln) / Math.sqrt(Math.PI * Math.PI + ln * ln);
  u.settle.value = Math.max(0, world.settle);
  u.calm.value = (world.size * 0.02) / world.unit;
  u.bodies.value = fall.bodies;
  // (No body goes further in a step than half its largest ball: none goes through another or the floor.)
  let least = Infinity;
  for (const kind of world.kinds) { let most = 0; for (let i = 3; i < kind.spheres.length; i += 4) most = Math.max(most, kind.spheres[i]!); least = Math.min(least, most); }
  if (world.linear) { let small = Infinity; for (let i = 0; i < world.linear.length; i += 4) small = Math.min(small, Math.sqrt(Math.abs(world.linear[i]! * world.linear[i + 3]! - world.linear[i + 1]! * world.linear[i + 2]!))); least *= Math.max(small, 0.05); }
  if (world.scales) least *= Math.max(0.05, world.scales.reduce((a, b) => Math.min(a, b), Infinity));
  u.fastest.value = Number.isFinite(least) ? (least * 0.5) / DT : 1e9;
  const planes: [number, number, number, number][] = [...(world.planes ?? [])];
  const room = world.room;
  if (room) {
    planes.push([0, -1, 0, -room.floor]);
    if (room.side !== undefined) {
      planes.push([1, 0, 0, room.middle - room.side], [-1, 0, 0, -(room.middle + room.side)], [0, 0, 1, -room.depth!], [0, 0, -1, -room.depth!]);
      if (room.ceiling !== undefined) planes.push([0, 1, 0, room.ceiling]);
    }
  }
  planes.forEach((p, i) => (u.planes.array[i] as Vector4).set(...p));
  u.planeCount.value = planes.length;
  // (Up to the step that reaches this frame's time: it is drawn between that one and the one before, so what falls
  // moves as evenly as the frames come, whatever the screen's rate.)
  let steps = Math.ceil((time - fall.time) / STEP - 1e-6);
  fall.steps = 0;
  if (steps <= 0) { u.along.value = alongAt(fall.time - time); return; }
  // (As the engine's: a late frame is not made up for, and the frame after a jump is late for that alone.)
  const jump = steps > JUMP && !fall.jumped;
  const most = jump || fall.catching ? MAX_STEPS : LAG;
  fall.jumped = jump;
  if (steps > most) { fall.time = time - most * STEP; steps = most; }
  // (Where more frames will be asked for, a long way is gone over several of them.)
  const some = tuning.patient ? Math.max(LAG, Math.floor(PATIENT / Math.max(1, fall.bodies))) : Infinity;
  const jumping = jump || fall.catching;
  fall.catching = steps > some;
  if (fall.catching) { steps = some; tuning.behind = true; }
  fall.steps = steps;
  u.along.value = fall.catching ? 1 : alongAt(fall.time + steps * STEP - time);
  // (Rest after counts from the last change of the pull: what floats still until it starts to fall must fall.)
  const core = spec.core, was = fall.core, still = !core || !was || jumping || steps > LAG;
  if (core) {
    (u.core.value as Vector4).set(...core.at, core.radius);
    (u.coreGoing.value as Vector3).set(...(still ? [0, 0, 0] : core.at.map((v, i) => (v - was[i]!) / (steps * STEP))) as [number, number, number]);
  } else (u.core.value as Vector4).set(0, 0, 0, 0);
  // (A solid pulls to its surface, ball by ball: not to its middle, nor is it a ball in their way.)
  const wide = !!spec.solids?.pull, strength = Math.hypot(pull[0]!, pull[1]!);
  u.air.value = core ? 1 : 0;
  u.towards.value = core && !wide ? strength : 0;
  u.tug.value = wide ? strength : 0;
  if (wide) { (u.core.value as Vector4).set(0, 0, 0, 0); (u.pull.value as Vector3).set(0, 0, 0); }
  fall.core = core?.at ?? null;
  const now = [...pull.map((v) => v.toFixed(6)), ...(core?.at.map((v) => v.toFixed(3)) ?? []), ...(spec.solids?.walls.flatMap(({ into, scale }) => into.map((v) => (v * scale).toFixed(3))) ?? [])].join();
  raiseSolids(fall, spec.solids, jumping ? Infinity : steps);
  const other = raiseWalls(fall, spec.walls ?? NONE, steps);
  u.wake.value = other || (fall.pull !== null && now !== fall.pull) ? 1 : 0;
  fall.pull = now;
}

/** How far between its last two steps a frame is that comes `ahead` seconds before the last. */
const alongAt = (ahead: number) => Math.min(1, Math.max(0, 1 - ahead / STEP));

const NONE = new Float32Array(0);
/**
 * The Solids where they are now: each stretch goes there from where it was over the frame's `steps` (after a jump, at
 * once), so what they meet is pushed along. Says whether they are others than before.
 */
function raiseWalls(fall: Fall, walls: Float32Array, steps: number): boolean {
  if (!fall.outlines) return false;
  const u = fall.uniforms, was = fall.walls, same = !!was && was.length === walls.length, count = Math.min(MOST_WALLS, walls.length / 4);
  const moved = !same || walls.some((v, i) => v !== was![i]), into = fall.outlines.value.array as Float32Array;
  const over = same && steps <= LAG ? 1 / (steps * STEP) : 0;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < count; i++) for (let c = 0; c < 4; c++) {
    const v = walls[i * 4 + c]!, from = over ? was![i * 4 + c]! : v;
    into[i * 8 + c] = v; into[i * 8 + 4 + c] = (v - from) * over;
    if (c % 2) { y0 = Math.min(y0, v, from); y1 = Math.max(y1, v, from); } else { x0 = Math.min(x0, v, from); x1 = Math.max(x1, v, from); }
  }
  u.wallCount.value = count;
  (u.wallBox.value as Vector4).set(x0, y0, x1, y1);
  if (moved || fall.moving) fall.outlines.value.needsUpdate = true;
  fall.moving = moved;
  fall.walls = walls.slice();
  return !!was && !same;
}

/** The solids in the way where they are now, each place of them going there from where it was over the frame's `steps` (after a jump, at once). */
function raiseSolids(fall: Fall, solids: FallSpec['solids'], steps: number): void {
  const walls = solids?.walls.slice(0, FALL_SOLIDS) ?? [], u = fall.uniforms;
  u.solidCount.value = walls.length;
  u.pullers.value = solids?.pull ?? 0;
  if (!walls.length) { if (fall.surfaces) fall.surfaces.into = []; return; }
  const fields = [...new Set(walls.map(({ field }) => field))], start = new Map<SolidField, number>();
  let room = FALL_SOLIDS * SOLID_ROWS;
  for (const field of fields) { start.set(field, room); room += field.data.length; }
  let on = fall.surfaces;
  if (!on || on.room < room) {
    on?.buffer.dispose?.();
    const buffer: N = instancedArray(new Float32Array(room * 4), 'vec4');
    on = fall.surfaces = { buffer, node: fall.surfaceOf(buffer), room, fields: [], into: on?.into ?? [], moving: false, sent: false };
  }
  const data = on.buffer.value, into = data.array as Float32Array;
  // (Their fields only when they are others: they turn and move as they are.)
  const others = fields.length !== on.fields.length || fields.some((field, k) => field !== on.fields[k]);
  if (others) { for (const field of fields) packField(field, into, start.get(field)! * 4); on.fields = fields; on.sent = false; }
  const had = on.into, over = steps <= LAG && had.length === walls.length ? 1 / (steps * STEP) : 0;
  let moving = false;
  walls.forEach(({ field, into: rows, scale }, k) => {
    // Where a place of it is now, less where that same place was: `rows` takes it to the solid, `was` back out from there.
    const was = over && had[k]!.some((v, i) => v !== rows[i]) ? inverseRows(had[k]!) : null, going = new Array<number>(12).fill(0);
    if (was) {
      moving = true;
      for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) going[r * 4 + c] = ((r === c ? 1 : 0) - (was[r * 4]! * rows[c]! + was[r * 4 + 1]! * rows[4 + c]! + was[r * 4 + 2]! * rows[8 + c]! + (c === 3 ? was[r * 4 + 3]! : 0))) * over;
    }
    into.set([...rows, ...field.origin, field.cell, ...field.size, start.get(field)!, scale, 0, 0, 0, ...going], k * SOLID_ROWS * 4);
  });
  if (!on.sent) { data.clearUpdateRanges(); data.needsUpdate = true; }
  else if (moving || on.moving || !had.length || walls.some(({ into: rows }, k) => rows.some((v, i) => v !== had[k]?.[i]))) {
    // (A frame that is not drawn leaves its own asked for: once is enough.)
    if (!data.updateRanges.length) data.addUpdateRange(0, FALL_SOLIDS * SOLID_ROWS * 4);
    data.needsUpdate = true;
  }
  on.moving = moving;
  on.into = walls.map(({ into: rows }) => [...rows]);
}

/** Runs the steps a fall owes (`compute`: the renderer's), then places its copies. */
export function stepFall(fall: Fall, compute: (nodes: unknown[]) => void): void {
  let nodes: unknown[] = [];
  if (fall.steps > 0) { fall.uniforms.back.value = (fall.steps * SUB - 1) * DT; nodes.push(fall.sets); }
  const hits = fall.hits && fall.uniforms.wallCount.value > 0, surfaces = fall.uniforms.solidCount.value > 0 ? fall.surfaces?.node : null;
  for (let k = 0; k < fall.steps; k++) {
    if (k === fall.steps - 1) nodes.push(fall.keeps);
    nodes.push(fall.near);
    for (let s = 0; s < SUB; s++) {
      nodes.push(fall.places, fall.forces);
      if (hits) nodes.push(fall.hits);
      if (surfaces) { nodes.push(surfaces); fall.surfaces!.sent = true; }
      nodes.push(fall.moves, fall.ticks);
    }
    fall.time += STEP;
    // (A long way is sent in stretches.)
    if (k % LAG === LAG - 1) { compute(nodes); nodes = []; }
  }
  fall.steps = 0;
  nodes.push(...fall.placings);
  if (nodes.length) compute(nodes);
}
