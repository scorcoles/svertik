import { parsePathPointParam, readPathPointTarget, writePathPointTarget } from './manual-path';
import { formatPercent, parsePercent } from './units';
import { copyScene } from './scene-copy';
// Animation: keyframe tracks on any parameter (of an effect, of a primitive or of a node's
// placement). `sampleScene` gives the scene at a time: the rest of the engine doesn't change.
import { mixColor, parseColor, toHex } from './color';
import type { SceneNode, SceneV1 } from './document';
import type { ModifierInstance } from './engine';
import { hasTextExpressions, isNumericExpression, sceneHasExpressions } from './expression';

/**
 * Curve from one key to the next. `hold`: keeps the value until the next one (a jump). A custom curve is
 * written as in CSS, `cubic-bezier(x1, y1, x2, y2)`: x within 0–1, y free (it may overshoot).
 */
export type Ease =
  | 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out'
  | 'expo-in' | 'expo-out' | 'back-in' | 'back-out' | 'elastic-in' | 'elastic-out' | 'bounce-in' | 'bounce-out'
  | 'hold'
  | `cubic-bezier(${string})`;
export const EASES: Ease[] = [
  'linear', 'ease-in', 'ease-out', 'ease-in-out',
  'expo-in', 'expo-out', 'back-in', 'back-out', 'elastic-in', 'elastic-out', 'bounce-in', 'bounce-out',
  'hold',
];

export interface Keyframe {
  /** Time, in seconds. */
  t: number;
  value: unknown;
  ease?: Ease;
  /**
   * Only on a node's `position` track: the path's tangents at this key, in px from the key's point (in the
   * parent's axes), as a Bézier's handles. `in` comes from the previous key, `out` leaves for the next.
   * Absent: smooth, automatic. [0, 0]: a corner (straight to the neighbour).
   */
  in?: [number, number];
  out?: [number, number];
}

/**
 * What a track animates:
 * - `node`: the node's placement or visibility (x, y, scale, rotation, opacity);
 * - `shape`: a parameter of the primitive (radius, text, fillColor…);
 * - `modifier`: a parameter of an effect in its stack (by its id).
 */
export interface Track {
  id: string;
  node: string;
  on: 'node' | 'shape' | 'modifier' | 'composition';
  modifier?: string;
  /** With `modifier`, also `enabled`: turns the effect on and off (true / false, jumps at each key). */
  param: string;
  keys: Keyframe[];
  /**
   * How many times its keys play, one after another (1 by default). 0: forever.
   * Each lap starts `every` seconds after the previous one (by default, the length of the keys).
   */
  repeat?: number;
  every?: number;
  /**
   * Only on a node's `position` track: the object turns to face where it is going (After Effects'
   * auto-orient). Its own rotation is added on top: 0 points its right side along the path.
   */
  orient?: boolean;
}

export interface Animation {
  /** Duration in seconds. */
  duration: number;
  loop?: boolean;
  /** Keep the scene clock running after duration; timeline tracks hold their duration sample. Overrides loop. */
  infinite?: boolean;
  /** Starts by itself on load (yes by default). Without autoplay, only "play" interactions move it. */
  autoplay?: boolean;
  /** Frames per second keys snap to (24, 25, 30, 60…). */
  fps?: number;
  tracks: Track[];
  markers?: { id: string; name: string; t: number }[];
}

