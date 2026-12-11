// Feather: a radial fade from the centre of the whole drawing it is given.
import { describe, expect, it } from 'vitest';
import { bounds, type Geometry, type SubPath, type Vec2 } from '../src/geometry';
import { feather } from '../src/modifiers/feather';

const square = (x: number, y: number, s: number, clockwise = true): SubPath => {
  const pts: Vec2[] = clockwise ? [[x + s, y], [x + s, y + s], [x, y + s], [x, y]] : [[x, y + s], [x + s, y + s], [x + s, y], [x, y]];
  const start: Vec2 = clockwise ? [x, y] : [x, y];
  return { start, closed: true, segs: pts.map((p) => ({ c1: p, c2: p, p })) };
};
const run = (subpaths: SubPath[], softness = 0.2, mode: 'radial' | 'contour' = 'radial', bands = 12) => {
  const geo: Geometry = { viewBox: [0, 0, 1000, 1000], shapes: [{ subpaths, style: { fill: '#000000' } }] };
  return feather.apply(geo, { softness, mode, bands }, {} as never);
};

describe('Feather › Radial', () => {
  it('grows the whole drawing around its centre, one fade across it (a word, not each letter)', () => {
    const out = run([square(0, 0, 100), square(400, 0, 100)]);
    expect(out.shapes).toHaveLength(1);
    const b = bounds(out);
    // 500 px across grows to 625 around its centre (250): −62.5 … 562.5.
    expect(b.x).toBeCloseTo(-62.5, 3);
    expect(b.width).toBeCloseTo(625, 3);
  });

  it('measures each shape of a drawing on the whole box (letters of a word)', () => {
    const geo: Geometry = { viewBox: [0, 0, 1000, 1000], shapes: [square(0, 0, 100), square(400, 0, 100)].map((sp) => ({ subpaths: [sp], style: { fill: '#000000' } })) };
    const out = feather.apply(geo, { softness: 0.2, mode: 'radial', bands: 12 }, {} as never);
    expect(bounds(out).width).toBeCloseTo(625, 3);
    for (const s of out.shapes) expect(s.gradients?.[0]?.matrix).toBeDefined();
  });

  it('keeps a hole with the outline around it, as one piece', () => {
    const out = run([square(0, 0, 200), square(50, 50, 100, false)]);
    expect(out.shapes).toHaveLength(1);
    expect(out.shapes[0]!.subpaths).toHaveLength(2);
    expect(bounds(out).width).toBeCloseTo(250, 3);
  });
});

describe('Feather › Contour', () => {
  it('fades outwards along the real outline: the piece stays solid on top, the bands grow from its edge', () => {
    const out = run([square(0, 0, 200)], 0.2, 'contour', 8);
    // Fade width: half the shorter side × softness / (1 − softness) = 100 × 0.25 = 25 px, in 8 outlines.
    expect(out.shapes).toHaveLength(9);
    const core = out.shapes[out.shapes.length - 1]!;
    expect(core.style['fill-opacity']).toBeUndefined();
    expect(bounds({ viewBox: out.viewBox, shapes: [core] }).width).toBeCloseTo(200, 3);
    expect(bounds(out).width).toBeGreaterThan(245);
    expect(bounds(out).width).toBeLessThan(256);
    // Outer bands fainter than inner ones.
    const alphas = out.shapes.slice(0, -1).map((s) => Number(s.style['fill-opacity']));
    expect(alphas.every((a) => a > 0 && a < 1)).toBe(true);
  });

  it('works piece by piece, so two blobs fade around their own edges', () => {
    const out = run([square(0, 0, 100), square(400, 0, 100)], 0.2, 'contour', 4);
    const b = bounds(out);
    expect(b.x).toBeGreaterThan(-15);
    expect(b.width).toBeLessThan(530);
  });
});
