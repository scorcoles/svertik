import { defineModifier } from '../modifier';

/**
 * Fold Shade: the deformers nested in it, and a shade by how they fold the drawing. Where they squeeze it (a
 * curtain's fold turning away) it darkens towards Shadow, where they stretch it (the fold facing you) it lightens
 * towards Light, as much as Amount says; Direction is which way the squeeze is measured. svertikGL paints the
 * shade per pixel; SVG, Lottie and the command line draw the deformation alone.
 */
export const foldshade = defineModifier({
  type: 'foldshade',
  label: 'Fold Shade',
  kind: 'deformer',
  holds: true,
  params: {
    amount: { type: 'number', display: 'percent', default: 1, min: 0, max: 4, step: 0.01, label: 'Amount' },
    direction: { type: 'enum', default: 'across', options: ['across', 'down', 'both'] as const, label: 'Direction', animatable: false },
    shadow: { type: 'color', default: '#000000', label: 'Shadow' },
    light: { type: 'color', default: '#ffffff', label: 'Highlight' },
  },
  apply(geo, _p, ctx) {
    let out = geo;
    for (const c of ctx.children) if (c.enabled && c.def.kind === 'deformer') out = c.def.apply(out, c.params as never, { ...ctx, id: c.id, children: c.children, final: false });
    return out;
  },
});
