import { describe, expect, it } from 'vitest';
import { builtins, createEngine, parseColor, sampleScene, type Geometry, type SceneV1, type Shape } from '@svertik/engine';
import { copyOf, eachBatchOf } from '../src/each';
import { glModifiers } from '../src/modifiers';

// A grid of cells under a Life started from two targets, painted by species in an Each: one batch on the GPU,
// each copy where and of the colour the engine's own shapes are.
const PALETTE = ['#222222', '#ff0000', '#00ff00'];
const scene: SceneV1 = {
  version: 1,
  document: { width: 400, height: 400 },
  objects: [
    { kind: 'shape', id: 'cell', name: 'Cell', shape: 'rectangle', params: { width: 6, height: 6, fill: true, fillColor: '#ffffff' }, stack: [
      { id: 'grid', type: 'clone', params: { mode: 'grid', columns: 30, rows: 30, spacing: [1, 1], cell: 'fixed', cellSize: [12, 12], cellFit: 'none' } },
      { id: 'life', type: 'life', params: { start: 'targets', targets: ['a', 'b'], density: 1, interval: 1, wrap: true, fade: 2 },
        children: [{ id: 'grow', type: 'transform', params: { scale: 1.6 } }] },
      { id: 'paint', type: 'each', params: {}, children: [
        { id: 'c', type: 'color', params: { mode: 'palette', paletteMode: 'index', palette: PALETTE, index: { $expr: 'element.species', fallback: 0 }, target: 'fill' } }] },
    ] },
    { kind: 'shape', id: 'a', name: 'A', shape: 'rectangle', visible: false, params: { width: 120, height: 60, fill: true }, transform: { x: -60, y: 0 }, stack: [] },
    { kind: 'shape', id: 'b', name: 'B', shape: 'ellipse', visible: false, params: { width: 120, height: 120, fill: true }, transform: { x: 80, y: 40 }, stack: [] },
  ],
} as unknown as SceneV1;
const at = (engine: ReturnType<typeof createEngine>, t: number): Geometry => engine.evaluateDocument({ ...sampleScene(scene, t), at: t } as SceneV1).geometry;
const rgb = (shape: Shape) => parseColor(shape.style.fill!)!.slice(0, 3).map((v) => v / 255);

describe('svertikGL Life', () => {
  it('a grid under Life, painted by species, stays one batch with the engine\'s colours and places', () => {
    const gpu = createEngine(glModifiers(builtins), { locals: true }), cpu = createEngine(builtins, { locals: true });
    for (const t of [0, 1.5, 4.2]) {
      const g = at(gpu, t), c = at(cpu, t);
      expect(g.shapes).toHaveLength(1);
      const batch = eachBatchOf(g.shapes[0])!;
      expect(batch.binding.layout.count).toBe(900);
      expect(c.shapes).toHaveLength(900);
      let alive = 0;
      c.shapes.forEach((shape, i) => {
        const copy = copyOf(batch, i);
        copy.fill.forEach((v, k) => expect(v).toBeCloseTo(rgb(shape)[k]!, 4));
        copy.before.forEach((v, k) => expect(v).toBeCloseTo(shape.local!.shape.instance!.matrix[k]!, 3));
        if (shape.style.fill !== PALETTE[0]) alive++;
      });
      expect(alive).toBeGreaterThan(0);
    }
  });

  it('a Color › Solid nested in Life (with Fade) stays one batch: each cell mixed by its weight as the engine does', () => {
    const faded = JSON.parse(JSON.stringify(scene)) as SceneV1;
    const stack = (faded.objects[0] as unknown as { stack: { id: string; params: Record<string, unknown>; children?: unknown[] }[] }).stack;
    stack[1]!.params.fade = 3;
    stack[1]!.children = [{ id: 'live', type: 'color', params: { mode: 'solid', color: '#ff8800', target: 'fill' } }];
    stack.splice(2, 1);
    const gpu = createEngine(glModifiers(builtins), { locals: true }), cpu = createEngine(builtins, { locals: true });
    const run = (engine: ReturnType<typeof createEngine>, t: number) => engine.evaluateDocument({ ...sampleScene(faded, t), at: t } as SceneV1).geometry;
    for (const t of [0, 2.5, 5.2]) {
      const g = run(gpu, t), c = run(cpu, t);
      expect(g.shapes).toHaveLength(1);
      const batch = eachBatchOf(g.shapes[0])!;
      let mixed = 0;
      c.shapes.forEach((shape, i) => {
        const copy = copyOf(batch, i);
        copy.fill.forEach((v, k) => expect(v).toBeCloseTo(rgb(shape)[k]!, 4));
        if (shape.style.fill !== '#ffffff' && shape.style.fill !== '#ff8800') mixed++;
      });
      if (t > 0) expect(mixed).toBeGreaterThan(0);
    }
  });
});
