import type { ParamSpec } from './modifier';
import { LIGHT_DEFAULTS } from './scene';

/** The document's light as parameters, for an inspector (Document › Light): see `SceneV1.light`. */
export const LIGHT_PARAMS: Record<string, ParamSpec> = {
  type: { type: 'enum', default: LIGHT_DEFAULTS.type, options: ['sun', 'bulb'], label: 'Type', animatable: false },
  angle: { type: 'angle', default: LIGHT_DEFAULTS.angle, label: 'Angle', showIf: { type: ['sun'] } },
  elevation: { type: 'number', default: LIGHT_DEFAULTS.elevation, min: 1, max: 90, step: 1, unit: '°', label: 'Elevation', showIf: { type: ['sun'] } },
  x: { type: 'number', default: LIGHT_DEFAULTS.x, step: 1, unit: 'px', label: 'X', showIf: { type: ['bulb'] } },
  y: { type: 'number', default: LIGHT_DEFAULTS.y, step: 1, unit: 'px', label: 'Y', showIf: { type: ['bulb'] } },
  height: { type: 'number', default: LIGHT_DEFAULTS.height, min: 1, max: 5000, step: 1, unit: 'px', label: 'Height', showIf: { type: ['bulb'] } },
  range: { type: 'number', default: LIGHT_DEFAULTS.range, min: 0, max: 10000, step: 1, unit: 'px', label: 'Range', showIf: { type: ['bulb'] } },
  intensity: { type: 'number', display: 'percent', default: LIGHT_DEFAULTS.intensity, min: 0, max: 3, step: 0.01, label: 'Intensity' },
  color: { type: 'color', default: LIGHT_DEFAULTS.color, solid: true, label: 'Color' },
  ambient: { type: 'number', display: 'percent', default: LIGHT_DEFAULTS.ambient, min: 0, max: 1, step: 0.01, label: 'Ambient' },
  shine: { type: 'number', display: 'percent', default: LIGHT_DEFAULTS.shine, min: 0, max: 1, step: 0.01, label: 'Shine' },
};
