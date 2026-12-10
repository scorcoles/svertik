import { IDENTITY, multiply } from '../matrix';
import { defineModifier } from '../modifier';

const PATTERNS = ['checker', 'noise', 'voronoi'] as const;

/**
 * Texture: a procedural pattern painted inside every filled path, worked out per pixel by svertikGL (Checker,
 * Noise, Voronoi), in the colours of its list. Local: in the drawing's own frame, so it goes along with each shape
 * (each Clone copy its own); World: in document coordinates, one pattern the shapes are windows on. SVG and other
 * exports draw the fill colour instead.
 */
export const texture = defineModifier({
  type: 'texture',
  label: 'Texture',
  kind: 'style',
  params: {
    pattern: { type: 'enum', default: 'voronoi', options: PATTERNS, label: 'Pattern', animatable: false },
    mapping: { type: 'enum', default: 'local', options: ['local', 'world'] as const, label: 'Mapping', animatable: false },
    colors: { type: 'palette', default: ['#111114', '#ff5a36', '#f3ece0', '#09fdd1'], label: 'Colors', animatable: false },
    size: { type: 'number', default: 40, min: 1, max: 2000, step: 1, unit: 'px', label: 'Size', group: 'Transform' },
    rotation: { type: 'angle', default: 0, label: 'Rotation', group: 'Transform' },
    offsetX: { type: 'number', default: 0, step: 1, unit: 'px', label: 'Offset X', group: 'Transform' },
    offsetY: { type: 'number', default: 0, step: 1, unit: 'px', label: 'Offset Y', group: 'Transform' },
    contrast: { type: 'number', default: 1, min: 0, max: 4, step: 0.01, label: 'Contrast', showIf: { pattern: ['noise'] } },
    jitter: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Jitter', showIf: { pattern: ['voronoi'] } },
    edge: { type: 'number', default: 2, min: 0, max: 100, step: 0.1, unit: 'px', label: 'Edge', showIf: { pattern: ['voronoi'] } },
    evolution: { type: 'number', default: 0, step: 0.01, label: 'Evolution', showIf: { pattern: ['noise', 'voronoi'] } },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, label: 'Seed', showIf: { pattern: ['noise', 'voronoi'] } },
  },
  apply(geo, p) {
    const colors = p.colors.filter((c: string) => /^#[0-9a-f]{6}$/i.test(c));
    if (!colors.length) return geo;
    const fill = {
      pattern: p.pattern as (typeof PATTERNS)[number],
      mapping: p.mapping as 'local' | 'world',
      size: Math.max(1e-3, p.size), rotation: p.rotation, offset: [p.offsetX, p.offsetY] as [number, number],
      colors, seed: p.seed, evolution: p.evolution, contrast: p.contrast, jitter: p.jitter, edge: Math.max(0, p.edge),
    };
    const shapes = geo.shapes.map((shape) => {
      if ((shape.style.fill ?? 'black') === 'none') return shape;
      // A Clone copy's placement becomes the pattern's frame (as Image Fill does): local follows each copy.
      const { materialTransform, ...painted } = shape;
      return {
        ...painted,
        ...(materialTransform ? { patternTransform: multiply(materialTransform, shape.patternTransform ?? IDENTITY) } : {}),
        texture: fill,
      };
    });
    return { viewBox: geo.viewBox, shapes };
  },
});
