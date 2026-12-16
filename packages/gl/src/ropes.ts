// Rope on the GPU: the engine's chains (modifiers/rope.ts) as a compute shader, one rope per invocation, each
// stepped as the engine steps it (its nodes one after another, then its links a few times over), so hundreds of
// ropes cost the CPU nothing. The nodes live in a storage buffer that the ropes' own vertex shader reads: each is
// drawn as a ribbon along the smooth curve through its nodes. Same forces and the same values as the engine's.
import type { WindSpec } from '@svertik/engine';
import { Fn, If, Loop, attribute, dot, float, instanceIndex, instancedArray, int, length, max, min, select, sqrt, uniform, varying, varyingProperty, vec2, vec3, vec4 } from 'three/tsl';
import { BufferGeometry, Float32BufferAttribute, InstancedBufferGeometry, Vector2, Vector3 } from 'three';
import { noiseNode, type NoiseTables } from './deform';
import { airNode, placeAir } from './air';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** The engine's: the step, the time a restarted rope is given to settle into its motion, and the longest catch-up. */
const STEP = 1 / 120;
const WARMUP = 2;
const FROM_START = 10;
const MAX_ADVANCE = 1.5;
const ALONG = 0.15;
/** Steps of Settle at most. */
const MAX_SETTLE = 1200;
/** Pieces each link is drawn with (along the curve through the nodes). */
const PIECES = 3;

/** Ropes left to the GPU: what the painter needs to run and draw them (each.ts fills it in). */
export interface RopeSpec {
  /** The Rope's id: its state is kept under it. */
  key: string;
  /** How many ropes, and the nodes of each. */
  count: number;
  nodes: number;
  /** Each node as drawn (x, y), rope after rope; `version` changes when they do. */
  home: Float32Array;
  version: number;
  /** The nodes are where the ropes are now (the engine ran them): they are only drawn. */
  placed?: boolean;
  /** Which ends ride on another rope: the engine's tiesOf. */
  ties?: Float32Array | null;
  /** Each rope's colour (r, g, b in 0–1). */
  colors: Float32Array;
  time: number;
  /** px/s². */
  gravity: number;
  damping: number;
  iterations: number;
  /** The far end hangs free. */
  free: boolean;
  /** How much longer than drawn each link is, and how much of its error a pass takes away (the engine's ropeGrip). */
  slack: number;
  grip: number;
  /** Pull towards the drawn shape (1/s²). */
  keep: number;
  /** The round obstacle: x, y, radius. */
  pointer: [number, number, number];
  /** Seconds it is left to settle before time 0. */
  settle: number;
  wind: WindSpec | null;
  /** Ends after the Rope: a dot at each rope's start, its end or both, `size` across, in the rope's colour or its own (r, g, b in 0–1). */
  tips?: { size: number; start: boolean; end: boolean; color: [number, number, number] | null; opacity: number };
}

export interface Ropes {
  key: string;
  count: number;
  nodes: number;
  /** x, y now and one step ago, per node; and as drawn. */
  state: N;
  home: N;
  colors: N;
  uniforms: Record<string, N>;
  /** One step of every rope; and their speed taken away (what is one step ago becomes now). */
  node: N;
  still: N;
  /** The ends' ties, and where each is held (worked out before each step by `hold`; `snap` takes the ends there). */
  ties: N;
  hold: N;
  snap: N;
  tied: boolean;
  time: number;
  started: string;
  homeVersion: number;
  /** The obstacle at the last step. */
  pointer: [number, number, number];
  /** What to run before this frame is drawn (the view runs it). */
  plan: { settle: number; steps: number; from: [number, number, number]; to: [number, number, number]; spec: RopeSpec } | null;
}

