import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '../src';

describe('Field › Points', () => {
  it('bends each point as far as the field weighs there', () => {
    // A horizontal line, a linear Field across it (full on the right, none on the left) holding a Transform y.
    const scene = {
      version: 1,
      document: { width: 400, height: 200 },
      objects: [{ kind: 'shape', id: 'bar', name: 'Bar', shape: 'rectangle', params: { width: 400, height: 10, fill: true }, stack: [
        { id: 'f', type: 'field', params: { shape: 'linear', contain: 'points', angle: 180, center: [1, 0.5], distance: 1, softness: 1, curve: 'linear' }, children: [{ id: 't', type: 'transform', params: { y: 100 } }] },
      ] }],
    } as unknown as SceneV1;
    const geo = createEngine(builtins).evaluateDocument(scene).geometry;
    const points = geo.shapes.flatMap((s) => s.subpaths.flatMap((sp) => [sp.start, ...sp.segs.map((g) => g.p)]));
    const xs = points.map((q) => q[0]), left = Math.min(...xs), right = Math.max(...xs);
    const yAt = (x: number) => points.reduce((best, q) => (Math.abs(q[0] - x) < Math.abs(best[0] - x) ? q : best))[1];
    // The left end stays, the right end goes all the way, the middle in between.
    const first = yAt(left), last = yAt(right), mid = yAt((left + right) / 2);
    expect(last - first).toBeGreaterThan(80);
    expect(mid - first).toBeGreaterThan(10);
    expect(last - mid).toBeGreaterThan(10);
  });
});
