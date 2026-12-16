import { flatten, type Cubic, type Geometry, type SubPath, type Vec2, type WindSpec } from '../geometry';
import { airAt } from './wind-field';
import { defineModifier, fromFraction } from '../modifier';
import { tiesOf } from './rope-ties';
import { piecesOf, reversed, type Piece, type Pieces } from './rope-pins';

// Rope: every open path becomes a hanging rope pinned at its two ends. A Verlet chain of equal-ish links
// (their rest length is the one of the drawn path, so a path that is already a catenary stays at rest),
// gravity, the air of a Wind before it, and a round obstacle (the pointer) that pushes the links out of its way.
//
// It is stateful: the chain is stepped forward from the last time it was shown. The state lives in a WeakMap keyed
// by the input geometry; when the lines themselves change while time runs (Wave Lines, an animated String Art),
// each one goes on from the chain of the line nearest to it a frame before (`carried`). A jump back in time, or a long jump forward, restarts the chain at rest
// a couple of seconds before the asked time and replays it with the current pointer.

const STEP = 1 / 120;
const WARMUP = 2;
/** A rope started no later than this is simulated from time 0 (the document's Head start: its motion at the start is always the same); later, WARMUP seconds. */
const FROM_START = 10;
const MAX_ADVANCE = 1.5;

interface Rope {
  /** Interleaved x, y of the nodes now and one step ago; and as they were drawn. */
  pos: Float64Array;
  prev: Float64Array;
  home: Float64Array;
  /** Rest length of each link. */
  rest: Float64Array;
  /** The longest link: how far a node can be moved by the constraints in one step. */
  link: number;
}

interface Place { shape: number; rope: Rope; /** Its far end hangs free. */ free: boolean }

interface State {
  t: number;
  /** The time it was last asked for (`t` goes by whole steps). */
  shown: number;
  /** The pointer (x, y, radius) at the last step; interpolated to the new one. */
  pointer: [number, number, number];
  ropes: Place[];
  /** Which ends ride on another rope (a web's threads): tiesOf. */
  ties: Float32Array | null;
}

/** The ties of a web's threads; other ropes are held where they were drawn. */
const tied = (geo: Geometry, ropes: readonly Place[], segments: number): Float32Array | null => {
  if (!ropes.length || ropes.some(({ shape, free }) => free || !geo.shapes[shape]!.web || geo.shapes[shape]!.pins?.length)) return null;
  const home = new Float64Array(ropes.length * (segments + 1) * 2);
  ropes.forEach(({ rope }, i) => home.set(rope.home, i * (segments + 1) * 2));
  return tiesOf(home, segments + 1);
};

/** Takes the ends that ride on another rope to where it is now. */
function ride(ropes: Place[], ties: Float32Array | null): void {
  if (!ties) return;
  const nodes = ropes[0]!.rope.pos.length / 2;
  for (let e = 0; e < ropes.length * 2; e++) {
    const n = ties[e * 4]!;
    if (n < 0) continue;
    const other = ropes[Math.floor(n / nodes)]!.rope.pos, i = (n % nodes) * 2, t = ties[e * 4 + 1]!, { pos, prev } = ropes[e >> 1]!.rope, at = e & 1 ? pos.length - 2 : 0;
    prev[at] = pos[at] = other[i]! + (other[i + 2]! - other[i]!) * t + ties[e * 4 + 2]!;
    prev[at + 1] = pos[at + 1] = other[i + 1]! + (other[i + 3]! - other[i + 1]!) * t + ties[e * 4 + 3]!;
  }
}

// By identity when the input is the same object, otherwise by a structural signature (a stack upstream of
// Rope, such as Clone, hands over a new object every frame with the same paths).
const states = new WeakMap<Geometry, Map<string, State>>();
const pieces = new WeakMap<Geometry, Map<string, Pieces>>();
const bySignature = new Map<string, State>();
const MAX_SIGNATURES = 8;

