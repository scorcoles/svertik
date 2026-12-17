// A simulation worked out once and kept: where each body of a Gravity or Physics is, frame by frame, so playing it
// only reads it (any time, forwards or backwards) instead of simulating.
import type { ModifierInstance } from './engine';
import type { GroupNode, SceneNode, SceneV1 } from './scene';
import { sampleScene } from './animation';

/** A baked simulation, in `SceneV1.bakes` under the id of its Gravity or Physics. */
export interface Bake {
  /** Samples a second; between two, positions are interpolated. */
  fps: number;
  /** The effect's Time (seconds) at the first sample, and how many there are: past the last one, the bodies stay. */
  start: number;
  frames: number;
  /** The bodies, by the object they come from and their elements in it (`0-24,30`), in the order of `data`. */
  bodies: { node: string; keys: string }[];
  /** A step of position in `data`, in px. */
  unit: number;
  /** The motion: base64 of small whole numbers (see `packMotion`). Empty while it is in `href`. */
  data: string;
  /** The hits, for Event › Impact: step (1/120 s) since the one before, body, speed and place (tenths of a px), packed as `data`. */
  hits?: string;
  /** How many seconds of the scene it was asked for (what comes to rest before needs no samples until then). */
  seconds: number;
  /** A fingerprint of what fell when it was baked, to notice a bake out of date (`bakeCheck`). */
  check?: string;
  /** The file it is kept in, beside the project (or a URL), instead of in the scene. */
  href?: string;
}

/** Where a body is: `x' = centre + offset + turn · (x − centre)`. */
export interface Pose { cx: number; cy: number; dx: number; dy: number; angle: number }
export interface BakedHit { time: number; body: string; speed: number; point: [number, number] }
/** A bake ready to read. */
export interface BakedMotion { bake: Bake; index: Map<string, number>; nodes: string[]; centres: Float32Array; motion: Int32Array; hits: BakedHit[] }

/** A step of angle, in radians. */
const TURN = 2e-4;
/** Steps a second of a hit's time. */
const HZ = 120;

// ── The motion as text: per body, its centre, then x, y and angle over time. Each channel goes as its second
// difference (a fall has the same one all along, a body at rest none), in bytes of 7 bits; zeros in a row, as a count.

const toText = (bytes: number[]) => { let text = ''; for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.slice(i, i + 8192)); return btoa(text); };
function packer(bytes: number[]) {
  const whole = (v: number) => { while (v > 127) { bytes.push((v % 128) | 128); v = Math.floor(v / 128); } bytes.push(v); };
  return { whole, signed: (v: number) => whole(v < 0 ? -2 * v - 1 : 2 * v) };
}
function reader(data: string) {
  const text = atob(data);
  let at = 0;
  const whole = () => { let v = 0, scale = 1; for (;;) { if (at >= text.length) throw new Error('svertik: a bake is cut short'); const byte = text.charCodeAt(at++); v += (byte & 127) * scale; if (byte < 128) return v; scale *= 128; } };
  return { whole, signed: () => { const v = whole(); return v % 2 ? -(v + 1) / 2 : v / 2; }, more: () => at < text.length };
}

/** Elements as text, runs of them as their ends: `0-24,30`. */
const packKeys = (keys: number[]) => {
  const out: string[] = [];
  for (let i = 0; i < keys.length;) { let j = i; while (j + 1 < keys.length && keys[j + 1] === keys[j]! + 1) j++; out.push(j > i ? `${keys[i]}-${keys[j]}` : `${keys[i]}`); i = j + 1; }
  return out.join(',');
};
const unpackKeys = (text: string) => text.split(',').flatMap((part) => { const [from, to] = part.split('-').map(Number) as [number, number?]; return Array.from({ length: (to ?? from) - from + 1 }, (_, i) => from + i); });

function packMotion(centres: ArrayLike<number>, motion: Int32Array, bodies: number, frames: number): string {
  const bytes: number[] = [];
  const { whole, signed } = packer(bytes);
  for (let b = 0; b < bodies; b++) {
    signed(Math.round(centres[b * 2]! * 100));
    signed(Math.round(centres[b * 2 + 1]! * 100));
    for (let channel = 0; channel < 3; channel++) {
      let before = 0, speed = 0, zeros = 0;
      const flush = () => { if (zeros) { bytes.push(0); whole(zeros); zeros = 0; } };
      for (let f = 0; f < frames; f++) {
        const v = motion[(b * frames + f) * 3 + channel]!, now = v - before, change = now - speed;
        before = v; speed = now;
        if (!change) zeros++;
        else { flush(); signed(change); }
      }
      flush();
    }
  }
  return toText(bytes);
}

