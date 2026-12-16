import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '@svertik/engine';
import { LIQUIDS, marbleBatchOf } from '../src/marble';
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
  it('keeps its liquid under the deformers the GPU does, which bend it as painted', () => {
    const drawn = (...after: object[]) => createEngine(glModifiers(builtins), { locals: true }).evaluateDocument({ version: 1, document: { width: 800, height: 600 }, objects: [{ kind: 'shape', id: 'o', name: 'o', shape: 'rectangle', params: { width: 200, height: 200, fill: true }, stack: [{ id: 'm', type: 'marble', params: {} }, ...after] }] } as unknown as SceneV1).geometry.shapes[0];
    const lens = marbleBatchOf(drawn({ id: 's', type: 'spherize', params: { strength: 0.9 } }, { id: 't', type: 'twist', params: { angle: 40 } }, { id: 'b', type: 'blur', params: { amount: 2 } }))!;
    expect(lens.warps!.map((warp) => warp.type)).toEqual(['spherize', 'twist']);
    // (The liquid's own grid stays that of the drawing as it was.)
    expect(lens.spec.box).toEqual(marbleBatchOf(drawn())!.spec.box);
    expect(marbleBatchOf(drawn({ id: 'n', type: 'noise', params: { amount: 0.1 } }))!.warps).toHaveLength(1);
    expect(marbleBatchOf(drawn({ id: 's', type: 'spherize', params: { strength: 0 } }))!.warps).toBeUndefined();
    expect(marbleBatchOf(drawn({ id: 'v', type: 'voronoi', params: {} }))).toBeNull();
  });
  it('gives every element of an Each a liquid of its own, and says so when there are too many', () => {
    const made = (columns: number) => createEngine(glModifiers(builtins), { locals: true }).evaluateDocument({ version: 1, objects: [{ kind: 'shape', id: 'r', name: 'R', shape: 'rectangle', params: { width: 100, height: 60, fill: true }, stack: [
      { id: 'c', type: 'clone', params: { mode: 'grid', columns, rows: 2 } },
      { id: 'e', type: 'each', params: {}, children: [{ id: 'v', type: 'voronoi', params: {} }, { id: 'm', type: 'marble', params: {} }] }] }] } as unknown as SceneV1);
    const specs = made(3).geometry.shapes.map((shape) => marbleBatchOf(shape)!.spec);
    expect(specs).toHaveLength(6);
    expect(new Set(specs.map((spec) => spec.key)).size).toBe(6);
    const many = made(13);
    expect(many.geometry.shapes.some((shape) => marbleBatchOf(shape))).toBe(false);
    expect(many.diagnostics).toEqual([{ code: 'liquids', effectId: 'e', message: LIQUIDS }]);
  });
  it('keeps its liquid under a Relief, in an Each and after it', () => {
    const relief = { id: 'r', type: 'relief', params: { inflate: 0.5 } }, marble = { id: 'm', type: 'marble', params: {} };
    const made = (...stack: object[]) => createEngine(glModifiers(builtins), { locals: true }).evaluateDocument({ version: 1, objects: [{ kind: 'shape', id: 'r', name: 'R', shape: 'rectangle', params: { width: 100, height: 60, fill: true }, stack: [{ id: 'c', type: 'clone', params: { mode: 'grid', columns: 2, rows: 1 } }, ...stack] }] } as unknown as SceneV1).geometry.shapes;
    for (const shapes of [made({ id: 'e', type: 'each', params: {}, children: [marble, relief] }), made({ id: 'e', type: 'each', params: {}, children: [marble] }, relief), made(marble, relief)]) {
      for (const shape of shapes) { expect(marbleBatchOf(shape)).not.toBeNull(); expect(shape.relief).toMatchObject({ inflate: 0.5 }); expect(shape.imageFill).toBeUndefined(); }
    }
  });
});
