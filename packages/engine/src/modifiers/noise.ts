import { mapDeformer } from '../geometry';
import { defineModifier } from '../modifier';
import { noise2D } from '../random';
import { bendSeed } from '../solidbend';
import { bentSolid } from '../solidmesh';
import { isOneSolid, showSolid } from '../solidshape';

/**
 * Moves each point with smooth noise: an organic or hand-drawn look. A solid is moved in space, its whole surface,
 * and stays a solid; Layers add finer noise over it, each twice as fine and half as strong.
 */
export const noise = defineModifier({
  type: 'noise',
  label: 'Noise',
  kind: 'deformer',
  params: {
    amount: { type: 'number', default: 0.03, min: 0, step: 0.005, unit: 'fraction' },
    scale: { type: 'number', default: 4, min: 0.1, step: 0.1, label: 'Frequency', ramp: false },
    layers: { type: 'number', default: 1, min: 1, max: 6, step: 1, label: 'Layers', ramp: false, in3d: 'solid' },
    evolution: { type: 'number', default: 0, step: 0.01, group: 'Variation', rate: 0.5 },
    seed: { type: 'seed', default: 1, group: 'Variation' },
  },
  apply(geo, p, ctx) {
    const solid = geo.solid3d?.shapes === geo.shapes ? geo.solid3d : undefined;
    if (solid) {
      if (!(p.amount > 0) && !isOneSolid(geo)) return geo;
      const layers = Math.max(1, Math.min(6, Math.round(p.layers))), wave = Math.max(0.1, p.scale);
      const made = bentSolid(solid, ({ size }) => size / (wave * 8 * 2 ** (layers - 1)), ({ lo, size }) => ({ type: 'noise', values: [...lo, wave / size, Math.max(0, p.amount) * size, p.evolution, bendSeed(p.seed), layers] }));
      return { ...geo, ...showSolid(geo.viewBox, made, ctx.light, isOneSolid(geo)) };
    }
    const b = ctx.bounds;
    const size = Math.max(b.width, b.height);
    const A = p.amount * size;
    if (A === 0 || size === 0) return geo;
    const nx = noise2D(p.seed);
    const ny = noise2D(p.seed + 7919);
    const f = p.scale / size;
    return mapDeformer(geo, ([x, y]) => {
      const u = (x - b.x) * f + p.evolution;
      const v = (y - b.y) * f;
      return [x + nx(u, v) * A, y + ny(u, v + p.evolution) * A];
    // About 8 segments per wave of the noise (its size / Frequency), never finer than the usual resolution: Noise
    // moves the control points too, so each segment stays a smooth curve, and a slow noise needs far fewer points.
    }, Math.max(ctx.resolution, size / (Math.max(0.1, p.scale) * 8)));
  },
});
