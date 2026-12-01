import { describe, expect, it } from 'vitest';
import { sampleScene, type SceneV1 } from '../src';
import { copyScene } from '../src/scene-copy';

const path = (id: string) => ({ kind: 'shape' as const, id, name: id, shape: 'path', params: { contours: [{ closed: false, points: [
  { id: 'p1', point: [0, 0], in: [0, 0], out: [0, 0], mode: 'corner' }, { id: 'p2', point: [100, 0], in: [0, 0], out: [0, 0], mode: 'corner' },
] }] }, stack: [] });

describe('copyScene', () => {
  it('copies the scene but shares the contours of paths', () => {
    const scene: SceneV1 = { version: 1, objects: [path('a')] };
    const copy = copyScene(scene);
    expect(copy).toEqual(scene);
    expect(copy.objects[0]).not.toBe(scene.objects[0]);
    expect((copy.objects[0] as any).params.contours).toBe((scene.objects[0] as any).params.contours);
  });

  it('a path whose points are animated gets its own contours, so sampling never touches the original', () => {
    const scene: SceneV1 = { version: 1, objects: [path('a'), path('b')], animation: { duration: 2, tracks: [
      { id: 'tr', node: 'a', on: 'shape', param: 'point:p2:point', keys: [{ t: 0, value: [100, 0] }, { t: 2, value: [100, 80] }] } as never,
    ] } };
    const before = JSON.stringify(scene);
    const at1 = sampleScene(scene, 1);
    expect(JSON.stringify(scene)).toBe(before);
    expect((at1.objects[1] as any).params.contours).toBe((scene.objects[1] as any).params.contours);
    expect((at1.objects[0] as any).params.contours).not.toBe((scene.objects[0] as any).params.contours);
  });
});
