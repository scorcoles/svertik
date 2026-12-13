import type { MarbleFill } from '../geometry';
import { defineModifier } from '../modifier';

/**
 * Marble: the drawing's fill becomes inks of Colors in a liquid held inside its outline, worked out on the GPU
 * (svertikGL) from frame to frame. The liquid is stirred by slow eddies (Speed, Eddy size, Change) that Vorticity
 * keeps turning; Drops a second of the inks fall in, Drop size across, and spread. Detail darkens the threads where
 * inks meet; Shine lights the surface as wet. Resolution: cells across. Without the GPU, the first colour.
 */
export const marble = defineModifier({
  type: 'marble',
  label: 'Marble',
  kind: 'deformer',
  params: {
    colors: { type: 'palette', default: ['#ffd21f', '#ff6a1a', '#e3170f', '#22d65e', '#1f6bff'], label: 'Colors', animatable: false },
    speed: { type: 'number', default: 80, min: 0, max: 1000, step: 1, unit: 'px/s', label: 'Speed', sliderCurve: 'quadratic' },
    eddy: { type: 'number', default: 160, min: 4, max: 2000, step: 1, unit: 'px', label: 'Eddy size', sliderCurve: 'quadratic', ramp: false },
    change: { type: 'number', default: 0.15, min: 0, max: 3, step: 0.01, unit: '1/s', label: 'Change', ramp: false },
    vorticity: { type: 'number', default: 1.5, min: 0, max: 6, step: 0.01, label: 'Vorticity', ramp: false },
    drops: { type: 'number', default: 0.6, min: 0, max: 20, step: 0.05, unit: '/s', label: 'Drops', ramp: false, group: 'Drops' },
    dropSize: { type: 'number', default: 50, min: 1, max: 1000, step: 1, unit: 'px', label: 'Drop size', ramp: false, group: 'Drops' },
    detail: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Detail', ramp: false, group: 'Look' },
    shine: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Shine', ramp: false, group: 'Look' },
    resolution: { type: 'number', default: 384, min: 64, max: 768, step: 1, label: 'Resolution', ramp: false, animatable: false, group: 'Look' },
    time: { type: 'number', default: 0, defaultExpr: 'scene.time', min: 0, step: 0.01, label: 'Time (s)' },
    seed: { type: 'seed', default: 1, label: 'Seed' },
  },
  apply(geo, p) {
    const colors = (p.colors as string[]).filter((c) => /^#[0-9a-f]{6}$/i.test(c));
    if (!colors.length || !geo.shapes.length) return geo;
    const fill: MarbleFill = {
      colors, resolution: Math.round(Math.min(768, Math.max(64, p.resolution))), speed: Math.max(0, p.speed), eddy: Math.max(1, p.eddy), change: Math.max(0, p.change),
      vorticity: Math.max(0, p.vorticity), drops: Math.max(0, p.drops), dropSize: Math.max(1, p.dropSize), detail: Math.min(1, Math.max(0, p.detail)),
      shine: Math.min(1, Math.max(0, p.shine)), time: Math.max(0, p.time), seed: p.seed,
    };
    return { ...geo, shapes: geo.shapes.map((shape) => ({ ...shape, style: { ...shape.style, fill: colors[0]! }, marble: fill })) };
  },
});