function unpackMotion(data: string, bodies: number, frames: number): { centres: Float32Array; motion: Int32Array } {
  const { whole, signed } = reader(data), centres = new Float32Array(bodies * 2), motion = new Int32Array(bodies * frames * 3);
  for (let b = 0; b < bodies; b++) {
    centres[b * 2] = signed() / 100;
    centres[b * 2 + 1] = signed() / 100;
    for (let channel = 0; channel < 3; channel++) {
      let before = 0, speed = 0;
      for (let f = 0; f < frames;) {
        const change = signed();
        // (A zero is followed by how many there are.)
        let run = change ? 1 : whole();
        speed += change;
        for (; run > 0 && f < frames; run--, f++) motion[(b * frames + f) * 3 + channel] = before += speed;
      }
    }
  }
  return { centres, motion };
}

// ── Reading

const opened = new Map<string, BakedMotion>();
/** The name of each, by its motion (the same text: no need to read it), with the rest it goes with. */
const handles = new Map<string, { rest: string; handle: string }>();
const hash = (text: string) => { let h = 2166136261; for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619); return (h >>> 0).toString(36); };

/** A short name for a bake, to go with its effect instead of its data; its motion is unpacked the first time. */
function handleOf(bake: Bake): string | undefined {
  if (!bake.data || !(bake.frames > 0)) return undefined;
  const rest = JSON.stringify([bake.fps, bake.start, bake.frames, bake.unit, bake.bodies, bake.hits ?? '']), known = handles.get(bake.data);
  let handle = known?.rest === rest ? known.handle : undefined;
  if (handle === undefined) {
    handle = `${hash(bake.data)}.${hash(rest)}.${bake.data.length}`;
    if (handles.size >= 32) { const [old, { handle: name }] = handles.entries().next().value!; handles.delete(old); opened.delete(name); }
    handles.set(bake.data, { rest, handle });
    const names = bake.bodies.flatMap(({ node, keys }) => unpackKeys(keys).map((key) => `${node}#${key}`));
    const read = unpackMotion(bake.data, names.length, bake.frames), hits: BakedHit[] = [];
    if (bake.hits) for (let step = 0, told = reader(bake.hits); told.more();) {
      step += told.signed();
      hits.push({ time: step / HZ, body: names[told.whole()] ?? '', speed: told.whole(), point: [told.signed() / 10, told.signed() / 10] });
    }
    opened.set(handle, { bake, index: new Map(names.map((name, i) => [name, i])), nodes: bake.bodies.map((b) => b.node), ...read, hits });
  }
  return handle;
}

/** The bake an effect was given (`ctx.baked`), or null: none, or being recorded. */
export const bakedMotion = (handle: string | undefined): BakedMotion | null => (handle && opened.get(handle)) || null;

/**
 * The name a body has in the bake: its own, or (its object inside a composition, where ids carry the composition's)
 * that of the object whose id it ends with.
 */
export function bodyIn(baked: BakedMotion, node: string, key: number): number | undefined {
  const own = baked.index.get(`${node}#${key}`);
  if (own !== undefined) return own;
  const inside = baked.nodes.find((name) => name && node.endsWith(`::${name}`));
  return inside === undefined ? undefined : baked.index.get(`${inside}#${key}`);
}

/** Where a body is at the effect's Time `time`. */
export function poseAt(baked: BakedMotion, body: number, time: number): Pose {
  const { bake, centres, motion } = baked, last = bake.frames - 1;
  const at = Math.max(0, Math.min(last, (time - bake.start) * bake.fps)), f = Math.min(Math.floor(at + 1e-6), last), g = Math.min(last, f + 1), u = Math.max(0, at - f);
  const a = (body * bake.frames + f) * 3, b = (body * bake.frames + g) * 3;
  const read = (channel: number) => motion[a + channel]! + (motion[b + channel]! - motion[a + channel]!) * u;
  return { cx: centres[body * 2]!, cy: centres[body * 2 + 1]!, dx: read(0) * bake.unit, dy: read(1) * bake.unit, angle: read(2) * TURN };
}

// ── The scene's bakes, on their effects
// A scene's bakes may weigh a megabyte, and what is worked out is kept by the scene's text: they are taken out of it
// before anything reads it, and each effect carries its own's short name.

const isInnerScene = (n: SceneNode): n is GroupNode & { composition: NonNullable<GroupNode['composition']> } => n.kind === 'group' && !!n.composition;