export function createRopes(key: string, count: number, nodes: number, tables: NoiseTables): Ropes {
  const total = count * nodes;
  const state: N = instancedArray(new Float32Array(total * 4), 'vec4');
  const home: N = instancedArray(new Float32Array(total * 2), 'vec2');
  const colors: N = instancedArray(new Float32Array(count * 4), 'vec4');
  const ties: N = instancedArray(new Float32Array(count * 8).fill(-1), 'vec4');
  const held: N = instancedArray(new Float32Array(count * 4), 'vec2');
  const u = {
    tied: uniform(0), gravity: uniform(0), keepSpeed: uniform(1), iterations: uniform(1), free: uniform(0), keep: uniform(0), slack: uniform(0), grip: uniform(1), time: uniform(0),
    pointer: uniform(new Vector3()),
    wind: uniform(new Vector2()), steady: uniform(1), gust: uniform(0), gustRate: uniform(0), turbulence: uniform(0), eddy: uniform(1), catch: uniform(0), row: uniform(0), from: uniform(new Vector2()), radial: uniform(0),
  } as Record<string, N>;
  const noise = noiseNode(tables);
  const air = airNode(u, u.time, noise);
  const node = Fn(() => {
    const base: N = int(instanceIndex).mul(nodes).toVar();
    const at = (i: N): N => state.element(base.add(i));
    // The nodes that move: all but the first, and but the last when it is pinned too.
    const end: N = select(u.free.greaterThan(0.5), int(nodes), int(nodes - 1)).toVar();
    // The pinned ends are where they are drawn now, or where the rope they are tied to has taken them.
    const pin = (i: N, end: N): void => {
      const p: N = home.element(base.add(i)).toVar();
      If(u.tied.greaterThan(0.5), () => { p.assign(held.element(int(instanceIndex).mul(2).add(end))); });
      at(i).assign(vec4(p, p));
    };
    pin(int(0), int(0));
    If(u.free.lessThan(0.5), () => { pin(int(nodes - 1), int(1)); });
    const pr: N = u.pointer.z, centre: N = u.pointer.xy;
    Loop({ start: int(1), end, type: 'int', condition: '<' }, ({ i }: { i: N }) => {
      const me: N = at(i).toVar();
      const p: N = me.xy.toVar(), was: N = me.zw.toVar();
      const a: N = home.element(base.add(i)).sub(p).mul(u.keep).add(vec2(0, u.gravity)).toVar();
      If(u.catch.greaterThan(0), () => {
        // Dragged towards the air's speed, across the rope more than along it.
        const r: N = air(p).sub(p.sub(was).div(STEP)).toVar();
        const t: N = at((min as N)(i.add(1), int(nodes - 1))).xy.sub(at(i.sub(1)).xy).toVar();
        const unit: N = t.div(max(length(t), float(1e-9))).toVar();
        a.addAssign(r.sub(unit.mul(dot(r, unit).mul(1 - ALONG))).mul(u.catch));
      });
      at(i).assign(vec4(p.add(p.sub(was).mul(u.keepSpeed)).add(a.mul(STEP * STEP)), p));
    });
    Loop({ start: int(0), end: int(u.iterations), type: 'int', condition: '<' }, () => {
      Loop({ start: int(0), end: int(nodes - 1), type: 'int', condition: '<' }, ({ i }: { i: N }) => {
        const a: N = at(i).toVar(), b: N = at(i.add(1)).toVar();
        const d: N = b.xy.sub(a.xy).toVar(), far: N = max(length(d), float(1e-9)).toVar();
        const rest: N = length(home.element(base.add(i).add(1)).sub(home.element(base.add(i)))).mul(u.slack.add(1)).toVar();
        // (A rope with slack only pulls: its links may be shorter while it falls.)
        const loose: N = u.slack.greaterThan(0).and(far.lessThan(rest));
        const k: N = d.mul(select(loose, float(0), far.sub(rest).div(far).mul(u.grip))).toVar();
        // A pinned end doesn't move: the link moves only its free end (fully), or both (half each).
        const last: N = i.equal(int(nodes - 2)).and(u.free.lessThan(0.5));
        const wa: N = select(i.equal(int(0)), float(0), select(last, float(1), float(0.5))), wb: N = select(last, float(0), select(i.equal(int(0)), float(1), float(0.5)));
        at(i).assign(vec4(a.xy.add(k.mul(wa)), a.zw));
        at(i.add(1)).assign(vec4(b.xy.sub(k.mul(wb)), b.zw));
      });
      If(pr.greaterThan(0), () => {
        Loop({ start: int(1), end, type: 'int', condition: '<' }, ({ i }: { i: N }) => {
          const me: N = at(i).toVar();
          const o: N = me.xy.sub(centre).toVar(), d: N = length(o).toVar();
          If(d.lessThan(pr), () => {
            const out: N = select(d.greaterThan(1e-9), o.mul(pr.div(max(d, float(1e-9)))), vec2(0, pr.negate()));
            at(i).assign(vec4(centre.add(out), me.zw));
          });
        });
      });
    });
  })().compute(count);
  const still = Fn(() => {
    const me: N = state.element(instanceIndex);
    state.element(instanceIndex).assign(vec4(me.xy, me.xy));
  })().compute(total);
  const place = (end: N): N => int(end.div(2)).mul(nodes).add(end.mod(2).mul(nodes - 1));
  const hold = Fn(() => {
    const end: N = int(instanceIndex).toVar(), tie: N = ties.element(end).toVar(), n: N = int(max(tie.x, float(0))).toVar();
    const a: N = state.element(n).xy, b: N = state.element((min as N)(n.add(1), int(total - 1))).xy;
    held.element(end).assign(select(tie.x.lessThan(0), home.element(place(end)), a.add(b.sub(a).mul(tie.y)).add(tie.zw)));
  })().compute(count * 2);
  const snap = Fn(() => {
    const end: N = int(instanceIndex).toVar(), p: N = held.element(end);
    state.element(place(end)).assign(vec4(p, p));
  })().compute(count * 2);
  return { key, count, nodes, state, home, colors, uniforms: u, node, still, ties, hold, snap, tied: false, time: 0, started: '', homeVersion: -1, pointer: [0, 0, 0], plan: null };
}

