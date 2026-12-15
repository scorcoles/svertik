import { defineModifier } from '../modifier';

/**
 * Cloth: the whole drawing (a text, a picture, a group) printed on a sheet of cloth that hangs, folds and waves in
 * depth, simulated and lit on the GPU. Hold is where it hangs from: its top edge (a curtain; Gather draws it
 * together in Pleats, 0 the sheet as wide as drawn), its left edge (a flag), its two top corners, or any Points; or
 * nothing, and it falls. Gravity pulls it, a Wind on the same object blows it, and Bodies (other objects, hidden or
 * moving) push it towards the viewer from behind, each as a ball as wide as it is. It is the drawing's picture that
 * moves, not its outline: the effects after it that read pixels (Shadow, Grain…) see the cloth. It runs on from the
 * frame before (Infinite time). svertikGL only: SVG shows the drawing as it is.
 */
export const cloth = defineModifier({
  type: 'cloth',
  label: 'Cloth',
  kind: 'filter',
  page: true,
  params: {
    hold: { type: 'enum', default: 'top', options: ['top', 'left', 'corners', 'points', 'none'] as const, label: 'Hold', animatable: false },
    points: { type: 'points', default: [[0.5, 0]], unit: 'fraction', label: 'Points', animatable: false, showIf: { hold: ['points'] } },
    gather: { type: 'number', display: 'percent', default: 0.2, min: 0, max: 0.85, step: 0.01, label: 'Gather', showIf: { hold: ['top', 'left', 'corners'] } },
    pleats: { type: 'number', default: 7, min: 1, max: 24, step: 1, label: 'Pleats', showIf: { hold: ['top', 'left'] } },
    gravity: { type: 'number', default: 900, min: -3000, max: 3000, step: 10, unit: 'px/s²', label: 'Gravity' },
    stiffness: { type: 'number', display: 'percent', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Stiffness', ramp: false },
    stretch: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Stretch', ramp: false },
    damping: { type: 'number', default: 0.8, min: 0, max: 10, step: 0.05, unit: '1/s', label: 'Damping', ramp: false },
    detail: { type: 'number', default: 56, min: 12, max: 96, step: 1, label: 'Detail', animatable: false, random: false },
    bodies: { type: 'nodes', default: [], label: 'Bodies', animatable: false, random: false, group: 'Bodies', asDrawn: true },
    press: { type: 'number', display: 'percent', default: 0.4, min: 0, max: 1, step: 0.01, label: 'Press', group: 'Bodies' },
    friction: { type: 'number', display: 'percent', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Friction', group: 'Bodies', ramp: false },
    light: { type: 'angle', default: -130, label: 'Light', group: 'Light', ramp: false },
    shade: { type: 'number', display: 'percent', default: 0.7, min: 0, max: 1, step: 0.01, label: 'Shade', group: 'Light' },
    shine: { type: 'number', display: 'percent', default: 0.2, min: 0, max: 1, step: 0.01, label: 'Shine', group: 'Light' },
    perspective: { type: 'number', display: 'percent', default: 0.4, min: 0, max: 1, step: 0.01, label: 'Perspective', group: 'Light', ramp: false },
    time: { type: 'number', default: 0, defaultExpr: 'scene.time', min: 0, step: 0.01, unit: 's', label: 'Time', random: false, ramp: false },
  },
  apply: (geo) => geo,
  // (A simulation of the frames before: svertikGL's alone. SVG keeps the drawing.)
  filter: (_p, { input, out }) => `<feOffset in="${input}" dx="0" dy="0" result="${out}"/>`,
});