/** The scene without its bakes, each Gravity and Physics that has one carrying its name (`baked`). */
export function withBakes(scene: SceneV1): SceneV1 {
  const { bakes, ...rest } = scene;
  const names = new Map(Object.entries(bakes ?? {}).flatMap(([id, bake]) => { const handle = recorders.has(bake.data) ? bake.data : handleOf(bake); return handle ? [[id, handle] as const] : []; }));
  const stack = (list: ModifierInstance[]): ModifierInstance[] => {
    let out: ModifierInstance[] | null = null;
    list.forEach((m, i) => {
      const baked = names.get(m.id), children = m.children?.length ? stack(m.children) : m.children;
      if (baked || children !== m.children) (out ??= list.slice())[i] = { ...m, ...(baked ? { baked } : {}), ...(children ? { children } : {}) };
    });
    return out ?? list;
  };
  const nodes = (list: SceneNode[]): SceneNode[] => {
    let out: SceneNode[] | null = null;
    list.forEach((n, i) => {
      const own = names.size && n.stack?.length ? stack(n.stack) : n.stack, children = n.children?.length ? nodes(n.children) : n.children;
      const inner = isInnerScene(n) ? withBakes(n.composition.scene) : undefined;
      if (own === n.stack && children === n.children && (!inner || inner === (n as GroupNode).composition!.scene)) return;
      (out ??= list.slice())[i] = { ...n, stack: own, ...(children ? { children } : {}), ...(inner ? { composition: { ...(n as GroupNode).composition!, scene: inner } } : {}) } as SceneNode;
    });
    return out ?? list;
  };
  const objects = nodes(scene.objects);
  return bakes || objects !== scene.objects ? { ...(bakes ? rest : scene), objects } as SceneV1 : scene;
}

// ── Recording

export interface RecordedBody { node: string; key: number; x: number; y: number; angle: number; center: readonly [number, number] }
interface RecordedFrame { time: number; bodies: RecordedBody[]; hits: { time: number; body: string; speed: number; point: readonly [number, number] }[] }
/** What a simulation being recorded tells: `input` alone (a fingerprint of what falls, nothing simulated) or its frames. */
export interface Recorder { only?: 'input'; input?: string; size: number; soft?: boolean; frame?: RecordedFrame }
const recorders = new Map<string, Recorder>();
export const recorderOf = (handle: string | undefined): Recorder | undefined => (handle ? recorders.get(handle) : undefined);

interface Evaluator { evaluateDocument(scene: SceneV1): unknown }
let recordings = 0;
async function recorded<T>(scene: SceneV1, id: string, only: 'input' | undefined, run: (at: (t: number) => SceneV1, recorder: Recorder) => Promise<T> | T): Promise<T> {
  const handle = `recording:${++recordings}`, recorder: Recorder = { size: 1, ...(only ? { only } : {}) };
  recorders.set(handle, recorder);
  const marked: SceneV1 = { ...scene, bakes: { ...scene.bakes, [id]: { fps: 60, start: 0, frames: 0, bodies: [], unit: 1, seconds: 0, data: handle } } };
  try { return await run((t) => ({ ...sampleScene(marked, t), at: t }), recorder); } finally { recorders.delete(handle); }
}

/**
 * A fingerprint of what the Gravity or Physics `id` simulates in the first `seconds` of the scene: its bodies, its
 * solids and its values, not their colours. Another one than its bake's `check`: the bake is out of date.
 */
export function bakeCheck(engine: Evaluator, scene: SceneV1, id: string, seconds: number): Promise<string> {
  return recorded(scene, id, 'input', (at, recorder) => hash([0.02, seconds / 2, seconds].map((t) => { recorder.input = ''; engine.evaluateDocument(at(t)); return recorder.input; }).join('|')));
}

export interface BakeOptions {
  /** Seconds of the scene to work out. */
  seconds: number;
  /** Samples a second (60). */
  fps?: number;
  onprogress?: (share: number) => void;
  signal?: AbortSignal;
}
export class BakeError extends Error { constructor(readonly reason: 'soft' | 'none') { super(reason === 'soft' ? 'Soft bodies cannot be baked' : 'There is nothing to bake'); } }

/**
 * Works out the Gravity or Physics `id` from the scene's start and returns its bake (put it in `scene.bakes[id]`).
 * Motion alone: the pointer's pushes are not part of it. It gives way to the page now and then.
 */
