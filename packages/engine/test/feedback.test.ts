import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '../src';

describe('Feedback', () => {
  it('covers the whole document and turns about a point of it', () => {
    const scene = {
      version: 1,
      document: { width: 800, height: 600 },
      objects: [{ kind: 'shape', id: 'dot', name: 'Dot', shape: 'ellipse', params: { width: 40, height: 40, fill: true }, transform: { x: 200, y: -100 },
        stack: [{ id: 'fb', type: 'feedback', params: { center: [0.25, 0.5] } }] }],
    } as unknown as SceneV1;
    const geo = createEngine(builtins).evaluateDocument(scene).geometry;
    const filter = Object.values(geo.filters ?? {})[0]!;
    // The page, not the dot's box.
    expect(filter.region[2]).toBeGreaterThanOrEqual(800);
    expect(filter.region[3]).toBeGreaterThanOrEqual(600);
    const step = filter.steps!.find((s) => s.type === 'feedback')!;
    expect(step.center![0]).toBeCloseTo(filter.region[0] + 0.25 * filter.region[2], 6);
    expect(step.center![1]).toBeCloseTo(filter.region[1] + 0.5 * filter.region[3], 6);
  });
});
