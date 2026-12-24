// svertikGL (the GPU) for the editor's canvas, its Play and the Play page. It needs WebGPU.
import type { ExternalPainter, Geometry, ModifierDef } from '@svertik/engine';

/** What shows where svertikGL can't paint (goes through t() where it is shown). */
export const NO_GPU = 'svertik draws with WebGPU, and this browser does not have it. Try an up-to-date Chrome, Edge or Safari.';

export interface GLFrame { ms: number; batches: number; built: number; /** A simulation is still reaching its time (see createGLPainter's `patient`). */ behind?: boolean }

export interface GLPainter {
  /** For createPlayer's `painter`. */
  painter: ExternalPainter;
  /** The engine's effects as svertikGL needs them (create the engine with them and `{ locals: true }`). */
  effects: ModifierDef<any>[];
  /** Where the copies of the last frame's GPU simulations are (see GLView.flocks). */
  flocks(): Promise<Map<string, Float32Array>>;
  /** A frame as outlines only (Wire): thin lines in each object's colour, `width` in the document's units. */
  wire(geo: Geometry, color: (node: string | undefined) => string, width: number, opacity?: number): Geometry;
  dispose(): void;
}

/** Starts svertikGL, or null when it can't (no WebGPU): the caller then shows NO_GPU. */
export async function createGLPainter(effects: readonly ModifierDef<any>[], options: { onFrame?: (info: GLFrame) => void; /** The caller paints again while a frame comes `behind`. */ patient?: boolean } = {}): Promise<GLPainter | null> {
  if (!(typeof navigator !== 'undefined' && 'gpu' in navigator)) return null;
  try {
    const gl = await import('@svertik/gl');
    const canvas = document.createElement('canvas');
    // ?glfilters=off|raw in the address: to look for a fault in the filters (see createGLView).
    const asked = new URLSearchParams(location.search);
    const filters = asked.get('glfilters');
    // ?glnoise=fast and ?glpieces=8: choices under trial, to compare on a device (see svertikGL's tuning.ts).
    const trial = { fastNoise: asked.get('glnoise') === 'fast', wavePieces: Number(asked.get('glpieces')) || undefined };
    const view = await gl.createGLView(canvas, { ...trial, patient: options.patient, ...(filters === 'off' || filters === 'raw' || filters === 'direct' || filters === 'tint' ? { filters } : {}) });
    let size = '';
    console.info('svertik: painting with svertikGL');
    return {
      painter: {
        canvas,
        paint(geo) {
          // Laid over the viewBox by the player: its size follows the stage.
          const r = canvas.getBoundingClientRect(), now = `${r.width}x${r.height}`;
          if (now !== size) { size = now; view.resize(); }
          const info = view.render(geo);
          options.onFrame?.(info);
        },
        scrub: (on) => view.scrub(on),
        wire: (geo, color, width) => gl.wireGeometry(geo, { color, width }),
      },
      effects: gl.glModifiers(effects),
      flocks: () => view.flocks(),
      wire: (geo, color, width, opacity) => gl.wireGeometry(geo, { color, width, opacity }),
      dispose: () => view.dispose(),
    };
  } catch (error) {
    console.warn('svertik: svertikGL could not start', error);
    return null;
  }
}

/** svertikGL painting frames of an exact size to be read back, one after another (the video export). */
export interface GLFrames {
  /** The engine's effects as svertikGL needs them (create the engine with them and `{ locals: true }`). */
  effects: ModifierDef<any>[];
  canvas: HTMLCanvasElement;
  /** Paints a frame, `width` × `height` px; the canvas holds it until the browser's next task. */
  paint(geo: Geometry, width: number, height: number): void;
  dispose(): void;
}

/** A svertikGL of its own for frames (its simulations start from zero), or null when it can't. */
export async function createGLFrames(effects: readonly ModifierDef<any>[]): Promise<GLFrames | null> {
  try {
    const gl = await import('@svertik/gl');
    const canvas = document.createElement('canvas');
    const view = await gl.createGLView(canvas);
    let size = '';
    return {
      effects: gl.glModifiers(effects),
      canvas,
      paint(geo, width, height) {
        if (size !== `${width}x${height}`) { size = `${width}x${height}`; view.resize({ width, height }); }
        view.render(geo);
      },
      dispose: () => view.dispose(),
    };
  } catch (error) {
    console.warn('svertik: svertikGL could not start for the frames', error);
    return null;
  }
}

/** One painter for all the small pictures of the panels (presets, patterns): each would otherwise start a GPU view of its own. */
let shared: { frames: Promise<GLFrames | null>; users: number } | null = null;

/** The panels' painter, started by the first to ask and let go by the last. Paint and read its canvas in one go: others use it too. */
export function shareGLFrames(effects: readonly ModifierDef<any>[]): { frames: Promise<GLFrames | null>; release(): void } {
  const mine = (shared ??= { frames: createGLFrames(effects), users: 0 });
  mine.users++;
  let held = true;
  return {
    frames: mine.frames,
    release() {
      if (!held) return;
      held = false;
      // (A moment later: choosing another effect lets go and asks again at once.)
      setTimeout(() => {
        if (--mine.users > 0) return;
        if (shared === mine) shared = null;
        void mine.frames.then((made) => made?.dispose());
      }, 1000);
    },
  };
}
