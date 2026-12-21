import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '../src';

const dot = (stack: unknown[]): SceneV1 => ({
  version: 1, document: { width: 800, height: 800 },
  objects: [{ kind: 'shape', id: 'dot', name: 'Dot', shape: 'ellipse', params: { width: 10, height: 10, fill: true, fillColor: '#ffffff' }, stack }],
}) as unknown as SceneV1;
const centres = (scene: SceneV1) => createEngine(builtins).evaluateDocument(scene).geometry.shapes.map((s) => {
  const xs = s.subpaths.flatMap((sp) => [sp.start[0], ...sp.segs.map((g) => g.p[0])]);
  const ys = s.subpaths.flatMap((sp) => [sp.start[1], ...sp.segs.map((g) => g.p[1])]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2] as const;
});

describe('Clone › Spiral', () => {
  it('lays an even disc: copy i at Step × √i sizes, Angle further round each', () => {
    const c = centres(dot([{ id: 'c', type: 'clone', params: { mode: 'spiral', count: 50, spiralAngle: 137.508, spiralStep: 2 } }]));
    expect(c).toHaveLength(50);
    const [ox, oy] = c[0]!;
    for (const i of [1, 9, 49]) expect(Math.hypot(c[i]![0] - ox, c[i]![1] - oy)).toBeCloseTo(20 * Math.sqrt(i), 0);
  });
  it('linear growth goes out Step sizes a turn', () => {
    const c = centres(dot([{ id: 'c', type: 'clone', params: { mode: 'spiral', count: 37, spiralAngle: 10, spiralStep: 3, spiralGrowth: 'linear' } }]));
    const [ox, oy] = c[0]!;
    expect(Math.hypot(c[36]![0] - ox, c[36]![1] - oy)).toBeCloseTo(30, 0);
  });
});