/** This frame's values and what the ropes owe; started again when they are new or time went back or jumped. */
export function updateRopes(ropes: Ropes, spec: RopeSpec, tables: NoiseTables): void {
  const time = Math.max(0, spec.time), started = `${spec.count}|${spec.nodes}|${spec.free}|${spec.settle}|${!!spec.placed}`;
  ropes.plan = null;
  ropes.uniforms.slack!.value = spec.placed ? 0 : spec.slack;
  const placed = !!spec.placed && ropes.homeVersion !== spec.version;
  if (ropes.homeVersion !== spec.version) {
    (ropes.home.value.array as Float32Array).set(spec.home);
    ropes.home.value.needsUpdate = true;
    (ropes.colors.value.array as Float32Array).set(spec.colors);
    ropes.colors.value.needsUpdate = true;
    ropes.homeVersion = spec.version;
    ropes.tied = !!spec.ties && !spec.placed;
    if (ropes.tied) {
      const own = ropes.ties.value.array as Float32Array;
      own.fill(-1);
      own.set(spec.ties!);
      ropes.ties.value.needsUpdate = true;
    }
  }
  let settle = 0;
  if (placed || ropes.started !== started || time < ropes.time - STEP || time - ropes.time > MAX_ADVANCE) {
    const state = ropes.state.value.array as Float32Array;
    for (let i = 0, n = spec.count * spec.nodes; i < n; i++) {
      const x = spec.home[i * 2]!, y = spec.home[i * 2 + 1]!;
      state[i * 4] = x; state[i * 4 + 1] = y; state[i * 4 + 2] = x; state[i * 4 + 3] = y;
    }
    ropes.state.value.needsUpdate = true;
    ropes.started = started;
    // (From time 0 near the start, as the engine's: the document's Head start.)
    ropes.time = time <= FROM_START ? 0 : Math.max(0, time - WARMUP);
    ropes.pointer = spec.pointer;
    if (spec.placed) ropes.time = time;
    settle = Math.min(MAX_SETTLE, Math.round(Math.max(0, spec.settle) / STEP));
  }
  if (spec.placed) return;
  const steps = Math.floor((time - ropes.time) / STEP + 1e-6);
  if (steps <= 0 && !settle) return;
  const wind = spec.wind;
  if (wind) ropes.uniforms.row.value = tables.row(Math.round(wind.seed));
  ropes.plan = { settle, steps: Math.max(0, steps), from: ropes.pointer, to: spec.pointer, spec };
}

