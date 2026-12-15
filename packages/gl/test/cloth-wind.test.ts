import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '@svertik/engine';
import { glModifiers } from '../src/modifiers';
import { tuning } from '../src/tuning';

describe('Cloth over what the GPU draws', () => {
  const compute = tuning.compute;
  beforeAll(() => { tuning.compute = true; });
  afterAll(() => { tuning.compute = compute; });
  const wind = { id: 'w', type: 'wind', params: { speed: 200 } }, cloth = { id: 'c', type: 'cloth', params: {} };
  const clone = { id: 'k', type: 'clone', params: { columns: 30, rows: 20 } };
  const move = { id: 't', type: 'transform', params: { y: 50 } };
  const geometryOf = (stack: unknown[]) => createEngine(glModifiers(builtins), { locals: true }).evaluateDocument({ version: 1, document: { width: 800, height: 600 }, objects: [{ kind: 'shape', id: 'o', name: 'o', shape: 'rectangle', params: { width: 200, height: 100, fill: true, fillColor: '#ff0000' }, stack }] } as unknown as SceneV1).geometry;
  const sheetOf = (geo: ReturnType<typeof geometryOf>) => geo.filters!.o!.steps!.find((s) => s.type === 'cloth')!;
  const cases: Record<string, [kind: string, stack: unknown[]]> = {
    marble: ['marble', [{ id: 'f', type: 'marble', params: {} }]],
    sand: ['sand', [{ id: 'f', type: 'sand', params: {} }]],
    particles: ['particles', [{ id: 'f', type: 'particles', params: {} }]],
    clone: ['each', [clone]],
    'clone › each': ['each', [clone, { id: 'f', type: 'each', params: {}, children: [move] }]],
    'clone › stagger': ['each', [clone, { id: 'f', type: 'stagger', params: { progress: 0.5 }, children: [move] }]],
    twist: ['each', [{ id: 'f', type: 'twist', params: {} }]],
    'keep bounds': ['each', [{ id: 'f', type: 'keepbounds', params: {}, children: [{ id: 't', type: 'twist', params: {} }] }]],
  };
  for (const [name, [kind, own]] of Object.entries(cases)) for (const order of ['before', 'after']) it(`keeps the Wind ${order} ${name}, and the ${name} on the GPU`, () => {
    const geo = geometryOf(order === 'before' ? [wind, ...own, cloth] : [...own, wind, cloth]);
    expect((geo.shapes[0]!.batch as { kind?: string } | undefined)?.kind).toBe(kind);
    expect(sheetOf(geo).wind?.velocity[0]).toBeCloseTo(200);
  });
  it('is as large as the document under Particles, which fly out of their box', () => {
    const { sheet } = sheetOf(geometryOf([...cases.particles![1], cloth]));
    expect(sheet!.at).toEqual([-400, -300]); expect(sheet!.across).toEqual([800, 0]); expect(sheet!.down).toEqual([0, 600]);
  });
});
