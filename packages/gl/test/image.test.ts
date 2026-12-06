import { describe, expect, it } from 'vitest';
import { apply, type Mat, type Shape } from '@svertik/engine';
import { imagePlace } from '../src/image';

const rect = (x: number, y: number, w: number, h: number): Shape['subpaths'] => {
  const line = (p: [number, number], q: [number, number]) => ({ c1: p, c2: q, p: q });
  const a: [number, number] = [x, y], b: [number, number] = [x + w, y], c: [number, number] = [x + w, y + h], d: [number, number] = [x, y + h];
  return [{ start: a, segs: [line(a, b), line(b, c), line(c, d), line(d, a)], closed: true }];
};

describe('svertikGL images', () => {
  it('an image object: the picture on its footprint, wherever the engine left it', () => {
    const shape = { subpaths: rect(10, 20, 200, 100), style: {}, image: { href: 'x', width: 200, height: 100, preserveAspectRatio: 'none' } } as unknown as Shape;
    const place = imagePlace(shape, 640, 480)!;
    expect(apply(place, [0, 0])).toEqual([10, 20]);
    expect(apply(place, [1, 1])).toEqual([210, 120]);
  });

  it('an image inside a shape: cover fills the frame, contain fits in it, stretch takes its sides; then the material\'s matrix', () => {
    const fill = (fit: 'cover' | 'contain' | 'stretch', extra = {}) => ({ subpaths: rect(0, 0, 100, 100), style: {}, imageFill: { href: 'x', x: 0, y: 0, width: 100, height: 100, sourceWidth: 200, sourceHeight: 100, fit, scale: 1, position: [0.5, 0.5], background: '#000000' }, ...extra } as unknown as Shape);
    const corners = (m: Mat) => [apply(m, [0, 0]), apply(m, [1, 1])];
    expect(corners(imagePlace(fill('cover'), 200, 100)!)).toEqual([[-50, 0], [150, 100]]);
    expect(corners(imagePlace(fill('contain'), 200, 100)!)).toEqual([[0, 25], [100, 75]]);
    expect(corners(imagePlace(fill('stretch'), 200, 100)!)).toEqual([[0, 0], [100, 100]]);
    expect(corners(imagePlace(fill('stretch', { patternTransform: [1, 0, 0, 1, 30, 40] }), 200, 100)!)).toEqual([[30, 40], [130, 140]]);
    expect(imagePlace(fill('cover'), 0, 0)).toBeNull();
  });
});
