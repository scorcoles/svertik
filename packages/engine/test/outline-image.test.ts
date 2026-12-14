import { describe, expect, it } from 'vitest';
import { bounds, importSVG, outlineFromAlpha } from '../src';

// A 40 × 40 picture: a disc of radius 12 in the middle, transparent around it.
const disc = () => {
  const alpha = new Uint8Array(40 * 40);
  for (let j = 0; j < 40; j++) for (let i = 0; i < 40; i++) alpha[j * 40 + i] = Math.hypot(i + 0.5 - 20, j + 0.5 - 20) < 12 ? 255 : 0;
  return alpha;
};

describe('Generate outline', () => {
  it('traces the opaque part of a picture over where it is drawn', () => {
    const path = outlineFromAlpha(disc(), 40, 40, { x: 0, y: 0, width: 80, height: 80 });
    expect(path.startsWith('M')).toBe(true);
    const geo = importSVG(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${path}"/></svg>`);
    const b = bounds(geo);
    // The disc, twice as large as in the picture: 48 px across, centred.
    expect(b.width).toBeGreaterThan(44);
    expect(b.width).toBeLessThan(52);
    expect(b.x + b.width / 2).toBeCloseTo(40, 0);
  });

  it('an image with an outline is that shape, filled with its picture where its rectangle was', () => {
    const path = outlineFromAlpha(disc(), 40, 40, { x: 0, y: 0, width: 40, height: 40 });
    const geo = importSVG(`<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/png;base64,AA" x="0" y="0" width="40" height="40" data-outline="${path}"/></svg>`);
    const shape = geo.shapes[0]!;
    expect(shape.image).toBeUndefined();
    expect(shape.imageFill).toMatchObject({ x: 0, y: 0, width: 40, height: 40, fromImage: true });
    expect(bounds(geo).width).toBeLessThan(30);
  });
});
