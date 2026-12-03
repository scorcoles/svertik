import type { Geometry, Shape } from '../geometry';
import { defineModifier } from '../modifier';
import { offsetOutlines } from '../offset';

/**
 * Expand: moves the outline of every filled shape outwards (positive Amount, with round corners) or inwards
 * (negative, thinner; parts thinner than twice the amount vanish), following its real outline, holes included.
 * Each shape on its own: to grow several into one, Metaball. Open paths are left as they are.
 */
export const expand = defineModifier({
  type: 'expand',
  label: 'Expand',
  kind: 'generator',
  params: {
    amount: { type: 'number', default: 12, min: -200, max: 200, step: 0.5, unit: 'px', label: 'Amount', random: [-10, 24] },
    quality: { type: 'number', default: 100, min: 30, max: 300, step: 1, label: 'Quality', ramp: false, random: false, animatable: false },
  },
  apply(geo, p): Geometry {
    if (!p.amount) return geo;
    const shapes = geo.shapes.flatMap((shape): Shape[] => {
      if (!shape.subpaths.some((sp) => sp.closed)) return [shape];
      const open = shape.subpaths.filter((sp) => !sp.closed);
      const [grown] = offsetOutlines(shape.subpaths, [p.amount], p.quality);
      const subpaths = [...(grown ?? []), ...open];
      return subpaths.length ? [{ ...shape, subpaths }] : [];
    });
    return { ...geo, shapes };
  },
});
