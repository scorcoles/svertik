import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { builtins, createEngine, sampleScene, type SceneV1 } from '@svertik/engine';
import { growthBatchOf } from '../src/growth';
import { glModifiers } from '../src/modifiers';
import { tuning } from '../src/tuning';

const scene = (params: Record<string, unknown>, extra: unknown[] = []): SceneV1 => ({
  version: 1,
  document: { width: 800, height: 600 },
  objects: [
    { kind: 'shape', id: 'ring', name: 'Ring', shape: 'ellipse', params: { width: 120, height: 120, fill: false, stroke: true, strokeColor: '#09fdd1', strokeWidth: 2 }, stack: [{ id: 'g', type: 'growth', params }] },
    ...extra,
  ],
} as unknown as SceneV1);
const at = (s: SceneV1, t = 0) => createEngine(glModifiers(builtins), { locals: true }).evaluateDocument({ ...sampleScene(s, t), at: t } as SceneV1).geometry;

describe('svertikGL Growth', () => {
  beforeEach(() => { tuning.compute = true; });
  afterEach(() => { tuning.compute = false; });

  it('hands a closed path over as points Spacing apart, linked round', () => {
    const g = at(scene({ spacing: 6, points: 5000 }));
    expect(g.shapes).toHaveLength(1);
    const batch = growthBatchOf(g.shapes[0])!;
    expect(batch).toBeTruthy();
    const { start, capacity } = batch.spec;
    expect(capacity).toBe(5000);
    // A circle 120 across: about 377 px round, a point every 6.
    expect(start.count).toBeGreaterThan(55);
    expect(start.count).toBeLessThan(70);
    // Round: following `next` from the first comes back to it, through every point, and `prev` undoes it.
    let i = 0, n = 0;
    do { const j = start.next[i]!; expect(start.prev[j]).toBe(i); i = j; n++; } while (i !== 0 && n <= start.count);
    expect(n).toBe(start.count);
    expect(start.next[start.count]).toBe(-1);
  });

  it('keeps the lines inside another object, as a mask over its box', () => {
    const box = { kind: 'shape', id: 'box', name: 'Box', shape: 'rectangle', visible: false, params: { width: 400, height: 300, fill: true }, stack: [] };
    const batch = growthBatchOf(at(scene({ within: 'box' }, [box])).shapes[0])!;
    const wall = batch.spec.wall!;
    expect(wall.box[2]).toBeCloseTo(400, 3);
    expect(wall.inside.every((v) => v === 1)).toBe(true);
    expect(batch.spec.grid.box).toEqual(wall.box);
  });

  it('without compute shaders, or with an effect after it, the drawing as it is', () => {
    tuning.compute = false;
    expect(growthBatchOf(at(scene({})).shapes[0])).toBeNull();
    tuning.compute = true;
    const s = scene({});
    (s.objects[0] as { stack: unknown[] }).stack.push({ id: 't', type: 'roughen', params: {} });
    expect(growthBatchOf(at(s).shapes[0])).toBeNull();
  });
});
