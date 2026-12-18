import { mapPoints, subdivide } from '../geometry';
import { defineModifier, deg, fromFraction } from '../modifier';
import { drawFaces, turned as turnedBy, type SolidView } from './extrude';
import { drawCards } from './clone3d';

/** Transform 3D's turn as a matrix (row by row): Z, then X, then Y, as it turns a flat drawing. */
function turnMatrix(rx: number, ry: number, rz: number): number[] {
  const [sx, cx] = [Math.sin(rx), Math.cos(rx)], [sy, cy] = [Math.sin(ry), Math.cos(ry)], [sz, cz] = [Math.sin(rz), Math.cos(rz)];
  const Z = [cz, -sz, 0, sz, cz, 0, 0, 0, 1], X = [1, 0, 0, 0, cx, -sx, 0, sx, cx], Y = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];
  return mul(Y, mul(X, Z));
}
const mul = (a: number[], b: number[]): number[] => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3]! * b[c]! + a[r * 3 + 1]! * b[3 + c]! + a[r * 3 + 2]! * b[6 + c]!));
/** A view turned further by `m` (after how it already turns) and moved `z` px nearer. */
const further = (v: SolidView, m: number[], z: number): SolidView => ({ ...v, after: v.after ? mul(m, v.after) : m, shiftZ: (v.shiftZ ?? 0) + z });

/**
 * Moves and rotates the drawing in 3D around a pivot, then projects it with perspective.
 * Positive Translate Z moves toward the camera; X/Y tilt and Z spins the drawing.
 */
export const rotate3d = defineModifier({
  type: 'rotate3d',
  label: 'Transform 3D',
  kind: 'deformer',
  params: {
    rotateX: { type: 'angle', default: 30, label: 'Rotate X' },
    rotateY: { type: 'angle', default: 0, label: 'Rotate Y' },
    rotateZ: { type: 'angle', default: 0, label: 'Rotate Z' },
    translateZ: { type: 'number', default: 0, step: 1, unit: 'px', label: 'Translate Z', group: 'Position' },
    perspective: { type: 'number', default: 2, min: 0.5, max: 10, step: 0.1, unit: 'fraction', group: 'Camera', ramp: false },
    pivot: { type: 'point', default: [0.5, 0.5], unit: 'fraction', group: 'Camera' },
  },
  apply(geo, p, ctx) {
    if (p.rotateX === 0 && p.rotateY === 0 && p.rotateZ === 0 && p.translateZ === 0) return geo;
    // After a solid or Clone 3D's copies: it turns them in space, about their middle, and they are drawn again (the
    // faces in front hide the others, the light falls on them as they now face), not their flat picture.
    const m = turnMatrix(deg(p.rotateX), deg(p.rotateY), deg(p.rotateZ));
    const model = geo.solid3d && geo.solid3d.shapes === geo.shapes ? geo.solid3d : null;
    if (model) {
      const seen = further(model.seen ?? model.view, m, p.translateZ);
      const turn = (q: [number, number, number][]) => q.map((x) => turnedBy(seen, x));
      const out = drawFaces(model.faces.map((f) => ({ ...f, points: turn(f.points), ...(f.holes ? { holes: f.holes.map(turn) } : {}) })), seen, ctx.light, model.shade, geo.viewBox);
      return { ...out, solid3d: { ...model, shapes: out.shapes, view: further(model.view, m, p.translateZ), ...(model.seen ? { seen } : {}) } };
    }
    const cards = geo.cards3d && geo.cards3d.shapes === geo.shapes ? geo.cards3d : null;
    if (cards) {
      const seen = further(cards.seen, m, p.translateZ);
      const shapes = drawCards(cards.cards, cards.mid, seen, ctx.light, cards.shade, geo.viewBox);
      return { ...geo, shapes, cards3d: { ...cards, shapes, view: further(cards.view, m, p.translateZ), seen } };
    }
    const [px, py] = fromFraction(ctx.bounds, p.pivot);
    const d = p.perspective * Math.max(ctx.bounds.width, ctx.bounds.height);
    const [sx, cx] = [Math.sin(deg(p.rotateX)), Math.cos(deg(p.rotateX))];
    const [sy, cy] = [Math.sin(deg(p.rotateY)), Math.cos(deg(p.rotateY))];
    const [sz, cz] = [Math.sin(deg(p.rotateZ)), Math.cos(deg(p.rotateZ))];
    return mapPoints(subdivide(geo, ctx.resolution), ([x0, y0]) => {
      let x = x0 - px;
      let y = y0 - py;
      let z = 0;
      // Z, luego X, luego Y.
      [x, y] = [x * cz - y * sz, x * sz + y * cz];
      [y, z] = [y * cx - z * sx, y * sx + z * cx];
      [x, z] = [x * cy + z * sy, -x * sy + z * cy];
      z += p.translateZ;
      // Perspective: the camera is at distance d, looking at the plane z = 0. z > 0 comes closer.
      const f = d / Math.max(d - z, d * 0.05);
      return [px + x * f, py + y * f];
    });
  },
});
