import { describe, expect, it } from 'vitest';
import { builtins, createEngine, solidBatchOf, type SceneV1 } from '@svertik/engine';
import { glModifiers } from '../src/modifiers';

const textured = (on: boolean): SceneV1 => ({
  version: 1,
  document: { width: 800, height: 600 },
  objects: [
    { kind: 'instance', id: 'mix', name: 'Mix', of: '', random: { targets: ['cube', 'ball'], seed: 2 }, stack: [{ id: 'grid', type: 'clone3d', params: { mode: 'grid', columns: 3, rows: 2, layers: 1 } }] },
    { kind: 'shape', id: 'cube', name: 'Cube', shape: 'cube', visible: false, params: { size: 50 }, stack: on ? [{ id: 't1', type: 'texture', params: {} }] : [] },
    { kind: 'shape', id: 'ball', name: 'Ball', shape: 'sphere', visible: false, params: { radius: 25 }, stack: on ? [{ id: 't2', type: 'texture', params: {} }] : [] },
  ],
} as SceneV1);

describe('Random Instance of solids on the GPU', () => {
  it('drops a Texture taken off its targets', () => {
    const engine = createEngine(glModifiers(builtins), { locals: true });
    // (A solid's Texture on its faces when it is drawn whole; on each face otherwise.)
    const textures = (s: SceneV1) => { const shapes = engine.evaluateDocument(s).geometry.shapes; return shapes.flatMap((shape) => solidBatchOf(shape)?.faces ?? []).filter((f) => f.base.texture).length + shapes.filter((x) => x.texture).length; };
    expect(textures(textured(true))).toBeGreaterThan(0);
    expect(textures(textured(false))).toBe(0);
  });

  it('keeps several solids whole under a Texture after the Clone 3D: one draw each, the pattern on their faces', () => {
    const engine = createEngine(glModifiers(builtins), { locals: true });
    const scene = textured(false);
    (scene.objects[0] as { stack: unknown[] }).stack.push({ id: 'dots', type: 'texture', params: { pattern: 'dots' } });
    const shapes = engine.evaluateDocument(scene).geometry.shapes;
    expect(shapes.length).toBe(2);
    for (const shape of shapes) expect(solidBatchOf(shape)?.faces.every((f) => f.base.texture)).toBe(true);
  });
});
