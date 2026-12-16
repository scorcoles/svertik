import { describe, expect, it } from 'vitest';
import { TEXTURE_PATTERNS, createEngine } from '@svertik/engine';
import { builtins } from './effects';
import { patternScene } from './pattern-thumb';

describe('the thumbnails of Texture\'s patterns', () => {
  it('paint each pattern in the effect\'s colours, at a size of their own', () => {
    for (const pattern of TEXTURE_PATTERNS) {
      const { texture } = createEngine(builtins).evaluateDocument(patternScene(pattern, { colors: ['#112233', '#445566'], size: 600, seed: 5 })).geometry.shapes[0]!;
      expect(texture).toMatchObject({ pattern, colors: ['#112233', '#445566'], seed: 5 });
      expect(texture!.size).toBeLessThanOrEqual(60);
    }
  });
  it('take a formula\'s fallback', () => {
    const { texture } = createEngine(builtins).evaluateDocument(patternScene('strata', { lines: { $expr: 'element.index', fallback: 12 } })).geometry.shapes[0]!;
    expect(texture!.lines).toBe(12);
  });
});
