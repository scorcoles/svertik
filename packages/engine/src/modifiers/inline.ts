import type { Geometry, Shape, SubPath } from '../geometry';
import { defineModifier } from '../modifier';
import { offsetOutlines } from '../offset';

/**
 * Inline: of every filled shape only bands along the inside of its outline are kept, `width` px wide, `lines` of
 * them `gap` px apart, following its real outline (holes too). Wide enough, a band reaches the middle and the
 * shape is whole again: animate Width to fill a letter from its edge inwards. Open paths are left as they are.
 */
export const inline = defineModifier({
  type: 'inline',
  label: 'Inline',
  kind: 'generator',
  params: {
    // Its neutral value is a band wide enough to fill any shape: weighted by an effector (Stagger, Range, Field), a
    // weight of 0 leaves the shape whole and 1 hollows it to Width, so the shape fills in as its weight goes down.
    width: { type: 'number', default: 4, min: 0, max: 200, step: 0.5, unit: 'px', label: 'Width', random: [1, 12], neutral: 10000 },
    lines: { type: 'number', default: 1, min: 1, max: 12, step: 1, label: 'Lines', ramp: false },
    gap: { type: 'number', default: 4, min: 0, max: 200, step: 0.5, unit: 'px', label: 'Gap' },
    quality: { type: 'number', default: 100, min: 30, max: 300, step: 1, label: 'Quality', ramp: false, random: false, animatable: false },
  },
  apply(geo, p): Geometry {
    const width = Math.max(0, p.width), gap = Math.max(0, p.gap), lines = Math.max(1, Math.round(p.lines));
    if (width <= 0) return { ...geo, shapes: geo.shapes.filter((s) => !s.subpaths.some((sp) => sp.closed)) };
    // The outlines each band lies between, inwards from the edge: 0 (the shape itself), −width, −(width + gap)…
    const levels: number[] = [];
    for (let k = 0; k < lines; k++) levels.push(-k * (width + gap), -(k * (width + gap) + width));
    const shapes = geo.shapes.flatMap((shape): Shape[] => {
      if (!shape.subpaths.some((sp) => sp.closed)) return [shape];
      const open = shape.subpaths.filter((sp) => !sp.closed);
      const closed = shape.subpaths.filter((sp) => sp.closed);
      const outlines = offsetOutlines(closed, levels.slice(1), p.quality);
      const at = (i: number): SubPath[] => (i === 0 ? closed : outlines[i - 1] ?? []);
      // Each band: its outer outline and its inner one, even-odd (the inner one lies within the outer).
      const subpaths = levels.flatMap((_, i) => (i % 2 === 0 ? [...at(i), ...at(i + 1)] : []));
      if (!subpaths.length && !open.length) return [];
      return [{ ...shape, subpaths: [...subpaths, ...open], style: { ...shape.style, 'fill-rule': 'evenodd' } }];
    });
    return { ...geo, shapes };
  },
});