/** Runs what the ropes owe (`compute`: the renderer's), their clock moving on with each step. */
export function stepRopes(ropes: Ropes, compute: (node: unknown) => void): void {
  const plan = ropes.plan;
  if (!plan) return;
  const u = ropes.uniforms, { spec } = plan, wind = spec.wind;
  u.gravity.value = spec.gravity; u.iterations.value = spec.iterations; u.free.value = spec.free ? 1 : 0; u.keep.value = spec.keep; u.grip.value = spec.grip;
  if (wind) {
    (u.wind.value as Vector2).set(wind.velocity[0], wind.velocity[1]);
    u.steady.value = wind.steady ?? 1; placeAir(u, wind);
    u.gust.value = wind.gust; u.gustRate.value = Math.max(0, wind.gustRate); u.turbulence.value = wind.scale > 0 ? Math.max(0, wind.turbulence) : 0; u.eddy.value = wind.scale > 0 ? wind.scale : 1;
  }
  const blowing = wind && Math.hypot(wind.velocity[0], wind.velocity[1]) > 1e-9 ? Math.max(0, wind.catch) : 0;
  u.tied.value = ropes.tied ? 1 : 0;
  const step = () => { if (ropes.tied) compute(ropes.hold); compute(ropes.node); };
  if (plan.settle) {
    // Settle: the drawn pose falls into its rest shape (heavily damped, no wind, no pointer) before time 0.
    u.keepSpeed.value = Math.exp(-Math.max(spec.damping, 2.5) * STEP); u.catch.value = 0; u.time.value = 0;
    (u.pointer.value as Vector3).set(0, 0, 0);
    for (let k = 0; k < plan.settle; k++) step();
    compute(ropes.still);
  }
  u.keepSpeed.value = Math.exp(-spec.damping * STEP); u.catch.value = blowing;
  const { from, to } = plan;
  for (let s = 1; s <= plan.steps; s++) {
    const t = s / plan.steps;
    ropes.time += STEP;
    u.time.value = ropes.time;
    (u.pointer.value as Vector3).set(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t);
    step();
  }
  if (ropes.tied) { compute(ropes.hold); compute(ropes.snap); }
  if (plan.steps > 0) ropes.pointer = to;
  ropes.plan = null;
}

/**
 * The mesh of one rope, drawn once per rope: along it, PIECES points per link and one more, each twice (one for
 * each side of the stroke), and a row beyond each end (where a round cap goes). `position`: the link, how far
 * along it (0–1; −1 and 2: the rows beyond the ends), and the side (−1 or 1).
 */
export function ropeGeometry(nodes: number): InstancedBufferGeometry {
  const links = nodes - 1, rows = links * PIECES + 1;
  const position: number[] = [], index: number[] = [];
  const row = (link: number, t: number) => {
    position.push(link, t, -1, link, t, 1);
    const a = position.length / 3 - 4;
    if (a >= 0) index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  };
  row(0, -1);
  for (let r = 0; r < rows; r++) {
    const link = Math.min(links - 1, Math.floor(r / PIECES));
    row(link, r / PIECES - link);
  }
  row(links - 1, 2);
  const strip = new BufferGeometry();
  strip.setAttribute('position', new Float32BufferAttribute(position, 3));
  strip.setIndex(index);
  const out = new InstancedBufferGeometry();
  out.index = strip.index;
  out.setAttribute('position', strip.getAttribute('position'));
  return out;
}

