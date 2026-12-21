import { describe, expect, it } from 'vitest';
import { builtins, createEngine, parseColor, type SceneV1 } from '../src';

// Seven dots in a row, 100 px apart, from x = -300 to 300, over a hidden drawing: a red square on the left half, a
// half-transparent blue one over the right end, and nothing in the middle.
const scene = (redX = -200): SceneV1 => ({
  version: 1, document: { width: 1000, height: 400 },
  objects: [
    { kind: 'shape', id: 'dots', name: 'Dots', shape: 'ellipse', params: { width: 20, height: 20, fill: true, fillColor: '#808080' }, stack: [
      { id: 'row', type: 'clone', params: { mode: 'linear', count: 7, offset: [5, 0] } },
      { id: 'paint', type: 'color', params: { mode: 'image', source: 'art', target: 'fill' } },
    ] },
    { kind: 'group', id: 'art', name: 'Art', visible: false, stack: [], children: [
      { kind: 'shape', id: 'red', name: 'Red', shape: 'rectangle', params: { width: 250, height: 100, fill: true, fillColor: '#ff0000' }, transform: { x: redX }, stack: [] },
      { kind: 'shape', id: 'blue', name: 'Blue', shape: 'rectangle', params: { width: 60, height: 100, fill: true, fillColor: '#0000ff80' }, transform: { x: 300 }, stack: [] },
    ] },
  ],
} as unknown as SceneV1);

describe('Color › Image', () => {
  const engine = createEngine(builtins);
  const fills = (s: SceneV1) => engine.evaluateDocument(s).geometry.shapes.filter((shape) => shape.node === 'dots').map((shape) => parseColor(shape.style.fill)!);

  it('each element takes the colour drawn under its centre; where nothing is drawn, it keeps its own', () => {
    const got = fills(scene());
    expect(got).toHaveLength(7);
    expect(got[0]!.slice(0, 3)).toEqual([255, 0, 0]);
    expect(got[2]!.slice(0, 3)).toEqual([255, 0, 0]);
    expect(got[3]!.slice(0, 3)).toEqual([128, 128, 128]);
    // Half covered by a translucent blue: half of the way from its grey.
    expect(got[6]![2]).toBeGreaterThan(160);
    expect(got[6]![0]).toBeLessThan(80);
  });

  it('follows the drawing as it moves', () => {
    const got = fills(scene(0));
    expect(got[0]!.slice(0, 3)).toEqual([128, 128, 128]);
    expect(got[3]!.slice(0, 3)).toEqual([255, 0, 0]);
  });

  it('with no object, leaves the colours as they are', () => {
    const s = scene();
    (s.objects[0] as any).stack[1].params.source = 'gone';
    expect(fills(s).every((c) => c[0] === 128)).toBe(true);
  });
});
