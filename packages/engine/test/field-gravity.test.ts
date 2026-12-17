import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, instanceOf, type SceneNode, type SceneV1 } from '../src';

const scene = (children: unknown[], x = 0) => ({ version: 1, document: { width: 400, height: 400 }, objects: [
  { kind: 'shape', id: 'zone', name: 'zone', shape: 'rectangle', params: { width: 100, height: 100, fill: true }, transform: { x, y: 0 }, visible: false, stack: [] },
  { kind: 'shape', id: 'a', name: 'a', shape: 'cross', params: { size: 10, width: 1, fill: true, stroke: false }, stack: [
    { id: 'c', type: 'clone', params: { mode: 'grid', columns: 11, rows: 11, spacing: [1.6, 1.6] } },
    { id: 'f', type: 'field', params: { shape: 'object', target: 'zone', distance: 0.01, softness: 0 }, children },
  ] },
] as unknown as SceneNode[] }) as SceneV1;
const boxes = (doc: ReturnType<ReturnType<typeof createEngine>['evaluateDocument']>) => doc.geometry.shapes.filter((s) => s.node === 'a').map((s) => bounds({ viewBox: [0, 0, 0, 0], shapes: [s] }));
const fall = (time: number) => ({ id: 'g', type: 'gravity', params: { time, gravity: 1 } });
const wide = { id: 'v', type: 'shapevalues', params: { width: 4, size: 14 } };

describe('Field with Shape and Gravity', () => {
  it('Shape: copies with the same values share one drawing and stay copies', () => {
    const shapes = createEngine(builtins).evaluateDocument(scene([wide])).geometry.shapes.filter((s) => s.node === 'a');
    expect(shapes.every((s) => instanceOf(s))).toBe(true);
    expect(new Set(shapes.map((s) => s.instance!.source)).size).toBe(2);
  });
  it('drops the elements inside, as fast as it would the whole drawing, and leaves the rest', () => {
    const still = boxes(createEngine(builtins).evaluateDocument(scene([wide]))), down = boxes(createEngine(builtins).evaluateDocument(scene([wide, fall(0.4)])));
    const moved = down.map((b, i) => b.y - still[i]!.y), size = 10 * 1.6 * 10 + 10;
    still.forEach((b, i) => { if (b.width > 12) expect(moved[i]).toBeCloseTo(0.5 * size * 0.16, 0); else expect(moved[i]).toBe(0); });
    expect(moved.some((y) => y > 1)).toBe(true);
  });
  it('frame after frame gives what a fresh engine gives, also after the object moves', () => {
    const engine = createEngine(builtins);
    for (const t of [0.1, 0.2, 0.3]) expect(boxes(engine.evaluateDocument(scene([wide, fall(t)])))).toEqual(boxes(createEngine(builtins).evaluateDocument(scene([wide, fall(t)]))));
    expect(boxes(engine.evaluateDocument(scene([wide, fall(0.3)], 60)))).toEqual(boxes(createEngine(builtins).evaluateDocument(scene([wide, fall(0.3)], 60))));
  });
});
