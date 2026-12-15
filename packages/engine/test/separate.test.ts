import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, validateScene, type PathContour, type SceneV1 } from '../src';

const ring = (x: number, y: number, r: number, forwards = true): PathContour => {
  const at: [number, number][] = [[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]];
  return { closed: true, points: (forwards ? at : at.reverse()).map((point) => ({ point, in: [0, 0], out: [0, 0], mode: 'corner' as const })) };
};
const engine = createEngine(builtins);
const scene = (contours: PathContour[], stack: unknown[] = [{ id: 's', type: 'separate', params: {} }], params: Record<string, unknown> = {}): SceneV1 => ({
  version: 1, document: { width: 800, height: 600 },
  objects: [{ kind: 'shape', id: 'logo', name: 'Logo', shape: 'path', params: { contours, fill: true, fillColor: '#ff0000', stroke: false, ...params }, stack }],
} as unknown as SceneV1);
const draw = (s: SceneV1) => engine.evaluateDocument(s).geometry.shapes;
const boxes = (s: SceneV1) => draw(s).map((x) => bounds({ viewBox: [0, 0, 0, 0], shapes: [x] }));

describe('Separate', () => {
  it('makes each figure an element: a hole stays with its outline, what is in the hole goes apart', () => {
    const s = scene([ring(0, 0, 30, false), ring(0, 0, 50), ring(0, 0, 10), ring(200, 0, 20)]);
    expect(validateScene(s).errors).toEqual([]);
    expect(draw(s).map((x) => [x.clone, x.subpaths.length])).toEqual([[0, 2], [1, 1], [2, 1]]);
  });
  it('reads holes by the even-odd rule in an SVG that uses it', () => {
    const s = { version: 1, objects: [{ kind: 'object', id: 'o', name: 'o', stack: [{ id: 's', type: 'separate', params: {} }], source: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><path fill-rule="evenodd" d="M0 0H90V90H0Z M20 20H70V70H20Z M40 40H50V50H40Z M120 0H200V90H120Z"/></svg>' }] } as unknown as SceneV1;
    expect(draw(s).map((x) => x.subpaths.length)).toEqual([2, 1, 1]);
  });
  it('does not change the drawing, its gradient included', () => {
    const stops = [{ offset: 0, color: '#000000' }, { offset: 1, color: '#ffffff' }];
    for (const kind of ['linear', 'radial']) {
      const contours = [ring(0, 0, 50), ring(300, 100, 20)];
      const s = scene(contours, undefined, { fillColor: { kind, stops } });
      const shapes = draw(s);
      expect(new Set(shapes.map((x) => x.style.fill)).size).toBe(2);
      // A point of each figure, from fractions of its own box back to those of the whole's (-50, -50, 320, 120).
      shapes.forEach((x, i) => {
        const g = x.gradients!.find((y) => x.style.fill === `url(#${y.id})`)!, b = bounds({ viewBox: [0, 0, 0, 0], shapes: [x] }), m = g.matrix!;
        expect(g.gradientTransform).toBe(`matrix(${m.join(' ')})`);
        const q = [[10, 20], [310, 90]][i]!, u = (q[0]! + 50) / 370, v = (q[1]! + 50) / 170;
        expect(b.x + (m[0] * u + m[4]) * b.width).toBeCloseTo(q[0]!, 6);
        expect(b.y + (m[3] * v + m[5]) * b.height).toBeCloseTo(q[1]!, 6);
      });
    }
  });
  it('lets a Gravity after it drop each figure as a body', () => {
    const contours = [ring(-100, 0, 40), ring(100, -150, 40)], gravity = { id: 'g', type: 'gravity', params: { time: 5, collisions: true } };
    const low = (s: SceneV1) => boxes(s).map((b) => b.y + b.height);
    expect(low(scene(contours, [gravity]))).toHaveLength(1);
    const [a, b] = low(scene(contours, [{ id: 's', type: 'separate', params: {} }, gravity]));
    expect(Math.abs(a! - b!)).toBeLessThan(5);
  });
  it('numbers the figures of every copy, and leaves copies of one figure alone', () => {
    const clone = { id: 'c', type: 'clone', params: { mode: 'grid', columns: 3, rows: 1 } }, sep = { id: 's', type: 'separate', params: {} };
    expect(draw(scene([ring(0, 0, 10), ring(40, 0, 10)], [clone, sep])).map((x) => x.clone)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(draw(scene([ring(0, 0, 10)], [clone, sep])).every((x) => x.instance)).toBe(true);
  });
});
