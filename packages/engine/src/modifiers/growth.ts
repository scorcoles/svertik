import { defineModifier } from '../modifier';

/**
 * Growth (differential growth): a line grows inside the drawing, worked out on the GPU (svertikGL) from frame to
 * frame. It starts as a small ring of Size px at At (a point of the drawing's box), or with Start › Outline as the
 * drawing's own lines; with Inside itself it never leaves the drawing (its closed shapes). Points Spacing px apart
 * along it push away the points near them (closer than twice Spacing, of the same line or another), keep their
 * neighbours Spacing away and, with Smooth, the line straight between them; new points keep appearing along it
 * where it isn't squeezed (and in the middle of any piece longer than Spacing and a half), each needing room. The line gets longer and, with little room, folds into
 * meanders, as coral, brains or lettuce leaves. Speed: how fast; Max points: where it stops growing; Seed: the small
 * irregularity it starts from. Map (another object, it may be hidden or move): its brightness sets the size where it
 * is, Spacing on black and Spacing on map on white (finer or coarser folds there); with Only on map the line grows
 * only where the map isn't black, slower the darker it is, so it goes where the map leads it. Drawn in the stroke
 * (or, without one, the fill colour as a line); the drawing itself isn't drawn. Without the GPU, the drawing as it is.
 */
export const growth = defineModifier({
  type: 'growth',
  label: 'Growth',
  kind: 'deformer',
  params: {
    spacing: { type: 'number', default: 6, min: 1, max: 100, step: 0.5, unit: 'px', label: 'Spacing', ramp: false, animatable: false },
    speed: { type: 'number', default: 1, min: 0, max: 10, step: 0.05, label: 'Speed', ramp: false },
    smooth: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Smooth', ramp: false },
    start: { type: 'enum', default: 'point', options: ['point', 'outline'] as const, label: 'Start', animatable: false },
    at: { type: 'point', default: [0.5, 0.5], unit: 'fraction', label: 'At', animatable: false, showIf: { start: ['point'] } },
    size: { type: 'number', default: 20, min: 1, max: 2000, step: 1, unit: 'px', label: 'Size', ramp: false, animatable: false, showIf: { start: ['point'] } },
    contain: { type: 'boolean', default: true, label: 'Inside itself', animatable: false },
    map: { type: 'node', default: '', label: 'Map', animatable: false },
    mapSpacing: { type: 'number', default: 2, min: 0.5, max: 100, step: 0.5, unit: 'px', label: 'Spacing on map', ramp: false, animatable: false },
    only: { type: 'boolean', default: false, label: 'Only on map', animatable: false },
    points: { type: 'number', default: 20000, min: 100, max: 200000, step: 100, label: 'Max points', ramp: false, animatable: false },
    time: { type: 'number', default: 0, defaultExpr: 'scene.time', min: 0, step: 0.01, label: 'Time (s)' },
    seed: { type: 'seed', default: 1, label: 'Seed' },
  },
  apply: (geo) => geo,
});
