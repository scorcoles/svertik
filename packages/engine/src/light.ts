import type { ParamSpec } from './modifier';
import { LIGHT_DEFAULTS } from './scene';

/** The document's light as parameters, for an inspector (Document › Light): see `SceneV1.light`. */
export const LIGHT_PARAMS: Record<string, ParamSpec> = {
  angle: { type: 'angle', default: LIGHT_DEFAULTS.angle, label: 'Angle' },
  elevation: { type: 'number', default: LIGHT_DEFAULTS.elevation, min: 1, max: 90, step: 1, unit: '°', label: 'Elevation' },
  color: { type: 'color', default: LIGHT_DEFAULTS.color, solid: true, label: 'Color' },
  ambient: { type: 'number', display: 'percent', default: LIGHT_DEFAULTS.ambient, min: 0, max: 1, step: 0.01, label: 'Ambient' },
  shine: { type: 'number', display: 'percent', default: LIGHT_DEFAULTS.shine, min: 0, max: 1, step: 0.01, label: 'Shine' },
};
