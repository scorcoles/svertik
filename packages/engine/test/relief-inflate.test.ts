import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '../src';

const scene = (stack: SceneV1['objects'][number]['stack']): SceneV1 => ({
  version: 1,
  objects: [{ kind: 'shape', id: 'ball', name: 'Ball', shape: 'ellipse', params: { width: 80, height: 80, fill: true, fillColor: '#cccccc' }, stack }],
});

describe('Relief › Inflate', () => {
  const engine = createEngine(builtins);
  it('rounds a plain fill: the colour becomes a flat texture under the relief', () => {
    const shape = engine.evaluateDocument(scene([{ id: 'r', type: 'relief', params: { inflate: 1, occlusion: 0.4 } }])).geometry.shapes[0]!;
    expect(shape.relief?.inflate).toBe(1);
    expect(shape.relief?.occlusion).toBe(0.4);
    expect(shape.texture?.colors).toEqual(['#cccccc', '#cccccc']);
  });
  it('leaves a plain fill alone without Inflate or Occlusion', () => {
    const shape = engine.evaluateDocument(scene([{ id: 'r', type: 'relief', params: {} }])).geometry.shapes[0]!;
    expect(shape.relief).toBeUndefined();
    expect(shape.texture).toBeUndefined();
  });
});

describe('Relief › Lights', () => {
  it('hands svertikGL its three lights only when asked for', () => {
    const relief = (params: Record<string, unknown>) => createEngine(builtins).evaluateDocument({ version: 1, objects: [
      { kind: 'shape', id: 's', name: 'S', shape: 'rectangle', params: { width: 100, height: 60, fillColor: '#ffffff' }, stack: [{ id: 'r', type: 'relief', params: { inflate: 1, ...params } }] },
    ] } as unknown as SceneV1).geometry.shapes[0]!.relief!;
    expect(relief({}).lights).toBeUndefined();
    expect(relief({ lights: 'rgb' }).lights).toBe('rgb');
  });
});
