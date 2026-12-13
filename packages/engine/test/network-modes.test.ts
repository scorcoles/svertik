import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '../src';
import { delaunay } from '../src/delaunay';

// 40 dots spread inside a rectangle, linked by Network in a mode.
const links = (params: Record<string, unknown>) => {
  const scene = { version: 1, objects: [
    { kind: 'shape', id: 'dots', name: 'Dots', shape: 'ellipse', params: { width: 6, height: 6, fill: true }, stack: [
      { id: 'spread', type: 'clone', params: { mode: 'object', target: 'area', place: 'inside', count: 40, seed: 2, margin: 0 } },
      { id: 'net', type: 'network', params: { gap: 0, ...params } },
    ] },
    { kind: 'shape', id: 'area', name: 'Area', shape: 'rectangle', visible: false, params: { width: 400, height: 600, fill: true }, stack: [] },
  ] } as unknown as SceneV1;
  return createEngine(builtins).evaluateDocument(scene).geometry.shapes.filter((s) => s.networkLink).map((s) => s.networkLink!);
};
const degrees = (list: { from: number; to: number }[]) => {
  const d = new Map<number, number>();
  for (const l of list) { d.set(l.from, (d.get(l.from) ?? 0) + 1); d.set(l.to, (d.get(l.to) ?? 0) + 1); }
  return [...d.values()].sort((a, b) => b - a);
};

describe('Network modes', () => {
  it('Hubs 1: a star, every element linked to one centre (centralized)', () => {
    const list = links({ mode: 'hubs', hubs: 1 });
    expect(list).toHaveLength(39);
    expect(degrees(list)[0]).toBe(39);
  });
  it('Hubs 5: five stars joined by a tree (decentralized): one link per element but the first hub', () => {
    const list = links({ mode: 'hubs', hubs: 5 });
    expect(list).toHaveLength(39);
    expect(degrees(list).slice(0, 5).every((d) => d >= 3)).toBe(true);
  });
  it('Mesh: a triangulation, every element with a few neighbours and none left alone (distributed)', () => {
    const list = links({ mode: 'mesh', maxDistance: 0 });
    const d = degrees(list);
    expect(d).toHaveLength(40);
    // (A planar triangulation: fewer than 3n links, about 3 each on average and more.)
    expect(list.length).toBeLessThan(3 * 40);
    expect(list.length).toBeGreaterThan(2 * 40);
  });
});

describe('Delaunay', () => {
  it('triangulates a square and its centre into four triangles', () => {
    expect(delaunay([0, 10, 10, 0, 5], [0, 0, 10, 10, 5])).toHaveLength(4);
  });
});
