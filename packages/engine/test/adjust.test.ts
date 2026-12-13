import { describe, expect, it } from 'vitest';
import { adjustPixel, builtins, createEngine, imageAdjust, validateScene, type SceneV1 } from '../src';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const scene = (adjust?: Record<string, unknown>): SceneV1 => ({
  version: 1,
  objects: [{ kind: 'object', id: 'img', name: 'Picture', stack: [], source: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><image href="${PNG}" width="10" height="10"/></svg>`, ...(adjust ? { adjust } : {}) } as SceneV1['objects'][number]],
});
const apply = (m: number[], c: [number, number, number]) => [0, 1, 2].map((r) => m[r * 4]! * c[0] + m[r * 4 + 1]! * c[1] + m[r * 4 + 2]! * c[2] + m[r * 4 + 3]!);

describe('Image adjustments', () => {
  it('change nothing when neutral or absent', () => {
    expect(imageAdjust(undefined)).toBeNull();
    expect(imageAdjust({ brightness: 0, gamma: 1, hue: 0 })).toBeNull();
  });
  it('invert, desaturate and brighten as CSS filters do', () => {
    expect(apply(imageAdjust({ invert: 1 })!.matrix, [0.2, 0.5, 1])).toEqual([0.8, 0.5, 0].map((v) => expect.closeTo(v, 6)));
    const [r, g, b] = apply(imageAdjust({ saturation: -1 })!.matrix, [1, 0, 0]);
    expect(r).toBeCloseTo(g!, 6);
    expect(g).toBeCloseTo(b!, 6);
    expect(apply(imageAdjust({ brightness: 0.5 })!.matrix, [0.4, 0.4, 0.4])[0]).toBeCloseTo(0.6, 6);
  });
  it('colorize the picture in one colour, as light as it was', () => {
    const m = imageAdjust({ colorize: 1, colorizeColor: '#ff8000' })!.matrix;
    const grey = apply(m, [0.5, 0.5, 0.5]);
    expect(grey[0]).toBeCloseTo(1, 6);
    expect(grey[1]).toBeCloseTo(0.502, 2);
    expect(grey[2]).toBeCloseTo(0, 6);
    expect(apply(m, [0, 0, 0])).toEqual([0, 0, 0]);
  });
  it('stretch Levels, posterize and threshold as they are drawn', () => {
    const levels = imageAdjust({ levels: 0.2, levelsWhite: 0.6 })!;
    expect(adjustPixel(levels, 0.2, 0.4, 0.6)).toEqual([0, 0.5, 1].map((v) => expect.closeTo(v, 6)));
    expect(adjustPixel(imageAdjust({ posterize: 2 })!, 0.3, 0.7, 0.5)).toEqual([0, 1, 1]);
    expect(adjustPixel(imageAdjust({ threshold: 0.5 })!, 0.9, 0.9, 0.9)).toEqual([1, 1, 1]);
    expect(adjustPixel(imageAdjust({ threshold: 0.5 })!, 0.1, 0.2, 0.1)).toEqual([0, 0, 0]);
    // Posterize and Threshold act at their default too; Shadows lifts the dark tones and leaves black and white.
    expect(imageAdjust({ posterize: 4 })).not.toBeNull();
    const lifted = imageAdjust({ shadows: 1 })!;
    expect(adjustPixel(lifted, 0.25, 0, 1)[0]).toBeGreaterThan(0.3);
    expect(adjustPixel(lifted, 0.25, 0, 1).slice(1)).toEqual([0, 1]);
  });
  it('apply in the order they were added', () => {
    const a = apply(imageAdjust({ invert: 1, brightness: -0.5 })!.matrix, [1, 1, 1])[0];
    const b = apply(imageAdjust({ brightness: -0.5, invert: 1 })!.matrix, [1, 1, 1])[0];
    expect(a).toBeCloseTo(0, 6);
    expect(b).toBeCloseTo(0.5, 6);
  });
  it('draw the image through a colour matrix in SVG, formulas included', () => {
    const svg = createEngine(builtins).toSVG(scene({ gamma: 2, saturation: { $expr: '0 - 1', fallback: 0 } }));
    expect(svg).toContain('<feColorMatrix type="matrix"');
    expect(svg).toContain('<feFuncR type="table"');
    expect(svg).toMatch(/<image [^>]*filter="url\(#sv-adj-0\)"/);
    expect(createEngine(builtins).toSVG(scene())).not.toContain('sv-adj');
  });
  it('warn about adjustments it does not know', () => {
    expect(validateScene(scene({ blur: 3 })).warnings.join(' ')).toContain('unknown adjustment "blur"');
  });
});
