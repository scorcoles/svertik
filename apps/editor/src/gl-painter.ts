// svertikGL (the GPU) for the players: the Play page and the editor's Play. It paints unless told otherwise; the
// debug panel's choice of renderer is kept in this browser. svertikGL itself is loaded only when it paints.
import type { ExternalPainter, ModifierDef } from '@svertik/engine';
import type { RendererChoice } from './fpsmeter';

const KEY = 'svertik.renderer';
const CHOICES: readonly RendererChoice[] = ['gl', 'auto', 'svg', 'canvas'];

/**
 * The renderer to start with: `asked` (an address's ?renderer=) if it is one, else the one kept, else svertikGL where
 * the browser has WebGPU and the automatic one where it hasn't (WebGL2 is three's fallback, not checked: ask for it).
 */
export function startRenderer(asked?: string | null): RendererChoice {
  const kept = (() => { try { return localStorage.getItem(KEY); } catch { return null; } })();
  const fallback: RendererChoice = typeof navigator !== 'undefined' && 'gpu' in navigator ? 'gl' : 'auto';
  const choice = (asked ?? kept ?? fallback) as RendererChoice;
  return CHOICES.includes(choice) ? choice : fallback;
}

export function keepRenderer(choice: RendererChoice) {
  try { localStorage.setItem(KEY, choice); } catch { /* private mode: only this time */ }
}

export interface GLFrame { ms: number; batches: number; built: number }

export interface GLPainter {
  /** For createPlayer's `painter`. */
  painter: ExternalPainter;
  /** The engine's effects as svertikGL needs them (create the engine with them and `{ locals: true }`). */
  effects: ModifierDef<any>[];
  dispose(): void;
}

/** Starts svertikGL, or null when it can't (no GPU interface): the player then paints as usual. */
export async function createGLPainter(effects: readonly ModifierDef<any>[], options: { forceWebGL?: boolean; onFrame?: (info: GLFrame) => void } = {}): Promise<GLPainter | null> {
  try {
    const gl = await import('@svertik/gl');
    const canvas = document.createElement('canvas');
    // ?glfilters=off|raw in the address: to look for a fault in the filters (see createGLView).
    const asked = new URLSearchParams(location.search);
    const filters = asked.get('glfilters');
    // ?glnoise=fast and ?glpieces=8: choices under trial, to compare on a device (see svertikGL's tuning.ts).
    const trial = { fastNoise: asked.get('glnoise') === 'fast', wavePieces: Number(asked.get('glpieces')) || undefined };
    const view = await gl.createGLView(canvas, { forceWebGL: !!options.forceWebGL, ...trial, ...(filters === 'off' || filters === 'raw' || filters === 'direct' || filters === 'tint' ? { filters } : {}) });
    let size = '';
    console.info(`svertik: painting with svertikGL (${view.backend})`);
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
      },
      effects: gl.glModifiers(effects),
      dispose: () => view.dispose(),
    };
  } catch (error) {
    console.warn('svertik: svertikGL could not start; painting as usual', error);
    return null;
  }
}
