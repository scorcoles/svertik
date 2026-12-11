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
    const crest = foldPoint(f, -f.phase / f.k, 40)[1], crease = foldPoint(f, (Math.PI - f.phase) / f.k, 40)[1];
    expect(crest).toBeGreaterThan(40);
    expect(crease).toBeLessThan(40);
  });
  it('Folds counts the creases: one through the origin, two either side of it', () => {
    const turnAt = (folds: number, x: number) => { const f = foldSheet({ folds, amount: 0.5, angle: 0, phase: 0, profile: 'sharp' }, box)!; return f.k * x + f.phase; };
    const creases = (folds: number) => { let n = 0; for (let x = -199; x < 199; x++) if (Math.floor(turnAt(folds, x) / Math.PI) !== Math.floor(turnAt(folds, x + 1) / Math.PI)) n++; return n; };
    expect(creases(1)).toBe(1);
    expect(creases(2)).toBe(2);
    expect(creases(5)).toBe(5);
  });
  it('flat at 0, closed into the origin at 1', () => {
    expect(sheet(0, 'soft')).toBeNull();
    const shut = sheet(1, 'sharp', [0, 0.5])!;
    expect(foldPoint(shut, 200, 0)[0]).toBeCloseTo(-200, 3);
  });
});
