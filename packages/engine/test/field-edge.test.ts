import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, type SceneV1 } from '../src';

describe('Field › Object › Outline only', () => {
  it('is full on the outline and fades to both sides', () => {
    const scene = (edge: boolean) => ({
      version: 1,
      document: { width: 800, height: 400 },
      objects: [
        { kind: 'shape', id: 'dots', name: 'Dots', shape: 'ellipse', params: { width: 10, height: 10, fill: true },
          stack: [
            { id: 'line', type: 'clone', params: { mode: 'linear', count: 21, spacing: [3, 0] } },
            { id: 'f', type: 'field', params: { shape: 'object', target: 'ring', edge, distance: 0.06, softness: 1, curve: 'linear' }, children: [{ id: 't', type: 'transform', params: { scale: 0 } }] },
          ] },
        { kind: 'shape', id: 'ring', name: 'Ring', visible: false, shape: 'ellipse', params: { width: 200, height: 200, fill: true }, stack: [] },
      ],
    } as unknown as SceneV1);
    const widths = (edge: boolean) => {
      const geo = createEngine(builtins).evaluateDocument(scene(edge)).geometry;
      return geo.shapes.filter((s) => s.node === 'dots').map((s) => { const b = bounds({ viewBox: geo.viewBox, shapes: [s] }); return { x: b.x + b.width / 2, w: b.width }; });
    };
    const all = createEngine(builtins).evaluateDocument(scene(false)).geometry;
    const rb = bounds({ viewBox: all.viewBox, shapes: all.shapes.filter((s) => s.node === 'ring') });
    const inside = widths(false), edge = widths(true);
    // (Measured from the ring's centre.)
    const mid = rb.x + rb.width / 2;
    const at = (list: { x: number; w: number }[], dx: number) => list.reduce((best, d) => (Math.abs(d.x - mid - dx) < Math.abs(best.x - mid - dx) ? d : best));
    // Inside mode: the centre is full (scaled away); Outline only: the centre is far from the edge, untouched.
    expect(at(inside, 0).w).toBeLessThan(1);
    expect(at(edge, 0).w).toBeCloseTo(10, 0);
    // On the outline (100 px from the centre): full in both.
    expect(at(edge, 100).w).toBeLessThan(1);
    expect(at(edge, -100).w).toBeLessThan(1);
    // Fading to both sides: a little inside and a little outside, part of the way.
    expect(at(edge, 89).w).toBeGreaterThan(5);
    expect(at(edge, 111).w).toBeGreaterThan(5);
  });
});