/** Each Rope's chains as last shown, by effect (and element): a few, as the same effect may be evaluated at several times (onion skin) or for several instances. */
const live = new Map<string, State[]>();
const MAX_LIVE = 4;
/** Lines that changed go on from the chains of at most this long before (seconds): more is a jump. */
const CARRY = 0.5;

/** How far apart the ends of two ropes are, as drawn (px², the two added). */
function apart(a: Rope, b: Rope): number {
  const p = a.home, q = b.home, i = p.length - 2, j = q.length - 2;
  return (p[0]! - q[0]!) ** 2 + (p[1]! - q[1]!) ** 2 + (p[i]! - q[j]!) ** 2 + (p[i + 1]! - q[j + 1]!) ** 2;
}

/** The chains of a frame before under the lines as they are now: each takes up the movement of the nearest one. */
function carried(before: readonly Place[], now: Place[]): Place[] {
  let next = 0;
  for (const { rope } of now) {
    // (Mostly the same lines in the same order: the nearest of those around its place; otherwise, the nearest of all.)
    let best = -1, close = (2 * rope.link) ** 2;
    for (let j = Math.max(0, next - 2); j <= Math.min(before.length - 1, next + 2); j++) {
      const d = apart(rope, before[j]!.rope);
      if (d < close) { close = d; best = j; }
    }
    if (best < 0) {
      let least = Infinity;
      before.forEach((old, j) => { const d = apart(rope, old.rope); if (d < least) { least = d; best = j; } });
    }
    next = best + 1;
    const old = before[best]!.rope, far = apart(rope, old) > (8 * rope.link) ** 2;
    // A line that is new there: the shape the nearest one has taken, from its own place.
    for (let i = 0; i < rope.pos.length; i++) {
      const shift = far ? rope.home[i]! - old.home[i]! : 0;
      rope.pos[i] = old.pos[i]! + shift;
      rope.prev[i] = old.prev[i]! + shift;
    }
  }
  return now;
}

/** A cheap fingerprint of the ropes: their count, ends, middle and number of segments. */
function signature(ropes: readonly Piece[]): string {
  let h = 17, n = 0;
  for (const { path: sp } of ropes) {
    const middle = sp.segs[sp.segs.length >> 1]?.c1 ?? sp.start;
    const last = sp.segs.length ? sp.segs[sp.segs.length - 1]!.p : sp.start;
    h = (Math.imul(h, 31) + Math.round(sp.start[0] * 4) + Math.imul(Math.round(sp.start[1] * 4), 7) + Math.imul(Math.round(last[0] * 4), 13) + Math.imul(Math.round(last[1] * 4), 19) + Math.imul(Math.round(middle[0] * 4), 23) + Math.imul(Math.round(middle[1] * 4), 29) + sp.segs.length) | 0;
    n++;
  }
  return `${n}:${h}`;
}

/** Resamples a polyline to `n` points, equally spaced along its length. */
function resample(pts: Vec2[], n: number): Vec2[] {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  const total = cum[cum.length - 1]!;
  if (total === 0) return Array.from({ length: n }, () => pts[0]!);
  const out: Vec2[] = [];
  let j = 1;
  for (let k = 0; k < n; k++) {
    const d = (total * k) / (n - 1);
    while (j < pts.length - 1 && cum[j]! < d) j++;
    const span = cum[j]! - cum[j - 1]!;
    const u = span > 0 ? (d - cum[j - 1]!) / span : 0;
    out.push([pts[j - 1]![0] + (pts[j]![0] - pts[j - 1]![0]) * u, pts[j - 1]![1] + (pts[j]![1] - pts[j - 1]![1]) * u]);
  }
  return out;
}

/** A path as a rope's nodes: `segments` + 1 points, equally spaced along it (for hosts that run the chain themselves: svertikGL). */
export const ropePoints = (sp: SubPath, segments: number): Vec2[] => resample(flatten(sp, 8), segments + 1);

