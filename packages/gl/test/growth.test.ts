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

  it('starts from the outline as points Spacing apart, linked round', () => {
    const g = at(scene({ spacing: 6, points: 5000, start: 'outline' }));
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

  it('grows from a small ring at At, inside the drawing itself', () => {
    const s = scene({ size: 10, at: [0.25, 0.5] });
    (s.objects[0] as { shape: string; params: Record<string, unknown> }).shape = 'rectangle';
    Object.assign((s.objects[0] as { params: Record<string, unknown> }).params, { width: 400, height: 300 });
    const batch = growthBatchOf(at(s).shapes[0])!;
    const wall = batch.spec.wall!;
    expect(wall.box[2]).toBeCloseTo(400, 3);
    expect(wall.inside.every((v) => v === 1)).toBe(true);
    expect(batch.spec.grid.box).toEqual(wall.box);
    // A ring of 10 px about a quarter across: about 63 px round, a point every 6.
    const { points, count } = batch.spec.start;
    expect(count).toBeGreaterThan(8);
    expect(count).toBeLessThan(14);
    let x = 0;
    for (let i = 0; i < count; i++) x += points[i * 2]!;
    expect(x / count).toBeCloseTo(-100, 0);
    // Inside itself off: no mask.
    (s.objects[0] as { stack: { params: Record<string, unknown> }[] }).stack[0]!.params.contain = false;
    expect(growthBatchOf(at(s).shapes[0])!.spec.wall).toBeNull();
  });

  it('reads a Map as brightness over the grid, Spacing on map and Only on map with it', () => {
    // White on the right half of the drawing (a 400 × 300 rectangle), nothing (black) on the left.
    const map = { kind: 'shape', id: 'map', name: 'Map', shape: 'rectangle', visible: false, params: { width: 200, height: 300, fill: true, fillColor: '#ffffff' }, stack: [], transform: { x: 100, y: 0 } };
    const s = scene({ map: 'map', mapSpacing: 3, only: true }, [map]);
    (s.objects[0] as { shape: string }).shape = 'rectangle';
    Object.assign((s.objects[0] as { params: Record<string, unknown> }).params, { width: 400, height: 300 });
    const spec = growthBatchOf(at(s).shapes[0])!.spec;
    const m = spec.map!;
    expect(m.spacing).toBe(3);
    expect(m.only).toBe(true);
    const row = Math.floor(m.rows / 2) * m.cols;
    expect(m.values[row + 2]).toBe(0);
    expect(m.values[row + m.cols - 3]).toBeCloseTo(1, 3);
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