const EASE_OUT: Record<'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'expo-out' | 'back-out' | 'elastic-out' | 'bounce-out', (x: number) => number> = {
  linear: (x) => x,
  'ease-in': (x) => x * x * x,
  'ease-out': (x) => 1 - (1 - x) ** 3,
  'ease-in-out': (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2),
  // expo (very fast start), back (overshoots a little and comes back), elastic (spring)
  // and bounce (bounces against the end). back and elastic leave 0–1 on purpose. Their "in" versions, below.
  'expo-out': (x) => (x >= 1 ? 1 : 1 - 2 ** (-10 * x)),
  'back-out': (x) => {
    const c = 1.8;
    return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2;
  },
  'elastic-out': (x) => (x <= 0 ? 0 : x >= 1 ? 1 : 2 ** (-10 * x) * Math.sin(((x * 10 - 0.75) * 2 * Math.PI) / 3) + 1),
  'bounce-out': (x) => {
    const n = 7.5625, d = 2.75;
    if (x < 1 / d) return n * x * x;
    if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75;
    if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375;
    return n * (x -= 2.625 / d) * x + 0.984375;
  },
};
/** The "in" version of an "out" curve: the same, reversed (starts slowly and ends abruptly). */
const inOf = (out: (x: number) => number) => (x: number) => 1 - out(1 - x);
const EASE: Record<Ease, (x: number) => number> = {
  ...EASE_OUT,
  'expo-in': inOf(EASE_OUT['expo-out']),
  'back-in': inOf(EASE_OUT['back-out']),
  'elastic-in': inOf(EASE_OUT['elastic-out']),
  'bounce-in': inOf(EASE_OUT['bounce-out']),
  hold: () => 0,
};
export const ease = (name: Ease | undefined, x: number) => {
  const custom = name?.startsWith('cubic-bezier(') ? bezierCurve(name) : null;
  return (custom ?? EASE[name as Exclude<Ease, `cubic-bezier(${string})`> ?? 'ease-in-out'] ?? EASE.linear)(Math.max(0, Math.min(1, x)));
};

export type Bezier = [number, number, number, number];
/** The control points of a custom curve, `cubic-bezier(x1, y1, x2, y2)` (x clamped to 0–1); null if it isn't one. */
export function parseBezier(name: string | undefined): Bezier | null {
  const m = name?.match(/^cubic-bezier\(\s*([-\d.e]+)\s*,\s*([-\d.e]+)\s*,\s*([-\d.e]+)\s*,\s*([-\d.e]+)\s*\)$/);
  if (!m) return null;
  const [x1, y1, x2, y2] = m.slice(1).map(Number) as Bezier;
  if (![x1, y1, x2, y2].every(Number.isFinite)) return null;
  return [Math.max(0, Math.min(1, x1)), y1, Math.max(0, Math.min(1, x2)), y2];
}
/** A custom curve from its control points (rounded), as it is stored. */
export const bezierEase = ([x1, y1, x2, y2]: Bezier): Ease => {
  const r = (n: number) => String(Math.round(n * 1000) / 1000);
  return `cubic-bezier(${r(Math.max(0, Math.min(1, x1)))}, ${r(y1)}, ${r(Math.max(0, Math.min(1, x2)))}, ${r(y2)})`;
};
/**
 * The control points that draw (or come closest to) a named curve, to start a custom one from it; null for
 * those a single Bézier can't draw (elastic, bounce, hold).
 */
export function bezierOf(name: Ease | undefined): Bezier | null {
  const custom = parseBezier(name);
  if (custom) return custom;
  const NAMED: Partial<Record<Ease, Bezier>> = {
    linear: [0, 0, 1, 1], 'ease-in': [0.32, 0, 0.67, 0], 'ease-out': [0.33, 1, 0.68, 1], 'ease-in-out': [0.65, 0, 0.35, 1],
    'expo-in': [0.7, 0, 0.84, 0], 'expo-out': [0.16, 1, 0.3, 1], 'back-in': [0.36, 0, 0.66, -0.56], 'back-out': [0.34, 1.56, 0.64, 1],
  };
  return NAMED[name ?? 'ease-in-out'] ?? null;
}
const bezierCache = new Map<string, ((x: number) => number) | null>();
/** A cubic-bezier easing as a function of time (x → y), as CSS solves it: x(s) inverted by Newton, then bisection. */
function bezierCurve(name: string): ((x: number) => number) | null {
  if (bezierCache.has(name)) return bezierCache.get(name)!;
  const points = parseBezier(name);
  let fn: ((x: number) => number) | null = null;
  if (points) {
    const [x1, y1, x2, y2] = points;
    const at = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
    const slope = (a: number, b: number, s: number) => 3 * a * (1 - s) ** 2 + 6 * (b - a) * s * (1 - s) + 3 * (1 - b) * s * s;
    fn = (x) => {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      let s = x;
      for (let i = 0; i < 8; i++) {
        const d = slope(x1, x2, s);
        if (Math.abs(d) < 1e-6) break;
        const next = s - (at(x1, x2, s) - x) / d;
        if (next < 0 || next > 1) break;
        s = next;
      }
      if (Math.abs(at(x1, x2, s) - x) > 1e-5) {
        let lo = 0, hi = 1;
        for (let i = 0; i < 40; i++) { s = (lo + hi) / 2; if (at(x1, x2, s) < x) lo = s; else hi = s; }
      }
      return at(y1, y2, s);
    };
  }
  bezierCache.set(name, fn);
  return fn;
}

