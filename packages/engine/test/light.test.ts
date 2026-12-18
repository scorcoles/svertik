import { describe, expect, it } from 'vitest';
import { evaluateSceneExpressions, validateScene, type SceneV1 } from '../src';

const scene = (light?: SceneV1['light']): SceneV1 => ({
  version: 1,
  ...(light ? { light } : {}),
  objects: [{ kind: 'shape', id: 'a', name: 'A', shape: 'rectangle', params: {}, stack: [
    { id: 'l', type: 'lift', params: {} },
    { id: 'f', type: 'fold', params: { light: 10 } },
    { id: 'r', type: 'relief', params: { angle: 10 } },
  ] }],
});

describe('document light', () => {
  it('is off by default', () => {
    const out = evaluateSceneExpressions(scene());
    expect(out.objects[0]!.stack![0]!.light).toBeUndefined();
    expect(out.objects[0]!.stack![1]!.params!.light).toBe(10);
  });
  it('reaches Lift whole and takes the place of Fold and Relief lights, formulas worked out', () => {
    const out = evaluateSceneExpressions({ ...scene({ angle: { $expr: '30 + 15', fallback: 0 }, color: '#ff0000', shine: 0.2 }) });
    const [lift, fold, relief] = out.objects[0]!.stack!;
    expect(lift!.light).toMatchObject({ angle: 45, elevation: 45, color: '#ff0000', shine: 0.2 });
    expect(fold!.params).toMatchObject({ light: 45, highlight: '#ff0000', shine: 0.2 });
    expect(relief!.params).toMatchObject({ angle: 45, elevation: 45, light: '#ff0000', specular: 0.2 });
  });
  it('is validated', () => {
    expect(validateScene(scene({ angle: 20 })).errors).toEqual([]);
    expect(validateScene(scene({ color: 'nope' } as never)).errors.length).toBe(1);
  });
});
