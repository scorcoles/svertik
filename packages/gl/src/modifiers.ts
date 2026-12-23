// The engine's effects as svertikGL evaluates them: the ones with a GPU version leave their work to the painter.
import { builtins, colouredSolids, flatModels, isOneSolid, keepingWhole, movedSolids, SOLID_BENDERS, solidBatchOf, solidsOf, type Geometry, type ModifierDef, type Shape } from '@svertik/engine';
import { deferredNoise } from './deform';
import { copiesNoise, deferredArrange, deferredClone, handingOver, deferredEcho, deferredMorph, deferredEach, deferredStyles, deferredRope, deferredEnds, deferredKeepBounds, deferredRigidPieces, deferredTexture, deferredImageFill, deferredRelief, deferredSwarm, deferredHop, deferredWarps, deferredWeighted, deferredFlow, deferredWind, deferredDust, weighGL, fieldChained, fieldPoints, unchained } from './each';
import { deferredEvent } from './event';
import { deferredGravity } from './flatfall';
import { deferredParticles } from './particles';
import { deferredMarble } from './marble';
import { evaluateForElement, type ElementValues, type ModifierContext } from '@svertik/engine';

const realEach = builtins.find((d) => d.type === 'each')!;
const ONE: ElementValues = { index: 0, count: 1, row: 0, column: 0, u: 0.5, v: 0.5, distance: 0, random: 0.5, span: 1, ring: 1, x: 0, y: 0, alive: 0, age: 0, species: 0, state: 0, speed: 0, pressure: 0, time: 0 };
/**
 * Each after a Clone 3D of a solid, holding a Marble: a liquid of its own on each copy (up to MOST_LIQUIDS, then
 * again from the first), all in one simulation, and the solid stays one draw.
 */
const eachOverCopies: ModifierDef<any> = {
  ...deferredEach,
  apply(geo, p, ctx) {
    const model = geo.solid3d && geo.solid3d.shapes === geo.shapes ? geo.solid3d : null;
    const inside = ctx.children.filter((c) => c.enabled);
    if (model?.copies && inside.length === 1 && inside[0]!.def.type === 'marble') {
      const marble = inside[0]!, params = evaluateForElement(marble.params, ONE, ctx.expressions);
      return deferredMarble.apply(geo, params, { ...ctx, ...(marble.id ? { id: marble.id } : {}), children: [], copyLiquids: true } as ModifierContext);
    }
    // (Anything else, on each copy as a whole.)
    return geo.shapes.some((shape) => solidBatchOf(shape)) ? onWhole(realEach, geo, p, ctx) : deferredEach.apply(geo, p, ctx);
  },
};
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
/** The keepers that only repaint or finish a solid: after a Gravity they do it to what falls. */
const REPAINTS = ['bevel', 'texture', 'relief', 'imagefill', 'marble', 'material', 'opacity', 'color', ...SOLID_BENDERS];
/** …and those that leave copies of a flat drawing where they fall, whole. */
const FLAT_KEEPERS = ['color', 'opacity'];
const MAKERS = ['extrude', 'revolve', 'polyhedron', 'inflate', 'mesh'], KEEPERS = ['crack', 'bevel', 'texture', 'relief', 'imagefill', 'marble', 'material', 'opacity', 'color', 'clone3d', 'randomseed', 'rotate3d', 'each', 'gravity', ...SOLID_BENDERS];
/**
 * On the GPU a solid is always drawn whole: its makers always make it so, those that keep it take it as it is, and
 * any other effect works on a box for each of its copies, whose moves and colours the solid takes (movedSolids). It is
 * never taken apart into faces: what needs them does nothing here.
 */