/** What changes per frame in the ropes' drawing. */
export interface RopeUniforms {
  depth: N; width: N; opacity: N;
  /** Screen pixels per unit of the drawing. */
  scale: N;
  /** The stroke's dashes: how long each is, the gap after it (0: no dashes) and where the pattern starts; 1 with round caps. */
  dash: N; gap: N; offset: N; round: N;
}
export const ropeUniforms = (): RopeUniforms => ({ depth: uniform(0), width: uniform(1), opacity: uniform(1), scale: uniform(1), dash: uniform(0), gap: uniform(0), offset: uniform(0), round: uniform(0) });

/** How far apart in depth two ropes are (batch.ts DEPTH_STEP). */
const DEPTH_STEP = 1e-3;

/**
 * The position, colour and opacity nodes of the ropes, for `ropeGeometry`: the smooth curve through each one's
 * nodes (as the engine draws it), as wide as the stroke, with its dashes and caps worked out per pixel.
 */
export function ropeNodes(ropes: Ropes, uniforms: RopeUniforms): { position: N; color: N; opacity: N } {
  const { nodes, state, home } = ropes;
  // The stroke's width on the screen, and the one it is drawn with (never thinner than a pixel).
  const wide: N = uniforms.width.mul(uniforms.scale), drawn: N = max(wide, float(1));
  // How far the mesh goes beyond the stroke's middle line and its ends: half the stroke and a pixel to fade over.
  const margin: N = drawn.mul(0.5).add(1).div(uniforms.scale);
  // Along the rope (in the drawing's units, from its start), its whole length, and across it (in pixels).
  const run: N = varyingProperty('float', 'ropeRun'), whole: N = varyingProperty('float', 'ropeLength'), across: N = varyingProperty('float', 'ropeAcross');
  const position = Fn(() => {
    const where: N = attribute('position', 'vec3');
    const base: N = int(instanceIndex).mul(nodes).toVar(), link: N = int(where.x).toVar(), t: N = where.y.clamp(0, 1).toVar();
    const at = (i: N): N => state.element(base.add(i.clamp(0, nodes - 1))).xy;
    const p0: N = at(link.sub(1)).toVar(), p1: N = at(link).toVar(), p2: N = at(link.add(1)).toVar(), p3: N = at(link.add(2)).toVar();
    // Catmull-Rom through the nodes.
    const a: N = p1.mul(2), b: N = p2.sub(p0), c: N = p0.mul(2).sub(p1.mul(5)).add(p2.mul(4)).sub(p3), d: N = p1.mul(3).sub(p0).sub(p2.mul(3)).add(p3);
    const p: N = a.add(b.mul(t)).add(c.mul(t.mul(t))).add(d.mul(t.mul(t).mul(t))).mul(0.5).toVar();
    const along: N = b.add(c.mul(t.mul(2))).add(d.mul(t.mul(t).mul(3))).toVar();
    const way: N = select(dot(along, along).greaterThan(1e-12), along, p2.sub(p1)).toVar();
    const unit: N = way.div(max(sqrt(dot(way, way)), float(1e-9))).toVar();
    // (The rows beyond the ends: straight on from them.)
    const beyond: N = select(where.y.lessThan(0), margin.negate(), select(where.y.greaterThan(1), margin, float(0))).toVar();
    // Its links are all as long as drawn (the chain doesn't stretch).
    const rest: N = length(home.element(base.add(1)).sub(home.element(base))).mul(ropes.uniforms.slack!.add(1)).toVar();
    run.assign(float(link).add(t).mul(rest).add(beyond));
    whole.assign(rest.mul(nodes - 1));
    across.assign(where.z.mul(drawn.mul(0.5).add(1)));
    const side: N = vec2(unit.y.negate(), unit.x).mul(where.z).mul(margin);
    return vec3(p.add(unit.mul(beyond)).add(side), uniforms.depth.add(float(instanceIndex).mul(DEPTH_STEP)));
  })();
  // How much of each pixel the stroke covers. Across it: all inside, fading over the pixel at its edge. Along it:
  // how far the pixel is from the ink (beyond an end, or in a gap between dashes), which a butt cap cuts there and
  // a round one turns into a half disc. A stroke thinner than a pixel is drawn a pixel wide and as much fainter,
  // so many thin lines side by side make no moiré.
  const cover: N = Fn(() => {
    // (Negative inside the ink: how far in. A butt cap fades over the pixel at the edge, half in and half out of it.)
    const out: N = max(run.negate(), run.sub(whole)).toVar();
    const period: N = uniforms.dash.add(uniforms.gap);
    If(uniforms.gap.greaterThan(0).and(period.greaterThan(1e-6)), () => {
      const m: N = run.add(uniforms.offset).mod(period).toVar();
      out.assign(max(out, select(m.lessThanEqual(uniforms.dash), max(m.negate(), m.sub(uniforms.dash)), min(m.sub(uniforms.dash), period.sub(m)))));
    });
    const far: N = out.mul(uniforms.scale).toVar(), half: N = drawn.mul(0.5);
    const past: N = max(far, float(0));
    const rounded: N = half.add(0.5).sub(sqrt(past.mul(past).add(across.mul(across)))).clamp(0, 1);
    const cut: N = half.add(0.5).sub(across.abs()).clamp(0, 1).mul(float(0.5).sub(far).clamp(0, 1));
    return select(uniforms.round.greaterThan(0.5), rounded, cut).mul(wide.div(drawn));
  })();
  return { position, color: varying((ropes.colors.toAttribute() as N).xyz), opacity: uniforms.opacity.mul(cover) };
}

