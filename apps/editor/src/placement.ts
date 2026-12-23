// Where an object stands, as numbers, for whoever drags it or measures on it: its placement may hold formulas.
import { isNumericExpression, placementOf as savedPlacement, type Placement, type SceneNode } from '@svertik/engine';

const plain = (value: unknown): unknown => (isNumericExpression(value) ? value.fallback : Array.isArray(value) ? value.map(plain) : value);

/** The object's placement with each formula as its fallback: always numbers. */
export function placementOf(node: Pick<SceneNode, 'transform'>): Placement {
  const p = savedPlacement(node as SceneNode) as unknown as Record<string, unknown>;
  return Object.fromEntries(Object.entries(p).map(([key, value]) => [key, plain(value)])) as unknown as Placement;
}

/** `next` in place of a value, unless a formula holds it: what is dragged on the canvas leaves formulas as they are. */
export const unlessFormula = (value: unknown, next: number): number => (isNumericExpression(value) ? (value as unknown as number) : next);

/** A pair with one of its axes changed (a number or a formula), the other as it is. */
export function withAxis(pair: unknown, fallback: readonly [number, number], axis: 0 | 1, next: unknown): [number, number] {
  const out: unknown[] = Array.isArray(pair) ? [...pair] : [...fallback];
  out[axis] = next;
  return out as [number, number];
}
