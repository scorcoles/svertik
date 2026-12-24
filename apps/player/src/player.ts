// svertik for the web: plays a scene in any page.
//
//   <svg id="logo"></svg>
//   <script type="module">
//     import { play } from './svertik.js';
//     await play(scene, '#logo');
//   </script>
//
// Or without writing any code: mark the <svg> and it is found and played.
//
//   <svg id="logo" data-svertik="scene.json"></svg>
//
// It paints with the GPU (svertikGL), which needs WebGPU: without it, a notice shows in the scene's place.
//
// The bundle carries the engine and nothing else: a scene's effects are loaded when it needs them (each
// one is a chunk of its own), and the fonts and the SVG importer only if the scene uses them.

import { createEngine, createPlayer, installWire, isScene, prepareScene, registerFont, resolveSources, type SceneV1, type WireOptions } from '@svertik/engine/player';
import { canPaintGL, startGL } from './gl';

export interface PlayOptions {
  /** How long each computed frame took (to measure). */
  onFrame?: (info: { ms: number; t: number }) => void;
  /**
   * Wire view (outlines only, a colour per kind of object): `true` toggles it with the W key; or give
   * the key and whether to start in Wire. Off by default, so an embedded scene does not take keys.
   */
  wire?: boolean | WireOptions;
  /** Pixels the GPU paints per CSS px, at most (2 by default). Fewer are less work, as a phone may need; the drawing is softer. */
  pixelRatio?: number;
}

export interface Playing {
  /** The scene, as it is playing. */
  scene: SceneV1;
  /** The <svg> it plays in (its frames go on a <canvas> laid over it). */
  svg: SVGSVGElement;
  /** Paints again (if the scene changed). */
  refresh(): void;
  /** Carries on after `pause`, from the same time. */
  play(): void;
  /** Freezes the frame on screen: the clock, the simulations and the pointer stop until `play`. */
  pause(): void;
  /** Whether it is paused. */
  paused(): boolean;
  /** The scene's time now, and its timeline's length, in seconds. */
  time(): number;
  duration(): number;
  /** Goes to a time of the timeline (seconds); paused, it shows that frame and stays paused. */
  seek(seconds: number): void;
  /** Starts the scene again as it opened: from zero, without what the visitor did. */
  restart(): void;
  /** Gives a document variable (what formulas read as `$name`) another value. False when the scene has none so named. */
  set(name: string, value: number): boolean;
  /** The document variables that are plain numbers, with their values now. */
  variables(): Record<string, number>;
  /** Stops the animation and removes its listeners. */
  stop(): void;
}

/** Where to draw: a selector, an <svg>, or a container (an <svg> is made inside it). */
function resolveSVG(target: string | Element): SVGSVGElement {
  const el = typeof target === 'string' ? document.querySelector(target) : target;
  if (!el) throw new Error(`svertik: "${String(target)}" not found`);
  if (el instanceof SVGSVGElement) return el;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  el.appendChild(svg);
  return svg;
}

/** Reads the SVGs a scene keeps outside (`href`), relative to `base` (the JSON's URL). */
export function withSources(scene: SceneV1, base: string = document.baseURI): Promise<SceneV1> {
  return resolveSources(scene, async (href) => {
    const url = new URL(href, new URL(base, document.baseURI)).href;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`svertik: can't read the SVG "${url}" (${res.status})`);
    return res.text();
  });
}

/** Loads a scene from a JSON file (a project or a bare scene), with the SVGs it keeps apart. */
export async function loadScene(url: string): Promise<SceneV1> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`svertik: can't read "${url}" (${res.status})`);
  const data = (await res.json()) as { svertik?: string; scene?: unknown; canvas?: string };
  const scene = (data.svertik === 'project' ? data.scene : data) as SceneV1;
  if (!isScene(scene)) throw new Error(`svertik: "${url}" is not a scene`);
  // Projects from before scene.background kept it as the editor's canvas colour.
  if (data.svertik === 'project' && data.canvas && !scene.background) scene.background = data.canvas;
  return withSources(scene, url);
}

/** What shows where a scene can't be painted. */
const NO_GPU = 'This drawing needs WebGPU, and this browser does not have it.';

/** The notice, in the scene's place, in the size of the page's own text. */
function noticeIn(svg: SVGSVGElement): void {
  const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  text.setAttribute('data-svertik-notice', '');
  for (const [k, v] of [['x', '50%'], ['y', '50%'], ['text-anchor', 'middle'], ['dominant-baseline', 'middle'], ['fill', 'currentColor']] as const) text.setAttribute(k, v);
  text.textContent = NO_GPU;
  svg.removeAttribute('viewBox');
  svg.replaceChildren(text);
}

/**
 * Prepares the scene (downloads only its effects and, if needed, its fonts) and plays it.
 * Returns the player, to drive it from the page: pause and play, go to a time, change a document variable, stop.
 * Where the browser has no WebGPU it leaves a notice in the scene's place and rejects.
 * The same object is left on the <svg> as `svg.svertik`, for scenes mounted from markup.
 */
export async function play(scene: SceneV1, target: string | Element, options: PlayOptions = {}): Promise<Playing> {
  if (!isScene(scene)) throw new Error('svertik: not a valid scene');
  const svg = resolveSVG(target);
  const { wire: _wire, pixelRatio, ...playerOptions } = options;
  const effects = canPaintGL() ? await prepareScene(scene) : [];
  const gl = await startGL(effects, pixelRatio ? { pixelRatio } : {});
  if (!gl) {
    noticeIn(svg);
    throw new Error('svertik: this browser has no WebGPU, which painting a scene needs');
  }
  const player = createPlayer(createEngine(gl.effects, { locals: true }), svg, scene, { ...playerOptions, painter: gl.painter });
  const wire = options.wire ? installWire(svg, scene, options.wire === true ? {} : options.wire) : null;
  const playing: Playing = {
    scene, svg, refresh: player.refresh,
    play: () => player.resume(),
    pause: () => player.hold(),
    paused: () => player.held(),
    time: () => player.time(),
    duration: () => player.duration(),
    seek: (seconds) => player.seek(seconds),
    restart: () => player.restart(),
    set: (name, value) => player.setVariable(name, value),
    variables: () => player.variables(),
    stop() { wire?.dispose(); player.stop(); gl.dispose(); },
  };
  (svg as SVGSVGElement & { svertik?: Playing }).svertik = playing;
  return playing;
}

/**
 * Plays every marked scene: `<svg data-svertik="scene.json">` (a JSON file) or
 * `<svg data-svertik-scene='{"version":1,…}'>` (the scene inline).
 */
export async function mountAll(root: ParentNode = document): Promise<Playing[]> {
  const out: Playing[] = [];
  const els = Array.from(root.querySelectorAll('[data-svertik], [data-svertik-scene]'));
  for (const el of els) {
    const inline = el.getAttribute('data-svertik-scene');
    const url = el.getAttribute('data-svertik');
    try {
      const scene = inline ? await withSources(JSON.parse(inline) as SceneV1) : await loadScene(url!);
      out.push(await play(scene, el));
    } catch (err) {
      console.error('svertik: could not play the scene', err);
    }
  }
  return out;
}

// When the module loads, the marked scenes play by themselves.
if (typeof document !== 'undefined') {
  const start = () => void mountAll();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
}

export { createEngine, createPlayer, prepareScene, isScene, registerFont };
export type { SceneV1 };
