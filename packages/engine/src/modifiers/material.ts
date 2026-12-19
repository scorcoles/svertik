import { defineModifier } from '../modifier';
import { asFaces } from '../solidshape';
import { repaintedSolid } from '../liquid3d';
import type { FinishFill } from '../geometry';

/**
 * Material: what a solid is made of (3D shapes, Extrude, Revolve, Inflate, Polyhedron and their Clone 3D), worked out
 * per pixel by svertikGL: glass that bends what is behind it as a lens does, metal, plastic, a pearl's film, and the
 * studio they mirror. It goes over the solid's own colour, a Texture or a Marble, in the document's light. SVG and
 * other exports keep the plain solid.
 */
export const material = defineModifier({
  type: 'material',
  label: 'Material',
  kind: 'style',
  params: {
    glass: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Glass' },
    refraction: { type: 'number', default: 1.5, min: 1, max: 2.5, step: 0.01, label: 'Refraction', group: 'Glass' },
    body: { type: 'number', default: 60, min: 0, max: 600, step: 1, unit: 'px', label: 'Thickness', group: 'Glass', sliderCurve: 'quadratic' },
    tint: { type: 'number', display: 'percent', default: 0.2, min: 0, max: 1, step: 0.01, label: 'Tint', group: 'Glass' },
    print: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Picture', group: 'Glass' },
    dispersion: { type: 'number', display: 'percent', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Dispersion' },
    roughness: { type: 'number', display: 'percent', default: 0.1, min: 0, max: 1, step: 0.01, label: 'Roughness', group: 'Finish' },
    specular: { type: 'number', display: 'percent', default: 0.8, min: 0, max: 1, step: 0.01, label: 'Specular', group: 'Finish' },
    metalness: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Metalness', group: 'Finish' },
    iridescence: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Iridescence', group: 'Finish' },
    film: { type: 'number', default: 1, min: 0.1, max: 4, step: 0.01, label: 'Film', group: 'Finish' },
    reflection: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Reflection', group: 'Studio' },
    sky: { type: 'color', default: '#dfe8f5', solid: true, label: 'Sky', group: 'Studio' },
    ground: { type: 'color', default: '#20242c', solid: true, label: 'Ground', group: 'Studio' },
    horizon: { type: 'number', display: 'percent', default: 0.4, min: 0, max: 1, step: 0.01, label: 'Horizon', group: 'Studio' },
    envRotation: { type: 'angle', default: 0, label: 'Env rotation', group: 'Studio' },
    spots: { type: 'number', default: 0, min: 0, max: 200, step: 1, label: 'Spots', group: 'Studio', sliderCurve: 'quadratic' },
  },
  apply(geo, p, ctx) {
    const solid = geo.solid3d?.shapes === geo.shapes ? geo.solid3d : undefined;
    if (!solid) return asFaces(geo);
    const hex = (c: string, or: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c : or), share = (v: number) => Math.min(1, Math.max(0, v));
    const finish: FinishFill = {
      glass: share(p.glass), print: share(p.print), refraction: Math.min(2.5, Math.max(1, p.refraction)), body: Math.max(0, p.body), tint: share(p.tint), dispersion: share(p.dispersion),
      roughness: share(p.roughness), specular: share(p.specular), metalness: share(p.metalness), iridescence: share(p.iridescence), film: Math.max(0.1, p.film),
      reflection: share(p.reflection), sky: hex(p.sky, '#dfe8f5'), ground: hex(p.ground, '#20242c'), horizon: share(p.horizon), envRotation: p.envRotation, spots: Math.max(0, Math.round(p.spots)),
    };
    return repaintedSolid(geo, solid, ctx.light, (base) => ({ ...base, finish }), undefined, JSON.stringify(finish));
  },
});
