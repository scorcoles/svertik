import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '../src';

/** Where each copy of a 100 × 100 square is (its centre), in order. */
const at = (params: Record<string, unknown>) => createEngine(builtins).evaluateDocument({ version: 1, objects: [{ kind: 'shape', id: 'o', name: 'O', shape: 'rectangle', params: { width: 100, height: 100 }, stack: [{ id: 'c', type: 'clone', params: { spacing: [1, 1], ...params } }] }] } as unknown as SceneV1).geometry.shapes.map((s) => {
  const points = s.subpaths.flatMap((sp) => [sp.start, ...sp.segs.map((g) => g.p)]), mid = (i: 0 | 1) => Math.round((Math.min(...points.map((q) => q[i])) + Math.max(...points.map((q) => q[i]))) / 2) + 0;
  return [mid(0), mid(1)];
});

describe('Clone Direction', () => {
  it('Grid: around the drawing, or from it towards a side or a corner', () => {
    expect(at({ columns: 1, rows: 3 })).toEqual([[0, -100], [0, 0], [0, 100]]);
    expect(at({ columns: 1, rows: 3, direction: 's' })).toEqual([[0, 0], [0, 100], [0, 200]]);
    expect(at({ columns: 1, rows: 3, direction: 'n' })).toEqual([[0, -200], [0, -100], [0, 0]]);
    expect(at({ columns: 3, rows: 2, direction: 's' })[1]).toEqual([0, 0]);
    expect(at({ columns: 2, rows: 2, direction: 'nw' })).toEqual([[-100, -100], [0, -100], [-100, 0], [0, 0]]);
  });
  it('every lattice and packed grids leave a copy where the drawing is', () => {
    for (const lattice of ['square', 'brick', 'hexagon', 'triangle']) for (const direction of ['ne', 'se', 'sw', 'nw']) for (const rows of [2, 3]) {
      const all = at({ columns: 3, rows, lattice, direction });
      expect(all).toContainEqual([0, 0]);
      const [x, y] = [direction.includes('e') ? 1 : -1, direction.includes('s') ? 1 : -1];
      expect(all.every((q) => q[0]! * x >= -50 && q[1]! * y >= 0)).toBe(true);
    }
    expect(at({ columns: 4, rows: 4, packLarge: '2x2', largeRatio: 0, direction: 'se' })).toContainEqual([0, 0]);
  });
  it('Linear: around the drawing, or on from it along Offset', () => {
    expect(at({ mode: 'linear', count: 3, offset: [0, 1] })).toEqual([[0, -100], [0, 0], [0, 100]]);
    expect(at({ mode: 'linear', count: 3, offset: [0, 1], lineDirection: 'forward' })).toEqual([[0, 0], [0, 100], [0, 200]]);
    expect(at({ mode: 'linear', count: 3, offset: [0, 1.5], even: true, scaleStep: 0.5, lineDirection: 'forward' })[0]).toEqual([0, 0]);
  });
});
