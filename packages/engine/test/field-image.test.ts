import { describe, expect, it } from 'vitest';
import { bounds, brightnessAt, builtins, createEngine, setPictureReader, type Geometry, type SceneV1 } from '../src';

const scene = (map: object[], target = 'map'): SceneV1 => ({
  version: 1,
  document: { width: 400, height: 200 },
  objects: [
    { kind: 'shape', id: 'dots', name: 'Dots', shape: 'ellipse', params: { width: 20, height: 20, fill: true, fillColor: '#ff0000' },
      stack: [
        { id: 'grid', type: 'clone', params: { mode: 'grid', columns: 8, rows: 2, spacing: [2.5, 2.5] } },
        { id: 'f', type: 'field', params: { shape: 'image', target, curve: 'linear' }, children: [{ id: 't', type: 'transform', params: { scale: 0 } }] },
      ] },
    { kind: 'group', id: 'map', name: 'Map', visible: false, stack: [], children: map },
  ],
} as unknown as SceneV1);
const sizes = (geo: Geometry) => geo.shapes.filter((s) => s.node === 'dots').map((s) => {
  const b = bounds({ viewBox: geo.viewBox, shapes: [s] });
  return { x: b.x + b.width / 2, w: b.width };
});

describe('Field › Image', () => {
  it('weighs each element by the brightness of another object under it', () => {
    const map = [
      { kind: 'shape', id: 'white', name: 'White', shape: 'rectangle', params: { width: 200, height: 400, fill: true, fillColor: '#ffffff' }, transform: { x: -100, y: 0 } },
      { kind: 'shape', id: 'black', name: 'Black', shape: 'rectangle', params: { width: 200, height: 400, fill: true, fillColor: '#000000' }, transform: { x: 100, y: 0 } },
    ];
    const geo = createEngine(builtins).evaluateDocument(scene(map)).geometry;
    const dots = sizes(geo);
    expect(dots.length).toBeGreaterThan(0);
    // (The map's halves meet under the middle of the grid.)
    const centre = dots.reduce((a, d) => a + d.x, 0) / dots.length;
    // Over white: full weight, scaled away; over black: untouched.
    for (const d of dots) {
      if (d.x < centre - 20) expect(d.w).toBeLessThan(1);
      if (d.x > centre + 20) expect(d.w).toBeCloseTo(20, 0);
    }
    expect(dots.some((d) => d.x < centre - 20) && dots.some((d) => d.x > centre + 20)).toBe(true);
  });

  it('reads gradients and pictures', () => {
    const geo: Geometry = {
      viewBox: [0, 0, 100, 100],
      shapes: [
        { subpaths: [{ start: [0, 0], closed: true, segs: [[100, 0], [100, 50], [0, 50], [0, 0]].map((p) => ({ c1: p, c2: p, p })) }] as never, style: { fill: 'url(#g)' },
          gradients: [{ id: 'g', kind: 'linear', x1: 0, y1: 0, x2: 1, y2: 0, stops: [{ offset: 0, color: '#000000' }, { offset: 1, color: '#ffffff' }] }] },
        { subpaths: [{ start: [0, 50], closed: true, segs: [[100, 50], [100, 100], [0, 100], [0, 50]].map((p) => ({ c1: p, c2: p, p })) }] as never, style: {},
          image: { href: 'test:two', width: 100, height: 50, preserveAspectRatio: 'none' } },
      ],
    };
    expect(brightnessAt(geo, [10, 25])).toBeCloseTo(0.1, 1);
    expect(brightnessAt(geo, [90, 25])).toBeCloseTo(0.9, 1);
    // A picture two pixels wide: white, then black.
    setPictureReader((href) => href === 'test:two' ? { data: new Uint8Array([255, 255, 255, 255, 0, 0, 0, 255]), width: 2, height: 1 } : null);
    expect(brightnessAt(geo, [20, 75])).toBeCloseTo(1, 5);
    expect(brightnessAt(geo, [80, 75])).toBeCloseTo(0, 5);
    setPictureReader(null);
  });
});

describe('brightnessAt', () => {
  it('counts strokes as drawn, over the fill', () => {
    const ring = { viewBox: [0, 0, 200, 200], shapes: [{ subpaths: [{ start: [50, 100], segs: [{ c1: [50, 100], c2: [150, 100], p: [150, 100] }], closed: false }], style: { fill: 'none', stroke: '#ffffff', 'stroke-width': '20' } }] } as unknown as Geometry;
    expect(brightnessAt(ring, [100, 105])).toBeCloseTo(1, 3);
    expect(brightnessAt(ring, [100, 115])).toBe(0);
  });
});
