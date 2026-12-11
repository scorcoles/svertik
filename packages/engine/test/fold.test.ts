import { describe, expect, it } from 'vitest';
import { foldPoint, foldSheet } from '../src';

const box = { x: -200, y: -50, width: 400, height: 100 };

describe('fold', () => {
  it('keeps a whole pleat as wide, squeezed on the slopes (soft) or on every other face (sharp)', () => {
    for (const profile of ['soft', 'sharp']) {
      const f = foldSheet({ folds: 4, depth: 0.6, angle: 0, phase: 0, profile }, box)!;
      const pleat = (2 * Math.PI) / f.k;
      const x = (u: number) => foldPoint(f, u, 0)[0];
      // A whole pleat further along is exactly as far on the page.
      expect(x(30 + pleat) - x(30)).toBeCloseTo(pleat, 3);
      // Never folded back on itself: always onwards.
      for (let u = -150; u < 150; u += 3) expect(x(u + 3)).toBeGreaterThan(x(u));
    }
    const sharp = foldSheet({ folds: 4, depth: 0.6, angle: 0, phase: 0, profile: 'sharp' }, box)!;
    const half = Math.PI / sharp.k;
    // Sharp: the first face of a pleat seen narrower, the second wider.
    expect(foldPoint(sharp, half, 0)[0] - foldPoint(sharp, 0, 0)[0]).toBeCloseTo(half * (1 - sharp.squeeze), 3);
  });
  it('does nothing without depth', () => {
    expect(foldSheet({ folds: 4, depth: 0, angle: 0, phase: 0 }, box)).toBeNull();
  });
});
