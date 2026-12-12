import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '../src';

describe('element.ring', () => {
  it('numbers a radial Clone\'s rings from 1, the innermost, up to Rings', () => {
    const scene: SceneV1 = {
      version: 1,
      objects: [{ kind: 'shape', id: 'dot', name: 'Dot', shape: 'ellipse', params: { width: 10, height: 10, fill: true, fillColor: '#000000' }, stack: [
        { id: 'c', type: 'clone', params: { mode: 'radial', count: 4, rings: 3, radius: 1, ringSpacing: 2 } },
        { id: 'e', type: 'each', params: {}, children: [{ id: 's', type: 'transform', params: { scale: { $expr: 'element.ring', fallback: 1 } } }] },
      ] }],
    };
    const shapes = createEngine(builtins).evaluateDocument(scene).geometry.shapes;
    const widths = shapes.map((s) => {
      const xs = s.subpaths.flatMap((sp) => [sp.start[0], ...sp.segs.map((g) => g.p[0])]);
      return Math.round(Math.max(...xs) - Math.min(...xs));
    });
    expect(widths).toEqual([10, 10, 10, 10, 20, 20, 20, 20, 30, 30, 30, 30]);
  });
});

describe('Clone › Count per ring', () => {
  const ringsOf = (count: unknown, ringAdd = 0) => {
    const scene: SceneV1 = {
      version: 1,
      objects: [{ kind: 'shape', id: 'dot', name: 'Dot', shape: 'ellipse', params: { width: 10, height: 10, fill: true, fillColor: '#000000' }, stack: [
        { id: 'c', type: 'clone', params: { mode: 'radial', count, ringAdd, rings: 3, radius: 1, ringSpacing: 2 } },
      ] }],
    };
    const shapes = createEngine(builtins).evaluateDocument(scene).geometry.shapes;
    return shapes.length;
  };
  it('reads this.ring in a Count formula: 3 + this.ring gives 4, 5 and 6', () => {
    expect(ringsOf({ $expr: '3 + this.ring', fallback: 4 })).toBe(15);
  });
  it('adds Per ring copies in each ring outwards', () => {
    expect(ringsOf(4, 1)).toBe(15);
    expect(ringsOf(6)).toBe(18);
  });
});
