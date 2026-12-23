import { mapDeformer } from '../geometry';
import { defineModifier } from '../modifier';
import { layeredNoise2D, noiseLayers } from '../random';
import { bendSeed } from '../solidbend';
import { bentSolid } from '../solidmesh';
import { isOneSolid, showSolid } from '../solidshape';

/**
 * Moves each point with smooth noise: an organic or hand-drawn look. Layers add finer noise over it, each twice as
 * fine and half as strong. A solid is moved in space, its whole surface, and stays a solid.
 */
export const noise = defineModifier({
  type: 'noise',
  label: 'Noise',
  kind: 'deformer',
  params: {
    amount: { type: 'number', default: 0.03, min: 0, step: 0.005, unit: 'fraction' },
    scale: { type: 'number', default: 4, min: 0.1, step: 0.1, label: 'Frequency', ramp: false },
    layers: { type: 'number', default: 1, min: 1, max: 6, step: 1, label: 'Layers', ramp: false },
    evolution: { type: 'number', default: 0, step: 0.01, group: 'Variation', rate: 0.5 },
    seed: { type: 'seed', default: 1, group: 'Variation' },
  },
  apply(geo, p, ctx) {
    const layers = noiseLayers(p.layers);
    const solid = geo.solid3d?.shapes === geo.shapes ? geo.solid3d : undefined;
    if (solid) {
      if (!(p.amount > 0) && !isOneSolid(geo)) return geo;
      const wave = Math.max(0.1, p.scale);
      const made = bentSolid(solid, ({ size }) => size / (wave * 8 * 2 ** (layers - 1)), ({ lo, size }) => ({ type: 'noise', values: [...lo, wave / size, Math.max(0, p.amount) * size, p.evolution, bendSeed(p.seed), layers] }));
      return { ...geo, ...showSolid(geo.viewBox, made, ctx.light, isOneSolid(geo)) };
    }
    const b = ctx.bounds;
    const size = Math.max(b.width, b.height);
    const A = p.amount * size;
    if (A === 0 || size === 0) return geo;
    const nx = layeredNoise2D(p.seed, layers);
    const ny = layeredNoise2D(p.seed + 7919, layers);
    const f = p.scale / size;
    return mapDeformer(geo, ([x, y]) => {
      const u = (x - b.x) * f + p.evolution;
      const v = (y - b.y) * f;
      return [x + nx(u, v) * A, y + ny(u, v + p.evolution) * A];
    // About 8 segments per wave of the finest noise (its size / Frequency, halved by each layer), never finer than the usual resolution: Noise
    // moves the control points too, so each segment stays a smooth curve, and a slow noise needs far fewer points.
    }, Math.max(ctx.resolution, size / (Math.max(0.1, p.scale) * 8 * 2 ** (layers - 1))));
  },
});
