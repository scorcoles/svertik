import { describe, expect, it } from 'vitest';
import { builtins, createEngine, menuOf, validateScene, type SceneV1 } from '../src';

const draw = (type: string, params: Record<string, unknown>) => {
  const scene: SceneV1 = { version: 1, objects: [
    { kind: 'shape', id: 'a', name: 'Shape', shape: 'rectangle', params: { width: 100, height: 80 }, stack: [{ id: 'fx', type, params }] },
  ] };
  expect(validateScene(scene).errors).toEqual([]);
  return createEngine(builtins).evaluateDocument(scene).geometry.filters!.a!;
};

describe('Scrape and Pixel Sorting', () => {
  it('extends the region on both sides and moves the sampling line along the chosen angle', () => {
    const f = draw('scrape', { angle: 90, amount: 20, offset: 10, both: true });
    expect(f.region).toEqual([-72, -62, 144, 124]);
    expect(decodeURIComponent(f.markup)).toContain('x1="72" y1="52" x2="72" y2="92"');
    expect(f.markup).toContain('scale="40"');
    expect(f.steps![0]!.center).toEqual([0, 0]);
  });
  it('leaves the picture alone at zero', () => {
    expect(draw('scrape', { amount: 0 }).markup).not.toContain('feDisplacementMap');
  });
  it('keeps the original in SVG and carries sorting and area controls to GL', () => {
    const params = { channel: 'red', reverse: true, direction: 45, area: 'band', angle: 75, low: 0.1, high: 0.9, length: 8, stride: 3 };
    const f = draw('pixelsorting', params);
    expect(menuOf({ type: 'pixelsorting' })).toBe('GL');
    expect(f.markup).toContain('feOffset');
    expect(f.steps![0]!.params).toMatchObject(params);
  });
});
