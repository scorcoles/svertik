import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type Gradient, type SceneV1 } from '@svertik/engine';
import { gradientOf, radialT, rampAt } from '../src/gradient';
import { createPainter } from '../src/painter';

describe('svertikGL gradients', () => {
  it('the ramp interpolates colour and opacity between stops, holding the ends', () => {
    const g: Gradient = { id: 'g', kind: 'radial', stops: [{ offset: 0.2, color: '#ff0000', opacity: 1 }, { offset: 1, color: '#0000ff', opacity: 0 }] };
    expect(rampAt(g, 0)).toEqual([255, 0, 0, 255]);
    expect(rampAt(g, 0.2)).toEqual([255, 0, 0, 255]);
    const mid = rampAt(g, 0.6);
    expect(mid[0]).toBeGreaterThan(120);
    expect(mid[0]).toBeLessThan(135);
    expect(mid[3]).toBeGreaterThan(120);
    expect(rampAt(g, 1)).toEqual([0, 0, 255, 0]);
  });

  it('radial: the distance over the radius with the focus at the centre; towards the focus, sooner', () => {
    expect(radialT([0.5, 0.5], [0.5, 0.5], 0.5, [0.5, 0.5], 0)).toBeCloseTo(0, 9);
    expect(radialT([0.75, 0.5], [0.5, 0.5], 0.5, [0.5, 0.5], 0)).toBeCloseTo(0.5, 9);
    expect(radialT([1, 0.5], [0.5, 0.5], 0.5, [0.5, 0.5], 0)).toBeCloseTo(1, 9);
    expect(radialT([0.5, 0.1], [0.5, 0.5], 0.5, [0.5, 0.5], 0)).toBeCloseTo(0.8, 9);
    // Focus off-centre: at the focus 0, on the end circle 1 (on both sides).
    expect(radialT([0.3, 0.5], [0.5, 0.5], 0.5, [0.3, 0.5], 0)).toBeCloseTo(0, 9);
    expect(radialT([1, 0.5], [0.5, 0.5], 0.5, [0.3, 0.5], 0)).toBeCloseTo(1, 9);
    expect(radialT([0, 0.5], [0.5, 0.5], 0.5, [0.3, 0.5], 0)).toBeCloseTo(1, 9);
    // A focal radius: its circle is t = 0.
    expect(radialT([0.6, 0.5], [0.5, 0.5], 0.5, [0.5, 0.5], 0.1)).toBeCloseTo(0, 9);
  });

  it('follows href for what a gradient leaves out', () => {
    const base: Gradient = { id: 'base', kind: 'linear', stops: [{ offset: 0, color: '#000' }, { offset: 1, color: '#fff' }], x1: 0, x2: 1 };
    const shape = { subpaths: [], style: { fill: 'url(#child)' }, gradients: [base, { id: 'child', kind: 'linear', stops: [], href: 'base', x2: 0.5 } as Gradient] };
    const g = gradientOf(shape as never, 'url(#child)')!;
    expect(g.stops).toHaveLength(2);
    expect(g.x2).toBe(0.5);
  });

  it('a shape with the Gradient effect is painted with it (not its first colour)', () => {
    const engine = createEngine(builtins, { locals: true });
    const geo = engine.evaluateDocument({ version: 1, document: { width: 600, height: 600 }, objects: [
      { kind: 'shape', id: 'halo', name: 'Halo', shape: 'ellipse', params: { width: 560, height: 560, fill: true }, stack: [{ id: 'g', type: 'gradient', params: { kind: 'radial', from: '#fff1e6', to: '#ff5a1f', toOpacity: 0 } }] },
    ] } as unknown as SceneV1).geometry;
    const painter = createPainter();
    painter.update(geo, 1);
    const colour = (painter.group.children as unknown as { material: { colorNode?: unknown; colorWrite: boolean } }[]).filter((m) => m.material.colorWrite);
    expect(colour).toHaveLength(1);
    expect(colour[0]!.material.colorNode).toBeTruthy();
    painter.dispose();
  });
});
