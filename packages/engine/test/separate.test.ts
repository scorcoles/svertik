import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, figuresOf, separateShapes, validateScene, type PathContour, type SceneV1 } from '../src';

const ring = (x: number, y: number, r: number, forwards = true, id = ''): PathContour => {
  const at: [number, number][] = [[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]];
  return { closed: true, points: (forwards ? at : at.reverse()).map((point, i) => ({ ...(id ? { id: `${id}${i}` } : {}), point, in: [0, 0], out: [0, 0], mode: 'corner' as const })) };
};
const line: PathContour = { closed: false, points: [{ point: [0, 0], in: [0, 0], out: [0, 0], mode: 'corner' }, { point: [9, 9], in: [0, 0], out: [0, 0], mode: 'corner' }] };
let n = 0;
const newId = () => `f${++n}`;
const engine = createEngine(builtins);
type Group = { kind: string; id: string; stack: unknown[]; children: { id: string; params: Record<string, any>; transform: { x: number; y: number } }[] };
const scene = (contours: PathContour[], params: Record<string, unknown> = {}, rest: Record<string, unknown> = {}): SceneV1 => ({
  version: 1, document: { width: 800, height: 600 },
  objects: [{ kind: 'shape', id: 'logo', name: 'Logo', shape: 'path', params: { contours, fill: true, fillColor: '#ff0000', stroke: false, ...params }, stack: [], ...rest }],
} as unknown as SceneV1);

describe('figuresOf', () => {
  it('keeps a hole with its outline, and what is in the hole apart', () => {
    const outer = ring(0, 0, 50), hole = ring(0, 0, 30, false), island = ring(0, 0, 10), other = ring(200, 0, 20);
    expect(figuresOf([outer, hole, island, other])).toEqual([[outer, hole], [island], [other]]);
    expect(figuresOf([hole, outer])).toEqual([[outer, hole]]);
  });
  it('does not take a contour that cuts nothing for a hole, nor an open one', () => {
    expect(figuresOf([ring(0, 0, 50), ring(0, 0, 30), line])).toHaveLength(3);
  });
});

describe('separateShapes', () => {
  it('draws the same from a group with the place and the effects', () => {
    const s = scene([ring(100, 0, 50), ring(100, 0, 20, false), ring(300, 80, 30)], {}, { transform: { x: 40, y: -20, scale: 1.5, rotation: 30 }, stack: [{ id: 'w', type: 'twist', params: { angle: 40 } }] });
    const points = () => engine.evaluateDocument(s).geometry.shapes.flatMap((x) => x.subpaths.flatMap((sp) => [sp.start, ...sp.segs.map((g) => g.p)])).map((p) => p.map((v) => v.toFixed(2)).join()).sort();
    const before = points();
    expect(separateShapes(s, 'logo', newId)).toEqual({ figures: 2 });
    expect(validateScene(s).errors).toEqual([]);
    const g = s.objects[0] as unknown as Group;
    expect([g.kind, g.id, g.stack.length, g.children.length]).toEqual(['group', 'logo', 1, 2]);
    expect(g.children.map((c) => c.transform)).toEqual([{ x: 300, y: 80 }, { x: 100, y: 0 }]);
    expect(points()).toEqual(before);
  });
  it('carries a gradient on across the figures', () => {
    const paint = { kind: 'linear', stops: [{ offset: 0, color: '#000000' }, { offset: 1, color: '#ffffff' }], x1: 0, y1: 0, x2: 1, y2: 1 };
    const s = scene([ring(0, 0, 50), ring(300, 100, 20)], { fillColor: paint });
    const at = (g: any, box: number[], [x, y]: number[]) => {
      const u = (x! - box[0]!) / (box[2]! - box[0]!), v = (y! - box[1]!) / (box[3]! - box[1]!), dx = g.x2 - g.x1, dy = g.y2 - g.y1;
      return ((u - g.x1) * dx + (v - g.y1) * dy) / (dx * dx + dy * dy);
    };
    separateShapes(s, 'logo', newId);
    const [second, first] = (s.objects[0] as unknown as Group).children;
    for (const q of [[-50, -50], [50, 20]]) expect(at(first!.params.fillColor, [-50, -50, 50, 50], q)).toBeCloseTo(at(paint, [-50, -50, 320, 120], q), 9);
    for (const q of [[280, 80], [300, 119]]) expect(at(second!.params.fillColor, [280, 80, 320, 120], q)).toBeCloseTo(at(paint, [-50, -50, 320, 120], q), 9);
  });
  it('measures a radial one on the whole', () => {
    const s = scene([ring(0, 0, 50), ring(300, 100, 20)], { fillColor: { kind: 'radial', stops: [{ offset: 0, color: '#000000' }, { offset: 1, color: '#ffffff' }] } });
    separateShapes(s, 'logo', newId);
    const gradients = engine.evaluateDocument(s).geometry.shapes.map((x) => x.gradients![0]!);
    expect(gradients.every((g) => g.matrix && g.gradientTransform?.startsWith('matrix('))).toBe(true);
  });
  it('takes the animation to the figures', () => {
    const s = scene([ring(0, 0, 50, true, 'a'), ring(300, 100, 20, true, 'b')]);
    const track = (id: string, on: string, param: string, value: unknown) => ({ id, node: 'logo', on, param, keys: [{ t: 0, value }] });
    s.animation = { duration: 2, loop: true, fps: 30, tracks: [track('t1', 'node', 'x', 5), track('t2', 'shape', 'fillColor', '#00ff00'), track('t3', 'shape', 'point:b0:point', [290, 90])] } as unknown as SceneV1['animation'];
    separateShapes(s, 'logo', newId);
    const [second, first] = (s.objects[0] as unknown as Group).children;
    const tracks = s.animation!.tracks;
    expect(tracks.map((x) => [x.node, x.param])).toEqual([['logo', 'x'], [first!.id, 'fillColor'], [second!.id, 'fillColor'], [second!.id, 'point:b0:point']]);
    expect(tracks[3]!.keys[0]!.value).toEqual([-10, -10]);
    expect(new Set(tracks.map((x) => x.id)).size).toBe(4);
  });
  it('leaves a single figure as it was', () => {
    const s = scene([ring(0, 0, 50), ring(0, 0, 20, false)]), before = JSON.stringify(s);
    expect(separateShapes(s, 'logo', newId)).toEqual({ figures: 1 });
    expect(JSON.stringify(s)).toBe(before);
  });
  it('takes an imported SVG apart too', () => {
    const s = { version: 1, objects: [{ kind: 'object', id: 'svg', name: 'a.svg', stack: [], source: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><path d="M0 0H40V40H0Z M60 0H100V40H60Z"/></svg>' }] } as unknown as SceneV1;
    const before = bounds(engine.evaluateDocument(s).geometry);
    expect(separateShapes(s, 'svg', newId)).toEqual({ figures: 2 });
    const after = bounds(engine.evaluateDocument(s).geometry);
    for (const k of ['x', 'y', 'width', 'height'] as const) expect(after[k]).toBeCloseTo(before[k], 3);
  });
  it('falls as one body per figure', () => {
    const s = scene([ring(-100, 0, 40), ring(100, -150, 40)], {}, { stack: [{ id: 'g', type: 'gravity', params: { time: 5, collisions: true } }] });
    const low = () => engine.evaluateDocument(s).geometry.shapes.map((x) => bounds({ viewBox: [0, 0, 0, 0], shapes: [x] })).map((b) => b.y + b.height);
    separateShapes(s, 'logo', newId);
    const [a, b] = low();
    expect(Math.abs(a! - b!)).toBeLessThan(5);
  });
});
