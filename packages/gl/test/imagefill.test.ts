// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { builtins, createEngine, sampleScene, type Geometry, type SceneV1 } from '@svertik/engine';
import { eachBatchOf } from '../src/each';
import { glModifiers } from '../src/modifiers';
import { createPainter } from '../src/painter';

const gpu = () => createEngine(glModifiers(builtins), { locals: true });
const at = (engine: ReturnType<typeof gpu>, s: SceneV1, t: number): Geometry => engine.evaluateDocument({ ...sampleScene(s, t), at: t } as SceneV1).geometry;

describe('svertikGL Image Fill', () => {
  it('Image Fill keeps a Clone one draw: Local fits it to each copy\'s drawing, World to the document', () => {
    const picture = { kind: 'object', id: 'pic', name: 'Pic', visible: false, source: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><image href="data:image/png;base64,AA==" width="10" height="10"/></svg>', stack: [] };
    const grid = { id: 'c', type: 'clone', params: { mode: 'grid', columns: 10, rows: 10, spacing: [1.2, 1.2] } };
    const fill = (mapping: string, repeat = 'none') => ({ id: 'f', type: 'imagefill', params: { source: 'pic', mapping, repeat, rotation: 30 } });
    const dots = (stack: unknown[]) => ({ version: 1, document: { width: 800, height: 600 }, objects: [
      { kind: 'shape', id: 'd', name: 'D', shape: 'ellipse', params: { width: 30, height: 30, fill: true, fillColor: '#ff5a36' }, transform: { x: 100, y: 50 }, stack },
      picture,
    ] }) as unknown as SceneV1;
    const a = gpu();
    for (const stack of [[grid, fill('local')], [fill('local', 'mirror'), grid], [grid, fill('world', 'repeat')], [grid, { id: 'e', type: 'each', params: {}, children: [{ id: 'tt', type: 'transform', params: { rotation: { $expr: 'element.index * 10', fallback: 0 } } }] }, fill('local')], [grid, fill('local'), { id: 'rl', type: 'relief', params: {} }]]) {
      const g = at(a, dots(stack), 0);
      const batches = g.shapes.filter((shape) => eachBatchOf(shape));
      expect(batches, JSON.stringify(stack.map((m) => m.type))).toHaveLength(1);
      const fillOf = batches[0]!.imageFill!;
      expect(fillOf).toBeDefined();
      if (fillOf.mapping === 'world') expect([fillOf.width, fillOf.height]).toEqual([800, 600]);
      else expect([fillOf.width, fillOf.height]).toEqual([30, 30]);
      const painter = createPainter();
      expect(() => painter.update(g, 1)).not.toThrow();
      painter.dispose();
    }
  });

  it('on the CPU, Local after a Clone fits the picture to the copies\' drawing too, and World stays on the document', () => {
    const picture = { kind: 'object', id: 'pic', name: 'Pic', visible: false, source: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><image href="data:image/png;base64,AA==" width="10" height="10"/></svg>', stack: [] };
    const scene = (mapping: string) => ({ version: 1, document: { width: 800, height: 600 }, objects: [
      { kind: 'shape', id: 'd', name: 'D', shape: 'ellipse', params: { width: 30, height: 30, fill: true }, transform: { x: 100, y: 50 }, stack: [
        { id: 'c', type: 'clone', params: { mode: 'linear', count: 3 } }, { id: 'f', type: 'imagefill', params: { source: 'pic', mapping } }] },
      picture,
    ] }) as unknown as SceneV1;
    const cpu = createEngine(builtins);
    const local = cpu.evaluateDocument(scene('local')).geometry.shapes.filter((shape) => shape.imageFill);
    expect(local).toHaveLength(3);
    for (const shape of local) expect([shape.imageFill!.width, shape.imageFill!.height]).toEqual([30, 30]);
    const world = cpu.evaluateDocument(scene('world')).geometry.shapes.filter((shape) => shape.imageFill);
    for (const shape of world) {
      expect(shape.imageFill!.mapping).toBe('world');
      // Its frame undoes the object's place: the picture's box is where the document is.
      const m = shape.patternTransform ?? [1, 0, 0, 1, 0, 0];
      expect(m[4]).toBeCloseTo(0, 6); expect(m[5]).toBeCloseTo(0, 6);
    }
  });
});
