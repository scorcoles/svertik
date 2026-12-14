import { it, expect } from 'vitest';
import { patternSample, textureUniforms } from '../src/texture';
import { vec2, uniform } from 'three/tsl';
import { Vector2 } from 'three';
it('Texture › Contours builds its shader graph (source, levels, stack, shadow, fade)', () => {
  const u = textureUniforms();
  const p = uniform(new Vector2(1, 2));
  for (const source of ['distance', 'inflate']) {
    const r = patternSample({ pattern: 'contours', source } as any, u, vec2(p));
    expect(r.colour).toBeTruthy();
    expect(r.height).toBeTruthy();
  }
});
