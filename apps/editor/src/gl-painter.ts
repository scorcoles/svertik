// svertikGL (the GPU) for the players: the Play page and the editor's Play. It paints unless told otherwise; the
// debug panel's choice of renderer is kept in this browser. svertikGL itself is loaded only when it paints.
import type { ExternalPainter, Geometry, ModifierDef } from '@svertik/engine';
import type { RendererChoice } from './fpsmeter';

const KEY = 'svertik.renderer';
const CHOICES: readonly RendererChoice[] = ['gl', 'svg'];

/**
 * The renderer to start with: `asked` (an address's ?renderer=) if it is one, else the one kept, else svertikGL. Where
 * the browser has no WebGPU it is always SVG: svertikGL is written for WebGPU only.
 */
export function startRenderer(asked?: string | null): RendererChoice {
  const kept = (() => { try { return localStorage.getItem(KEY); } catch { return null; } })();
  if (!(typeof navigator !== 'undefined' && 'gpu' in navigator)) return 'svg';
  const choice = (asked ?? kept ?? 'gl') as RendererChoice;
  return CHOICES.includes(choice) ? choice : 'gl';
}

export function keepRenderer(choice: RendererChoice) {
  try { localStorage.setItem(KEY, choice); } catch { /* private mode: only this time */ }
}

export interface GLFrame { ms: number; batches: number; built: number; /** A simulation is still reaching its time (see createGLPainter's `patient`). */ behind?: boolean }

export interface GLPainter {
  /** For createPlayer's `painter`. */
  painter: ExternalPainter;
  /** The engine's effects as svertikGL needs them (create the engine with them and `{ locals: true }`). */
  effects: ModifierDef<any>[];
  /** Where the copies of the last frame's GPU simulations are (see GLView.flocks). */
  flocks(): Promise<Map<string, Float32Array>>;
  /** A frame as outlines only (Wire): thin lines in each object's colour, `width` in the document's units. */
  wire(geo: Geometry, color: (node: string | undefined) => string, width: number): Geometry;
  dispose(): void;
}

/** Starts svertikGL, or null when it can't (no GPU interface): the player then paints as usual. */
export async function createGLPainter(effects: readonly ModifierDef<any>[], options: { onFrame?: (info: GLFrame) => void; /** The caller paints again while a frame comes `behind`. */ patient?: boolean } = {}): Promise<GLPainter | null> {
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
      wire: (geo, color, width) => gl.wireGeometry(geo, { color, width }),
      dispose: () => view.dispose(),
    };
  } catch (error) {
    console.warn('svertik: svertikGL could not start; painting as usual', error);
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
