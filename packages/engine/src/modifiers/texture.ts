import { repaintedSolid } from '../liquid3d';
import { bakedOf } from '../solidmesh';
import { asFaces } from '../solidshape';
import { parseExpression, PIXEL_FIELDS } from '../expression';
import { TEXTURE_PATTERNS } from '../geometry';
import { IDENTITY, multiply } from '../matrix';
import { defineModifier } from '../modifier';
import type { Shape } from '../geometry';
import { blendParam, laid, paintOpacityParam } from './laid';

const PATTERNS = TEXTURE_PATTERNS;
/** The patterns made of a value that runs across the colours (Contrast steepens it). */
const RAMPS = ['noise', 'smoke', 'marble', 'wood', 'strata', 'bubbles', 'custom'] as const;

/**
 * Texture: a procedural pattern painted inside every filled path, worked out per pixel by svertikGL (Checker, Noise,
 * Voronoi, Stripes, Rings, Contours, Dots, Smoke, Marble, Wood, Strata, Caustics, Glitter, or Custom: a formula of your own), in the
 * colours of its list. Warp bends any of them with noise; Evolution makes them move. Local: in the drawing's own frame, so it goes along with each shape
 * (each Clone copy its own); World: in document coordinates, one pattern the shapes are windows on. SVG and other
 * exports draw the fill colour instead. Through, on a solid: the pattern in space, its surface a cut through it.
 */
