// svertikGL (the GPU) for the embedded player: loaded, in a chunk of its own, only where it paints (the browser has
// WebGPU and the page didn't ask for SVG). Without it the player paints SVG, as before.
import type { ExternalPainter, ModifierDef } from '@svertik/engine/player';

export interface GLStart {
  painter: ExternalPainter;
  /** The engine's effects as svertikGL needs them (the engine is made with them and `{ locals: true }`). */
  effects: ModifierDef<any>[];
  dispose(): void;
}

/** Whether this browser can paint with svertikGL (it is written for WebGPU). */
export const canPaintGL = (): boolean => typeof navigator !== 'undefined' && 'gpu' in navigator;

/** Starts svertikGL over a scene's effects, or null when it can't (the player then paints SVG). */
export async function startGL(effects: readonly ModifierDef<any>[], options: { pixelRatio?: number } = {}): Promise<GLStart | null> {
  if (!canPaintGL()) return null;
  try {
    const gl = await import('@svertik/gl');
    const canvas = document.createElement('canvas');
    const view = await gl.createGLView(canvas, options);
    let size = '';
    return {
      painter: {
        canvas,
        paint(geo) {
          // Laid over the viewBox by the player: its size follows the stage.
          const r = canvas.getBoundingClientRect(), now = `${r.width}x${r.height}`;
          if (now !== size) { size = now; view.resize(); }
          view.render(geo);
        },
        scrub: (on) => view.scrub(on),
      },
      effects: gl.glModifiers(effects),
      dispose: () => view.dispose(),
    };
  } catch (error) {
    console.warn('svertik: the GPU could not start; painting SVG', error);
    return null;
  }
}
