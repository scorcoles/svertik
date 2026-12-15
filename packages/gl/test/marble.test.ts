import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '@svertik/engine';
import { marbleBatchOf } from '../src/marble';
import { glModifiers } from '../src/modifiers';
import { tuning } from '../src/tuning';

describe('Marble', () => {
  const compute = tuning.compute;
  beforeAll(() => { tuning.compute = true; });
  afterAll(() => { tuning.compute = compute; });
  const fillOf = (params: Record<string, unknown>) => marbleBatchOf(createEngine(glModifiers(builtins), { locals: true }).evaluateDocument({ version: 1, document: { width: 800, height: 600 }, objects: [{ kind: 'shape', id: 'o', name: 'o', shape: 'rectangle', params: { width: 200, height: 100, fill: true }, stack: [{ id: 'm', type: 'marble', params }] }] } as unknown as SceneV1).geometry.shapes[0])!.spec.fill;
  it('is poured and stirred everywhere unless told otherwise', () => {
    const fill = fillOf({});
    expect(fill.start).toBeUndefined(); expect(fill.stir).toBeUndefined();
  });
  it('starts from a pattern in its own colours, stirred from a point of the drawing', () => {
    const fill = fillOf({ colors: ['#000000', '#ffffff'], start: 'stripes', startSize: 20, startAmount: 0.3, startAngle: 90, stir: 'point', stirPoint: [1, 0], stirRadius: 50, stirSpread: 10 });
    expect(fill.start).toMatchObject({ pattern: 'stripes', size: 20, amount: 0.3, rotation: 90, colors: ['#000000', '#ffffff'] });
    expect(fill.stir).toEqual({ at: [100, -50], radius: 50, spread: 10 });
  });
});
