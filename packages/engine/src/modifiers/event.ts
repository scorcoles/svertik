import { bounds, type Geometry, type Shape, type Vec2 } from '../geometry';
import { defineModifier, type HistoryLookup, type ModifierContext, type ResolvedModifier } from '../modifier';
import type { ElementValues } from '../expression';
import { applyFor, followed, perElement } from './each';

/** Hits closer together than this are one impact (a body touching for several steps). */
const SAME_HIT = 0.06;

/**
 * Event: applies the effects nested in it to an element when something happens to it, for Decay seconds. Trigger
 * Impact: a body of the Gravity or Physics before it in the stack hits something (another body, the floor, a
 * Solid, a wall) at Threshold px/s or more. Appear, Disappear and Color: the element becomes visible, stops being
 * visible or changes its fill colour from one frame to the next, as the effects before it leave it (its input at
 * earlier frames, `history`). The nested effects read `event.strength` (0–1: the speed over Full),
 * `event.age` (seconds since) and `event.speed`, besides `element.*`; Sound inside it plays a note. An element with
 * no event is left as it is.
 */
export const event = defineModifier({
  type: 'event',
  label: 'Event',
  kind: 'effector',
  history: true,
  params: {
    trigger: { type: 'enum', default: 'impact', options: ['impact', 'appear', 'disappear', 'color'] as const, label: 'Trigger', animatable: false },
    threshold: { type: 'number', default: 120, min: 0, max: 5000, step: 10, unit: 'px/s', label: 'Threshold', ramp: false, showIf: { trigger: ['impact'] } },
    full: { type: 'number', default: 1200, min: 10, max: 10000, step: 10, unit: 'px/s', label: 'Full', ramp: false, showIf: { trigger: ['impact'] } },
    decay: { type: 'number', default: 0.5, min: 0, max: 10, step: 0.05, unit: 's', label: 'Decay', ramp: false },
    time: { type: 'number', default: 0, defaultExpr: 'scene.time', min: 0, step: 0.01, unit: 's', label: 'Time', random: false, group: 'Advanced' },
    seed: { type: 'seed', default: 1, label: 'Random seed', group: 'Advanced' },
  },
  apply(geo, p, ctx): Geometry {
    const children = ctx.children.filter((c) => c.enabled);
    if (!children.length) return geo;
    const window = Math.max(p.decay, 1 / 60);
    const changes = p.trigger !== 'impact' && ctx.history ? eventChanges(geo, ctx.history, p.trigger, p.time, window, (ctx.expressions as { fps?: number } | undefined)?.fps) : null;
    return perElement(geo, p.seed, (part, element, key) => {
      let fired: Fired | null = null;
      if (changes) {
        const at = changes(key);
        if (at !== null) {
          const b = bounds(part);
          fired = { at, speed: 0, point: [b.x + b.width / 2, b.y + b.height / 2] };
        }
      } else if (p.trigger === 'impact') {
        const hits = part.shapes.find((s) => s.impacts?.length)?.impacts;
        fired = hits ? latest(hits, p.threshold, p.time, window) : null;
      }
      return fired ? fireEvent(part, element, key, fired, p, ctx, children) : part;
    });
  },
});

/** An event on an element: when (scene seconds), how fast (an Impact) and where. */
export interface Fired { at: number; speed: number; point: Vec2 }

/** An Event's nested effects on an element it fired on (`p`: the Event's own values). */
export function fireEvent(part: Geometry, element: ElementValues, key: number, fired: Fired, p: { trigger: string; full: number; time: number }, ctx: ModifierContext, children: readonly ResolvedModifier[]): Geometry {
  const strength = p.trigger !== 'impact' ? 1 : Math.max(0, Math.min(1, fired.speed / Math.max(1e-6, p.full)));
  const box = bounds(part);
  const local: ModifierContext = {
    ...ctx, bounds: box, children: [],
    event: { key: `${ctx.id ?? 'event'}|${key}|${fired.at.toFixed(4)}`, at: fired.at, strength, speed: fired.speed, point: [fired.point[0], fired.point[1]], size: Math.max(box.width, box.height) },
  };
  children.forEach((c, i) => { part = applyFor(c, part, element, followed(local, children, i, ctx), ctx.expressions, { strength, age: Math.max(0, p.time - fired.at), speed: fired.speed }); });
  return part;
}

/** The last impact that fired by `time` and is still within `window` seconds: its start and its peak. */
function latest(hits: { at: number; speed: number; point: Vec2 }[], threshold: number, time: number, window: number) {
  const sorted = [...hits].sort((a, b) => a.at - b.at);
  let found: { at: number; speed: number; point: Vec2 } | null = null;
  let lastStrong = -Infinity;
  for (const hit of sorted) {
    if (hit.at > time + 1e-6) break;
    if (hit.speed < threshold) continue;
    if (hit.at - lastStrong > SAME_HIT || !found) found = { at: hit.at, speed: hit.speed, point: hit.point };
    else if (hit.speed > found.speed) found = { at: found.at, speed: hit.speed, point: hit.point };
    lastStrong = hit.at;
  }
  return found && time - found.at <= window ? found : null;
}

