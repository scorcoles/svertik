import { bounds, type Geometry, type Vec2 } from '../geometry';
import { defineModifier, type ModifierContext } from '../modifier';
import { applyFor, perElement } from './each';

/** Hits closer together than this are one impact (a body touching for several steps). */
const SAME_HIT = 0.06;

/**
 * Event: applies the effects nested in it to an element when something happens to it, for Decay seconds. Trigger
 * Impact: a body of the Gravity or Physics before it in the stack hits something (another body, the floor, a
 * Solid, a wall) at Threshold px/s or more. The nested effects read `event.strength` (0–1: the speed over Full),
 * `event.age` (seconds since) and `event.speed`, besides `element.*`; Sound inside it plays a note. An element with
 * no event is left as it is.
 */
export const event = defineModifier({
  type: 'event',
  label: 'Event',
  kind: 'effector',
  params: {
    trigger: { type: 'enum', default: 'impact', options: ['impact'] as const, label: 'Trigger', animatable: false },
    threshold: { type: 'number', default: 120, min: 0, max: 5000, step: 10, unit: 'px/s', label: 'Threshold', ramp: false },
    full: { type: 'number', default: 1200, min: 10, max: 10000, step: 10, unit: 'px/s', label: 'Full', ramp: false },
    decay: { type: 'number', default: 0.5, min: 0, max: 10, step: 0.05, unit: 's', label: 'Decay', ramp: false },
    time: { type: 'number', default: 0, defaultExpr: 'scene.time', min: 0, step: 0.01, unit: 's', label: 'Time', random: false },
    seed: { type: 'seed', default: 1, label: 'Random seed' },
  },
  apply(geo, p, ctx): Geometry {
    const children = ctx.children.filter((c) => c.enabled);
    if (!children.length) return geo;
    const window = Math.max(p.decay, 1 / 60);
    return perElement(geo, p.seed, (part, element, key) => {
      const hits = part.shapes.find((s) => s.impacts?.length)?.impacts;
      const fired = hits ? latest(hits, p.threshold, p.time, window) : null;
      if (!fired) return part;
      const strength = Math.max(0, Math.min(1, fired.speed / Math.max(1e-6, p.full)));
      const box = bounds(part);
      const local: ModifierContext = {
        ...ctx, bounds: box, children: [],
        event: { key: `${ctx.id ?? 'event'}|${key}|${fired.at.toFixed(4)}`, at: fired.at, strength, speed: fired.speed, point: [fired.point[0], fired.point[1]], size: Math.max(box.width, box.height) },
      };
      for (const c of children) part = applyFor(c, part, element, local, ctx.expressions, { strength, age: Math.max(0, p.time - fired.at), speed: fired.speed });
      return part;
    });
  },
});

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
