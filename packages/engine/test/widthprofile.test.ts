import { expect, it } from 'vitest';
import { builtins, createEngine, bounds, flatten, freehandContour, type SceneV1, type Shape, type Vec2 } from '../src';

/** The band's half-height around x (its outline's farthest point from y 0 within a few px). */
const halfAt = (band: Shape, x: number) => Math.max(...band.subpaths.flatMap((sp) => flatten(sp, 16)).filter((p) => Math.abs(p[0] - x) < 3).map((p) => Math.abs(p[1])));

const scene = (contours: unknown, params: Record<string, unknown>, style: Record<string, unknown> = {}): SceneV1 => ({ version: 1, objects: [
  { kind: 'shape', id: 'p', name: 'P', shape: 'path', params: { contours, fill: false, stroke: true, strokeColor: '#ff0000', strokeWidth: 2, ...style }, stack: [{ id: 'w', type: 'widthprofile', params }] },
] });
const shapes = (s: SceneV1) => createEngine(builtins).evaluateDocument(s).geometry.shapes;
const line = (ys: number[] = [0, 0]) => [{ closed: false, points: ys.map((y, i) => ({ point: [i * 200, y] as Vec2, in: [0, 0] as Vec2, out: [0, 0] as Vec2, mode: 'corner' as const })) }];

it('turns the stroke into a band of that width, filled in the stroke colour', () => {
  const [band] = shapes(scene(line(), { width: 20, by: 'constant', cap: 'butt' }));
  expect(band!.style.fill).toBe('#ff0000');
  expect(band!.style.stroke).toBeUndefined();
  const b = bounds({ viewBox: [0, 0, 0, 0], shapes: [band!] });
  expect(b.width).toBeCloseTo(200, 0);
  expect(b.height).toBeCloseTo(20, 0);
  // Round ends add half the width at each end.
  const [round] = shapes(scene(line(), { width: 20, by: 'constant', cap: 'round' }));
  expect(bounds({ viewBox: [0, 0, 0, 0], shapes: [round!] }).width).toBeCloseTo(220, 0);
});

it('tapers the ends and follows how a stroke was drawn', () => {
  const [tapered] = shapes(scene(line(), { width: 20, by: 'constant', cap: 'butt', taperStart: 100, taperEnd: 100 }));
  // Narrow at both ends, full only in the middle: under the full height near its ends.
  expect(halfAt(tapered!, 4)).toBeLessThan(5);
  expect(halfAt(tapered!, 100)).toBeGreaterThan(9);
  // Drawn slowly at the start, fast at the end: by speed it thins out along the stroke.
  const drawn = freehandContour(Array.from({ length: 101 }, (_, i) => { const t = i / 100; return [400 * t * t, 0, t, 0.5]; }), 1);
  const [bySpeed] = shapes(scene([drawn], { width: 40, by: 'speed', thinnest: 0.1, fast: 800, cap: 'butt' }));
  expect(halfAt(bySpeed!, 30)).toBeGreaterThan(halfAt(bySpeed!, 370) * 2);
});

it('keeps a fill behind the band, and a closed path makes a ring', () => {
  const ring = [{ closed: true, points: Array.from({ length: 24 }, (_, i) => ({ point: [Math.cos(i / 24 * Math.PI * 2) * 100, Math.sin(i / 24 * Math.PI * 2) * 100] as Vec2, in: [0, 0] as Vec2, out: [0, 0] as Vec2, mode: 'corner' as const })) }];
  const out = shapes(scene(ring, { width: 10, by: 'constant' }, { fill: true, fillColor: '#0000ff' }));
  expect(out.length).toBe(2);
  expect(out[0]!.style.fill).toBe('#0000ff');
  expect(out[0]!.style.stroke).toBeUndefined();
  expect(out[1]!.subpaths.length).toBe(2);
});

it('by angle: a broad nib, widest across its angle and thinnest along it', () => {
  const across = shapes(scene(line(), { width: 20, by: 'angle', nib: 90, thinnest: 0.1, cap: 'butt' }))[0]!;
  const along = shapes(scene(line(), { width: 20, by: 'angle', nib: 0, thinnest: 0.1, cap: 'butt' }))[0]!;
  expect(halfAt(across, 100)).toBeCloseTo(10, 0);
  expect(halfAt(along, 100)).toBeCloseTo(1, 0);
});
