import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '../src';

const pair = (bridge: number): SceneV1 => ({
  version: 1,
  objects: [{ kind: 'group', id: 'g', name: 'G', stack: [{ id: 'b', type: 'boolean', params: { mode: 'union', bridge } }], children: [
    { kind: 'shape', id: 'a', name: 'A', shape: 'rectangle', params: { width: 40, height: 40 }, transform: { x: -25, y: 0, scale: 1, rotation: 0 }, stack: [] },
    { kind: 'shape', id: 'c', name: 'C', shape: 'rectangle', params: { width: 40, height: 40 }, transform: { x: 25, y: 0, scale: 1, rotation: 0 }, stack: [] },
  ] }],
});
const outlines = (s: SceneV1) => createEngine(builtins).evaluateDocument(s).geometry.shapes.flatMap((x) => x.subpaths.filter((sp) => sp.closed));
const xs = (s: SceneV1) => outlines(s).flatMap((sp) => [sp.start[0], ...sp.segs.map((g) => g.p[0])]);

describe('Boolean › Union › Bridge', () => {
  it('leaves pieces 10 px apart apart without it', () => {
    expect(outlines(pair(0))).toHaveLength(2);
  });
  it('joins them with it, and keeps their outer edges where they were', () => {
    expect(outlines(pair(8))).toHaveLength(1);
    expect(Math.min(...xs(pair(8)))).toBeCloseTo(-45, 0);
    expect(Math.max(...xs(pair(8)))).toBeCloseTo(45, 0);
  });
  it('a bridge narrower than half the gap joins nothing', () => {
    expect(outlines(pair(3))).toHaveLength(2);
  });
});
