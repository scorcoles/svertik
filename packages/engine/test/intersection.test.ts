import { describe, expect, it } from 'vitest';
import { builtins, createEngine, pathPoint, type SceneNode, type SceneV1 } from '../src';

type V = [number, number];
const line = (id: string, a: V, b: V, stack: unknown[] = [], more: Record<string, unknown> = {}) => ({
  kind: 'shape', id, name: id, shape: 'path', stack, ...more,
  params: { contours: [{ closed: false, points: [pathPoint(...(a as V)), pathPoint(...(b as V))] }], fill: false, stroke: true },
}) as unknown as SceneNode;
const circle = (id: string, d: number, stack: unknown[] = [], more: Record<string, unknown> = {}) => ({
  kind: 'shape', id, name: id, shape: 'ellipse', stack, params: { width: d, height: d }, ...more,
}) as unknown as SceneNode;
const cross = (params: Record<string, unknown>, children: unknown[] = []) => ({ id: 'x', type: 'intersection', params, children });
const push = { id: 'm', type: 'transform', params: { y: 10 } };
const scene = (...objects: SceneNode[]): SceneV1 => ({ version: 1, document: { width: 400, height: 400 }, objects });
const anchors = (doc: { geometry: { shapes: { node?: string; subpaths: { start: V; segs: { p: V }[] }[] }[] } }, id: string): V[] =>
  doc.geometry.shapes.filter((s) => s.node === id).flatMap((s) => s.subpaths.flatMap((sp) => [sp.start, ...sp.segs.map((g) => g.p)]));
const run = (s: SceneV1) => createEngine(builtins).evaluateDocument(s);
const near = (list: V[], [x, y]: readonly [number, number]) => list.some((q) => Math.hypot(q[0] - x, q[1] - y) < 0.01);