function build(pieces: readonly Piece[], segments: number): Place[] {
  return pieces.map(({ shape, path, free }) => {
    const pts = resample(flatten(path, 8), segments + 1);
    const n = pts.length;
    const pos = new Float64Array(n * 2), rest = new Float64Array(n - 1);
    pts.forEach(([x, y], i) => { pos[i * 2] = x; pos[i * 2 + 1] = y; });
    for (let i = 0; i < n - 1; i++) rest[i] = Math.hypot(pos[i * 2 + 2]! - pos[i * 2]!, pos[i * 2 + 3]! - pos[i * 2 + 1]!);
    return { shape, free, rope: { pos, prev: pos.slice(), home: pos.slice(), rest, link: Math.max(...rest) } };
  });
}

interface Forces { gravity: number; damping: number; iterations: number; /** Pull of each node towards where it was drawn (1/s²). */ keep?: number; /** How much longer than drawn each link is (a fraction of it). */ slack: number; /** ropeGrip */ grip: number }
/** What is left of each link's correction per step at Elastic 1 (a spring: the less, the further it stretches). */
const SOFTEST = 0.03;
/** How much of a link's error each of the `iterations` passes of a step takes away, for Elastic 0–1 (0: all of it). */
export const ropeGrip = (elastic: number, iterations: number) => (elastic > 0 ? 1 - Math.pow(1 - Math.pow(SOFTEST, Math.min(1, elastic)), 1 / iterations) : 1);
/** Keep shape at 1: a node a px away from its drawn place is pulled back this hard (px/s² per px). */
export const ROPE_KEEP = 240;
export const ROPE_STEP = 1 / 120;
/** How much of the air moving along a rope it still catches. */
export const ROPE_ALONG = 0.15;
/** How much of the air moving along the rope it still catches (it catches it broadside). */
const ALONG = 0.15;

