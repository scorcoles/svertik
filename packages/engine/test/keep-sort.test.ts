import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '../src';

const grid = (after: SceneV1['objects'][number]['stack']): SceneV1 => ({
  version: 1,
  objects: [{ kind: 'shape', id: 'dot', name: 'Dot', shape: 'ellipse', params: { width: 10, height: 10, fill: true, fillColor: '#000000' }, stack: [
    { id: 'c', type: 'clone', params: { mode: 'grid', columns: 5, rows: 5, spacing: [2, 2] } },
    ...after,
  ] }],
});
const centre = (s: { subpaths: { start: [number, number]; segs: { p: [number, number] }[] }[] }) => {
  const xs = s.subpaths.flatMap((sp) => [sp.start[0], ...sp.segs.map((g) => g.p[0])]);
  const ys = s.subpaths.flatMap((sp) => [sp.start[1], ...sp.segs.map((g) => g.p[1])]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
};

describe('Keep', () => {
  const engine = createEngine(builtins);
  it('leaves only the elements whose formula is above 0', () => {
    const shapes = engine.evaluateDocument(grid([{ id: 'k', type: 'keep', params: { where: { $expr: '1 - step(0.6, element.distance)', fallback: 1 } } }])).geometry.shapes;
    // The middle and its 4 neighbours, and the 4 diagonal ones (distance √2/√8 = 0.5): 9 of 25.
    expect(shapes).toHaveLength(9);
  });
  it('and what follows counts only those', () => {
    const shapes = engine.evaluateDocument(grid([
      { id: 'k', type: 'keep', params: { where: { $expr: 'step(4, element.row)', fallback: 1 } } },
      { id: 'e', type: 'each', params: {}, children: [{ id: 's', type: 'transform', params: { scale: { $expr: 'element.count', fallback: 1 } } }] },
    ])).geometry.shapes;
    expect(shapes).toHaveLength(5);
    const xs = shapes[0]!.subpaths.flatMap((sp) => [sp.start[0], ...sp.segs.map((g) => g.p[0])]);
    expect(Math.round(Math.max(...xs) - Math.min(...xs))).toBe(50);
  });
});

describe('Sort', () => {
  const engine = createEngine(builtins);
  it('draws the highest in front: -element.distance puts the middle last', () => {
    const shapes = engine.evaluateDocument(grid([{ id: 's', type: 'sort', params: { by: { $expr: '-element.distance', fallback: 0 } } }])).geometry.shapes;
    expect(shapes).toHaveLength(25);
    const [x, y] = centre(shapes[24]! as never);
    const [fx, fy] = centre(shapes[0]! as never);
    expect(Math.hypot(x!, y!)).toBeLessThan(1);
    expect(Math.hypot(fx!, fy!)).toBeGreaterThan(20);
  });
  it('Reverse puts the lowest in front', () => {
    const shapes = engine.evaluateDocument(grid([{ id: 's', type: 'sort', params: { by: { $expr: '-element.distance', fallback: 0 }, reverse: true } }])).geometry.shapes;
    const [x, y] = centre(shapes[0]! as never);
    expect(Math.hypot(x!, y!)).toBeLessThan(1);
  });
});
