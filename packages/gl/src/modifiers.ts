// The engine's effects as svertikGL evaluates them: the ones with a GPU version leave their work to the painter.
import type { ModifierDef } from '@svertik/engine';
import { deferredNoise } from './deform';
import { deferredArrange, deferredClone, deferredEcho, deferredEach, deferredStyles, deferredRope, deferredEnds, deferredKeepBounds, deferredRigidPieces, deferredTexture, deferredImageFill, deferredRelief, deferredSwarm, deferredHop, deferredWarps, deferredWeighted, deferredWind, weighGL } from './each';
import { deferredEvent } from './event';
import { deferredParticles } from './particles';
import { deferredMarble } from './marble';
import { deferredSand } from './sand';
import { deferredGrowth } from './growth';

/** Range, Field, Stagger and Life left to draw their result: the engine weighs the elements, the GPU applies the nested effects (each.ts). */
const WEIGHTED = new Set(['range', 'field', 'stagger', 'life']);
/** (A Field weighs by where each copy is: not known here after a Swarm on the GPU.) */
const SETTLING = new Set(['range', 'stagger']);
const weighted = (d: ModifierDef<any>): ModifierDef<any> => ({ ...d, apply: (geo, p, ctx) => d.apply(geo, p, ctx.final ? { ...ctx, weigh: weighGL } : ctx) });

/** Noise marks shapes for the vertex shader (deform.ts); Each hands its copies over whole (each.ts), and Event works on them (event.ts). */
export function glModifiers(defs: readonly ModifierDef<any>[]): ModifierDef<any>[] {
  return defs.map((d) => (d.type === 'noise' ? deferredNoise : d.type === 'each' ? deferredEach : d.type === 'clone' ? deferredClone : d.type === 'echo' ? deferredEcho : d.type === 'event' ? deferredEvent : d.type === 'swarm' ? deferredSwarm : d.type === 'hop' ? deferredHop : d.type === 'particles' ? deferredParticles : d.type === 'marble' ? deferredMarble : d.type === 'sand' ? deferredSand : d.type === 'growth' ? deferredGrowth : d.type === 'rope' ? deferredRope : d.type === 'ends' ? deferredEnds : d.type === 'keepbounds' ? deferredKeepBounds : d.type === 'rigidpieces' ? deferredRigidPieces : d.type === 'texture' ? deferredTexture : d.type === 'relief' ? deferredRelief : d.type === 'imagefill' ? deferredImageFill : d.type === 'wind' ? deferredWind : d.type === 'arrange' ? deferredArrange : SETTLING.has(d.type) ? deferredWeighted(d) : WEIGHTED.has(d.type) ? weighted(d) : deferredStyles[d.type] ?? deferredWarps[d.type] ?? d));
}
