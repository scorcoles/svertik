import { defineModifier } from '../modifier';

/**
 * Growth (differential growth): the drawing's lines grow, worked out on the GPU (svertikGL) from frame to frame.
 * Points Spacing px apart along every path push away the points near them (closer than twice Spacing, of the same
 * line or another), keep their neighbours Spacing away and, with Smooth, the line straight between them; where a
 * piece grows longer than Spacing and a half, a point is put in its middle. The line gets longer and, with little
 * room, folds into meanders, as coral, brains or lettuce leaves. Speed: how fast; Inside (another object, it may be
 * hidden): the lines stay within it; Max points: where it stops growing. Seed: the small irregularity it starts
 * from. Drawn as the stroke (or, without one, the fill colour as a line). Without the GPU, the drawing as it is.
 */
export const growth = defineModifier({
  type: 'growth',
  label: 'Growth',
  kind: 'deformer',
  params: {
    spacing: { type: 'number', default: 6, min: 1, max: 100, step: 0.5, unit: 'px', label: 'Spacing', ramp: false, animatable: false },
    speed: { type: 'number', default: 1, min: 0, max: 10, step: 0.05, label: 'Speed', ramp: false },
    smooth: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Smooth', ramp: false },
    within: { type: 'node', default: '', label: 'Inside', animatable: false },
    points: { type: 'number', default: 20000, min: 100, max: 200000, step: 100, label: 'Max points', ramp: false, animatable: false },
    time: { type: 'number', default: 0, defaultExpr: 'scene.time', min: 0, step: 0.01, label: 'Time (s)' },
    seed: { type: 'seed', default: 1, label: 'Seed' },
  },
  apply: (geo) => geo,
});
