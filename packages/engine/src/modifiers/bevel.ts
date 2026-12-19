import { defineModifier } from '../modifier';
import { bevelled, bevelPlan } from '../bevel3d';
import { cornersOf, cornersWithin, isOneSolid, showSolid } from '../solidshape';

/** Bevel: the sharp edges and corners of a solid made round, or cut flat. It stays one solid for what follows. */
export const bevel = defineModifier({
  type: 'bevel',
  label: 'Bevel',
  kind: 'deformer',
  params: {
    size: { type: 'number', default: 12, min: 0, max: 400, step: 0.5, unit: 'px', label: 'Size', sliderCurve: 'quadratic', random: [3, 30] },
    profile: { type: 'enum', default: 'round', options: ['round', 'flat'] as const, label: 'Profile', animatable: false },
  },
  apply(geo, p, ctx) {
    const solid = geo.solid3d?.shapes === geo.shapes ? geo.solid3d : undefined;
    // (An Inflate's mesh has no edges.)
    if (!solid || !(p.size > 0) || solid.faces.some((f) => f.corners)) return geo;
    const plan = bevelPlan(solid.faces, solid.body ?? solid.faces, p.size, p.profile === 'flat' ? 'flat' : 'round');
    if (!plan) return geo;
    cornersWithin(plan, cornersOf(solid.faces, solid.body ?? solid.faces));
    const { shapes: _s, ...model } = solid;
    return { ...geo, ...showSolid(geo.viewBox, { ...model, faces: bevelled(solid.faces, plan), body: plan, uvs: plan }, ctx.light, isOneSolid(geo)) };
  },
});
