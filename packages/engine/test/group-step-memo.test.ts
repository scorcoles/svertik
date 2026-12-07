import { describe, expect, it } from 'vitest';
import { builtins, createEngine, sampleScene, startStackProfile, stopStackProfile, type SceneV1 } from '../src';

// A group's stack keeps what each of its effects made, as an object's does: when only a later effect changes
// (an animated Gradient after a Metaball over the group's children), the ones before it are not redone.
const scene: SceneV1 = {
  version: 1,
  document: { width: 400, height: 300 },
  animation: { duration: 2, fps: 30, tracks: [] },
  objects: [{
    kind: 'group', id: 'veil', name: 'Veil', children: [
      { kind: 'shape', id: 'a', name: 'A', shape: 'ellipse', params: { width: 80, height: 80 }, stack: [], transform: { x: -30, y: 0 } },
      { kind: 'shape', id: 'b', name: 'B', shape: 'ellipse', params: { width: 80, height: 80 }, stack: [], transform: { x: 30, y: 0 } },
    ],
    stack: [
      { id: 'meta', type: 'metaball', params: { reach: 20, quality: 40 } },
      { id: 'grad', type: 'gradient', params: { kind: 'linear', from: '#ffffff', to: '#000000', angle: { $expr: '90 + scene.time * 180', fallback: 90 } } },
    ],
  }],
};

describe('a group\'s stack', () => {
  it('does not redo the effects before the one that changes', () => {
    const engine = createEngine(builtins);
    startStackProfile();
    const frames = [0, 1, 2, 3, 4].map((i) => engine.evaluateDocument(sampleScene(scene, i / 30)).geometry);
    const costs = stopStackProfile(scene);
    expect(costs.find((c) => c.type === 'metaball')?.calls).toBe(1);
    expect(costs.find((c) => c.type === 'gradient')?.calls).toBe(5);
    // The gradient did turn, on the same outline.
    const angle = (i: number) => JSON.stringify(Object.values(frames[i]!.shapes[0]!.gradients ?? {}));
    expect(angle(1)).not.toBe(angle(0));
    expect(frames[1]!.shapes[0]!.subpaths).toEqual(frames[0]!.shapes[0]!.subpaths);
  });

  it('redoes them when a child changes', () => {
    const engine = createEngine(builtins);
    engine.evaluateDocument(sampleScene(scene, 0));
    const moved: SceneV1 = { ...scene, objects: [{ ...scene.objects[0]!, children: [(scene.objects[0] as { children: SceneV1['objects'] }).children[0]!, { ...(scene.objects[0] as { children: SceneV1['objects'] }).children[1]!, transform: { x: 60, y: 0 } }] } as SceneV1['objects'][number]] };
    startStackProfile();
    engine.evaluateDocument(sampleScene(moved, 0));
    expect(stopStackProfile(moved).find((c) => c.type === 'metaball')?.calls).toBe(1);
  });
});
