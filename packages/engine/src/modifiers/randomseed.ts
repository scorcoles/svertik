import { defineModifier } from '../modifier';
import { reseeded } from '../solidseed';

/**
 * Random Seed: what comes after it is done to each copy of a solid by itself, with a seed of its own. The copies are
 * dealt among a number of variants, each one solid with its copies, so thousands are still a few draws.
 */
export const randomseed = defineModifier({
  type: 'randomseed',
  label: 'Random Seed',
  kind: 'effector',
  params: {
    variants: { type: 'number', default: 8, min: 1, max: 64, step: 1, label: 'Variants', ramp: false, random: [4, 16] },
    seed: { type: 'seed', default: 1 },
  },
  apply: (geo, p, ctx) => reseeded(geo, p.variants, p.seed, ctx.light),
});
