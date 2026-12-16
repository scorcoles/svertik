import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '@svertik/engine';
import { textureUniforms, updateTexture } from '../src/texture';

const fillOf = (params: Record<string, unknown>) => {
  const scene = { version: 1, objects: [{ kind: 'shape', id: 'r', name: 'R', shape: 'rectangle', params: { width: 100, height: 100, fill: true }, stack: [{ id: 't', type: 'texture', params }] }] } as unknown as SceneV1;
  return createEngine(builtins).evaluateDocument(scene).geometry.shapes[0]!.texture!;
};

describe('Texture › Strata', () => {
  it('takes Lines, Detail and Stretch to the shader', () => {
    const u = textureUniforms();
    updateTexture(u, fillOf({ pattern: 'strata', lines: 40, detail: 0.2, stretch: 0.9 }));
    expect(u.strata.value.toArray()).toEqual([40, 0.2, 0.9]);
  });
  it('other patterns carry none of them', () => {
    expect(fillOf({ pattern: 'marble' })).not.toHaveProperty('lines');
  });
});
