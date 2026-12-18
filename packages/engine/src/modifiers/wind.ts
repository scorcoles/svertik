import type { WindSpec } from '../geometry';
import { defineModifier, deg, fromFraction } from '../modifier';

/**
 * Wind: air blowing through the drawing, for the next simulation (a following Gravity, a Physics group, a
 * Rope). Direction and Speed (px/s) are its mean velocity; Gusts and Gust rate make it rise and drop over
 * time; Turbulence and Eddy size make it vary from place to place, in eddies that travel with it. Steady is how
 * much of the mean velocity pushes (at 0 the air only stirs, going nowhere). With Aim: Outward it blows out of
 * Center, and Direction is measured from the line out of it (0 away, 90 around, 180 towards it). Catch is
 * how fast what it carries takes the air's speed. Fibres and outlines catch it across their surface, so a
 * ribbon or a cord waves. Rise leans it towards the viewer (90: straight at them) or away, for what flies in depth (a
 * Swarm with Depth), where its eddies also change with how near it is. It only adds metadata: without a simulation after it, nothing moves.
 */
export const wind = defineModifier({
  type: 'wind',
  label: 'Wind',
  kind: 'deformer',
  params: {
    aim: { type: 'enum', default: 'fixed', options: ['fixed', 'outward'], label: 'Aim', animatable: false },
    center: { type: 'point', default: [0.5, 0.5], unit: 'fraction', label: 'Center', showIf: { aim: ['outward'] } },
    direction: { type: 'angle', default: 0, label: 'Direction' },
    rise: { type: 'angle', default: 0, min: -90, max: 90, label: 'Rise' },
    speed: { type: 'number', default: 300, min: 0, max: 3000, step: 1, unit: 'px/s', label: 'Speed', sliderCurve: 'quadratic' },
    steady: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Steady', ramp: false },
    gust: { type: 'number', display: 'percent', default: 0.4, min: 0, max: 1, step: 0.01, label: 'Gusts', ramp: false },
    gustRate: { type: 'number', default: 0.4, min: 0, max: 5, step: 0.05, unit: 'Hz', label: 'Gust rate', ramp: false },
    turbulence: { type: 'number', display: 'percent', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Turbulence', ramp: false },
    scale: { type: 'number', default: 200, min: 1, max: 4000, step: 1, unit: 'px', label: 'Eddy size', sliderCurve: 'quadratic', ramp: false },
    catch: { type: 'number', default: 3, min: 0, max: 30, step: 0.1, unit: '1/s', label: 'Catch', ramp: false },
    seed: { type: 'seed', default: 1, label: 'Seed' },
  },
  apply(geo, p, ctx) {
    if (!geo.shapes.length || !(p.speed > 0) || !(p.catch > 0)) return geo;
    const a = deg(p.direction), up = deg(p.rise), flat = p.speed * Math.cos(up);
    const spec: WindSpec = {
      velocity: [Math.cos(a) * flat, Math.sin(a) * flat], ...(up ? { rise: Math.sin(up) * p.speed } : {}), steady: Math.max(0, Math.min(1, p.steady)), gust: Math.max(0, Math.min(1, p.gust)), gustRate: Math.max(0, p.gustRate),
      turbulence: Math.max(0, Math.min(1, p.turbulence)), scale: Math.max(1, p.scale), catch: Math.max(0, p.catch), seed: p.seed,
      ...(p.aim === 'outward' ? { from: fromFraction(ctx.bounds, p.center) } : {}),
    };
    return { ...geo, shapes: geo.shapes.map((shape) => ({ ...shape, wind: [...(shape.wind ?? []), spec] })) };
  },
});
