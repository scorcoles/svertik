// The effects this editor offers, in one place. The editor comes in two flavours, chosen when it is built
// (VITE_FLAVOR): `svg` (the default) with every effect of the engine, and `gl` (svertikGL), which paints with the
// GPU and starts with none: effects join it one by one as they get a GPU version (GL_EFFECTS).
import { builtins as allEffects } from '@svertik/engine';

export type Flavor = 'svg' | 'gl';
export const FLAVOR: Flavor = (import.meta.env?.VITE_FLAVOR as string | undefined) === 'gl' ? 'gl' : 'svg';

/** The effects svertikGL has so far. */
export const GL_EFFECTS: ReadonlySet<string> = new Set<string>([
  // On the GPU at the end of a stack (a matrix: see @svertik/gl's place.ts); on the CPU elsewhere.
  'transform',
  'rotate3d',
  // Copies that are their source through a matrix: GPU instances (see @svertik/gl's painter.ts).
  'clone',
  // Each runs on the CPU (its formulas per element); Noise moves points in the vertex shader (glModifiers).
  'each',
  'noise',
  'color',
]);

export const builtins: typeof allEffects = FLAVOR === 'gl' ? allEffects.filter((m) => GL_EFFECTS.has(m.type)) : allEffects;
