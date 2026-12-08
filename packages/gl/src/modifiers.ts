// The engine's effects as svertikGL evaluates them: the ones with a GPU version leave their work to the painter.
import type { ModifierDef } from '@svertik/engine';
import { deferredNoise } from './deform';
import { deferredArrange, deferredClone, deferredEach, deferredStyles, deferredSwarm, deferredWarps, weighGL } from './each';
import { deferredEvent } from './event';

/** Range, Field and Stagger left to draw their result: the engine weighs the elements, the GPU applies the nested effects (each.ts). */
const WEIGHTED = new Set(['range', 'field', 'stagger']);
const weighted = (d: ModifierDef<any>): ModifierDef<any> => ({ ...d, apply: (geo, p, ctx) => d.apply(geo, p, ctx.final ? { ...ctx, weigh: weighGL } : ctx) });

/** Noise marks shapes for the vertex shader (deform.ts); Each hands its copies over whole (each.ts), and Event works on them (event.ts). */
export function glModifiers(defs: readonly ModifierDef<any>[]): ModifierDef<any>[] {
  return defs.map((d) => (d.type === 'noise' ? deferredNoise : d.type === 'each' ? deferredEach : d.type === 'clone' ? deferredClone : d.type === 'event' ? deferredEvent : d.type === 'swarm' ? deferredSwarm : d.type === 'arrange' ? deferredArrange : WEIGHTED.has(d.type) ? weighted(d) : deferredStyles[d.type] ?? deferredWarps[d.type] ?? d));
}
