import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '../src';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const scene = (gradient: Record<string, unknown>): SceneV1 => ({
  version: 1,
  objects: [
    { kind: 'object', id: 'photo', name: 'Photo', visible: false, source: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><image href="${PNG}" width="10" height="10"/></svg>`, stack: [] },
    { kind: 'shape', id: 'box', name: 'Box', shape: 'rectangle', params: { width: 100, height: 100, fill: true }, stack: [
      { id: 'fill', type: 'imagefill', params: { source: 'photo' } },
      { id: 'grad', type: 'gradient', params: gradient },
    ] },
  ],
} as unknown as SceneV1);
const shapesOf = (s: SceneV1) => createEngine(builtins).evaluateDocument(s).geometry.shapes.filter((x) => x.node === 'box');

describe('A paint laid on another (Blend)', () => {
  it('normal: the last one wins (a Gradient after an Image Fill shows the gradient)', () => {
    const [only, ...rest] = shapesOf(scene({}));
    expect(rest).toHaveLength(0);
    expect(only!.imageFill).toBeUndefined();
    expect(only!.style.fill).toMatch(/^url\(#/);
  });
  it('another blend: the picture, and over it the gradient alone, blending with it', () => {
    const [under, over] = shapesOf(scene({ blend: 'multiply' }));
    expect(under!.imageFill?.href).toBe(PNG);
    expect(under!.style['mix-blend-mode']).toBeUndefined();
    expect(over!.imageFill).toBeUndefined();
    expect(over!.style.fill).toMatch(/^url\(#/);
    expect(over!.style.stroke).toBe('none');
    expect(over!.style['mix-blend-mode']).toBe('multiply');
  });
  it('an opacity below 100 %: laid over at that opacity, what was there showing through (normal too)', () => {
    const [under, over] = shapesOf(scene({ opacity: 0.4 }));
    expect(under!.imageFill?.href).toBe(PNG);
    expect(over!.imageFill).toBeUndefined();
    expect(Number(over!.style.opacity)).toBeCloseTo(0.4, 6);
    expect(over!.style['mix-blend-mode']).toBeUndefined();
    expect(shapesOf(scene({ opacity: 0 }))).toHaveLength(1);
  });
});