describe('Intersection', () => {
  const placed = (doc: ReturnType<typeof run>, id: string) => anchors(doc as never, id);
  it('puts a point where the path crosses another object, and leaves its drawing as it was', () => {
    const plain = run(scene(line('a', [-100, 0], [100, 0]), circle('c', 100)));
    const doc = run(scene(line('a', [-100, 0], [100, 0], [cross({ with: 'below' })]), circle('c', 100)));
    expect(placed(plain, 'a')).toHaveLength(2);
    const got = placed(doc, 'a');
    expect(got).toHaveLength(4);
    const middle = placed(plain, 'a').reduce((s, q) => [s[0] + q[0] / 2, s[1] + q[1] / 2] as V, [0, 0] as V);
    expect(near(got, [middle[0] - 50, middle[1]])).toBe(true);
    expect(near(got, [middle[0] + 50, middle[1]])).toBe(true);
    expect(placed(doc, 'c')).toEqual(placed(plain, 'c'));
  });
  it('crosses what is above, below, chosen or itself, as With says', () => {
    const count = (params: Record<string, unknown>) => placed(run(scene(circle('up', 60), line('a', [-100, 0], [100, 0], [cross(params)]), circle('down', 100), circle('far', 160, [], { visible: false }))), 'a').length - 2;
    expect(count({ with: 'above' })).toBe(2);
    expect(count({ with: 'below' })).toBe(2);
    expect(count({ with: 'any' })).toBe(4);
    expect(count({ with: 'itself' })).toBe(0);
    // (A hidden object counts only when it is chosen.)
    expect(count({ with: 'objects', objects: ['far'] })).toBe(2);
  });
  it('finds where a path crosses itself: one place, a point on each strand', () => {
    const bow = { kind: 'shape', id: 'a', name: 'a', shape: 'path', stack: [cross({ with: 'itself' })], params: { contours: [{ closed: true, points: [pathPoint(...([0, 0] as V)), pathPoint(...([100, 100] as V)), pathPoint(...([100, 0] as V)), pathPoint(...([0, 100] as V))] }] } } as unknown as SceneNode;
    const doc = run(scene(bow));
    const got = placed(doc, 'a').map((q) => q.map((v) => Math.round(v * 100) / 100).join());
    expect(got.filter((q) => got.indexOf(q) !== got.lastIndexOf(q) && q !== got[0]).length).toBe(2);
    expect(doc.guides!()[0]!.points).toHaveLength(1);
  });
  it('moves only those points', () => {
    const before = placed(run(scene(line('a', [-100, 0], [100, 0], [cross({ with: 'below' })]), circle('c', 100))), 'a');
    const after = placed(run(scene(line('a', [-100, 0], [100, 0], [cross({ with: 'below' }, [push])]), circle('c', 100))), 'a');
    const dy = after.map((q, i) => Math.round((q[1] - before[i]![1]) * 1e6) / 1e6);
    expect(dy).toEqual([0, 10, 10, 0]);
  });
  it('with a Radius, takes the path around them along, less and less', () => {
    const doc = run(scene(line('a', [-100, 0], [100, 0], [cross({ with: 'below', radius: 30 }, [push])]), circle('c', 100)));
    const y = placed(doc, 'a').map((q) => q[1]), base = y[0]!;
    expect(Math.max(...y) - base).toBeCloseTo(10, 3);
    expect(y.some((v) => v - base > 1 && v - base < 9)).toBe(true);
    expect(y.at(-1)).toBe(base);
  });
  it('Each: a scale acts around every point, so the points stay', () => {
    const grow = [{ id: 'm', type: 'transform', params: { scale: 2 } }];
    const at = (act: string) => placed(run(scene(line('a', [-100, 0], [100, 0], [cross({ with: 'below', act }, grow)]), circle('c', 100))), 'a');
    const still = placed(run(scene(line('a', [-100, 0], [100, 0], [cross({ with: 'below' })]), circle('c', 100))), 'a');
    at('each').forEach((q, i) => expect(Math.hypot(q[0] - still[i]![0], q[1] - still[i]![1])).toBeLessThan(1e-6));
    // (Together: away from the middle of the drawing, twice as far.)
    expect(at('together')[2]![0] - at('together')[1]![0]).toBeCloseTo(200, 3);
  });
  it('Moves › Both: the other object gets them too and goes with them, wherever and however it is placed', () => {
    const other = circle('c', 100, [], { transform: { x: 20, y: 5, rotation: 30, scale: 1.5 } });
    for (const radius of [0, 25]) {
      const doc = run(scene(line('a', [-150, 0], [150, 0], [cross({ with: 'below', moves: 'both', radius }, [push])]), other));
      const marks = doc.guides!()[0]!.points;
      expect(marks).toHaveLength(2);
      for (const m of marks) {
        expect(near(placed(doc, 'a'), m)).toBe(true);
        expect(near(placed(doc, 'c'), m)).toBe(true);
      }
    }
  });
  it('Both follows what moves from frame to frame with the same engine', () => {
    const engine = createEngine(builtins);
    for (const x of [0, 15, 40, 15]) {
      const s = scene(line('a', [-150, 0], [150, 0], [cross({ with: 'below', moves: 'both' }, [push])]), circle('c', 100, [], { transform: { x, y: 0 } }));
      const doc = engine.evaluateDocument(s);
      const fresh = run(s);
      placed(doc, 'c').forEach((q, i) => { const f = placed(fresh, 'c')[i]!; expect(Math.hypot(q[0] - f[0], q[1] - f[1])).toBeLessThan(1e-6); });
      expect(doc.guides!()[0]!.points.every((m) => near(placed(doc, 'c'), m))).toBe(true);
    }
  });
  it('crosses what other layers hold, and links it', () => {
    const layer = (id: string, ...children: SceneNode[]) => ({ kind: 'group', id, name: id, layer: true, children, stack: [] }) as unknown as SceneNode;
    const doc = run(scene(layer('top', line('a', [-100, 0], [100, 0], [cross({ with: 'below', moves: 'both' }, [push])])), layer('under', circle('c', 100))));
    const marks = doc.guides!()[0]!.points;
    expect(marks).toHaveLength(2);
    expect(marks.every((m) => near(placed(doc, 'c'), m))).toBe(true);
  });
  it('Moves › Others: what it crosses moves, several objects at once, and it stays as it is', () => {
    const at = (stack: unknown[]) => run(scene(circle('frame', 100, stack), line('a', [-100, 0], [100, 0]), line('b', [-100, 20], [100, 20])));
    const plain = at([]), doc = at([cross({ with: 'below', moves: 'others' }, [push])]);
    expect(placed(doc, 'frame')).toEqual(placed(plain, 'frame'));
    expect(placed(doc, 'a')).toHaveLength(4);
    expect(placed(doc, 'b')).toHaveLength(4);
    const marks = doc.guides!()[0]!.points;
    expect(marks).toHaveLength(4);
    expect(marks.every((m) => near([...placed(doc, 'a'), ...placed(doc, 'b')], m))).toBe(true);
  });
});
