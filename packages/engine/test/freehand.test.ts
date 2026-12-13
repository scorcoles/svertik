import { expect, it } from 'vitest';
import { freehandContour, manualPathParts, type Vec2 } from '../src';

const circle = (n: number, r = 100): Vec2[] => Array.from({ length: n }, (_, i) => [Math.cos(i / n * Math.PI * 2) * r, Math.sin(i / n * Math.PI * 2) * r]);

it('thins a straight stroke to its two ends', () => {
  const stroke: Vec2[] = Array.from({ length: 50 }, (_, i) => [i * 4, (i % 2) * 0.5]);
  const c = freehandContour(stroke, 2);
  expect(c.points.map((p) => p.point)).toEqual([[0, 0], [196, 0.5]]);
  expect(c.closed).toBe(false);
});

it('fits a circle drawn by hand with few smooth points, closed, near the stroke', () => {
  const c = freehandContour(circle(200), 1.5, true);
  expect(c.closed).toBe(true);
  expect(c.points.length).toBeGreaterThan(6);
  expect(c.points.length).toBeLessThan(40);
  expect(c.points.every((p) => p.mode === 'smooth')).toBe(true);
  // Every point of the curves stays close to the circle.
  for (const sub of manualPathParts([c])) for (let i = 0; i < sub.segs.length; i++) {
    const seg = sub.segs[i]!, prev = i ? sub.segs[i - 1]!.p : sub.start;
    for (let k = 0; k <= 8; k++) {
      const t = k / 8, u = 1 - t;
      const x = u * u * u * prev[0] + 3 * u * u * t * seg.c1[0] + 3 * u * t * t * seg.c2[0] + t * t * t * seg.p[0];
      const y = u * u * u * prev[1] + 3 * u * u * t * seg.c1[1] + 3 * u * t * t * seg.c2[1] + t * t * t * seg.p[1];
      expect(Math.abs(Math.hypot(x, y) - 100)).toBeLessThan(3);
    }
  }
});

it('keeps a sharp turn as a corner', () => {
  const stroke: Vec2[] = [...Array.from({ length: 30 }, (_, i): Vec2 => [i * 5, 0]), ...Array.from({ length: 30 }, (_, i): Vec2 => [145 - i * 4, (i + 1) * 5])];
  const c = freehandContour(stroke, 2);
  expect(c.points.some((p, i) => i > 0 && i < c.points.length - 1 && p.mode === 'corner')).toBe(true);
});

import { builtins, createEngine, bounds, type SceneV1 } from '../src';

// A stroke drawn left to right, slow at first and fast at the end: x = 400·t², pressure rising.
const timed = Array.from({ length: 101 }, (_, i) => { const t = i / 100; return [400 * t * t, 20 * Math.sin(t * 6), t, 0.2 + 0.6 * t]; });

it('leaves each kept point how the stroke was drawn there', () => {
  const c = freehandContour(timed, 1);
  const g = c.points.map((p) => p.gesture!);
  expect(g.every(Boolean)).toBe(true);
  expect(g[0]!.time).toBe(0);
  expect(g.at(-1)!.time).toBe(1);
  expect(g.at(-1)!.speed).toBeGreaterThan(g[0]!.speed * 3);
  expect(g.at(-1)!.pressure).toBeGreaterThan(g[0]!.pressure);
});

it('gives Clone copies along a drawn stroke their speed, pressure and time, for Each to read', () => {
  const contour = freehandContour(timed, 1);
  const scene: SceneV1 = { version: 1, objects: [
    { kind: 'shape', id: 'dot', name: 'Dot', shape: 'ellipse', params: { width: 10, height: 10 }, stack: [
      { id: 'c', type: 'clone', params: { mode: 'object', target: 'stroke', place: 'contour', count: 6 } },
      { id: 'e', type: 'each', params: {}, children: [{ id: 's', type: 'transform', params: { scale: { $expr: '0.2 + element.pressure * 2', fallback: 1 } } }] },
    ] },
    { kind: 'shape', id: 'stroke', name: 'Stroke', shape: 'path', visible: false, params: { contours: [contour], fill: false, stroke: true }, stack: [] },
  ] };
  const shapes = createEngine(builtins).evaluateDocument(scene).geometry.shapes;
  expect(shapes.length).toBe(6);
  const widths = shapes.map((s) => bounds({ viewBox: [0, 0, 0, 0], shapes: [s] }).width);
  // Pressure rises along the stroke: each copy larger than the one before.
  for (let i = 1; i < widths.length; i++) expect(widths[i]!).toBeGreaterThan(widths[i - 1]!);
  expect(widths[0]!).toBeLessThan(7);
  expect(widths.at(-1)!).toBeGreaterThan(14);
});

import { simplifyContours } from '../src';

it('Simplify redraws a dense path with few points, close to it, and keeps a drawn stroke\'s gesture', () => {
  // A circle drawn as 120 corner points (as an imported SVG polyline would be).
  const dense = { closed: true, points: circle(120).map(([x, y]) => ({ point: [x, y] as Vec2, in: [0, 0] as Vec2, out: [0, 0] as Vec2, mode: 'corner' as const })) };
  const [out] = simplifyContours([dense], 1.5);
  expect(out!.closed).toBe(true);
  expect(out!.points.length).toBeLessThan(40);
  for (const p of out!.points) expect(Math.abs(Math.hypot(...p.point) - 100)).toBeLessThan(2);
  // A drawn stroke, simplified harder: still timed from 0 to 1.
  const drawn = freehandContour(timed, 0.5);
  const [less] = simplifyContours([drawn], 6);
  expect(less!.points.length).toBeLessThan(drawn.points.length);
  expect(less!.points[0]!.gesture?.time).toBe(0);
  expect(less!.points.at(-1)!.gesture?.time).toBe(1);
});

it('the Simplify effect draws the same as Apply', () => {
  const dense = { closed: true, points: circle(120).map(([x, y]) => ({ point: [x, y] as Vec2, in: [0, 0] as Vec2, out: [0, 0] as Vec2, mode: 'corner' as const })) };
  const scene: SceneV1 = { version: 1, objects: [{ kind: 'shape', id: 'p', name: 'P', shape: 'path', params: { contours: [dense] }, stack: [{ id: 's', type: 'simplify', params: { tolerance: 1.5 } }] }] };
  const sp = createEngine(builtins).evaluateDocument(scene).geometry.shapes[0]!.subpaths[0]!;
  expect(sp.segs.length).toBe(simplifyContours([dense], 1.5)[0]!.points.length);
});
