// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '@svertik/engine';
import { eachBatchOf } from '../src/each';
import { glModifiers } from '../src/modifiers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const scene = (stack: { type: string; params: Record<string, unknown> }[]): SceneV1 => ({
  version: 1,
  objects: [{ kind: 'object', id: 'photo', name: 'Photo', source: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60"><image href="${PNG}" width="100" height="60"/></svg>`, stack: stack.map((s, i) => ({ id: `m${i}`, ...s })) }],
} as unknown as SceneV1);

describe('Deformers on an image', () => {
  it('bend its picture on the GPU: a batch of one, the picture its fill, the warps on it (adjustments before and after too)', () => {
    const stack = [{ type: 'saturation', params: { amount: -1 } }, { type: 'twist', params: { angle: 90 } }, { type: 'invert', params: { amount: 1 } }];
    const shape = createEngine(glModifiers(builtins), { locals: true }).evaluateDocument(scene(stack)).geometry.shapes[0]!;
    const batch = eachBatchOf(shape)!;
    expect(batch.warps!.map((warp) => warp.type)).toEqual(['twist']);
    expect(shape.image).toBeUndefined();
    expect(shape.imageFill).toMatchObject({ href: PNG, width: 100, height: 60, mapping: 'local', fromImage: true });
    // Grey, then inverted: both steps on the picture.
    const m = shape.imageFill!.adjust!.matrix;
    expect(m[3]).toBeCloseTo(1, 6);
    expect(m[0]).toBeCloseTo(-0.213, 3);
  });
  it('without the GPU, keep the picture on the bent outline\'s corners', () => {
    const svg = createEngine(builtins).toSVG(scene([{ type: 'taper', params: {} }]));
    const m = /<image [^>]*transform="matrix\(([^)]+)\)"/.exec(svg)![1]!.split(' ').map(Number);
    expect(m.every(Number.isFinite)).toBe(true);
    // (Still about its size: 100 × 60 px of picture over 100 × 60 px of drawing, give or take the taper.)
    expect(Math.abs(m[0]!)).toBeGreaterThan(0.5);
    expect(Math.abs(m[3]!)).toBeGreaterThan(0.5);
  });
});
