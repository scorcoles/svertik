// The thumbnails of Texture's patterns (PatternGallery): a square of each, in the effect's own colours and values.
import { TEXTURE_PATTERNS, isNumericExpression, type SceneV1 } from '@svertik/engine';

export type TexturePattern = (typeof TEXTURE_PATTERNS)[number];

/** The square's side, px of its scene. */
export const PATTERN_SIDE = 100;

/** How large each pattern is drawn in that square (px a cell), whatever Size the effect has: so it can be told at a glance. */
const CELL: Record<TexturePattern, number> = {
  checker: 25, noise: 34, voronoi: 28, stripes: 20, rings: 20, contours: 14, dots: 20, smoke: 45, marble: 45, wood: 45, strata: 60,
  caustics: 34, glitter: 9, bubbles: 28, custom: 30,
};

/** What a thumbnail takes from the effect: its colours and what shapes each pattern, not where or how large it lies. */
export const PATTERN_VALUES = ['colors', 'formula', 'source', 'levels', 'lines', 'detail', 'stretch', 'contrast', 'amount', 'jitter', 'seed'] as const;

/** A formula can't be followed here (it may read the element, the object…): its fallback stands for it. */
const plain = (value: unknown): unknown => (isNumericExpression(value) ? value.fallback : value);

/** The scene of `pattern`'s thumbnail with the effect's `values`, `evolution` into its movement. */
export function patternScene(pattern: TexturePattern, values: Record<string, unknown>, evolution = 0): SceneV1 {
  const params: Record<string, unknown> = {};
  for (const name of PATTERN_VALUES) if (values[name] !== undefined) params[name] = plain(values[name]);
  // (Voronoi's edges as wide as they look at that size, not at the effect's.)
  if (pattern === 'voronoi') params.edge = 2;
  return {
    version: 1,
    objects: [{
      kind: 'shape', id: 'pattern', name: 'Pattern', shape: 'rectangle', params: { width: PATTERN_SIDE, height: PATTERN_SIDE, fill: true, fillColor: '#808080' },
      stack: [{ id: 'texture', type: 'texture', params: { ...params, pattern, size: CELL[pattern], evolution } }],
    }],
  } as unknown as SceneV1;
}