/**
 * Blends two values: numbers, points and colours interpolate, and so do lists of them of the same length (a list of
 * points, a palette: each with the one at its place in the other, so reordering a palette between keys moves its
 * colours, not jumps); the rest (modes, texts, lists of other lengths…) holds until the next key.
 */
export function lerpValue(a: unknown, b: unknown, k: number): unknown {
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * k;
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v) => typeof v === 'number')) {
    return a.map((v, i) => (v as number) + ((b[i] as number) - (v as number)) * k);
  }
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.length > 0
    && a.every((v, i) => (Array.isArray(v) && Array.isArray(b[i])) || (isHex(v) && isHex(b[i])))) {
    return a.map((v, i) => lerpValue(v, b[i], k));
  }
  // Two percentages ("20%" → "80%") interpolate as percentages; a px key next to a % key jumps (no common unit).
  const pa = parsePercent(a), pb = parsePercent(b);
  if (pa !== null && pb !== null) return formatPercent(pa + (pb - pa) * k);
  if (typeof a === 'string' && typeof b === 'string' && a.startsWith('#') && b.startsWith('#')) {
    const ca = parseColor(a), cb = parseColor(b);
    // Colours don't overshoot (back, elastic): they stay between the two.
    if (ca && cb) return toHex(mixColor(ca, cb, Math.max(0, Math.min(1, k))));
  }
  return k < 1 ? a : b;
}

const isHex = (v: unknown): v is string => typeof v === 'string' && v.startsWith('#');

/** A track's value at time `t`. Before the first key, the first; after the last, the last. */
export function valueAt(keys: Keyframe[], t: number): unknown {
  if (!keys.length) return undefined;
  const ks = keys.length > 1 ? [...keys].sort((x, y) => x.t - y.t) : keys;
  if (t <= ks[0]!.t) return ks[0]!.value;
  const last = ks[ks.length - 1]!;
  if (t >= last.t) return last.value;
  let i = 0;
  while (i < ks.length - 2 && ks[i + 1]!.t <= t) i++;
  const a = ks[i]!, b = ks[i + 1]!;
  if (a.ease === 'hold') return a.value;
  const k = ease(a.ease, (t - a.t) / (b.t - a.t || 1));
  return lerpValue(a.value, b.value, k);
}

/**
 * The time within a track's keys that applies at `t`, with its repeats: inside each lap, the
 * matching time of the first; between laps (if `every` is longer than the keys), the last value.
 */
export function trackTime(tr: Pick<Track, 'keys' | 'repeat' | 'every'>, t: number): number {
  const times = tr.keys.map((k) => k.t);
  const first = Math.min(...times), last = Math.max(...times);
  const span = last - first;
  const repeat = tr.repeat ?? 1;
  if (repeat === 1 || !(span > 0) || t <= first) return t;
  const period = Math.max(span, tr.every ?? span, 1e-3);
  const n = Math.floor((t - first) / period);
  if (repeat > 0 && n >= repeat) return t;
  return Math.min(last, first + (t - first - n * period));
}