export const texture = defineModifier({
  type: 'texture',
  label: 'Texture',
  kind: 'style',
  params: {
    pattern: { type: 'enum', default: 'voronoi', options: PATTERNS, label: 'Pattern', animatable: false },
    mapping: { type: 'enum', default: 'local', options: ['local', 'world'] as const, label: 'Mapping', animatable: false },
    through: { type: 'boolean', default: false, label: 'Through', animatable: false, in3d: 'solid' },
    colors: { type: 'palette', default: ['#111114', '#ff5a36', '#f3ece0', '#09fdd1'], label: 'Colors', animatable: false },
    size: { type: 'number', default: 40, min: 1, max: 600, step: 1, unit: 'px', label: 'Size', group: 'Transform', sliderCurve: 'quadratic' },
    rotation: { type: 'angle', default: 0, label: 'Rotation', group: 'Transform' },
    offset: { type: 'point', default: [0, 0], unit: 'px', step: 1, label: 'Offset', group: 'Transform', handle: false, reset: true },
    formula: { type: 'text', default: '0.5 + 0.5 * sin(pixel.x * 6 + noise2(pixel.x, pixel.y, pixel.t) * 3)', label: 'Formula', code: 'formula', showIf: { pattern: ['custom'] } },
    source: { type: 'enum', default: 'distance', options: ['distance', 'inflate'] as const, label: 'Source', animatable: false, showIf: { pattern: ['contours'] } },
    levels: { type: 'number', default: 0, min: 0, max: 64, step: 1, label: 'Levels', showIf: { pattern: ['contours'] } },
    lines: { type: 'number', default: 24, min: 1, max: 200, step: 1, label: 'Lines', showIf: { pattern: ['strata'] } },
    detail: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Detail', showIf: { pattern: ['strata'] } },
    stretch: { type: 'number', display: 'percent', default: 0.65, min: 0, max: 1, step: 0.01, label: 'Stretch', showIf: { pattern: ['strata'] } },
    contrast: { type: 'number', default: 1, min: 0, max: 4, step: 0.01, label: 'Contrast', showIf: { pattern: [...RAMPS] } },
    amount: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Amount', showIf: { pattern: ['stripes', 'rings', 'contours', 'dots', 'caustics', 'glitter'] } },
    jitter: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Jitter', showIf: { pattern: ['voronoi', 'caustics', 'bubbles'] } },
    edge: { type: 'number', default: 2, min: 0, max: 100, step: 0.1, unit: 'px', label: 'Edge', showIf: { pattern: ['voronoi'] } },
    evolution: { type: 'number', default: 0, step: 0.01, label: 'Evolution', rate: 0.3 },
    copyStep: { type: 'number', default: 0, step: 0.001, label: 'Per copy' },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, label: 'Seed' },
    warp: { type: 'number', default: 0, min: 0, max: 4, step: 0.01, label: 'Warp', group: 'Warp' },
    warpScale: { type: 'number', default: 0.5, min: 0.02, max: 8, step: 0.01, label: 'Warp size', group: 'Warp' },
    blend: blendParam,
    opacity: paintOpacityParam,
  },
  apply(geo, p, ctx) {
    const colors = p.colors.filter((c: string) => /^#[0-9a-f]{6}$/i.test(c));
    if (!colors.length) return geo;
    const fill = {
      pattern: p.pattern as (typeof PATTERNS)[number],
      mapping: p.mapping as 'local' | 'world',
      size: Math.max(1e-3, p.size), rotation: p.rotation, offset: [Number(p.offset[0]) || 0, Number(p.offset[1]) || 0] as [number, number],
      colors, seed: p.seed, evolution: p.evolution, contrast: p.contrast, jitter: p.jitter, edge: Math.max(0, p.edge),
      ...(p.pattern === 'contours' ? {
        source: p.source as 'distance' | 'inflate', levels: Math.max(0, Math.round(p.levels)),
      } : {}),
      ...(p.pattern === 'strata' ? { lines: Math.max(0, p.lines), detail: Math.min(1, Math.max(0, p.detail)), stretch: Math.min(1, Math.max(0, p.stretch)) } : {}),
      amount: Math.min(1, Math.max(0, p.amount)), warp: Math.max(0, p.warp), warpScale: Math.max(0.02, p.warpScale),
      // A formula that doesn't read as one paints like Noise would at its middle (the shader gets none).
      ...(p.pattern === 'custom' && validFormula(p.formula) ? { formula: String(p.formula) } : {}),
    };
    // On a solid it is on the solid itself, which stays one for what follows (a Clone 3D, a 3D camera).
    const solid = geo.solid3d?.shapes === geo.shapes ? geo.solid3d : undefined;
    if (solid && fill.mapping === 'local' && (!p.blend || p.blend === 'normal') && p.opacity >= 1) {
      // (Through: at the points it has here, whatever is done to it after; Contours follow an outline, there is none inside.)
      const own = { ...fill, ...(p.copyStep ? { copyStep: p.copyStep } : {}), ...(p.through && fill.pattern !== 'contours' ? { through: bakedOf(solid.body ?? solid.faces) + (solid.bends?.length ?? 0) } : {}) };
      return repaintedSolid(geo, solid, ctx.light, ({ imageFill: _i, liquid: _l, ...base }) => ({ ...base, texture: own }), undefined, `texture${JSON.stringify(own)}`);
    }
    // Per copy: each copy (element) of a Clone or an Echo further into the pattern's evolution than the one before.
    const { copyStep } = p, places = new Map<number, number>();
    if (copyStep) [...new Set(asFaces(geo).shapes.flatMap((shape) => shape.clone ?? []))].sort((a, b) => a - b).forEach((key, i) => places.set(key, i));
    const fills = new Map<number, typeof fill>();
    const fillOf = (shape: Shape) => {
      if (!copyStep) return fill;
      // (A shape that stands for all the copies: the renderer takes each one's step.)
      if (shape.batch) return { ...fill, copyStep };
      const place = shape.clone === undefined ? 0 : places.get(shape.clone)!;
      let own = fills.get(place);
      if (!own) fills.set(place, (own = { ...fill, evolution: fill.evolution + place * copyStep }));
      return own;
    };
    const shapes = asFaces(geo).shapes.flatMap((shape): Shape[] => {
      if ((shape.style.fill ?? 'black') === 'none') return [shape];
      // A Clone copy's placement becomes the pattern's frame (as Image Fill does): local follows each copy.
      const { materialTransform, ...painted } = shape;
      return laid(shape, {
        ...painted,
        ...(materialTransform ? { patternTransform: multiply(materialTransform, shape.patternTransform ?? IDENTITY) } : {}),
        texture: fillOf(shape),
      }, p.blend, 'texture', 'fill', p.opacity);
    });
    return { viewBox: geo.viewBox, shapes };
  },
});

/** Whether `source` is a formula the GPU can paint per pixel (it reads only pixel.x, y, r, a, t, d, pi and e). */
export function validFormula(source: unknown): boolean {
  if (typeof source !== 'string' || !source.trim()) return false;
  try {
    const known = new Set(['pi', 'e', ...PIXEL_FIELDS.map((key) => `pixel.${key}`)]);
    const walk = (tree: ReturnType<typeof parseExpression>): boolean =>
      tree.kind === 'number' ? true
        : tree.kind === 'variable' ? known.has(tree.name)
        : tree.kind === 'unary' ? walk(tree.value)
        : tree.kind === 'binary' ? walk(tree.left) && walk(tree.right)
        : tree.kind === 'call' ? tree.args.every(walk)
        : false;
    return walk(parseExpression(source));
  } catch {
    return false;
  }
}
