import type { MarbleFill, TextureFill } from '../geometry';
import { pouredSolid } from '../liquid3d';
import { defineModifier, fromFraction } from '../modifier';

/**
 * Marble: the drawing's fill becomes inks of Colors in a liquid held inside its outline, worked out on the GPU
 * (svertikGL) from frame to frame. The liquid is stirred by slow eddies (Speed, Eddy size, Change) that Vorticity
 * keeps turning; Drops a second of the inks fall in, Drop size across, and spread. Detail darkens the threads where
 * inks meet; Shine lights the surface as wet. Resolution: cells across. Start is how the inks lie before anything
 * stirs them: poured, or one of Texture's patterns (stripes, rings…) in the same Colors. Stir: everywhere at once, or
 * from a Point, out to Radius and from there Spread px further each second. Without the GPU, the first colour. On a
 * solid (a 3D shape, Extrude, Revolve, Polyhedron) the liquid runs over its surface, laid out flat, and takes its light.
 */
const STARTS = ['poured', 'checker', 'noise', 'voronoi', 'stripes', 'rings', 'contours', 'dots', 'smoke', 'marble', 'wood', 'caustics', 'bubbles'] as const;
const LAID = STARTS.slice(1), CUT = ['voronoi', 'stripes', 'rings', 'contours', 'dots', 'caustics'];

export const marble = defineModifier({
  type: 'marble',
  label: 'Marble',
  kind: 'deformer',
  params: {
    colors: { type: 'palette', default: ['#ffd21f', '#ff6a1a', '#e3170f', '#22d65e', '#1f6bff'], label: 'Colors', animatable: false },
    start: { type: 'enum', default: 'poured', options: STARTS, label: 'Pattern', animatable: false, group: 'Start' },
    startSize: { type: 'number', default: 40, min: 1, max: 600, step: 1, unit: 'px', label: 'Size', sliderCurve: 'quadratic', group: 'Start', showIf: { start: LAID } },
    startAmount: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Amount', group: 'Start', showIf: { start: CUT } },
    startAngle: { type: 'angle', default: 0, label: 'Angle', group: 'Start', showIf: { start: LAID } },
    startOffset: { type: 'point', default: [0, 0], unit: 'px', step: 1, label: 'Offset', handle: false, reset: true, group: 'Start', showIf: { start: LAID } },
    stir: { type: 'enum', default: 'everywhere', options: ['everywhere', 'point'] as const, label: 'From', animatable: false, group: 'Stir' },
    stirPoint: { type: 'point', default: [0.5, 0.5], unit: 'fraction', label: 'Point', group: 'Stir', showIf: { stir: ['point'] } },
    stirRadius: { type: 'number', default: 150, min: 1, max: 4000, step: 1, unit: 'px', label: 'Radius', sliderCurve: 'quadratic', group: 'Stir', ramp: false, showIf: { stir: ['point'] } },
    stirSpread: { type: 'number', default: 60, min: 0, max: 2000, step: 1, unit: 'px/s', label: 'Spread', sliderCurve: 'quadratic', group: 'Stir', ramp: false, showIf: { stir: ['point'] } },
    speed: { type: 'number', default: 80, min: 0, max: 1000, step: 1, unit: 'px/s', label: 'Speed', sliderCurve: 'quadratic' },
    eddy: { type: 'number', default: 160, min: 4, max: 2000, step: 1, unit: 'px', label: 'Eddy size', sliderCurve: 'quadratic', ramp: false },
    change: { type: 'number', default: 0.15, min: 0, max: 3, step: 0.01, unit: '1/s', label: 'Change', ramp: false },
    vorticity: { type: 'number', default: 1.5, min: 0, max: 6, step: 0.01, label: 'Vorticity', ramp: false },
    drops: { type: 'number', default: 0.6, min: 0, max: 20, step: 0.05, unit: '/s', label: 'Drops', ramp: false, group: 'Drops' },
    dropSize: { type: 'number', default: 50, min: 1, max: 1000, step: 1, unit: 'px', label: 'Drop size', ramp: false, group: 'Drops' },
    detail: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Detail', ramp: false, group: 'Look' },
    shine: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Shine', ramp: false, group: 'Look' },
    resolution: { type: 'number', default: 384, min: 64, max: 1024, step: 1, label: 'Resolution', ramp: false, animatable: false, group: 'Look' },
    time: { type: 'number', default: 0, defaultExpr: 'scene.time', min: 0, step: 0.01, label: 'Time (s)' },
    seed: { type: 'seed', default: 1, label: 'Seed' },
  },
  apply(geo, p, ctx) {
    const fill = geo.shapes.length ? marbleFill(p, (q) => fromFraction(ctx.bounds, q)) : null;
    if (!fill) return geo;
    // (On a solid its faces keep their light, and it is still one for what follows.)
    const solid = geo.solid3d?.shapes === geo.shapes ? geo.solid3d : undefined;
    if (solid) return pouredSolid(geo, solid, fill.colors[0]!, ctx.light);
    return { ...geo, shapes: geo.shapes.map((shape) => ({ ...shape, style: { ...shape.style, fill: fill.colors[0]! }, marble: fill })) };
  },
});

/** Marble's parameters as the renderer reads them; `place`: where a fraction of the drawing's box is. Null without colours. */
export function marbleFill(p: Record<string, any>, place: (at: [number, number]) => [number, number]): MarbleFill | null {
  const colors = (p.colors as string[]).filter((c) => /^#[0-9a-f]{6}$/i.test(c));
  if (!colors.length) return null;
  const size = Math.max(1, p.startSize), amount = Math.min(1, Math.max(0, p.startAmount));
  const start: TextureFill | null = p.start === 'poured' ? null : {
    pattern: p.start as TextureFill['pattern'], mapping: 'local', size, rotation: p.startAngle, offset: [p.startOffset[0], p.startOffset[1]], colors,
    seed: p.seed, evolution: 0, contrast: 1, jitter: 1, edge: amount * size * 0.3, amount, warp: 0, warpScale: 0.5, ...(p.start === 'contours' ? { source: 'distance' as const, levels: 0 } : {}),
  };
  return {
    colors, resolution: Math.round(Math.min(1024, Math.max(64, p.resolution))), speed: Math.max(0, p.speed), eddy: Math.max(1, p.eddy), change: Math.max(0, p.change),
    vorticity: Math.max(0, p.vorticity), drops: Math.max(0, p.drops), dropSize: Math.max(1, p.dropSize), detail: Math.min(1, Math.max(0, p.detail)),
    shine: Math.min(1, Math.max(0, p.shine)), time: Math.max(0, p.time), seed: p.seed,
    ...(start ? { start } : {}),
    ...(p.stir === 'point' ? { stir: { at: place(p.stirPoint), radius: Math.max(1, p.stirRadius), spread: Math.max(0, p.stirSpread) } } : {}),
  };
}
