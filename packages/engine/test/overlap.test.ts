import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, instanceOf, pathPoint, type SceneNode, type SceneV1, type Vec2 } from '../src';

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
  describe('over copies', () => {
    const grid = (id = 'a') => ({ kind: 'shape', id, name: id, shape: 'cross', params: { size: 10, width: 2, fill: true, stroke: false }, stack: [{ id: `${id}c`, type: 'clone', params: { mode: 'grid', columns: 15, rows: 15, spacing: [1.6, 1.6] } }] }) as unknown as SceneNode;
    const middles = (doc: ReturnType<typeof run>) => doc.geometry.shapes.filter((s) => s.node === 'a').map((s) => bounds({ viewBox: [0, 0, 0, 0], shapes: [s] })).map((b) => [b.x + b.width / 2, b.y + b.height / 2] as Vec2);
    const turn = { id: 'm', type: 'transform', params: { rotation: 45 } };
    it('Each turns every copy inside in its place and leaves the rest, all of them still copies', () => {
      const doc = run(lens([turn], { softness: 0, act: 'each' }), grid()), plain = run(lens([]), grid());
      const was = middles(plain), now = middles(doc), size = (d: typeof doc) => d.geometry.shapes.filter((s) => s.node === 'a').map((s) => bounds({ viewBox: [0, 0, 0, 0], shapes: [s] }).width);
      now.forEach((q, i) => { expect(q[0]).toBeCloseTo(was[i]![0], 6); expect(q[1]).toBeCloseTo(was[i]![1], 6); });
      const turned = size(doc).map((w) => w < 9);
      expect(turned.filter(Boolean).length).toBeGreaterThan(4);
      expect(turned.some((x) => !x)).toBe(true);
      expect(doc.geometry.shapes.filter((s) => s.node === 'a').every((s) => instanceOf(s))).toBe(true);
    });
    it('Each bends the copies inside with any other deformer', () => {
      const doc = run(lens([{ id: 'm', type: 'twist', params: { angle: 90 } }], { softness: 0, act: 'each' }), grid()), plain = run(lens([]), grid());
      const one = (d: typeof doc, i: number) => JSON.stringify(d.geometry.shapes.filter((s) => s.node === 'a')[i]!.subpaths);
      expect(one(doc, 112)).not.toBe(one(plain, 112));
      expect(one(doc, 0)).toBe(one(plain, 0));
    });
    it('Together: the copies wholly inside go as the points do', () => {
      // The same crosses with a deformer that moves nothing beside the Transform, so every one goes by its points.
      const still = { id: 'n', type: 'wave', params: { amplitude: 0 } };
      const fast = run(lens([turn], { softness: 8 }), grid()), slow = run(lens([turn, still], { softness: 8 }), grid());
      const box = (d: typeof fast) => d.geometry.shapes.filter((s) => s.node === 'a').map((s) => bounds({ viewBox: [0, 0, 0, 0], shapes: [s] }));
      box(fast).forEach((b, i) => { const c = box(slow)[i]!; for (const k of ['x', 'y', 'width', 'height'] as const) expect(b[k]).toBeCloseTo(c[k], 3); });
    });
    it('moving the lens leaves no copy behind', () => {
      const engine = createEngine(builtins), at = (e: typeof engine, x: number) => e.evaluateDocument({ version: 1, document: { width: 400, height: 400 }, objects: [lens([turn], { softness: 0, act: 'each' }, { transform: { x, y: 0 } }), grid()] } as SceneV1).geometry.shapes.map((s) => s.subpaths);
      at(engine, 0); at(engine, 40);
      expect(at(engine, 80)).toEqual(at(createEngine(builtins), 80));
    });
  });
});
