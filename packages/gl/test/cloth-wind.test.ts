import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '@svertik/engine';
import { glModifiers } from '../src/modifiers';
import { tuning } from '../src/tuning';

describe('Cloth over a fill simulated on the GPU', () => {
  const compute = tuning.compute;
  beforeAll(() => { tuning.compute = true; });
  afterAll(() => { tuning.compute = compute; });
  const wind = { id: 'w', type: 'wind', params: { speed: 200 } }, cloth = { id: 'c', type: 'cloth', params: {} };
  for (const fill of ['marble', 'sand']) for (const order of ['before', 'after']) it(`keeps the Wind ${order} ${fill}, and the ${fill} on the GPU`, () => {
    const own = { id: 'f', type: fill, params: {} };
    const scene = { version: 1, document: { width: 800, height: 600 }, objects: [{ kind: 'shape', id: 'o', name: 'o', shape: 'rectangle', params: { width: 200, height: 100, fill: true, fillColor: '#ff0000' }, stack: order === 'before' ? [wind, cloth, own] : [own, wind, cloth] }] } as SceneV1;
    const geo = createEngine(glModifiers(builtins), { locals: true }).evaluateDocument(scene).geometry;
    expect((geo.shapes[0]!.batch as { kind?: string } | undefined)?.kind).toBe(fill);
    expect(geo.filters!.o!.steps!.find((s) => s.type === 'cloth')!.wind?.velocity[0]).toBeCloseTo(200);
  });
});
