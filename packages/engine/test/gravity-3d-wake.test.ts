import { expect, it } from 'vitest';
import { bounds, builtins, createEngine, sampleScene, type SceneV1 } from '../src';

it('Gravity on solids › Rest after: what floated still for longer than that falls once it is pulled', () => {
  const scene = {
    version: 1, document: { width: 800, height: 600 }, animation: { duration: 10, infinite: true, loop: false, fps: 30, tracks: [] },
    objects: [{ kind: 'shape', id: 'cube', name: 'Cube', shape: 'cube', params: { size: 60 }, stack: [
      { id: 'fall', type: 'gravity', params: { gravity: { $expr: '5 * step(1, scene.time)', fallback: 0 }, settle: 0.5 } },
    ] }],
  } as unknown as SceneV1;
  const engine = createEngine(builtins);
  const lowest = (t: number) => { const b = bounds(engine.evaluateDocument({ ...sampleScene(scene, t), at: t }).geometry); return b.y + b.height; };
  const before = lowest(0.1);
  let last = before;
  for (let f = 4; f <= 75; f++) last = lowest(f / 30);
  expect(last).toBeGreaterThan(before + 50);
});
