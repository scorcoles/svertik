import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, validateScene, type SceneV1 } from '../src';

// A row of four squares and, hidden, a column of four wide bars: the k-th square's counterpart is the k-th bar.
const clone = (id: string, count: number, offset: [number, number]) => ({ id, type: 'clone', params: { mode: 'linear', count, offset } });
const scene = (stack: unknown[], count = 4, bar: unknown[] = [clone('k', count, [0, 5])]): SceneV1 => ({ version: 1, objects: [
  { kind: 'shape', id: 'row', name: 'Row', shape: 'rectangle', params: { width: 20, height: 20, fill: true, fillColor: '#000000' }, stack: [clone('c', 4, [10, 0]), ...stack] },
  { kind: 'shape', id: 'col', name: 'Column', shape: 'rectangle', visible: false, params: { width: 60, height: 40, fill: true, fillColor: '#ffffff' }, stack: bar },
] } as unknown as SceneV1);
const morph = { id: 'm', type: 'morph', params: { target: 'col', amount: 1 } };
const drawn = (s: SceneV1) => {
  expect(validateScene(s).errors).toEqual([]);
  const { geometry } = createEngine(builtins).evaluateDocument(s);
  return geometry.shapes.map((shape) => {
    const b = bounds({ viewBox: geometry.viewBox, shapes: [shape] });
    return { x: Math.round(b.x + b.width / 2) + 0, y: Math.round(b.y + b.height / 2) + 0, w: Math.round(b.width), fill: shape.style.fill };
  });
};
const at = (s: SceneV1) => drawn(s).map((c) => [c.x, c.y, c.w]);
const whole = at(scene([morph])), still = at(scene([]));

describe('Morph nested in an effector', () => {
  it('takes each element to its own counterpart, not to the whole target', () => {
    expect(whole.map((c) => c[2])).toEqual([60, 60, 60, 60]);
    for (const nested of [
      { id: 's', type: 'stagger', params: { progress: 1, direction: 'out' }, children: [morph] },
      { id: 'e', type: 'each', params: {}, children: [morph] },
      { id: 'r', type: 'range', params: { shape: 'square' }, children: [morph] },
    ]) expect(at(scene([nested])), nested.type).toEqual(whole);
  });

  it('one after another in a Stagger: the first is there while the last has not left', () => {
    const half = drawn(scene([{ id: 's', type: 'stagger', params: { progress: 0.5, direction: 'out', stagger: 1, ease: 'linear' }, children: [morph] }]));
    expect([half[0]!.x, half[0]!.y, half[0]!.w]).toEqual(whole[0]);
    expect(half[0]!.fill).toBe('#ffffff');
    expect([half[3]!.x, half[3]!.y, half[3]!.w]).toEqual(still[3]);
    expect(half[3]!.fill).toBe('#000000');
  });

  it('an element with no counterpart shrinks to nothing, and a target of one drawing is everybody\'s', () => {
    const all = { id: 's', type: 'stagger', params: { progress: 1, direction: 'out' }, children: [morph] };
    expect(at(scene([all], 2)).map((c) => c[2])).toEqual([60, 60, 0, 0]);
    expect(at(scene([all], 1, [])).map((c) => c[2])).toEqual([60, 60, 60, 60]);
  });

  it('by words, each letter still goes to its own', () => {
    const text = (id: string, params: object, stack: unknown[] = [], visible = true) => ({ kind: 'shape', id, name: id, shape: 'text', visible, params: { text: 'ab cd', size: 80, fill: true, ...params }, stack });
    const words = (stack: unknown[]) => at({ version: 1, objects: [text('a', {}, stack), text('col', { size: 160 }, [], false)] } as unknown as SceneV1);
    const nested = words([{ id: 's', type: 'stagger', params: { progress: 1, direction: 'out', unit: 'words' }, children: [morph] }]);
    expect(nested).toEqual(words([morph]));
  });
});
