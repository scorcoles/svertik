import { describe, expect, it } from 'vitest';
import { foldPoint, foldSheet } from '../src';

const box = { x: -200, y: -50, width: 400, height: 100 };
const sheet = (amount: number, profile: string, origin = [0.5, 0.5]) => foldSheet({ folds: 4, amount, angle: 0, phase: 0, profile, origin }, box);

describe('fold', () => {
  it('folds towards its origin: at 50 % a whole pleat is seen half as wide, always onwards', () => {
    for (const profile of ['soft', 'sharp']) {
      const f = sheet(0.5, profile)!;
      const pleat = (2 * Math.PI) / f.k, x = (u: number) => foldPoint(f, u, 0)[0];
      expect(x(pleat) - x(0)).toBeCloseTo(pleat * 0.5, 3);
      expect(x(0)).toBeCloseTo(0, 6);
      for (let u = -200; u < 200; u += 3) expect(x(u + 3)).toBeGreaterThan(x(u));
    }
  });
  it('with perspective, crests are seen taller than creases', () => {
    const f = foldSheet({ folds: 4, amount: 0.5, angle: 0, phase: 0, profile: 'sharp', perspective: 1 }, box)!;
    const crest = foldPoint(f, 0, 40)[1], crease = foldPoint(f, Math.PI / f.k, 40)[1];
    expect(crest).toBeGreaterThan(40);
    expect(crease).toBeLessThan(40);
  });
  it('flat at 0, closed into the origin at 1', () => {
    expect(sheet(0, 'soft')).toBeNull();
    const shut = sheet(1, 'sharp', [0, 0.5])!;
    expect(foldPoint(shut, 200, 0)[0]).toBeCloseTo(-200, 3);
  });
});
