import { describe, expect, it } from 'vitest';
import { builtins, createEngine, parseColor, type SceneV1 } from '../src';

// Seven dots in a row, 100 px apart, from x = -300 to 300; a red point at the left end and a blue one at the right.
const scene = (radius: number, blueX = 300): SceneV1 => ({
  version: 1, document: { width: 1000, height: 400 },
  objects: [
    { kind: 'shape', id: 'dots', name: 'Dots', shape: 'ellipse', params: { width: 20, height: 20, fill: true, fillColor: '#808080' }, stack: [
      { id: 'row', type: 'clone', params: { mode: 'linear', count: 7, offset: [5, 0] } },
      { id: 'field', type: 'color', params: { mode: 'field', points: ['red', 'blue', 'gone'], radius, target: 'fill' } },
    ] },
    { kind: 'shape', id: 'red', name: 'Red', shape: 'ellipse', params: { width: 10, height: 10, fill: true, fillColor: '#ff0000' }, transform: { x: -300 }, visible: false, stack: [] },
    { kind: 'shape', id: 'blue', name: 'Blue', shape: 'ellipse', params: { width: 10, height: 10, fill: true, fillColor: '#0000ff' }, transform: { x: blueX }, stack: [] },
  ],
} as unknown as SceneV1);

describe('Color › Field', () => {
  const engine = createEngine(builtins);
  const fills = (s: SceneV1) => engine.evaluateDocument(s).geometry.shapes.filter((shape) => shape.node === 'dots').map((shape) => parseColor(shape.style.fill)!);

  it('each point gives its colour by nearness; out of reach, the element keeps its own', () => {
    const got = fills(scene(250));
    expect(got).toHaveLength(7);
    // On the red point (hidden: it still counts): all red. 100 px away: 60% of the way to red.
    expect(got[0]!.slice(0, 3)).toEqual([255, 0, 0]);
    expect(got[1]![0]).toBeGreaterThan(got[1]![2]);
    expect(got[1]![0]).toBeLessThan(255);
    // The middle one is 300 px from both: its own grey.
    expect(got[3]!.slice(0, 3)).toEqual([128, 128, 128]);
    expect(got[6]!.slice(0, 3)).toEqual([0, 0, 255]);
  });

  it('between two points an element takes both colours, more of the nearer', () => {
    const got = fills(scene(700));
    expect(got[3]![0]).toBeCloseTo(got[3]![2], -1);
    expect(got[2]![0]).toBeGreaterThan(got[2]![2]);
    expect(got[4]![2]).toBeGreaterThan(got[4]![0]);
  });

  it('follows a point that moves', () => {
    expect(fills(scene(250, 0))[3]!.slice(0, 3)).toEqual([0, 0, 255]);
  });
});
