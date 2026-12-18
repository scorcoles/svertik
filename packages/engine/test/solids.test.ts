import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '../src';

const engine = createEngine(builtins);
const square = (stack: SceneV1['objects'][number]['stack']): SceneV1 => ({
  version: 1,
  objects: [{ kind: 'shape', id: 's', name: 'S', shape: 'rectangle', params: { width: 100, height: 100, fill: true, fillColor: '#808080' }, stack }],
});

describe('extrude', () => {
  it('makes a box: the faces seen, each an element, the nearest last', () => {
    const geo = engine.evaluateDocument(square([{ id: 'e', type: 'extrude', params: { depth: 50, rotateX: 20, rotateY: -30 } }])).geometry;
    // Front, top and one side are seen; back and the other sides face away.
    expect(geo.shapes.length).toBe(3);
    expect(geo.shapes.map((s) => s.clone)).toEqual([0, 1, 2]);
    expect(new Set(geo.shapes.map((s) => s.style.fill)).size).toBeGreaterThan(1);
  });
  it('seen straight on with no depth, is the drawing as it was', () => {
    const geo = engine.evaluateDocument(square([{ id: 'e', type: 'extrude', params: { depth: 0, rotateX: 0, rotateY: 0, shade: 0 } }])).geometry;
    expect(geo.shapes.length).toBe(1);
    expect(geo.shapes[0]!.style.fill).toBe('#808080');
  });
});

describe('revolve', () => {
  it('turns a profile into a ring of faces', () => {
    const geo = engine.evaluateDocument(square([{ id: 'r', type: 'revolve', params: { at: -1, segments: 12, rotateX: 30, rotateY: 0 } }])).geometry;
    expect(geo.shapes.length).toBeGreaterThan(12);
    const b = geo.shapes.flatMap((s) => s.subpaths.map((sp) => sp.start[0]));
    // About an axis 100 px to the left of the square: as wide as 2 × 200 px across.
    expect(Math.max(...b) - Math.min(...b)).toBeGreaterThan(300);
  });
});
