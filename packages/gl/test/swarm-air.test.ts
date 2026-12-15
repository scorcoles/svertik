// @vitest-environment happy-dom
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '@svertik/engine';
import { eachBatchOf } from '../src/each';
import { glModifiers } from '../src/modifiers';
import { tuning } from '../src/tuning';

describe('svertikGL Swarm carried by the air', () => {
  const compute = tuning.compute;
  beforeAll(() => { tuning.compute = true; });
  afterAll(() => { tuning.compute = compute; });
  const grid = { id: 'grid', type: 'clone', params: { mode: 'grid', columns: 12, rows: 10, spacing: [3, 3] } }, swarm = { id: 'swarm', type: 'swarm', params: {} };
  const each = { id: 'each', type: 'each', params: {}, children: [{ id: 'op', type: 'opacity', params: { opacity: { $expr: 'element.random', fallback: 1 } } }] };
  const wind = { id: 'wind', type: 'wind', params: { speed: 80 } }, flow = { id: 'flow', type: 'flow', params: { speed: 50, resolution: 64, obstacles: ['box'] } };
  const flockOf = (stack: unknown[]) => {
    const { shapes } = createEngine(glModifiers(builtins), { locals: true }).evaluateDocument({ version: 1, objects: [
      { kind: 'shape', id: 'o', name: 'o', shape: 'ellipse', params: { width: 4, height: 4, fill: true }, stack },
      { kind: 'shape', id: 'box', name: 'box', shape: 'rectangle', params: { width: 40, height: 40, fill: true }, visible: false, stack: [] },
    ] } as unknown as SceneV1).geometry;
    expect(shapes).toHaveLength(1);
    return eachBatchOf(shapes[0])!.flock!;
  };
  it('takes the Wind or the Flow wherever it is before it, still one draw', () => {
    for (const stack of [[grid, wind, swarm], [wind, grid, swarm], [grid, wind, each, swarm]]) expect(flockOf(stack).wind?.velocity[0]).toBeCloseTo(80);
    for (const stack of [[grid, flow, swarm], [flow, grid, swarm], [grid, flow, each, swarm]]) {
      const { flow: fluid } = flockOf(stack);
      expect(fluid?.velocity[1]).toBeCloseTo(50);
      expect(fluid!.solid!.some((v) => v === 1)).toBe(true);
    }
    const alone = flockOf([grid, swarm]);
    expect(alone.wind).toBeNull(); expect(alone.flow).toBeNull();
  });
});
