import { defineModifier } from '../modifier';
import { cutPlanes, MOST_CUTS } from '../solidbend';
import { bentSolid } from '../solidmesh';
import { isOneSolid, showSolid } from '../solidshape';

/** The planes of the last few solids and seeds: the same array while they are the same. */
const held = new WeakMap<object, Map<number, number[]>>();

/** Chisel: a solid struck flat here and there, as a stone is dressed. It stays one solid for what follows. */
export const chisel = defineModifier({
  type: 'chisel',
  label: 'Chisel',
  kind: 'deformer',
  params: {
    count: { type: 'number', default: 14, min: 0, max: MOST_CUTS, step: 1, label: 'Cuts', random: [6, 30] },
    depth: { type: 'number', default: 0.08, min: 0, max: 0.5, step: 0.005, unit: 'fraction', label: 'Depth', random: [0.04, 0.16] },
    seed: { type: 'seed', default: 1, group: 'Variation' },
  },
  apply(geo, p, ctx) {
    const solid = geo.solid3d?.shapes === geo.shapes ? geo.solid3d : undefined;
    // (With nothing to cut yet it is made ready all the same, where that is free: Cuts often starts at 0.)
    if (!solid || (!(p.count > 0 && p.depth > 0) && !isOneSolid(geo))) return geo;
    const made = bentSolid(solid, ({ size }) => size / 90, ({ size }, still) => {
      const { at } = still();
      let own = held.get(at);
      if (!own) held.set(at, (own = new Map()));
      let planes = own.get(p.seed);
      if (!planes) { own.set(p.seed, (planes = cutPlanes(at, p.seed))); if (own.size > 128) own.delete(own.keys().next().value!); }
      return { type: 'chisel', values: [Math.max(0, Math.min(MOST_CUTS, p.count)), Math.max(0, p.depth) * size, 0, 0, 0, 0, 0, 0], planes };
    });
    return { ...geo, ...showSolid(geo.viewBox, made, ctx.light, isOneSolid(geo)) };
  },
});
