import { describe, expect, it } from 'vitest';
import { builtins, createEngine, pathPoint, type SceneNode, type SceneV1, type Vec2 } from '../src';

const line = (id: string, y: number) => ({ kind: 'shape', id, name: id, shape: 'path', stack: [], params: { contours: [{ closed: false, points: [pathPoint(-100, y), pathPoint(100, y)] }], fill: false, stroke: true } }) as unknown as SceneNode;
const lens = (children: unknown[], params: Record<string, unknown> = {}, more: Record<string, unknown> = {}) => ({ kind: 'shape', id: 'lens', name: 'lens', shape: 'rectangle', params: { width: 80, height: 80 }, stack: [{ id: 'o', type: 'overlap', params, children }], ...more }) as unknown as SceneNode;
const down = { id: 'm', type: 'transform', params: { y: 10 } };
const run = (...objects: SceneNode[]) => createEngine(builtins).evaluateDocument({ version: 1, document: { width: 400, height: 400 }, objects } as SceneV1);
const points = (doc: ReturnType<typeof run>, id: string): Vec2[] => doc.geometry.shapes.filter((s) => s.node === id).flatMap((s) => s.subpaths.flatMap((sp) => [sp.start, ...sp.segs.map((g) => g.p)]));

describe('Overlap', () => {
  it('moves what each object below has inside it, hard at the edge, and leaves the rest and itself', () => {
    const doc = run(lens([down], { softness: 0 }), line('a', 0), line('b', 20), line('far', 90));
    const plain = run(lens([]), line('a', 0), line('b', 20), line('far', 90));
    expect(points(doc, 'lens')).toEqual(points(plain, 'lens'));
    expect(points(doc, 'far')).toEqual(points(plain, 'far'));
    const origin = points(plain, 'a')[0]!, centre = origin[0] + 100;
    for (const id of ['a', 'b']) {
      const y0 = points(plain, id)[0]![1];
      for (const [x, y] of points(doc, id)) {
        if (Math.abs(x - centre) < 39.9) expect(y - y0).toBeCloseTo(10, 6);
        if (Math.abs(x - centre) > 40.1) expect(y).toBe(y0);
      }
      expect(points(doc, id).some(([x, y]) => Math.abs(x - centre) < 39.9 && y > y0)).toBe(true);
    }
  });
  it('Softness fades it towards the edge', () => {
    const doc = run(lens([down], { softness: 30 }), line('a', 0)), y = points(doc, 'a').map((q) => q[1]), base = y[0]!;
    expect(Math.max(...y) - base).toBeCloseTo(10, 3);
    expect(y.some((v) => v - base > 1 && v - base < 9)).toBe(true);
  });
  it('works hidden, from its own place, around its own centre', () => {
    const grow = { id: 'm', type: 'transform', params: { scale: 2 } };
    const doc = run(lens([grow], { softness: 0 }, { visible: false, transform: { x: 40, y: 0, rotation: 45 } }), line('a', 0));
    const plain = run(line('a', 0)), x0 = points(plain, 'a')[0]![0] + 140;
    // Its middle stays; half its diagonal goes twice as far.
    const reach = points(doc, 'a').map((q) => q[0] - x0);
    expect(reach.some((x) => Math.abs(x + 80 * Math.SQRT2) < 1e-3)).toBe(true);
  });
  it('Hide self: not drawn, its effect and its box stay', () => {
    const shown = run(lens([down]), line('a', 0)), doc = run(lens([down], { hide: true }), line('a', 0));
    expect(points(doc, 'lens')).toEqual([]);
    expect(points(doc, 'a')).toEqual(points(shown, 'a'));
    expect(doc.nodes.get('lens')!.box).toEqual(shown.nodes.get('lens')!.box);
  });
  it('With Above and Objects reach only those', () => {
    const at = (params: Record<string, unknown>) => { const doc = run(line('up', 0), lens([down], { softness: 0, ...params }), line('down', 0)); return ['up', 'down'].map((id) => points(doc, id).length > 2); };
    expect(at({})).toEqual([false, true]);
    expect(at({ with: 'above' })).toEqual([true, false]);
    expect(at({ with: 'any' })).toEqual([true, true]);
    expect(at({ with: 'objects', objects: ['up'] })).toEqual([true, false]);
  });
});
