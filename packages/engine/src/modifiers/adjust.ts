import { composeAdjust } from '../adjust';
import type { Geometry, Shape } from '../geometry';
import { defineModifier, type ParamSpec } from '../modifier';

// Image adjustments (Filters › Image adjustments): each one a colour correction of a picture (an image object's,
// or one an image became on the GPU) that adds its step to what it already has (see ../adjust.ts). They don't
// change the drawing: anything else in the stack keeps working on it, and svertikGL keeps a deformed picture on the
// GPU (`batches`). On anything without a picture they do nothing.

const percent = (min: number, max: number, def = 0): ParamSpec => ({ type: 'number', display: 'percent', default: def, min, max, step: 0.01 });

/** A picture's shape with one more step, wherever it is (its image, or the fill an image became). */
function adjusted(shape: Shape, type: string, p: Record<string, unknown>): Shape {
  if (shape.image) return { ...shape, image: { ...shape.image, adjust: composeAdjust(shape.image.adjust, type, p) } };
  if (shape.imageFill?.fromImage) return { ...shape, imageFill: { ...shape.imageFill, adjust: composeAdjust(shape.imageFill.adjust, type, p) } };
  return shape;
}

function adjustment<P extends Record<string, ParamSpec>>(type: string, label: string, params: P, neutral?: (p: Record<string, unknown>) => boolean) {
  return defineModifier({
    type,
    label,
    kind: 'style',
    family: 'adjust',
    batches: true,
    params,
    apply(geo: Geometry, p: Record<string, unknown>): Geometry {
      if (neutral?.(p) || !geo.shapes.some((shape) => shape.image || shape.imageFill?.fromImage)) return geo;
      return { viewBox: geo.viewBox, shapes: geo.shapes.map((shape) => adjusted(shape, type, p)) };
    },
  } as never);
}

const noAmount = (p: Record<string, unknown>) => !Number(p.amount);

export const brightness = adjustment('brightness', 'Brightness', { amount: percent(-1, 1, 0.2) }, noAmount);
export const contrast = adjustment('contrast', 'Contrast', { amount: percent(-1, 1, 0.2) }, noAmount);
/** What becomes black and what white, the rest stretched between them. */
export const levels = adjustment('levels', 'Levels', {
  black: { ...percent(0, 0.95, 0.1), label: 'Black point' },
  white: { ...percent(0.05, 1, 0.9), label: 'White point' },
});
export const shadows = adjustment('shadows', 'Shadows', { amount: percent(-1, 1, 0.4) }, noAmount);
export const highlights = adjustment('highlights', 'Highlights', { amount: percent(-1, 1, -0.4) }, noAmount);
export const gamma = adjustment('gamma', 'Gamma', { gamma: { type: 'number', default: 1.4, min: 0.2, max: 5, step: 0.01 } }, (p) => Number(p.gamma) === 1);
export const fade = adjustment('fade', 'Fade', { amount: percent(0, 1, 0.5) }, noAmount);
export const saturation = adjustment('saturation', 'Saturation', { amount: percent(-1, 1, -1) }, noAmount);
export const vibrance = adjustment('vibrance', 'Vibrance', { amount: percent(-1, 1, 0.5) }, noAmount);
export const hue = adjustment('hue', 'Hue', { angle: { type: 'angle', default: 90 } }, (p) => !Number(p.angle));
export const temperature = adjustment('temperature', 'Temperature', { amount: percent(-1, 1, 0.4) }, noAmount);
/** Magenta (positive) or green: Temperature's partner in a white balance. */
export const tintbalance = adjustment('tintbalance', 'Tint balance', { amount: percent(-1, 1, 0.4) }, noAmount);
export const sepia = adjustment('sepia', 'Sepia', { amount: percent(0, 1, 1) }, noAmount);
/** The picture as one colour, each pixel as light as it was; how much of the way. */
export const colorize = adjustment('colorize', 'Colorize', { amount: percent(0, 1, 1), color: { type: 'color', default: '#e0a060' } }, noAmount);
export const invertColors = adjustment('invert', 'Invert', { amount: percent(0, 1, 1) }, noAmount);
export const posterize = adjustment('posterize', 'Posterize', { levels: { type: 'number', default: 4, min: 2, max: 16, step: 1 } });
export const threshold = adjustment('threshold', 'Threshold', { level: percent(0, 1, 0.5) });

/** All of them, in their menu's order. */
export const adjustments = [brightness, contrast, levels, shadows, highlights, gamma, fade, saturation, vibrance, hue, temperature, tintbalance, sepia, colorize, invertColors, posterize, threshold];
