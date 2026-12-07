// The engine's effects as svertikGL evaluates them: the ones with a GPU version leave their work to the painter.
import type { ModifierDef } from '@svertik/engine';
import { deferredNoise } from './deform';
import { deferredClone, deferredEach, deferredStyles, deferredSwarm, deferredWarps } from './each';
import { deferredEvent } from './event';

/** Noise marks shapes for the vertex shader (deform.ts); Each hands its copies over whole (each.ts), and Event works on them (event.ts). */
export function glModifiers(defs: readonly ModifierDef<any>[]): ModifierDef<any>[] {
  return defs.map((d) => (d.type === 'noise' ? deferredNoise : d.type === 'each' ? deferredEach : d.type === 'clone' ? deferredClone : d.type === 'event' ? deferredEvent : d.type === 'swarm' ? deferredSwarm : deferredStyles[d.type] ?? deferredWarps[d.type] ?? d));
}
