import { expect, it } from 'vitest';
import { builtins, createEngine, sampleScene, type SceneV1 } from '../src';

const scene = (where: string): SceneV1 => ({ version: 1, animation: { duration: 4, tracks: [] }, custom: { limit: 2 }, objects: [{ kind: 'shape', id: 'a', name: 'A', shape: 'rectangle', params: { width: 10, height: 10 },
  stack: [{ id: 'clone', type: 'clone', params: { columns: 4, rows: 1 } }, { id: 'keep', type: 'keep', params: { where: { $expr: where, fallback: 1 } } }] }] });
const shapes = (engine: ReturnType<typeof createEngine>, s: SceneV1, t: number) => engine.evaluateDocument({ ...sampleScene(s, t), at: t }).nodes.size && engine.evaluateDocument({ ...sampleScene(s, t), at: t }).geometry.shapes;

it('Keep is worked out once while what its formula reads stays, and again when it changes', () => {
  let runs = 0;
  const counted = builtins.map((m) => (m.type === 'keep' ? { ...m, apply: ((...args: Parameters<typeof m.apply>) => { runs++; return m.apply(...args); }) as typeof m.apply } : m));
  const engine = createEngine(counted);
  for (const t of [0, 1, 2]) expect(shapes(engine, scene('$limit - element.index'), t)).toHaveLength(2);
  expect(runs).toBe(1);
  // One that reads the time follows it.
  const timed = createEngine(builtins);
  expect([1, 2, 3].map((t) => (shapes(timed, scene('scene.time - element.index'), t) as unknown[]).length)).toEqual([1, 2, 3]);
});
