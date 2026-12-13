import { describe, expect, it } from 'vitest';
import { adjustPixel, builtins, composeAdjust, createEngine, NO_ADJUST, type ImageAdjust, type SceneV1 } from '../src';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
type Step = { type: string; params?: Record<string, unknown>; enabled?: boolean };
const scene = (stack: Step[], kind: 'image' | 'shape' = 'image'): SceneV1 => ({
  version: 1,
  objects: [kind === 'image'
    ? { kind: 'object', id: 'img', name: 'Picture', stack: stack.map((s, i) => ({ id: `a${i}`, params: {}, ...s })), source: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><image href="${PNG}" width="10" height="10"/></svg>` }
    : { kind: 'shape', id: 'img', name: 'Box', shape: 'rectangle', params: {}, stack: stack.map((s, i) => ({ id: `a${i}`, params: {}, ...s })) }] as SceneV1['objects'],
});
/** The adjustment the stack leaves on the picture. */
const of = (stack: Step[]): ImageAdjust | undefined => createEngine(builtins).evaluateDocument(scene(stack)).geometry.shapes.find((s) => s.image)?.image?.adjust;
const steps = (...list: [string, Record<string, unknown>][]) => list.reduce<ImageAdjust>((a, [type, p]) => composeAdjust(a, type, p), NO_ADJUST);
const apply = (m: number[], c: [number, number, number]) => [0, 1, 2].map((r) => m[r * 4]! * c[0] + m[r * 4 + 1]! * c[1] + m[r * 4 + 2]! * c[2] + m[r * 4 + 3]!);

describe('Image adjustments', () => {
  it('are effects in Filters that change nothing when neutral, off, or on a drawing without a picture', () => {
    expect(of([])).toBeUndefined();
    expect(of([{ type: 'brightness', params: { amount: 0 } }, { type: 'gamma', params: { gamma: 1 } }, { type: 'hue', params: { angle: 0 } }])).toBeUndefined();
    expect(of([{ type: 'saturation', enabled: false }])).toBeUndefined();
    const box = createEngine(builtins).evaluateDocument(scene([{ type: 'saturation' }], 'shape')).geometry.shapes[0]!;
    expect(box.image ?? box.imageFill).toBeUndefined();
  });
  it('invert, desaturate and brighten as CSS filters do', () => {
    expect(apply(steps(['invert', { amount: 1 }]).matrix, [0.2, 0.5, 1])).toEqual([0.8, 0.5, 0].map((v) => expect.closeTo(v, 6)));
    const [r, g, b] = apply(of([{ type: 'saturation', params: { amount: -1 } }])!.matrix, [1, 0, 0]);
    expect(r).toBeCloseTo(g!, 6);
    expect(g).toBeCloseTo(b!, 6);
    expect(apply(steps(['brightness', { amount: 0.5 }]).matrix, [0.4, 0.4, 0.4])[0]).toBeCloseTo(0.6, 6);
  });
  it('colorize the picture in one colour, as light as it was', () => {
    const m = steps(['colorize', { amount: 1, color: '#ff8000' }]).matrix;
    const grey = apply(m, [0.5, 0.5, 0.5]);
    expect(grey[0]).toBeCloseTo(1, 6);
    expect(grey[1]).toBeCloseTo(0.502, 2);
    expect(grey[2]).toBeCloseTo(0, 6);
    expect(apply(m, [0, 0, 0])).toEqual([0, 0, 0]);
  });
  it('stretch Levels, posterize and threshold as they are drawn', () => {
    expect(adjustPixel(steps(['levels', { black: 0.2, white: 0.6 }]), 0.2, 0.4, 0.6)).toEqual([0, 0.5, 1].map((v) => expect.closeTo(v, 6)));
    expect(adjustPixel(steps(['posterize', { levels: 2 }]), 0.3, 0.7, 0.5)).toEqual([0, 1, 1]);
    expect(adjustPixel(steps(['threshold', { level: 0.5 }]), 0.9, 0.9, 0.9)).toEqual([1, 1, 1]);
    expect(adjustPixel(steps(['threshold', { level: 0.5 }]), 0.1, 0.2, 0.1)).toEqual([0, 0, 0]);
    // Posterize acts at its default too; Shadows lifts the dark tones and leaves black and white.
    expect(of([{ type: 'posterize' }])!.posterize).toBe(4);
    const lifted = steps(['shadows', { amount: 1 }]);
    expect(adjustPixel(lifted, 0.25, 0, 1)[0]).toBeGreaterThan(0.3);
    expect(adjustPixel(lifted, 0.25, 0, 1).slice(1)).toEqual([0, 1]);
  });
  it('apply in the stack\'s order, two of a kind adding up', () => {
    const a = apply(of([{ type: 'invert', params: { amount: 1 } }, { type: 'brightness', params: { amount: -0.5 } }])!.matrix, [1, 1, 1])[0];
    const b = apply(of([{ type: 'brightness', params: { amount: -0.5 } }, { type: 'invert', params: { amount: 1 } }])!.matrix, [1, 1, 1])[0];
    expect(a).toBeCloseTo(0, 6);
    expect(b).toBeCloseTo(0.5, 6);
    expect(steps(['gamma', { gamma: 2 }], ['gamma', { gamma: 1.5 }]).gamma).toBeCloseTo(3, 6);
  });
  it('draw the image through a colour matrix in SVG, formulas included', () => {
    const svg = createEngine(builtins).toSVG(scene([{ type: 'gamma', params: { gamma: 2 } }, { type: 'saturation', params: { amount: { $expr: '0 - 1', fallback: 0 } } }]));
    expect(svg).toContain('<feColorMatrix type="matrix"');
    expect(svg).toContain('<feFuncR type="table"');
    expect(svg).toMatch(/<image [^>]*filter="url\(#sv-adj-0\)"/);
    expect(createEngine(builtins).toSVG(scene([]))).not.toContain('sv-adj');
  });
});
