import { describe, expect, it } from 'vitest';
import { actualSize, fitScale, FIT, wheelFactor, wheelPixels, zoomAt } from './viewport';

describe('viewport', () => {
  it('fit: the smaller scale of width and height', () => {
    expect(fitScale(800, 400, 200, 200)).toBe(2);
  });
  it('zoom towards the pointer: that point does not move', () => {
    const v = zoomAt(FIT, 2, 100, 50);
    // A content point that was at (100, 50) stays at (100, 50).
    expect(100 * v.zoom + v.pan.x).toBeCloseTo(100 * 2 + (100 - 200));
    expect(v.pan).toEqual({ x: -100, y: -50 });
  });
  it('100 %: zoom = 1 / encaje', () => {
    expect(actualSize(FIT, 2, 800, 400).zoom).toBeCloseTo(0.5);
  });
  it('wheel and trackpad scroll zoom in the same direction', () => {
    expect(wheelFactor(-100, false)).toBeGreaterThan(1);
    expect(wheelFactor(-7.5, false)).toBeGreaterThan(1);
    expect(wheelFactor(7.5, false)).toBeLessThan(1);
    expect(wheelFactor(3, false, 1)).toBeCloseTo(wheelFactor(48, false));
    expect(wheelFactor(1, false, 2)).toBeCloseTo(wheelFactor(800, false));
  });
  it('normalizes wheel deltas for panning', () => {
    expect(wheelPixels(3, 1)).toBe(48);
    expect(wheelPixels(-2.5)).toBe(-2.5);
  });
});
