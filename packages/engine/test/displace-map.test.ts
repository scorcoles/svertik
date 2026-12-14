import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, validateScene, type SceneV1 } from '../src';

const scene = (params: Record<string, unknown>): SceneV1 => ({
  version: 1,
  document: { width: 400, height: 300 },
  objects: [
    { kind: 'shape', id: 'logo', name: 'Logo', shape: 'rectangle', params: { width: 200, height: 100, fill: true, fillColor: '#ff0000' }, stack: [{ id: 'd', type: 'displace', params }] },
    { kind: 'shape', id: 'stripes', name: 'Stripes', shape: 'rectangle', visible: false, params: { width: 100, height: 300, fill: true, fillColor: '#ffffff' }, stack: [{ id: 'blur', type: 'blur', params: { amount: 4 } }], transform: { x: 50, y: 0 } },
  ],
} as unknown as SceneV1);

describe('Displace › Map › Object', () => {
  it('carries the other object, placed and under its own filters, and puts it in the SVG as a picture', () => {
    const s = scene({ from: 'object', source: 'stripes', amount: 40 });
    expect(validateScene(s).errors).toEqual([]);
    const { geometry } = createEngine(builtins).evaluateDocument(s);
    const def = geometry.filters!.logo!;
    const step = def.steps!.find((x) => x.type === 'displace')!;
    expect(step.map).toHaveLength(1);
    // In the document, where the hidden object is (x 0…100), with its Blur.
    const b = bounds({ viewBox: [0, 0, 0, 0], shapes: step.map! });
    expect(b.x).toBeCloseTo(0, 3);
    expect(b.width).toBeCloseTo(100, 3);
    expect(step.map![0]!.wrap).toContain('stripes');
    expect(geometry.filters!.stripes).toBeDefined();
    expect(def.markup).toContain('data:image/svg+xml');
    expect(def.markup).not.toContain('svertik-map:');
    expect(def.markup).toContain('feColorMatrix');
  });

  it('reads red and green straight, and without a map stays as the noise', () => {
    const rg = createEngine(builtins).evaluateDocument(scene({ from: 'object', source: 'stripes', read: 'red-green' })).geometry.filters!.logo!;
    expect(rg.markup).not.toContain('feColorMatrix');
    const noise = createEngine(builtins).evaluateDocument(scene({})).geometry.filters!.logo!;
    expect(noise.markup).toContain('feTurbulence');
    expect(noise.steps!.find((x) => x.type === 'displace')!.map).toBeUndefined();
  });
});
