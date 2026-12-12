// Area › Points: how much of a filter applies at a place, from points that each carry their own amount (0–1). Between
// them it blends smoothly by distance (each point weighs as 1 / distance²), so near a point it is that point's
// amount and far from all of them, their mean. The engine's SVG samples it on a grid; svertikGL computes it per pixel
// (filters.ts there) with the same formula.
import type { FilterPlace } from './modifier';

/** The points of an Area › Points as the document has them: x, y and amount (0–1). */
export function spotsOf(points: unknown, place: Pick<FilterPlace, 'point'>): [number, number, number][] {
  if (!Array.isArray(points)) return [];
  return points.flatMap((q) => {
    if (!Array.isArray(q) || typeof q[0] !== 'number' || typeof q[1] !== 'number') return [];
    const [x, y] = place.point(q[0], q[1]);
    const w = typeof q[2] === 'number' && Number.isFinite(q[2]) ? Math.min(1, Math.max(0, q[2])) : 1;
    return [[x, y, w] as [number, number, number]];
  });
}

/** At most this many points count (svertikGL keeps them in a fixed set of uniforms). */
export const MAX_SPOTS = 8;

/** The amount (0–1) at (x, y), document units. */
export function spotAmount(spots: readonly (readonly [number, number, number])[], x: number, y: number): number {
  let sum = 0, weights = 0;
  for (const [sx, sy, w] of spots.slice(0, MAX_SPOTS)) {
    const d2 = (x - sx) ** 2 + (y - sy) ** 2;
    if (d2 < 1e-6) return w;
    const k = 1 / d2;
    sum += w * k; weights += k;
  }
  return weights > 0 ? sum / weights : 0;
}