/** A track's value at time `t` (with its repeats). A node's `position` follows its curved path. */
export const trackValue = (tr: Track, t: number): unknown =>
  isPositionTrack(tr) ? positionValueAt(tr.keys, trackTime(tr, t)) : valueAt(tr.keys, trackTime(tr, t));

// ── Position: x and y in one track, whose keys draw a path in space (as in After Effects). Between two keys
// the object travels a cubic Bézier; the key's easing says how far along it is, measured by length (so
// linear means constant speed along the curve).

export const isPositionTrack = (tr: Pick<Track, 'on' | 'param'>) => tr.on === 'node' && tr.param === 'position';
type P2 = [number, number];
const isP2 = (v: unknown): v is P2 => Array.isArray(v) && v.length === 2 && typeof v[0] === 'number' && typeof v[1] === 'number' && Number.isFinite(v[0]) && Number.isFinite(v[1]);

/**
 * The tangents of each key of a position track (sorted by time), the automatic ones resolved: at an inner
 * key, along the line between its neighbours, a third of the way to each; at the ends, a third of the way
 * to the only neighbour (a straight start).
 */
export function positionTangents(keys: Keyframe[]): { in: P2; out: P2 }[] {
  const pts = keys.map((k) => (isP2(k.value) ? k.value : [0, 0] as P2));
  return keys.map((k, i) => {
    const p = pts[i]!, prev = pts[i - 1], next = pts[i + 1];
    let auto: { in: P2; out: P2 };
    if (prev && next) {
      const dx = next[0] - prev[0], dy = next[1] - prev[1], len = Math.hypot(dx, dy) || 1;
      const a = Math.hypot(p[0] - prev[0], p[1] - prev[1]) / 3, b = Math.hypot(next[0] - p[0], next[1] - p[1]) / 3;
      auto = { in: [(-dx / len) * a, (-dy / len) * a], out: [(dx / len) * b, (dy / len) * b] };
    } else {
      const o = next ?? prev;
      const d: P2 = o ? [(o[0] - p[0]) / 3, (o[1] - p[1]) / 3] : [0, 0];
      auto = next ? { in: [-d[0], -d[1]], out: d } : { in: d, out: [-d[0], -d[1]] };
    }
    return { in: isP2(k.in) ? k.in : auto.in, out: isP2(k.out) ? k.out : auto.out };
  });
}

