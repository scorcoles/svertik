// The backdrop of a thumbnail (presets, brushes): the canvas's colour, unless the drawing would hardly read on it.
import { bounds, parseColor, type Geometry } from '@svertik/engine';
import { DEFAULT_CANVAS } from './editor.svelte';

/** Relative luminance (WCAG) of an sRGB colour, 0–255 channels. */
export const luminance = (r: number, g: number, b: number) => {
  const lin = (c: number) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
export const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** The canvas's colour as the thumbnails show it: the scene's background over the editor's default. */
export function stageLuminance(background: string | undefined): number {
  const base = parseColor(DEFAULT_CANVAS) ?? [255, 255, 255, 1], c = parseColor(background ?? '');
  const k = c ? c[3] : 0, over = (i: number) => (c ? c[i]! * k : 0) + base[i]! * (1 - k);
  return luminance(over(0), over(1), over(2));
}

/**
 * The drawing's colours, weighed by how much of it each covers, against the canvas's: when they would hardly
 * read on it (a pale drawing on a pale canvas), a backdrop that contrasts, dark under a light drawing and light
 * under a dark one. Undefined: the canvas's colour does.
 */
export function backdropFor(geometry: Geometry, background: string | undefined): string | undefined {
  let sum = 0, weight = 0;
  for (const shape of geometry.shapes) {
    const paint = shape.style.fill && shape.style.fill !== 'none' ? shape.style.fill : shape.style.stroke;
    const c = parseColor(paint ?? '');
    if (!c || c[3] <= 0) continue;
    const b = bounds({ viewBox: geometry.viewBox, shapes: [shape] });
    const w = Math.max(1, b.width * b.height) * c[3];
    sum += luminance(c[0], c[1], c[2]) * w;
    weight += w;
  }
  if (!weight) return undefined;
  const drawn = sum / weight, stage = stageLuminance(background);
  if (contrast(drawn, stage) >= 1.6) return undefined;
  return drawn > 0.18 ? '#1d1d21' : '#ffffff';
}