/** `winds`: by shape index, the air it hangs in (Wind effects before Rope). */
function step(ropes: Place[], t: number, f: Forces, ptr: [number, number, number], winds: readonly (WindSpec[] | undefined)[] = []) {
  const keep = Math.exp(-f.damping * STEP);
  const [px, py, pr] = ptr;
  const pr2 = pr * pr;
  const air: [number, number] = [0, 0];
  ropes.forEach(({ rope, shape, free }) => {
    const { pos, prev, home, rest, link } = rope;
    const n = pos.length / 2;
    // The nodes that move: all but the first, and but the last when it is pinned too.
    const end = free ? n : n - 1, keepShape = f.keep ?? 0;
    const wind = winds[shape];
    let k = 0;
    for (const w of wind ?? []) k = Math.max(k, w.catch);
    // Only ropes with a node near the obstacle (before the step) need the contact test.
    let near = false;
    if (pr > 0) for (let i = 1; i < end; i++) {
      const dx = pos[i * 2]! - px, dy = pos[i * 2 + 1]! - py, reach = pr + 3 * link * (1 + f.slack);
      if (dx * dx + dy * dy < reach * reach) { near = true; break; }
    }
    for (let i = 1; i < end; i++) {
      const x = pos[i * 2]!, y = pos[i * 2 + 1]!;
      let ax = (home[i * 2]! - x) * keepShape, ay = (home[i * 2 + 1]! - y) * keepShape;
      if (k > 0) {
        // Dragged towards the air's speed, across the rope more than along it.
        air[0] = air[1] = 0;
        airAt(wind!, x, y, t, air);
        const rx = air[0] - (x - prev[i * 2]!) / STEP, ry = air[1] - (y - prev[i * 2 + 1]!) / STEP;
        const next = Math.min(n - 1, i + 1) * 2;
        let tx = pos[next]! - pos[i * 2 - 2]!, ty = pos[next + 1]! - pos[i * 2 - 1]!;
        const length = Math.hypot(tx, ty) || 1;
        tx /= length; ty /= length;
        const along = (rx * tx + ry * ty) * (1 - ALONG);
        ax += (rx - along * tx) * k; ay += (ry - along * ty) * k;
      }
      pos[i * 2] = x + (x - prev[i * 2]!) * keep + ax * STEP * STEP;
      pos[i * 2 + 1] = y + (y - prev[i * 2 + 1]!) * keep + (f.gravity + ay) * STEP * STEP;
      prev[i * 2] = x; prev[i * 2 + 1] = y;
    }
    for (let it = 0; it < f.iterations; it++) {
      for (let i = 0; i < n - 1; i++) {
        const dx = pos[i * 2 + 2]! - pos[i * 2]!, dy = pos[i * 2 + 3]! - pos[i * 2 + 1]!;
        const d = Math.sqrt(dx * dx + dy * dy) || 1e-9;
        const full = rest[i]! * (1 + f.slack);
        // (A rope with slack only pulls: its links may be shorter while it falls.)
        if (f.slack > 0 && d < full) continue;
        const k = (d - full) / d * f.grip;
        // A pinned end doesn't move: the link moves only its free end (fully), or both (half each).
        const last = i === n - 2 && !free;
        const wa = i === 0 ? 0 : last ? 1 : 0.5, wb = last ? 0 : i === 0 ? 1 : 0.5;
        pos[i * 2] = pos[i * 2]! + dx * k * wa; pos[i * 2 + 1] = pos[i * 2 + 1]! + dy * k * wa;
        pos[i * 2 + 2] = pos[i * 2 + 2]! - dx * k * wb; pos[i * 2 + 3] = pos[i * 2 + 3]! - dy * k * wb;
      }
      if (near) for (let i = 1; i < end; i++) {
        const dx = pos[i * 2]! - px, dy = pos[i * 2 + 1]! - py;
        const d2 = dx * dx + dy * dy;
        if (d2 < pr2) {
          const d = Math.sqrt(d2);
          const u = d > 1e-9 ? pr / d : 0;
          pos[i * 2] = px + (u ? dx * u : 0); pos[i * 2 + 1] = py + (u ? dy * u : -pr);
        }
      }
    }
  });
}

/** Catmull-Rom through the nodes, as cubics. */
function toCubics(pos: Float64Array): { start: Vec2; segs: Cubic[] } {
  const n = pos.length / 2;
  const at = (i: number): Vec2 => { const j = Math.max(0, Math.min(n - 1, i)); return [pos[j * 2]!, pos[j * 2 + 1]!]; };
  const segs: Cubic[] = [];
  for (let i = 0; i < n - 1; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    segs.push({
      c1: [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6],
      c2: [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6],
      p: p2,
    });
  }
  return { start: at(0), segs };
}

/**
 * Rope: open paths hang as ropes pinned at both ends, or at their start only (Pinned: a hair, a tentacle), and
 * pulled back to their drawn shape as much as Keep shape says. Gravity (fraction of the drawing size per s²), Damping
 * and Stiffness shape the chain, Slack makes it longer than drawn and Elastic lets it stretch, and a Wind before it blows it; Pointer and Radius place a round obstacle that pushes it. Bind
 * Time to the scene clock. A Pin before it holds the paths, closed ones too, at its points: each stretch between them is
 * a rope (rope-pins.ts). A web's threads (Spider Web) that end on another one are tied to it (rope-ties.ts). Closed paths no Pin holds are left alone.
 */