/** The mesh of the dots at the ropes' ends (Ends), drawn once per rope: a square per end. `position`: its corner (−1…1) and which end (0 the start, 1 the end). */
export function tipGeometry(start: boolean, end: boolean): InstancedBufferGeometry {
  const position: number[] = [], index: number[] = [];
  for (const which of [...(start ? [0] : []), ...(end ? [1] : [])]) {
    const a = position.length / 3;
    position.push(-1, -1, which, 1, -1, which, -1, 1, which, 1, 1, which);
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const quad = new BufferGeometry();
  quad.setAttribute('position', new Float32BufferAttribute(position, 3));
  quad.setIndex(index);
  const out = new InstancedBufferGeometry();
  out.index = quad.index;
  out.setAttribute('position', quad.getAttribute('position'));
  return out;
}

/** What changes per frame in the dots: `own`, 1 to paint them `color` instead of each rope's. */
export interface TipUniforms { depth: N; size: N; opacity: N; scale: N; own: N; color: N }
export const tipUniforms = (): TipUniforms => ({ depth: uniform(0), size: uniform(8), opacity: uniform(1), scale: uniform(1), own: uniform(0), color: uniform(new Vector3(1, 1, 1)) });

/** The position, colour and opacity nodes of the dots, for `tipGeometry`: a disc where each rope's end is now, its edge faded by coverage. */
export function tipNodes(ropes: Ropes, uniforms: TipUniforms): { position: N; color: N; opacity: N } {
  const { nodes, state } = ropes;
  // Its radius on the screen, and the square's half side (a pixel more, to fade over).
  const radius: N = uniforms.size.mul(0.5).mul(uniforms.scale), half: N = radius.add(1);
  const corner: N = varyingProperty('vec2', 'tipCorner');
  const position = Fn(() => {
    const where: N = attribute('position', 'vec3');
    const node: N = int(instanceIndex).mul(nodes).add(select(where.z.greaterThan(0.5), int(nodes - 1), int(0)));
    corner.assign(where.xy.mul(half));
    return vec3(state.element(node).xy.add(where.xy.mul(half.div(uniforms.scale))), uniforms.depth.add(float(instanceIndex).mul(DEPTH_STEP)));
  })();
  const cover: N = radius.add(0.5).sub(length(corner)).clamp(0, 1);
  const color: N = select(uniforms.own.greaterThan(0.5), uniforms.color, varying((ropes.colors.toAttribute() as N).xyz));
  return { position, color, opacity: uniforms.opacity.mul(cover) };
}