const bez = (a: P2, b: P2, c: P2, d: P2, s: number): P2 => {
  const u = 1 - s;
  return [u * u * u * a[0] + 3 * u * u * s * b[0] + 3 * u * s * s * c[0] + s * s * s * d[0], u * u * u * a[1] + 3 * u * u * s * b[1] + 3 * u * s * s * c[1] + s * s * s * d[1]];
};
/** The point `k` of the way along a cubic, by length (k may leave 0–1: it goes on straight past the ends). */
export function alongCubic(a: P2, b: P2, c: P2, d: P2, k: number): P2 {
  const N = 48;
  const pts: P2[] = [];
  const acc = [0];
  for (let i = 0; i <= N; i++) {
    pts.push(bez(a, b, c, d, i / N));
    if (i) acc.push(acc[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  }
  const L = acc[N]!;
  if (!(L > 1e-9)) return [a[0] + (d[0] - a[0]) * k, a[1] + (d[1] - a[1]) * k];
  const past = (from: P2, to: P2, extra: number): P2 => {
    const len = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
    return [to[0] + ((to[0] - from[0]) / len) * extra, to[1] + ((to[1] - from[1]) / len) * extra];
  };
  if (k <= 0) return k === 0 ? a : past(pts[1]!, a, -k * L);
  if (k >= 1) return k === 1 ? d : past(pts[N - 1]!, d, (k - 1) * L);
  const target = k * L;
  let i = 1;
  while (i < N && acc[i]! < target) i++;
  const f = (target - acc[i - 1]!) / (acc[i]! - acc[i - 1]! || 1);
  return [pts[i - 1]![0] + (pts[i]![0] - pts[i - 1]![0]) * f, pts[i - 1]![1] + (pts[i]![1] - pts[i - 1]![1]) * f];
}

/**
 * The extra rotation (degrees) of each node whose position track orients it, at the scene's time: the
 * direction of the path there. Standing still (before the first key, after the last, a hold), the direction
 * it arrives or leaves with.
 */
export function orientAngles(scene: SceneV1): Map<string, number> {
  const out = new Map<string, number>();
  const anim = scene.animation;
  if (!anim) return out;
  const at = scene.at ?? 0;
  const time = anim.infinite ? Math.min(at, anim.duration) : at;
  for (const tr of anim.tracks) {
    if (!tr.orient || !isPositionTrack(tr) || tr.keys.length < 2) continue;
    const times = tr.keys.map((k) => k.t);
    const first = Math.min(...times), last = Math.max(...times);
    const h = Math.min(1e-3, (last - first) / 4);
    const t = Math.max(first + h, Math.min(last - h, trackTime(tr, time)));
    let a = positionValueAt(tr.keys, t - h), b = positionValueAt(tr.keys, t + h);
    // A hold or a pause (two keys at the same place): look a little further ahead, then behind.
    for (const reach of [0.05, 0.25]) {
      if (isP2(a) && isP2(b) && Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-9) break;
      a = positionValueAt(tr.keys, Math.max(first, t - reach));
      b = positionValueAt(tr.keys, Math.min(last, t + reach));
    }
    if (!isP2(a) || !isP2(b) || Math.hypot(b[0] - a[0], b[1] - a[1]) <= 1e-9) continue;
    out.set(tr.node, (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI);
  }
  return out;
}

/** A position track's value at `t`: on the Bézier between its keys. */
export function positionValueAt(keys: Keyframe[], t: number): unknown {
  if (!keys.length) return undefined;
  const ks = keys.length > 1 ? [...keys].sort((x, y) => x.t - y.t) : keys;
  if (t <= ks[0]!.t) return ks[0]!.value;
  const last = ks[ks.length - 1]!;
  if (t >= last.t) return last.value;
  let i = 0;
  while (i < ks.length - 2 && ks[i + 1]!.t <= t) i++;
  const a = ks[i]!, b = ks[i + 1]!;
  if (a.ease === 'hold') return a.value;
  if (!isP2(a.value) || !isP2(b.value)) return valueAt([a, b], t);
  const tan = positionTangents(ks);
  const k = ease(a.ease, (t - a.t) / (b.t - a.t || 1));
  const p0 = a.value, p1 = b.value, o = tan[i]!.out, n = tan[i + 1]!.in;
  return alongCubic(p0, [p0[0] + o[0], p0[1] + o[1]], [p1[0] + n[0], p1[1] + n[1]], p1, k);
}

/** Finds an effect by id in a stack (also inside Step and the like). */
export function findModifier(stack: ModifierInstance[] | undefined, id: string): ModifierInstance | null {
  if (!stack) return null;
  for (const m of stack) {
    if (m.id === id) return m;
    const inner = m.children && findModifier(m.children, id);
    if (inner) return inner;
  }
  return null;
}
function findNode(nodes: SceneNode[], id: string): SceneNode | null {
  for (const n of nodes) {
    if (n.id === id) return n;
    if (n.children?.length) {
      const inner = findNode(n.children, id);
      if (inner) return inner;
    }
  }
  return null;
}

/** The current (unanimated) value of what a track points at. */
export function readTarget(scene: SceneV1, tr: Pick<Track, 'node' | 'on' | 'modifier' | 'param'>): unknown {
  const n = findNode(scene.objects, tr.node);
  if (!n) return undefined;
  if (tr.on === 'node' && tr.param === 'position') return [Number(n.transform?.x ?? 0), Number(n.transform?.y ?? 0)];
  if (tr.on === 'node') return tr.param === 'opacity' ? (n.opacity ?? 1) : ((n.transform as Record<string, unknown> | undefined)?.[tr.param] ?? (tr.param === 'scale' ? 1 : 0));
  if (tr.on === 'composition') return n.kind === 'group' && n.composition ? n.composition.params?.[tr.param] ?? (tr.param === 'time' ? scene.at ?? 0 : tr.param === 'speed' ? 1 : 0) : undefined;
  if (tr.on === 'shape') return n.kind === 'shape' ? n.shape === 'path' && parsePathPointParam(tr.param) ? readPathPointTarget(n.params.contours, tr.param) : n.params[tr.param] : undefined;
  const m = tr.modifier ? findModifier(n.stack, tr.modifier) : null;
  if (m && tr.param === 'enabled') return m.enabled !== false;
  return m?.params?.[tr.param];
}

export function writeTarget(scene: SceneV1, tr: Pick<Track, 'node' | 'on' | 'modifier' | 'param'>, value: unknown) {
  const n = findNode(scene.objects, tr.node);
  if (!n || value === undefined) return;
  if (tr.on === 'node') {
    if (tr.param === 'opacity') n.opacity = value as number;
    else if (tr.param === 'position') { if (isP2(value)) n.transform = { ...n.transform, x: value[0], y: value[1] }; }
    else n.transform = { ...n.transform, [tr.param]: value };
  } else if (tr.on === 'composition') {
    if (n.kind === 'group' && n.composition) n.composition.params = { ...n.composition.params, [tr.param]: value };
  } else if (tr.on === 'shape') {
    if (n.kind === 'shape') {
      if (n.shape === 'path' && parsePathPointParam(tr.param)) writePathPointTarget(n.params.contours, tr.param, value);
      else n.params = { ...n.params, [tr.param]: value };
    }
  } else {
    const m = tr.modifier ? findModifier(n.stack, tr.modifier) : null;
    if (m && tr.param === 'enabled') m.enabled = !!value;
    else if (m) m.params = { ...m.params, [tr.param]: value };
  }
}

/** The scene at time `t` (seconds): a copy with the tracks' values set. */
export function sampleScene(scene: SceneV1, t: number): SceneV1 {
  const anim = scene.animation;
  if (!anim && !sceneHasExpressions(scene)) return scene;
  // Path points with tracks get values written into their contours: only those are copied.
  const animatedPaths = new Set((anim?.tracks ?? []).filter((tr) => tr.on === 'shape' && parsePathPointParam(tr.param)).map((tr) => tr.node));
  const out = copyScene(scene, animatedPaths);
  // A position track goes after x and y, so it wins where they overlap.
  for (const tr of [...(anim?.tracks ?? [])].sort((a, b) => Number(isPositionTrack(a)) - Number(isPositionTrack(b)))) {
    const target = readTarget(out, tr);
    if (isPositionTrack(tr) && (isNumericExpression(findNode(out.objects, tr.node)?.transform?.x) || isNumericExpression(findNode(out.objects, tr.node)?.transform?.y))) continue;
    if (isNumericExpression(target) || (tr.on === 'shape' && tr.param === 'text' && hasTextExpressions(target))) continue;
    writeTarget(out, tr, trackValue(tr, anim?.infinite ? Math.min(t, anim.duration) : t));
  }
  // The time, for what is delayed (Effector's Delay): not saved, only used to evaluate.
  out.at = t;
  return out;
}

/** Sets (or replaces) a key at `t`; keys less than half a frame apart count as the same one. */
export function setKey(keys: Keyframe[], t: number, value: unknown, fps = 30): Keyframe[] {
  const eps = 0.5 / fps;
  const rest = keys.filter((k) => Math.abs(k.t - t) > eps);
  const prev = keys.find((k) => Math.abs(k.t - t) <= eps);
  return [...rest, { t, value, ...(prev?.ease ? { ease: prev.ease } : {}), ...(prev?.in ? { in: prev.in } : {}), ...(prev?.out ? { out: prev.out } : {}) }].sort((a, b) => a.t - b.t);
}
