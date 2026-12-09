import { describe, expect, it } from 'vitest';
import { fillCrosses, importSVG, mergeOverlaps, overlappingFills } from '../src';
import { inside, regionOf } from '../src/clip';

const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${body}</svg>`;
// A hash of four overlapping bars, an X of two crossing bands (even-odd: its middle is a hole), a clean ring.
const hash = svg('<path fill="#fff" d="M22 0h12v100h-12Z M66 0h12v100h-12Z M0 22h100v12h-100Z M0 66h100v12h-100Z"/>');
const cross = svg('<path fill="#fff" fill-rule="evenodd" d="M0 10 L10 0 L100 90 L90 100Z M90 0 L100 10 L10 100 L0 90Z"/>');
const ring = svg('<path fill="#fff" fill-rule="evenodd" d="M0 50a50 50 0 1 0 100 0a50 50 0 1 0 -100 0Z M20 50a30 30 0 1 0 60 0a30 30 0 1 0 -60 0Z"/>');

describe('overlapping fills', () => {
  it('finds fills whose contours cross, and not a ring whose contours only nest', () => {
    expect(overlappingFills(importSVG(hash))).toEqual([0]);
    expect(overlappingFills(importSVG(cross))).toEqual([0]);
    expect(overlappingFills(importSVG(ring))).toEqual([]);
    expect(mergeOverlaps(importSVG(ring))).toBeNull();
  });

  it('merges them into contours that never cross, painting what they painted', () => {
    for (const [source, probes] of [
      // Nonzero: a crossing of two bars is painted; a cell between them is not.
      [hash, [[28, 28, true], [50, 50, false], [28, 90, true]]],
      // Even-odd: where the bands cross is a hole; along a band is painted.
      [cross, [[50, 50, false], [20, 20, true], [80, 20, true]]],
    ] as const) {
      const merged = mergeOverlaps(importSVG(source))!;
      expect(merged.shapes).toHaveLength(1);
      expect(fillCrosses(merged.shapes[0]!)).toBe(false);
      const region = regionOf(merged.shapes, 0.5);
      for (const [x, y, painted] of probes) expect(inside([x, y], region), `${x}, ${y}`).toBe(painted);
    }
  });

  it('keeps a stroke as it was, after the merged fill', () => {
    const geo = importSVG(svg('<path fill="#fff" stroke="#000" d="M22 0h12v100h-12Z M0 22h100v12h-100Z"/>'));
    const merged = mergeOverlaps(geo)!;
    expect(merged.shapes).toHaveLength(2);
    expect(merged.shapes[0]!.style.stroke).toBeUndefined();
    expect(merged.shapes[1]!.style.fill).toBe('none');
    expect(merged.shapes[1]!.subpaths).toBe(geo.shapes[0]!.subpaths);
  });
});
