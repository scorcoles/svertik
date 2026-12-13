import { BLEND_MODES } from '../document';
import type { Shape } from '../geometry';

/** Blend (Gradient, Image Fill, Texture): how a paint is laid on what the fill already has. */
export const blendParam = {
  type: 'enum', default: 'normal', options: BLEND_MODES, label: 'Blend', animatable: false,
} as const;
/** Opacity, under Blend: how much of the paint is laid (below 100 %, what was there shows through). */
export const paintOpacityParam = {
  type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Opacity',
} as const;

/**
 * A paint laid on a shape (`painted`: the shape with it, `before`: as it was). Normal: in its place, the last paint
 * wins: a picture or a texture the fill had before is gone (a Gradient after an Image Fill shows the gradient).
 * Another blend, or an opacity below 1: the shape as it was, and over it a copy of its outline with the paint alone
 * (its fill only, or its stroke only), at that opacity and blending with it (`mix-blend-mode`: a gradient
 * multiplied over a photo, a picture screened over a gradient).
 */
export function laid(before: Shape, painted: Shape, blend: string | undefined, paint: 'gradient' | 'imageFill' | 'texture', on: 'fill' | 'stroke' = 'fill', opacity = 1): Shape[] {
  // What else paints a fill per pixel, and the paint itself kept.
  const alone = (s: Shape): Shape => {
    if (on !== 'fill') return s;
    const { imageFill, texture, ...rest } = s;
    return { ...rest, ...(paint === 'imageFill' && imageFill ? { imageFill } : {}), ...(paint === 'texture' && texture ? { texture } : {}) };
  };
  const plain = !blend || blend === 'normal';
  const k = Math.min(1, Math.max(0, Number.isFinite(opacity) ? opacity : 1));
  if (plain && k >= 1) return [alone(painted)];
  if (k <= 0) return [before];
  const over = alone(painted);
  const style = { ...over.style, [on === 'fill' ? 'stroke' : 'fill']: 'none', ...(plain ? {} : { 'mix-blend-mode': blend! }), ...(k < 1 ? { opacity: String(Number(over.style.opacity ?? 1) * k) } : {}) };
  if (plain) delete style['mix-blend-mode'];
  return [before, { ...over, style }];
}
