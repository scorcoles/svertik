import { expect, it } from 'vitest';
import { bounds, builtins, createEngine, type SceneV1 } from '@svertik/engine';
import { glModifiers } from '../src/modifiers';

it('Noise before a Texture or a Relief moves the outline itself: the painter draws those without the shader\'s noise', () => {
  const drawn = (after: object[]) => createEngine(glModifiers(builtins), { locals: true }).evaluateDocument({ version: 1, document: { width: 800, height: 600 }, objects: [
    { kind: 'shape', id: 'blob', name: 'Blob', shape: 'ellipse', params: { width: 300, height: 300, fill: true, fillColor: '#ff8800' }, stack: [{ id: 'bend', type: 'noise', params: { amount: 0.2, scale: 1.2, seed: 5 } }, ...after] },
  ] } as unknown as SceneV1).geometry;
  for (const type of ['texture', 'relief']) {
    const geo = drawn([{ id: 'paint', type, params: {} }]), box = bounds(geo);
    expect(geo.shapes[0]!.deform).toBeUndefined();
    expect(Math.abs(box.width - 300) + Math.abs(box.height - 300)).toBeGreaterThan(2);
  }
  // (In a plain colour it is still the shader's.)
  expect(drawn([]).shapes[0]!.deform).toHaveLength(1);
});
