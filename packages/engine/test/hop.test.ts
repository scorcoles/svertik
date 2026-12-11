// Hop: grid elements move to neighbouring cells and stay there, the same at the same time.
import { describe, expect, it } from 'vitest';
import { bounds, type Geometry, type Shape, type Vec2 } from '../src/geometry';
import { hop } from '../src/modifiers/hop';

const grid = (n: number): Geometry => {
  const shapes: Shape[] = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const x = c * 100, y = r * 100;
    const pts: Vec2[] = [[x + 50, y], [x + 50, y + 50], [x, y + 50], [x, y]];
    shapes.push({ subpaths: [{ start: [x, y], closed: true, segs: pts.map((p) => ({ c1: p, c2: p, p })) }], style: { fill: '#000' }, clone: r * n + c, gridRow: r, gridColumn: c });
  }
  return { viewBox: [0, 0, 800, 800], shapes };
};
const run = (time: number, extra: Record<string, unknown> = {}) =>
  hop.apply(grid(6), { interval: 1, travel: 0.5, ease: 'linear', share: 0.5, directions: 'straight', steps: 1, free: false, time, seed: 3, ...extra }, { id: 'h' } as never);
const corners = (g: Geometry) => g.shapes.map((s) => s.subpaths[0]!.start);

describe('Hop', () => {
  it('moves some elements by whole cells, within the grid, and keeps them there', () => {
    const settled = corners(run(0.9));
    const moved = settled.filter(([x, y], i) => x !== (i % 6) * 100 || y !== Math.floor(i / 6) * 100);
    expect(moved.length).toBeGreaterThan(0);
    for (const [x, y] of settled) {
      expect(x % 100).toBe(0);
      expect(y % 100).toBe(0);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(500);
    }
    // Half way through the travel: half a cell.
    const half = corners(run(0.25));
    expect(half.some(([x, y]) => x % 100 === 50 || y % 100 === 50)).toBe(true);
  });

  it('gives the same picture at the same time, from any time before', () => {
    run(5.7);
    const a = corners(run(2.3));
    const b = corners(hop.apply(grid(6), { interval: 1, travel: 0.5, ease: 'linear', share: 0.5, directions: 'straight', steps: 1, free: false, time: 2.3, seed: 3 }, { id: 'other' } as never));
    expect(a).toEqual(b);
  });

  it('with Free, never puts two elements in one cell', () => {
    const at = corners(run(7.9, { free: true, share: 0.9 }));
    expect(new Set(at.map(([x, y]) => `${x},${y}`)).size).toBe(at.length);
    expect(bounds(run(7.9, { free: true })).width).toBeLessThanOrEqual(550);
  });
});