const onWhole = (raw: ModifierDef<any>, geo: Geometry, p: any, ctx: ModifierContext): Geometry => (CUTS.has(raw.type) ? geo : movedSolids(geo, ctx.light, ctx.history, (flat, history) => {
  const made = raw.apply(flat, p, { ...ctx, ...(history ? { history } : {}), final: false, last: false, weigh: undefined });
  // (One that draws lines or pieces of its own and found none in a box: not a drawing gone.)
  return made.shapes.length || raw.kind !== 'generator' ? made : flat;
}));
/** Effects that make pieces, bands or shadows of an outline: a box's mean nothing to a solid. */
const CUTS = new Set(['castshadow', 'slices', 'mosaic', 'fractal', 'objectfill']);
const PATTERNS = new Set(['texture', 'imagefill']);
/** Whatever an effect does, solids left whole come out of it as solids, or as they went in. */
const whole = (d: ModifierDef<any>): ModifierDef<any> => ({ ...d, apply(geo, p, ctx) {
  if (!geo.shapes.some((shape) => solidBatchOf(shape))) return d.apply(geo, p, ctx);
  // (What is a solid already isn't made one again: a solid for each of its faces.)
  if (MAKERS.includes(d.type)) return geo;
  // (Laid on the document or blended with what is under it, a pattern or a picture would need the faces: on the solid itself.)
  const on = PATTERNS.has(d.type) ? { ...p, mapping: 'local', blend: 'normal', ...(d.type === 'texture' ? { opacity: 1 } : {}) } : p;
  const made = keepingWhole(() => d.apply(geo, on, ctx));
  return solidsOf(geo) && made.shapes.length && !(solidsOf(made) && made.shapes.every((shape) => solidBatchOf(shape))) ? geo : made;
} });
const solids = (d: ModifierDef<any>, filters: ReadonlySet<string>, raw: ModifierDef<any>): ModifierDef<any> => MAKERS.includes(d.type)
  ? { ...d, apply: (geo, p, ctx) => d.apply(geo, p, { ...ctx, solids: true }) }
  : KEEPERS.includes(d.type)
    ? { ...d, batchesOf: [...(d.batchesOf ?? []), ...MAKERS, ...(d.type === 'clone3d' ? [] : ['clone3d']), ...(REPAINTS.includes(d.type) || d.type === 'rotate3d' ? ['gravity', 'crack'] : ['gravity', 'clone3d'].includes(d.type) ? ['crack'] : [])], apply: (geo, p, ctx) => d.apply(geo, p,
      // (A Clone 3D of a Random Instance's solids, which come as faces, makes them whole when nothing after it needs faces.)
      d.type === 'clone3d' || (d.type === 'gravity' && ctx.final && (ctx.following ?? ['?']).every((t) => (flatModels(geo) ? FLAT_KEEPERS : KEEPERS).includes(t) || filters.has(t))) ? { ...ctx, solids: true } : ctx) }
    : filters.has(d.type) ? d : { ...d, apply: (geo, p, ctx) => (geo.shapes.some((shape) => solidBatchOf(shape)) ? onWhole(raw, geo, p, ctx) : d.apply(geo, p, ctx)) };

/** Containers that weigh or number elements: holding nothing but Colors, they colour a solid's copies, pieces or faces and leave it whole. */
const CONTAINERS = new Set(['each', 'step', 'range', 'field', 'stagger']);
const colouring = (raw: ModifierDef<any>, d: ModifierDef<any>): ModifierDef<any> => (!CONTAINERS.has(d.type) ? d : { ...d, apply(geo, p, ctx) {
  const inside = ctx.children.filter((c) => c.enabled);
  // (With nothing in it, it leaves a solid as it is.)
  if (!inside.length && d.type !== 'field' && geo.shapes.some((shape) => solidBatchOf(shape))) return geo;
  const solid = inside.length && inside.every((c) => c.def.type === 'color') && geo.shapes.length && geo.shapes.every((shape) => solidBatchOf(shape)) ? solidsOf(geo) : null;
  return solid ? colouredSolids(geo, solid, ctx.light, (flat) => raw.apply(flat, p, { ...ctx, final: false, last: false })) : d.apply(geo, p, ctx);
} });

/** Noise marks shapes for the vertex shader (deform.ts); Each hands its copies over whole (each.ts), and Event works on them (event.ts). */
export function glModifiers(defs: readonly ModifierDef<any>[]): ModifierDef<any>[] {
  const filters = new Set(defs.filter((d) => d.kind === 'filter').map((d) => d.type));
  return defs.map((d) => { const gl = colouring(d, solids((d.type === 'noise' ? copiesNoise(deferredNoise) : d.type === 'each' ? eachOverCopies : d.type === 'clone' ? deferredClone : d.type === 'clone3d' ? handingOver(d) : d.type === 'echo' ? deferredEcho : d.type === 'morph' ? deferredMorph : d.type === 'event' ? deferredEvent : d.type === 'swarm' ? deferredSwarm : d.type === 'gravity' ? deferredGravity : d.type === 'hop' ? deferredHop : d.type === 'particles' ? deferredParticles : d.type === 'marble' ? deferredMarble : d.type === 'sand' ? deferredSand : d.type === 'explosion' ? deferredExplosion : d.type === 'rope' ? deferredRope : d.type === 'ends' ? deferredEnds : d.type === 'keepbounds' ? deferredKeepBounds : d.type === 'rigidpieces' ? deferredRigidPieces : d.type === 'texture' ? deferredTexture : d.type === 'relief' ? deferredRelief : d.type === 'imagefill' ? deferredImageFill : d.type === 'wind' ? deferredWind : d.type === 'flow' ? deferredFlow : d.type === 'arrange' ? deferredArrange : d.type === 'dust' ? deferredDust : SETTLING.has(d.type) ? deferredWeighted(d) : WEIGHTED.has(d.type) ? weighted(d) : deferredStyles[d.type] ?? deferredWarps[d.type] ?? d), filters, d)); return gl === d ? d : whole(keepingAir(gl)); });
}
