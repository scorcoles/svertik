// Where svertikGL puts a shape it keeps between frames: its object's placement (a 2D matrix) after the trailing
// Transform / Transform 3D of its stack, as one 4×4 matrix. Transform 3D becomes real perspective: the GPU divides
// by w, as the engine's projection divides by the distance to the camera (and straight edges stay straight, so a
// polygon needs no subdivision).
import { builtins, resolveParams, type ShapeLocal } from '@svertik/engine';
import { Matrix4 } from 'three';

const defs = new Map(builtins.filter((d) => d.type === 'transform' || d.type === 'rotate3d').map((d) => [d.type, d]));
const rad = (deg: number) => (deg * Math.PI) / 180;

/** A 2D matrix [a, b, c, d, e, f] as a 4×4. */
export function affine4(m: readonly number[], out = new Matrix4()): Matrix4 {
  return out.set(
    m[0]!, m[2]!, 0, m[4]!,
    m[1]!, m[3]!, 0, m[5]!,
    0, 0, 1, 0,
    0, 0, 0, 1,
  );
}

const pivotOf = (b: ShapeLocal['bounds'], pivot: unknown): [number, number] => {
  const [fx, fy] = Array.isArray(pivot) ? (pivot as number[]) : [0.5, 0.5];
  return [b.x + (fx ?? 0.5) * b.width, b.y + (fy ?? 0.5) * b.height];
};

/** One tail effect as a 4×4, as the engine applies it (see modifiers/transform.ts and rotate3d.ts). */
function stepMatrix(type: string, given: Record<string, unknown> | undefined, bounds: ShapeLocal['bounds']): Matrix4 | null {
  const def = defs.get(type);
  if (!def) return null;
  const p = resolveParams(def.params, given) as Record<string, number> & { pivot: unknown };
  const [px, py] = pivotOf(bounds, p.pivot);
  if (type === 'transform') {
    const cos = Math.cos(rad(p.rotation!)), sin = Math.sin(rad(p.rotation!));
    const sx = p.scale! * p.scaleX!, sy = p.scale! * p.scaleY!;
    const [a, b, c, d] = [cos * sx, sin * sx, -sin * sy, cos * sy];
    return affine4([a, b, c, d, px - a * px - c * py + p.x!, py - b * px - d * py + p.y!]);
  }
  // Transform 3D: about the pivot, scaled, spin Z, then tilt X, then Y; moved; seen from distance d.
  const d = p.perspective! * Math.max(bounds.width, bounds.height);
  const m = new Matrix4().makeTranslation(-px, -py, 0);
  m.premultiply(new Matrix4().makeScale(p.scale!, p.scale!, 1));
  m.premultiply(new Matrix4().makeRotationZ(rad(p.rotateZ!)));
  m.premultiply(new Matrix4().makeRotationX(rad(p.rotateX!)));
  m.premultiply(new Matrix4().makeRotationY(rad(p.rotateY!)));
  m.premultiply(new Matrix4().makeTranslation(p.x!, p.y!, p.translateZ!));
  // w = (d - z) / d: points nearer the camera (z > 0) grow. z itself is flattened (the view is 2D).
  if (d > 0) m.premultiply(new Matrix4().set(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, -1 / d, 1));
  m.premultiply(new Matrix4().makeTranslation(px, py, 0));
  return m;
}

/** The whole placement of a kept shape: document ← object placement ← tail effects ← its local drawing. */
export function localMatrix(local: ShapeLocal, out = new Matrix4()): Matrix4 | null {
  affine4(local.matrix, out);
  const tail = new Matrix4();
  for (const step of local.tail) {
    if (step.enabled === false) continue;
    const m = stepMatrix(step.type, step.params, local.bounds);
    if (!m) return null;
    tail.premultiply(m);
  }
  return out.multiply(tail);
}

/** Where (x, y) of the local drawing lands in the document with `m` (with the perspective divide). */
export function project(m: Matrix4, x: number, y: number): [number, number] {
  const e = m.elements;
  const w = e[3]! * x + e[7]! * y + e[15]!;
  return [(e[0]! * x + e[4]! * y + e[12]!) / w, (e[1]! * x + e[5]! * y + e[13]!) / w];
}
