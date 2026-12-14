import { mapPoints, placeInstance } from '../geometry';
import { defineModifier, deg, fromFraction } from '../modifier';
import { IDENTITY, multiply, type Mat } from '../matrix';

/** Move, rotate and scale the whole drawing. Offsets in SVG units. */
export const transform = defineModifier({
  type: 'transform',
  label: 'Transform',
  kind: 'deformer',
  params: {
    x: { type: 'number', default: 0, step: 1, unit: 'px' },
    y: { type: 'number', default: 0, step: 1, unit: 'px' },
    rotation: { type: 'angle', default: 0 },
    scale: { type: 'number', default: 1, min: 0, step: 0.01, neutral: 1 },
    // On top of Scale, along the drawing's own axes (before Rotation): -1 mirrors it, a card turning over.
    scaleX: { type: 'number', default: 1, step: 0.01, neutral: 1, label: 'Scale X', group: 'Scale', pair: 'scaleY', linked: true },
    scaleY: { type: 'number', default: 1, step: 0.01, neutral: 1, label: 'Scale Y', group: 'Scale' },
    pivot: { type: 'point', default: [0.5, 0.5], unit: 'fraction', group: 'Pivot' },
  },
  apply(geo, p, ctx) {
    const [px, py] = fromFraction(ctx.bounds, p.pivot);
    const cos = Math.cos(deg(p.rotation)), sin = Math.sin(deg(p.rotation));
    const sx = p.scale * p.scaleX, sy = p.scale * p.scaleY;
    // About the pivot: scale along the drawing's axes, turn, then move.
    const [a, b, c, d] = [cos * sx, sin * sx, -sin * sy, cos * sy];
    const matrix: Mat = [a, b, c, d, px - a * px - c * py + p.x, py - b * px - d * py + p.y];
    // In this form (about the pivot) the points come out bit for bit as before Scale X/Y existed.
    const moved = mapPoints(geo, ([x, y]) => {
      const dx = x - px, dy = y - py;
      return [px + dx * a + dy * c + p.x, py + dx * b + dy * d + p.y];
    });
    // Velocities go through it as the points do (a mirror also reverses a spin).
    const flips = sx * sy < 0;
    moved.shapes = moved.shapes.map((shape) => {
      const patternTransform = multiply(matrix, shape.patternTransform ?? IDENTITY);
      const placed = placeInstance(shape, matrix);
      if (!shape.impulse) return { ...placed, patternTransform };
      const [x, y] = shape.impulse.velocity;
      return { ...placed, patternTransform, impulse: { ...shape.impulse, velocity: [a * x + c * y, b * x + d * y], spin: flips ? -shape.impulse.spin : shape.impulse.spin } };
    });
    return moved;
  },
});