/** What an element looks like at one frame, for Appear, Disappear and Color. */
export type Look = { visible: boolean; fill: string };

/** The elements of a geometry by key (Clone copy number, or shape index), as `perElement` numbers them. */
function looksOf(geo: Geometry): Map<number, Look> {
  const tagged = geo.shapes.some((s) => s.clone !== undefined);
  const out = new Map<number, Look>();
  geo.shapes.forEach((s: Shape, i) => {
    const key = tagged ? (s.clone ?? -1) : i;
    if (key < 0) return;
    const alpha = Number(s.style.opacity ?? 1) * (s.style.fill === 'none' ? Number(s.style['stroke-opacity'] ?? 1) : Number(s.style['fill-opacity'] ?? 1));
    const visible = s.subpaths.length > 0 && alpha >= 0.5;
    const was = out.get(key);
    // Its colour: the fill, or the stroke for a line with no fill.
    out.set(key, { visible: (was?.visible ?? false) || visible, fill: was?.fill ?? String((s.style.fill === 'none' ? s.style.stroke : s.style.fill) ?? '') });
  });
  return out;
}

/**
 * The event store: element looks per frame, per Event (its history key). Each frame leaves its own look here as
 * it is evaluated, so playback compares with the previous one directly; a frame missing (a jump, a single frame
 * rendered on its own) is evaluated from the scene at that time.
 */
const looks = new Map<string, Map<number, Map<number, Look> | null>>();
const MAX_FRAMES_KEPT = 1200;

/** Frames looked back at, at most: Decay at 30 fps is 300 frames for 10 s. */
const MAX_FRAMES = 300;

/**
 * Appear, Disappear, Color: for each element, the last frame (on the scene's frame grid, so every frame that sees
 * it agrees on its time and Sound plays it once), by `time` and within `window` seconds, at which it changed so.
 * `input`: the Event's input now, or its elements' looks by key for a host that knows them without the shapes.
 */
export function eventChanges(input: Geometry | Map<number, Look>, history: HistoryLookup, trigger: string, time: number, window: number, sceneFps?: number): (key: number) => number | null {
  const fps = sceneFps && sceneFps > 0 ? sceneFps : 30;
  const id = `${history.key}|${fps}`;
  let frames = looks.get(id);
  if (!frames) {
    if (looks.size > 32) looks.clear();
    looks.set(id, (frames = new Map()));
  }
  const kept = frames;
  const lookAt = (frame: number) => {
    if (kept.has(frame)) return kept.get(frame)!;
    const then = frame < 0 ? null : history.at(frame / fps);
    const found = then ? looksOf(then.geo) : null;
    if (kept.size > MAX_FRAMES_KEPT) kept.delete(kept.keys().next().value!);
    kept.set(frame, found);
    return found;
  };
  const now = Math.floor(time * fps + 1e-6);
  // The input now is this frame's look: kept, the next frame compares with it without evaluating the past
  // (playing, exporting frame after frame). Only frames never seen (after a jump) are evaluated then. Exactly on
  // the grid it replaces what was kept; between two grid times (a player's clock rarely lands on one) it stands
  // for the frame it is in the first time that frame is reached, a screen frame late at most.
  if (Math.abs(time - history.now) < 1e-6) {
    const exact = Math.abs(time * fps - now) < 1e-6;
    if (exact || !frames.has(now)) {
      frames.delete(now);
      frames.set(now, input instanceof Map ? input : looksOf(input));
    }
  }
  const first = Math.max(0, now - Math.min(MAX_FRAMES, Math.ceil(window * fps)));
  // Playing (a frame seen within the last second): the frames seen are compared with each other, and the ones a
  // slow player skipped are not evaluated (each would be the whole scene at that time, slowing it down further;
  // and what changes with the pointer can't be seen in the past anyway). Frame after frame, every frame is seen.
  let seen: number[] | null = null;
  if (kept.has(now) && kept.get(now)) {
    const from = now - Math.max(now - first, Math.ceil(fps));
    const list = [...kept.keys()].filter((f) => f >= from && f <= now && kept.get(f)).sort((x, y) => x - y);
    if (list.length > 1) seen = list;
  }
  const changed = (before: Look | undefined, after: Look | undefined) => {
    if (trigger === 'appear') return !before?.visible && !!after?.visible;
    if (trigger === 'disappear') return !!before?.visible && !after?.visible;
    return !!before?.visible && !!after?.visible && before.fill !== after.fill;
  };
  const memo = new Map<number, number | null>();
  return (key) => {
    if (memo.has(key)) return memo.get(key)!;
    let result: number | null = null;
    if (seen) {
      for (let i = seen.length - 1; i > 0 && seen[i]! > first; i--) {
        if (changed(kept.get(seen[i - 1]!)!.get(key), kept.get(seen[i]!)!.get(key))) { result = seen[i]! / fps; break; }
      }
    } else for (let f = now; f > first; f--) {
      const after = lookAt(f), before = lookAt(f - 1);
      if (!after || !before) continue;
      if (changed(before.get(key), after.get(key))) { result = f / fps; break; }
    }
    memo.set(key, result);
    return result;
  };
}
