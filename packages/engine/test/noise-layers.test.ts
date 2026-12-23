import { describe, expect, it } from 'vitest';
import { builtins, createEngine, layeredNoise2D, noise2D, type SceneV1 } from '../src';

const scene = (stack: unknown[]): SceneV1 => ({ version: 1, document: { width: 400, height: 300 }, objects: [{ kind: 'shape', id: 'o', name: 'O', shape: 'rectangle', params: { width: 200, height: 100, fill: true }, stack }] } as unknown as SceneV1);
const path = (params: Record<string, unknown>) => createEngine(builtins).evaluateDocument(scene([{ id: 'n', type: 'noise', params }])).geometry.shapes[0]!.subpaths[0]!;
const filter = (params: Record<string, unknown>) => createEngine(builtins).evaluateDocument(scene([{ id: 'd', type: 'displace', params }])).geometry.filters!.o!.markup;

describe('Noise › Layers on a flat drawing', () => {
  it('one layer is the noise alone, more add finer noise over it', () => {
    expect(layeredNoise2D(3, 1)).toBe(noise2D(3));
    const n = noise2D(3);
    expect(layeredNoise2D(3, 2)(1.3, 2.7)).toBeCloseTo(n(1.3, 2.7) + n(2.6 + 17.3, 5.4 + 31.7) / 2, 12);
    expect(path({ amount: 0.05, layers: 1 })).toEqual(path({ amount: 0.05 }));
    expect(path({ amount: 0.05, layers: 4 })).not.toEqual(path({ amount: 0.05 }));
  });
});

describe('Displace › Evolution', () => {
  it('is the same noise at every whole number, and another in between', () => {
    expect(filter({ evolution: 0 })).toBe(filter({}));
    expect(filter({ evolution: 3 })).toBe(filter({}));
    expect(filter({ evolution: 0.3 })).toContain('feComposite');
    expect(filter({ evolution: 1.25 })).toBe(filter({ evolution: 0.25 }));
  });
});
