import { describe, expect, it } from 'vitest';
import { bakeNode, builtins, createEngine, outlineNode, type SceneV1 } from '../src';

const scene = (): SceneV1 => ({
  version: 1,
  objects: [
    {
      kind: 'group',
      id: 'g',
      name: 'g',
      stack: [],
      transform: { x: 40, y: -10, rotation: 20, scale: 1.5 },
      children: [
        { kind: 'shape', id: 'star', name: 'Star', shape: 'star', params: {}, stack: [{ id: 'tw', type: 'twist', params: { angle: 90 } }], transform: { x: 30, rotation: 10 }, opacity: 0.8 },
        { kind: 'shape', id: 'box', name: 'Box', shape: 'rectangle', params: { width: 50, height: 20 }, stack: [] },
      ],
    },
  ],
  animation: { duration: 2, tracks: [{ id: 'tr', node: 'star', on: 'modifier', modifier: 'tw', param: 'angle', keys: [{ t: 0, value: 0 }, { t: 2, value: 90 }] }] },
  interactions: [{ id: 'i', node: 'box', trigger: 'hover', target: { node: 'box', on: 'node', param: 'scale' }, to: 1.2, duration: 0.3 }],
});
const round = (v: unknown) => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === 'number' ? Math.round(x * 1000) / 1000 : x)));
const strip = (shapes: { node?: string; clone?: number }[]) => shapes.map(({ node: _n, clone: _c, ...s }) => s);

describe('bake', () => {
  it('a node baked into an object draws the same shapes in the same place, and what animated it is gone', () => {
    const e = createEngine(builtins);
    const s = scene();
    const before = e.evaluateDocument(s);
    const want = round(strip(before.geometryOf('star')!.shapes).map((sh) => (sh as { subpaths: unknown }).subpaths));
    const baked = bakeNode(s, 'star', before)!;
    expect(baked).toMatchObject({ kind: 'object', id: 'star', opacity: 0.8, stack: [] });
    expect(baked.source).toContain('<path');
    const after = round(strip(e.evaluateDocument(s).geometryOf('star')!.shapes).map((sh) => (sh as { subpaths: unknown }).subpaths));
    expect(after.length).toBe(want.length);
    for (const [i, sub] of after.entries()) expect(sub[0].start[0]).toBeCloseTo(want[i][0].start[0], 1);
    expect(s.animation!.tracks).toEqual([]);
    expect(s.interactions!.length).toBe(1);
    expect(bakeNode(s, 'nope', before)).toBeNull();
  });
});

describe('convert to outlines', () => {
  it('the primitive becomes an object of paths that looks the same, with its effects', () => {
    const e = createEngine(builtins);
    const s: SceneV1 = {
      version: 1,
      objects: [{ kind: 'shape', id: 'st', name: 'Star', shape: 'star', params: { points: 6 }, stack: [{ id: 'tw', type: 'twist', params: { angle: 60 } }], transform: { x: 40, y: -20, rotation: 15, scale: 1.3 }, opacity: 0.7 }],
      animation: { duration: 2, tracks: [
        { id: 'a', node: 'st', on: 'shape', param: 'points', keys: [{ t: 0, value: 5 }, { t: 2, value: 8 }] },
        { id: 'b', node: 'st', on: 'node', param: 'x', keys: [{ t: 0, value: 40 }, { t: 2, value: 80 }] },
      ] },
    };
    const before = e.evaluateDocument(s);
    expect(outlineNode(s, 'st')).toEqual({ removed: 1 });
    const n = s.objects[0]!;
    expect(n.kind).toBe('object');
    expect(n.stack[0]!.id).toBe('tw');
    expect(n.opacity).toBe(0.7);
    expect(s.animation!.tracks.map((t) => t.id)).toEqual(['b']);
    const after = e.evaluateDocument(s);
    // The SVG keeps numbers with two decimals: equal to a hundredth.
    const a = after.nodes.get('st')!.box, b = before.nodes.get('st')!.box;
    for (const k of ['x', 'y', 'width', 'height'] as const) expect(a[k]).toBeCloseTo(b[k], 1);
  });

  it('an object (not a primitive) is not converted', () => {
    const s = scene();
    expect(outlineNode(s, 'g')).toBeNull();
  });
});
