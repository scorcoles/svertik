import { expect, it } from 'vitest';
import { builtins, createEngine, outlineSamples, type Geometry, type SceneV1, type Vec2 } from '../src';
import { rasterize } from '../src/modifiers/flow';

const square = (x: number, y: number, s: number, clockwise = true): Geometry => {
  const pts: Vec2[] = clockwise ? [[x, y], [x + s, y], [x + s, y + s], [x, y + s]] : [[x, y], [x, y + s], [x + s, y + s], [x + s, y]];
  const seg = (p: Vec2) => ({ c1: p, c2: p, p });
  return { viewBox: [0, 0, 0, 0], shapes: [{ style: {}, subpaths: [{ start: pts[0]!, segs: [...pts.slice(1), pts[0]!].map(seg), closed: true }] }] };
};

it('rasterize: the cells whose centres an outline covers', () => {
  const cells = rasterize([square(20, 20, 40)], [0, 0, 100, 100], 10, 10);
  // Cells 2–5 across and down (centres 25…55) are inside; 1 and 6 are not.
  const at = (i: number, j: number) => cells[j * 10 + i];
  expect(at(2, 2)).toBe(1);
  expect(at(5, 5)).toBe(1);
  expect(at(1, 3)).toBe(0);
  expect(at(6, 3)).toBe(0);
  expect(cells.reduce((n, v) => n + v, 0)).toBe(16);
});

it('outlineSamples: points along the outline, each with the way out of it, whichever way it winds', () => {
  for (const clockwise of [true, false]) {
    const rim = outlineSamples(square(0, 0, 100, clockwise), 400)!;
    for (let k = 0; k < rim.length; k += 4) {
      const [x, y, nx, ny] = [rim[k]!, rim[k + 1]!, rim[k + 2]!, rim[k + 3]!];
      // On the outline, and a step along the normal leaves the square.
      expect(Math.min(Math.abs(x), Math.abs(x - 100), Math.abs(y), Math.abs(y - 100))).toBeLessThan(1e-6);
      const ox = x + nx * 2, oy = y + ny * 2;
      expect(ox < 0 || ox > 100 || oy < 0 || oy > 100).toBe(true);
    }
  }
});

const scene = (stack: unknown[]): SceneV1 => ({ version: 1, objects: [
  { kind: 'shape', id: 'dot', name: 'Dot', shape: 'ellipse', params: { width: 2, height: 2 }, stack } as never,
  { kind: 'shape', id: 'box', name: 'Box', shape: 'rectangle', params: { width: 100, height: 100 }, stack: [] },
] });

it('Flow leaves its fluid on the shape: a grid over it and the obstacles, those cells solid', () => {
  const doc = createEngine(builtins).evaluateDocument(scene([{ id: 'f', type: 'flow', params: { obstacles: ['box'], reach: 50, resolution: 64 } }]));
  const flow = doc.geometry.shapes.find((s) => s.flow)?.flow;
  expect(flow).toBeTruthy();
  expect(flow!.cols).toBeGreaterThanOrEqual(64);
  expect(flow!.solid!.some((v) => v === 1)).toBe(true);
  // The stream: Direction 90 (down) at Speed.
  expect(flow!.velocity[0]).toBeCloseTo(0);
  expect(flow!.velocity[1]).toBeCloseTo(120);
});

it('Particles › Emitter: Object, born on that object\'s outline', () => {
  const doc = createEngine(builtins).evaluateDocument(scene([{ id: 'p', type: 'particles', params: { emitter: 'object', from: 'box', count: 50, speed: 0, gravity: 0, size: 0.001, time: 0.01, emission: 'burst', referenceSize: 100 } }]));
  const parts = doc.geometry.shapes.filter((s) => s.clone !== undefined && s.clone >= 0);
  expect(parts.length).toBe(50);
  for (const part of parts) {
    const [x, y] = part.subpaths[0]!.start;
    expect(Math.min(Math.abs(Math.abs(x) - 50), Math.abs(Math.abs(y) - 50))).toBeLessThan(1);
  }
});