export const rope = defineModifier({
  type: 'rope',
  label: 'Rope',
  kind: 'deformer',
  params: {
    time: { type: 'number', default: 0, defaultExpr: 'scene.time', min: 0, max: 100000, step: 0.01, label: 'Time (s)' },
    gravity: { type: 'number', default: 1, min: 0, max: 10, step: 0.01, label: 'Gravity', unit: 'fraction', ramp: false },
    damping: { type: 'number', default: 0.8, min: 0, max: 20, step: 0.05, label: 'Damping', ramp: false },
    stiffness: { type: 'number', default: 14, min: 1, max: 60, step: 1, label: 'Stiffness', animatable: false, ramp: false },
    segments: { type: 'number', default: 24, min: 4, max: 120, step: 1, label: 'Segments', animatable: false, ramp: false },
    slack: { type: 'number', display: 'percent', default: 0, min: 0, max: 2, step: 0.01, label: 'Slack', ramp: false },
    elastic: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Elastic', ramp: false },
    pin: { type: 'enum', default: 'both', options: ['both', 'start'] as const, label: 'Pinned', animatable: false },
    keep: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Keep shape', ramp: false },
    pointer: { type: 'point', default: [-2, -2], unit: 'fraction', label: 'Pointer', group: 'Pointer' },
    space: { type: 'enum', default: 'box', options: ['box', 'scene'] as const, group: 'Pointer', label: 'Pointer in', animatable: false },
    radius: { type: 'number', default: 0, min: 0, max: 1, step: 0.005, label: 'Radius', unit: 'fraction', group: 'Pointer', ramp: false },
    settle: { type: 'number', default: 0, min: 0, max: 10, step: 0.1, label: 'Settle (s)', unit: 's', animatable: false, ramp: false },
  },
  apply(geo, p, ctx) {
    if (!geo.shapes.length) return geo;
    const segments = Math.max(4, Math.min(120, Math.round(p.segments)));
    const key = `${segments}|${p.pin}`;
    let byKey = states.get(geo);
    if (!byKey) states.set(geo, (byKey = new Map()));
    let own = pieces.get(geo);
    if (!own) pieces.set(geo, (own = new Map()));
    let parts = own.get(p.pin);
    if (!parts) own.set(p.pin, (parts = piecesOf(geo, p.pin === 'start')));
    const { ropes, cut } = parts;
    const sigKey = `${signature(ropes)}|${key}|${Math.round(Math.max(0, p.settle) * 100)}`;
    let st = byKey.get(key) ?? bySignature.get(sigKey);
    const liveKey = `${ctx.id ?? ''}|${ctx.element?.index ?? ''}|${key}`, mine = ctx.id ? live.get(liveKey) ?? [] : [];
    const size = Math.max(ctx.bounds.width, ctx.bounds.height) || 1;
    const keep = Math.max(0, Math.min(1, p.keep ?? 0));
    const forces: Forces = { gravity: Math.max(0, p.gravity) * size, damping: Math.max(0, p.damping), iterations: Math.max(1, Math.round(p.stiffness)), keep: keep * keep * ROPE_KEEP, slack: Math.max(0, p.slack ?? 0), grip: ropeGrip(p.elastic ?? 0, Math.max(1, Math.round(p.stiffness))) };
    const winds = geo.shapes.map((shape) => shape.wind);
    // `scene`: the pointer is in the rope's own coordinates (px), as scene.mouse.posX / posY give it.
    const [fx, fy] = p.space === 'scene' ? p.pointer : fromFraction(ctx.bounds, p.pointer);
    const target: [number, number, number] = [fx, fy, Math.max(0, p.radius) * size];
    const time = Math.max(0, p.time);
    // Other lines than a frame before: their chains go on.
    const running = mine.filter((s) => s.shown < time && time - s.shown <= CARRY && s.ropes.length && s.shown > (st?.shown ?? -1)).sort((a, b) => b.shown - a.shown);
    if (running.length && ropes.length) {
      const made = build(ropes, segments), latest = running.filter((s) => s.shown === running[0]!.shown);
      const last = latest.length > 1 ? latest.reduce((a, b) => (apart(made[0]!.rope, b.ropes[0]!.rope) < apart(made[0]!.rope, a.ropes[0]!.rope) ? b : a)) : latest[0]!;
      st = { t: last.t, shown: last.shown, pointer: last.pointer, ropes: carried(last.ropes, made), ties: tied(geo, made, segments) };
      mine.splice(mine.indexOf(last), 1);
      bySignature.set(sigKey, st);
      if (bySignature.size > MAX_SIGNATURES) bySignature.delete(bySignature.keys().next().value!);
    }
    if (!st || time < st.t - STEP || time - st.t > MAX_ADVANCE) {
      const made = build(ropes, segments);
      st = { t: time <= FROM_START ? 0 : Math.max(0, time - WARMUP), shown: time, pointer: target, ropes: made, ties: tied(geo, made, segments) };
      // Settle: the drawn pose falls into its rest shape (heavily damped, no wind, no pointer) before time 0.
      const calm: Forces = { ...forces, damping: Math.max(forces.damping, 2.5) };
      for (let s = Math.round(Math.max(0, p.settle) / STEP); s > 0; s--) { ride(st.ropes, st.ties); step(st.ropes, 0, calm, [0, 0, 0]); }
      for (const { rope } of st.ropes) rope.prev.set(rope.pos);
      bySignature.set(sigKey, st);
      if (bySignature.size > MAX_SIGNATURES) bySignature.delete(bySignature.keys().next().value!);
    }
    byKey.set(key, st);
    st.shown = time;
    if (ctx.id && mine[0] !== st) {
      const at = mine.indexOf(st);
      if (at >= 0) mine.splice(at, 1);
      mine.unshift(st);
      mine.length = Math.min(mine.length, MAX_LIVE);
      if (live.size > 256 && !live.has(liveKey)) live.clear();
      live.set(liveKey, mine);
    }
    const steps = Math.floor((time - st.t) / STEP + 1e-6);
    const from = st.pointer;
    for (let s = 1; s <= steps; s++) {
      const u = s / steps;
      st.t += STEP;
      // Where a line is held has moved: its ends get there over the frame's steps.
      for (const [r, { rope: { pos, prev, home }, free }] of st.ropes.entries()) {
        const left = steps - s + 1, end = pos.length - 2;
        for (const i of free ? [0, 1] : [0, 1, end, end + 1]) if (pos[i] !== home[i] && !(st.ties && st.ties[r * 8 + (i > 1 ? 4 : 0)]! >= 0)) prev[i] = pos[i] = left === 1 ? home[i]! : pos[i]! + (home[i]! - pos[i]!) / left;
      }
      ride(st.ropes, st.ties);
      step(st.ropes, st.t, forces, [from[0] + (target[0] - from[0]) * u, from[1] + (target[1] - from[1]) * u, from[2] + (target[2] - from[2]) * u], winds);
    }
    if (steps > 0) { st.pointer = target; ride(st.ropes, st.ties); }
    const placed = new Map<string, number>();
    ropes.forEach((r, i) => { if (!cut.has(`${r.shape}:${r.sub}`)) placed.set(`${r.shape}:${r.sub}`, i); });
    const now = st.ropes;
    return {
      ...geo,
      shapes: geo.shapes.map((shape, si) => ({
        ...shape,
        subpaths: shape.subpaths.map((sp, pi) => {
          const i = placed.get(`${si}:${pi}`), stretches = cut.get(`${si}:${pi}`);
          if (i !== undefined) return { ...sp, ...toCubics(now[i]!.rope.pos) };
          if (!stretches?.length) return sp;
          // Cut by Pins: its stretches one after another again, so it is still one path (and filled, if it was).
          const drawn = stretches.map((s) => { if (typeof s !== 'number') return s; const made = toCubics(now[s]!.rope.pos); return ropes[s]!.reversed ? reversed(made) : made; });
          return { ...sp, start: drawn[0]!.start, segs: drawn.flatMap((s) => s.segs) };
        }),
      })),
    };
  },
});
