import { describe, expect, it } from 'vitest';
import { gridOf, heldPoints, pleat } from '../src/cloth';

describe('Cloth', () => {
  it('pleats an edge without making it longer or shorter', () => {
    for (const [gather, pleats] of [[0.2, 7], [0.6, 4], [0.3, 0.5]] as const) {
      const edge = pleat(201, gather, pleats);
      expect(edge[0]![0]).toBeCloseTo(gather / 2, 3); expect(edge[200]![0]).toBeCloseTo(1 - gather / 2, 3);
      const long = edge.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - edge[i]![0], p[1] - edge[i]![1]), 0);
      expect(long).toBeGreaterThan(0.97); expect(long).toBeLessThan(1.001);
    }
    expect(pleat(5, 0, 7).map((p) => p[0])).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });
  it('holds an edge, the corners, points or nothing', () => {
    expect(heldPoints('top', null, 4, 3)).toEqual([0, 1, 2, 3]);
    expect(heldPoints('left', null, 4, 3)).toEqual([0, 4, 8]);
    expect(heldPoints('corners', null, 4, 3)).toEqual([0, 3]);
    expect(heldPoints('points', [[1, 1], [1, 1], [0, 0.5]], 4, 3)).toEqual([11, 4]);
    expect(heldPoints('none', null, 4, 3)).toEqual([]);
  });
  it('keeps its cells about square', () => {
    const step = { type: 'cloth', params: { detail: 40 }, size: 1, rotation: 0, sheet: { at: [0, 0], across: [400, 0], down: [0, 200] } } as const;
    expect(gridOf(step as never)).toEqual({ nx: 41, ny: 21 });
  });
});
