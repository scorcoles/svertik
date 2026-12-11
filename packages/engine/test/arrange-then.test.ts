import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, type SceneV1 } from '../src';

const dot = (id: string, x: number, visible = true, stack: unknown[] = []) => ({ kind: 'shape', id, name: id, shape: 'ellipse', visible, params: { width: 10, height: 10, fill: true, fillColor: '#ffffff' }, stack, transform: { x, y: 0 } });
const scene = (amount: number): SceneV1 => ({
  version: 1, document: { width: 1000, height: 400 },
  objects: [
    dot('a', 0, true, [{ id: 'arr', type: 'arrange', params: { target: 'b', then: ['c'], amount } }]),
    dot('b', 200, false), dot('c', -300, false),
  ],
} as unknown as SceneV1);
const centre = (amount: number) => {
  const r = createEngine(builtins).evaluateDocument(scene(amount));
  const b = bounds(r.geometryOf('a')!);
  return b.x + b.width / 2;
};

describe('arrange › then', () => {
  it('goes to To at 100 %, on to the next of Then at 200 %, halfway between at 150 %', () => {
    const start = centre(0), atB = centre(1), atC = centre(2);
    expect(atB - start).toBeCloseTo(200, 3);
    expect(atC - start).toBeCloseTo(-300, 3);
    expect(centre(1.5) - start).toBeCloseTo(-50, 3);
  });
});
