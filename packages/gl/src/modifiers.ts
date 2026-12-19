// The engine's effects as svertikGL evaluates them: the ones with a GPU version leave their work to the painter.
import { isOneSolid, solidsApart, transformGeo, type ModifierDef, type Shape } from '@svertik/engine';
import { deferredNoise } from './deform';
import { copiesNoise, deferredArrange, deferredClone, deferredEcho, deferredMorph, deferredEach, deferredStyles, deferredRope, deferredEnds, deferredKeepBounds, deferredRigidPieces, deferredTexture, deferredImageFill, deferredRelief, deferredSwarm, deferredHop, deferredWarps, deferredWeighted, deferredFlow, deferredWind, deferredDust, weighGL, fieldChained, fieldPoints, unchained } from './each';
import { deferredEvent } from './event';
import { deferredParticles } from './particles';
import { deferredMarble } from './marble';
import { deferredExplosion, deferredSand } from './sand';

/** Range, Field, Stagger and Life left to draw their result: the engine weighs the elements, the GPU applies the nested effects (each.ts). */
const WEIGHTED = new Set(['range', 'field', 'stagger', 'life']);
/** (A Field weighs by where each copy is: not known here after a Swarm on the GPU.) */
const SETTLING = new Set(['range', 'stagger']);
const weighted = (d: ModifierDef<any>): ModifierDef<any> => ({
  ...d,
  // (Dust's grains come as batches: a Field adds to their chain; the others take them as shapes.)
  batchesOf: d.type === 'field' ? ['dust'] : d.batchesOf,
  apply: (geo, p, ctx) => {
    if (d.type === 'field' && p.contain === 'points') return fieldPoints(d, geo, p, ctx);
    if (geo.shapes.some((shape) => (shape.batch as { chain?: unknown } | undefined)?.chain)) {
      const out = d.type === 'field' ? fieldChained(d, geo, p, ctx) : null;
      return out ?? d.apply(unchained(geo), p, ctx.final ? { ...ctx, weigh: weighGL } : ctx);
    }
    return d.apply(geo, p, ctx.final ? { ...ctx, weigh: weighGL } : ctx);
  },
});

/**
 * A shape that stands for what the GPU draws keeps the Wind (and the Flow) of the drawing it was made from: a Cloth reads
 * it at the end of the stack and a Swarm after its Clone, wherever the Wind is in it.
 */
const keepingAir = (d: ModifierDef<any>): ModifierDef<any> => ({ ...d, apply(geo, p, ctx) {
  const wind = geo.shapes.find((shape) => shape.wind?.length)?.wind, flow = geo.shapes.find((shape) => shape.flow)?.flow, made = d.apply(geo, p, ctx);
  if ((!wind && !flow) || made === geo) return made;
  const lacks = (shape: Shape) => !!shape.batch && ((!!wind && !shape.wind) || (!!flow && !shape.flow));
  if (!made.shapes.some(lacks)) return made;
  return { ...made, shapes: made.shapes.map((shape): Shape => (lacks(shape) ? { ...shape, ...(wind && !shape.wind ? { wind } : {}), ...(flow && !shape.flow ? { flow } : {}) } : shape)) };
} });

/** The effects that make a solid, and those that take one the GPU draws whole (solids.ts) and leave it so. */
const MAKERS = ['extrude', 'revolve', 'polyhedron', 'inflate', 'mesh'], KEEPERS = ['bevel', 'texture', 'imagefill', 'marble', 'material', 'opacity', 'clone3d', 'rotate3d'];
/** A solid goes to the GPU as one shape when nothing after it needs its faces. */
const solids = (d: ModifierDef<any>, filters: ReadonlySet<string>): ModifierDef<any> => MAKERS.includes(d.type)
  ? { ...d, apply: (geo, p, ctx) => d.apply(geo, p, ctx.final && (ctx.following ?? ['?']).every((t) => KEEPERS.includes(t) || filters.has(t)) ? { ...ctx, solids: true } : ctx) }
  : KEEPERS.includes(d.type)
    // (One that has been moved since is a drawing of its faces.)
    ? { ...d, batchesOf: [...(d.batchesOf ?? []), ...MAKERS], apply: (geo, p, ctx) => d.apply(isOneSolid(geo) && geo.solid3d?.shapes !== geo.shapes ? solidsApart(geo, transformGeo) : geo, p, ctx) }
    : d;

/** Noise marks shapes for the vertex shader (deform.ts); Each hands its copies over whole (each.ts), and Event works on them (event.ts). */
export function glModifiers(defs: readonly ModifierDef<any>[]): ModifierDef<any>[] {
  const filters = new Set(defs.filter((d) => d.kind === 'filter').map((d) => d.type));
  return defs.map((d) => { const gl = solids((d.type === 'noise' ? copiesNoise(deferredNoise) : d.type === 'each' ? deferredEach : d.type === 'clone' ? deferredClone : d.type === 'echo' ? deferredEcho : d.type === 'morph' ? deferredMorph : d.type === 'event' ? deferredEvent : d.type === 'swarm' ? deferredSwarm : d.type === 'hop' ? deferredHop : d.type === 'particles' ? deferredParticles : d.type === 'marble' ? deferredMarble : d.type === 'sand' ? deferredSand : d.type === 'explosion' ? deferredExplosion : d.type === 'rope' ? deferredRope : d.type === 'ends' ? deferredEnds : d.type === 'keepbounds' ? deferredKeepBounds : d.type === 'rigidpieces' ? deferredRigidPieces : d.type === 'texture' ? deferredTexture : d.type === 'relief' ? deferredRelief : d.type === 'imagefill' ? deferredImageFill : d.type === 'wind' ? deferredWind : d.type === 'flow' ? deferredFlow : d.type === 'arrange' ? deferredArrange : d.type === 'dust' ? deferredDust : SETTLING.has(d.type) ? deferredWeighted(d) : WEIGHTED.has(d.type) ? weighted(d) : deferredStyles[d.type] ?? deferredWarps[d.type] ?? d), filters); return gl === d ? d : keepingAir(gl); });
}
