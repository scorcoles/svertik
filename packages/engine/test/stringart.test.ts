import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '../src';

const chords = (d: string, params: Record<string, unknown> = {}) => {
  const scene = { version: 1, objects: [{ kind: 'object', id: 'o', name: 'O', source: `<svg viewBox="0 0 100 100"><path fill-rule="evenodd" d="${d}"/></svg>`, stack: [{ id: 's', type: 'stringart', params: { points: 60, skip: 23, ...params } }] }] } as unknown as SceneV1;
  const doc = createEngine(builtins).evaluateDocument(scene), { matrix: m } = doc.nodes.get('o')!;
  return doc.geometry.shapes.flatMap((s) => s.subpaths.map((sp) => [sp.start, sp.segs[0]!.p].map((q) => [q[0] - m[4], q[1] - m[5]] as const)));
};
/** How many of the lines go through a rectangle (looked at every 1 % of them). */
const through = (lines: ReturnType<typeof chords>, [x0, y0, x1, y1]: number[]) => lines.filter(([a, b]) => Array.from({ length: 99 }, (_, i) => (i + 1) / 100).some((t) => { const x = a![0] + (b![0] - a![0]) * t, y = a![1] + (b![1] - a![1]) * t; return x > x0! && x < x1! && y > y0! && y < y1!; })).length;

describe('String Art', () => {
  const U = 'M0 0H30V70H70V0H100V100H0Z', ring = 'M0 0H100V100H0Z M30 30H70V70H30Z';
  it('Inside: no string crosses the hollow of a concave shape', () => {
    expect(through(chords(U, { inside: false }), [31, 1, 69, 69])).toBeGreaterThan(5);
    expect(through(chords(U), [31, 1, 69, 69])).toBe(0);
    expect(chords(U).length).toBeGreaterThan(20);
  });
  it('Inside: nor a hole', () => {
    expect(through(chords(ring), [31, 31, 69, 69])).toBe(0);
    expect(chords(ring).length).toBeGreaterThan(20);
  });
  it('a convex shape is the same either way', () => {
    const square = 'M0 0H100V100H0Z', a = chords(square), b = chords(square, { inside: false });
    expect(a.length).toBeGreaterThan(40);
    expect(b.length - a.length).toBeLessThanOrEqual(0);
  });
  it('its strings, and a web\'s, are one shape for a renderer that only paints them, unless they are seen through', () => {
    for (const type of ['stringart', 'spiderweb']) {
      const engine = createEngine(builtins, { locals: true });
      const count = (own: Record<string, unknown>, group: Record<string, unknown>, after: unknown[] = []) => engine.evaluateDocument({ version: 1, objects: [{ kind: 'group', id: 'g', name: 'G', stack: [], ...group, children: [
        { kind: 'shape', id: 'o', name: 'O', shape: 'ellipse', params: { width: 100, height: 100, fill: true, fillColor: '#ff0000' }, stack: [{ id: 's', type, params: {} }, ...after], ...own },
      ] }] } as unknown as SceneV1).geometry.shapes.length;
      expect(count({}, {})).toBe(1);
      const many = count({ opacity: 0.5 }, {});
      expect(many).toBeGreaterThan(50);
      expect(count({}, {})).toBe(1);
      expect(count({}, { opacity: 0.5 })).toBe(many);
      expect(count({ blend: 'screen' }, {})).toBe(many);
      expect(count({}, {}, [{ id: 'c', type: 'color', params: { mode: 'random' } }])).toBe(many);
      expect(count({}, {})).toBe(1);
    }
  });
  it('a Gradient after it goes on the strings, and they are one shape for a renderer that only paints them', () => {
    const scene = { version: 1, objects: [{ kind: 'shape', id: 'o', name: 'O', shape: 'ellipse', params: { width: 100, height: 100 }, stack: [{ id: 's', type: 'stringart', params: {} }, { id: 'g', type: 'gradient', params: {} }] }] } as unknown as SceneV1;
    const shapes = (locals: boolean) => createEngine(builtins, { locals }).evaluateDocument(scene).geometry.shapes;
    const many = shapes(false), one = shapes(true);
    expect(many.length).toBeGreaterThan(50);
    expect(many.every((s) => s.style.stroke!.startsWith('url(') && s.style.fill === 'none')).toBe(true);
    expect(one).toHaveLength(1);
    expect(one[0]!.subpaths.map((sp) => sp.start)).toEqual(many.flatMap((s) => s.subpaths.map((sp) => sp.start)));
    const add = (effect: unknown) => (scene.objects[0] as unknown as { stack: unknown[] }).stack.push(effect);
    add({ id: 'b', type: 'blur', params: {} });
    expect(shapes(true)).toHaveLength(1);
    // An effect after it still has them one by one.
    add({ id: 'c', type: 'stagger', params: { progress: 0.5 }, children: [{ id: 't', type: 'transform', params: { x: 5 } }] });
    expect(shapes(true).length).toBe(many.length);
  });
});
