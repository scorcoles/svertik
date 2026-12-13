import { describe, expect, it } from 'vitest';
import { fieldValues, inflateHeight } from '../src/inflate';

// A circle of radius 50 about (50, 50), as four cubic quarters.
const K = 0.5523 * 50;
const circle = [{ start: [100, 50] as [number, number], closed: true, segs: [
  { c1: [100, 50 + K], c2: [50 + K, 100], p: [50, 100] }, { c1: [50 - K, 100], c2: [0, 50 + K], p: [0, 50] },
  { c1: [0, 50 - K], c2: [50 - K, 0], p: [50, 0] }, { c1: [50 + K, 0], c2: [100, 50 - K], p: [100, 50] },
] as { c1: [number, number]; c2: [number, number]; p: [number, number] }[] }];

describe('Relief › Inflate field', () => {
  it('holds the signed distance (negative outside), so the outline falls between texels where it is', () => {
    const f = fieldValues(circle, 64)!;
    const at = (x: number, y: number) => {
      const i = Math.floor(((x - f.box[0]) / f.box[2]) * f.width), j = Math.floor(((y - f.box[1]) / f.box[3]) * f.height);
      return f.values[j * f.width + i]!;
    };
    // (Softened: the cone's tip a little lower than the deepest point's distance.)
    expect(at(50, 50)).toBeGreaterThan(0.75);
    expect(at(50, 50)).toBeGreaterThan(at(80, 50));
    expect(at(80, 50)).toBeGreaterThan(0);
    expect(at(f.box[0] + 0.1, f.box[1] + 0.1)).toBeLessThan(0);
  });
  it('keeps a narrow point rising into the drawing (not flattened by the softening)', () => {
    // A thin spike: 100 long, 12 wide at its base.
    const spike = [{ start: [0, 0] as [number, number], closed: true, segs: [
      { c1: [0, 0], c2: [100, 6], p: [100, 6] }, { c1: [100, 6], c2: [0, 12], p: [0, 12] }, { c1: [0, 12], c2: [0, 0], p: [0, 0] },
    ] as { c1: [number, number]; c2: [number, number]; p: [number, number] }[] }];
    const f = fieldValues(spike, 128)!;
    const at = (x: number, y: number) => {
      const i = Math.floor(((x - f.box[0]) / f.box[2]) * f.width), j = Math.floor(((y - f.box[1]) / f.box[3]) * f.height);
      return f.values[j * f.width + i]!;
    };
    expect(at(80, 6)).toBeGreaterThan(0);
    expect(at(40, 6)).toBeGreaterThan(at(80, 6));
  });
  it('makes a circular profile of it: 0 at the outline and outside, 1 at the deepest point', () => {
    expect(inflateHeight(-0.3)).toBe(0);
    expect(inflateHeight(0)).toBe(0);
    expect(inflateHeight(1)).toBe(1);
    expect(inflateHeight(0.5)).toBeCloseTo(Math.sqrt(0.75), 6);
  });
});
