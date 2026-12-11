import { describe, expect, it } from 'vitest';
import { builtins, createEngine, validateScene, type SceneV1 } from '../src';

const scene = {
  version: 1, document: { width: 200, height: 200 },
  objects: [{ kind: 'group', id: 'g', name: 'g', stack: [{ id: 'r', type: 'reaction', params: { pattern: 'coral', spacing: 12 } }],
    children: [{ kind: 'shape', id: 's', name: 's', shape: 'rectangle', params: { width: 100, height: 100, fill: true, fillColor: '#ffffff' }, stack: [] }] }],
} as unknown as SceneV1;

describe('reaction', () => {
  it('is a filter svertikGL runs, its settings in the step; SVG keeps the drawing', () => {
    expect(validateScene(scene).errors).toEqual([]);
    const doc = createEngine(builtins).evaluateDocument(scene);
    const steps = Object.values(doc.geometry.filters ?? {}).flatMap((f) => f.steps ?? []);
    expect(steps.find((s) => s.type === 'reaction')?.params.pattern).toBe('coral');
    expect(createEngine(builtins).toSVG(scene)).toContain('<feOffset');
  });
});