export async function bakeSimulation(engine: Evaluator, scene: SceneV1, id: string, { seconds, fps = 60, onprogress, signal }: BakeOptions): Promise<Bake> {
  const total = Math.max(1, Math.round(seconds * fps)), check = await bakeCheck(engine, scene, id, total / fps);
  const taken = await recorded(scene, id, undefined, async (at, recorder) => {
    const frames: RecordedFrame[] = [];
    let rested = performance.now();
    for (let i = 0; i <= total; i++) {
      signal?.throwIfAborted();
      recorder.frame = undefined;
      engine.evaluateDocument(at(i / fps));
      if (recorder.soft) throw new BakeError('soft');
      if (recorder.frame) frames.push(recorder.frame);
      if (performance.now() - rested > 40) { onprogress?.(i / total); await new Promise((done) => setTimeout(done)); rested = performance.now(); }
    }
    return { frames, size: recorder.size };
  });
  // By its own clock (a Time that isn't the scene's may go back, or run at another pace).
  const frames = taken.frames.sort((a, b) => a.time - b.time).filter((f, i, all) => !i || f.time > all[i - 1]!.time + 1e-9);
  if (!frames.some((f) => f.bodies.length)) throw new BakeError('none');
  const names = new Map<string, { node: string; key: number; index: number; cx: number; cy: number }>();
  for (const frame of frames) for (const { node, key, center } of frame.bodies) {
    const name = `${node}#${key}`;
    if (!names.has(name)) names.set(name, { node, key, index: names.size, cx: Math.round(center[0] * 100) / 100, cy: Math.round(center[1] * 100) / 100 });
  }
  // (By object, as `bodies` lists them.)
  const groups = new Map<string, number[]>();
  for (const { node, key } of names.values()) { const keys = groups.get(node); if (keys) keys.push(key); else groups.set(node, [key]); }
  const order = [...groups].flatMap(([node, keys]) => keys.map((key) => names.get(`${node}#${key}`)!));
  order.forEach((body, i) => { body.index = i; });

  // Its first sample: as drawn, when the clock starts at 0.
  const starts = frames[0]!.time <= 1.5 / fps ? 0 : frames[0]!.time, count = Math.round((frames.at(-1)!.time - starts) * fps) + 1, n = order.length;
  const unit = Math.max(1e-6, taken.size / 50000), poses = frames.map((frame) => {
    const out = new Float64Array(n * 3).fill(NaN);
    for (const { node, key, x, y, angle, center } of frame.bodies) {
      const { index, cx, cy } = names.get(`${node}#${key}`)!, c = Math.cos(angle), s = Math.sin(angle), ox = center[0] - cx, oy = center[1] - cy;
      out[index * 3] = x - (ox * c - oy * s) - cx;
      out[index * 3 + 1] = y - (ox * s + oy * c) - cy;
      out[index * 3 + 2] = angle;
    }
    return out;
  });
  const motion = new Int32Array(n * count * 3);
  let k = 0, moving = 0;
  for (let f = 0; f < count; f++) {
    const time = starts + f / fps;
    while (k + 1 < frames.length && frames[k + 1]!.time <= time + 1e-6) k++;
    const early = time < frames[0]!.time - 1e-6, a = poses[k]!, b = poses[Math.min(frames.length - 1, k + 1)]!, span = (frames[k + 1]?.time ?? 0) - frames[k]!.time;
    const u = !early && span > 1e-9 ? Math.max(0, Math.min(1, (time - frames[k]!.time) / span)) : 0;
    for (let i = 0; i < n * 3; i++) {
      const body = Math.floor(i / 3), slot = (body * count + f) * 3 + (i % 3), from = a[i]!, to = b[i]!;
      // Not there (not born yet, or gone): as it was, or as drawn.
      const value = early ? 0 : Number.isNaN(from) ? NaN : Number.isNaN(to) || u < 1e-6 ? from : from + (to - from) * u;
      motion[slot] = Number.isNaN(value) ? (f ? motion[slot - 3]! : 0) : Math.round(value / (i % 3 === 2 ? TURN : unit));
      if (f && motion[slot] !== motion[slot - 3]) moving = f;
    }
  }
  // At rest from here on: what stays as it is needs no samples.
  const kept = Math.min(count, moving + 1), trimmed = new Int32Array(n * kept * 3);
  for (let body = 0; body < n; body++) trimmed.set(motion.subarray(body * count * 3, (body * count + kept) * 3), body * kept * 3);

  const hits: number[] = [], told = packer(hits), seen = new Set<string>();
  let before = 0;
  if (JSON.stringify(scene.objects).includes('"type":"event"')) for (const frame of frames) for (const hit of frame.hits) {
    const step = Math.round(hit.time * HZ), body = names.get(hit.body)?.index, name = `${step}|${hit.body}|${Math.round(hit.point[0])}|${Math.round(hit.point[1])}`;
    if (body === undefined || hit.speed < 10 || seen.has(name)) continue;
    seen.add(name);
    told.signed(step - before); told.whole(body); told.whole(Math.round(hit.speed)); told.signed(Math.round(hit.point[0] * 10)); told.signed(Math.round(hit.point[1] * 10));
    before = step;
  }
  onprogress?.(1);
  return {
    fps, start: Math.round(starts * 1e6) / 1e6, frames: kept, seconds: total / fps, bodies: [...groups].map(([node, keys]) => ({ node, keys: packKeys(keys) })), unit, data: packMotion(order.flatMap(({ cx, cy }) => [cx, cy]), trimmed, n, kept),
    ...(hits.length ? { hits: toText(hits) } : {}), check,
  };
}
