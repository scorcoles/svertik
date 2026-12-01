// A scene copied for one frame. Sampling and formulas write the frame's values into a copy of the scene, and
// a scene can carry a lot that they never touch: the points of Path shapes (thousands, in a pattern) are the
// bulk of it. Copying those every frame, twice, took a fifth of a frame and fed the garbage collector.

import type { SceneV1 } from './document';

/**
 * A deep copy of `scene` (plain objects and arrays, as `structuredClone` would make them), except that the
 * `contours` of Path shapes are shared with the original: nothing that evaluates a frame changes them. `own`
 * names nodes whose contours are copied anyway (their path points are animated, and the copy gets the values).
 */
export function copyScene<T extends SceneV1>(scene: T, own: ReadonlySet<string> = new Set()): T {
  return copy(scene, own, false) as T;
}

function copy(value: unknown, own: ReadonlySet<string>, inOwned: boolean): unknown {
  if (Array.isArray(value)) return value.map((item) => copy(item, own, inOwned));
  if (!value || typeof value !== 'object') return value;
  const object = value as Record<string, unknown>;
  // A node whose points are animated: everything under it is copied, contours too.
  const owned = inOwned || (typeof object.id === 'string' && typeof object.kind === 'string' && own.has(object.id));
  const out: Record<string, unknown> = {};
  for (const key in object) {
    const item = object[key];
    out[key] = key === 'contours' && !owned && Array.isArray(item) ? item : copy(item, own, owned);
  }
  return out;
}
