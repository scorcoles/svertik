// A mount whose frames go to live SVG elements or to a painter from outside the engine (svertikGL), on its own
// <canvas> laid over the viewBox. The <svg> stays the stage either way: its size, its fit, its pointer events and
// its coordinates; only the pixels change hands.

import { objectsAt } from './hit-test';
import type { Engine } from './engine';
import type { DocumentResult } from './document';
import type { Geometry } from './geometry';
import { renderInto, type ToSVGOptions } from './render';
import type { SceneV1 } from './scene';

/** Who paints a frame: `svg` (default), live SVG elements; `gl`, the painter given (see ExternalPainter). */
export type Renderer = 'svg' | 'gl';

/**
 * A painter from outside the engine (svertikGL, `renderer: 'gl'`): its own <canvas> and what paints each frame's
 * geometry on it. What is under the pointer in its frames is found in their geometry (hit-test.ts).
 */
export interface ExternalPainter {
  canvas: HTMLCanvasElement;
  paint(geo: Geometry): void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

export interface Mounted {
  update(scene: SceneV1): void;
  doc(): DocumentResult | null;
  /** Whether the last frame went to the painter's canvas (then the DOM has no shapes under the pointer). */
  onCanvas(): boolean;
  /** The object under a point on screen in a frame the painter painted (found in its geometry), or null. */
  hit(clientX: number, clientY: number): string | null;
  /** The element that receives the pointer while the painter paints (to set its cursor). */
  surface(): HTMLCanvasElement | null;
  /** The chosen renderer, and a new one (the current frame is repainted with it). */
  renderer(): Renderer;
  setRenderer(renderer: Renderer): void;
  destroy(): void;
}

/**
 * The part of the drawing an <svg> shows, in the viewBox's units: the viewBox itself, plus the bands at its sides
 * when it is fitted whole into a box of another shape (meet), or less than it when it fills the box (slice).
 * Stretched (`none`), or not laid out yet: the viewBox.
 */
function stageOf(svg: SVGSVGElement, viewBox: readonly [number, number, number, number]): [number, number, number, number] {
  const [vx, vy, vw, vh] = viewBox;
  const fit = svg.getAttribute('preserveAspectRatio') ?? '';
  const box = typeof svg.getBoundingClientRect === 'function' ? svg.getBoundingClientRect() : null;
  if (!box || !(box.width > 0) || !(box.height > 0) || !(vw > 0) || !(vh > 0) || fit.includes('none')) return [vx, vy, vw, vh];
  const sx = box.width / vw, sy = box.height / vh, scale = fit.includes('slice') ? Math.max(sx, sy) : Math.min(sx, sy);
  const w = box.width / scale, h = box.height / scale;
  // (Within a thousandth it is the document: the same frame as before.)
  if (Math.abs(w - vw) < vw * 1e-3 && Math.abs(h - vh) < vh * 1e-3) return [vx, vy, vw, vh];
  return [vx + (vw - w) / 2, vy + (vh - h) / 2, w, h];
}

/**
 * Like `engine.mount`, each frame as SVG or on the painter's canvas (see `Renderer`). The canvas sits in a
 * <foreignObject> over all the <svg> shows. Without a painter every frame is SVG.
 */
export function mountCanvas(engine: Engine, svg: SVGSVGElement, scene: SceneV1, initial: Renderer, options?: ToSVGOptions, external?: ExternalPainter): Mounted {
  let renderer = initial;
  let last: DocumentResult | null = null;
  let canvasFrame = false;
  let svgHasShapes = false;
  const doc = svg.ownerDocument;
  const holder = doc.createElementNS(SVG_NS, 'foreignObject');
  holder.setAttribute('data-svertik-canvas', '');
  if (external) {
    external.canvas.style.cssText = 'display:block;width:100%;height:100%';
    holder.appendChild(external.canvas);
  }
  holder.style.display = 'none';
  svg.appendChild(holder);

  let lastScene = scene;
  const paint = (s: SceneV1) => {
    lastScene = s;
    last = engine.evaluateDocument(s);
    const geo = last.geometry;
    // Wire (outlines only) is CSS on the SVG paths: while it is on, frames go to SVG.
    const wire = svg.classList.contains('wire');
    if (!external || wire || renderer !== 'gl') {
      if (canvasFrame) holder.style.display = 'none';
      canvasFrame = false;
      renderInto(svg, geo, options);
      svgHasShapes = true;
      return;
    }
    // Leaving SVG: its elements go (an empty frame keeps the viewBox).
    if (svgHasShapes) {
      renderInto(svg, { ...geo, shapes: [], filters: undefined }, options);
      svgHasShapes = false;
    }
    svg.setAttribute('viewBox', geo.viewBox.join(' '));
    // The canvas covers all of the stage the <svg> shows, not just the document: what lies outside the document
    // is seen there, as it is in SVG (Contain's bands; Clip hides it on the <svg> itself).
    const [vx, vy, vw, vh] = stageOf(svg, geo.viewBox);
    const set = (k: string, v: number) => { if (holder.getAttribute(k) !== String(v)) holder.setAttribute(k, String(v)); };
    set('x', vx); set('y', vy); set('width', vw); set('height', vh);
    if (!canvasFrame) holder.style.display = '';
    canvasFrame = true;
    external.paint(vw === geo.viewBox[2] && vh === geo.viewBox[3] ? geo : { ...geo, viewBox: [vx, vy, vw, vh] });
  };
  paint(scene);
  // Wire switched on or off (W): repaint now, with the renderer that suits it, even on a still frame.
  let wireWas = svg.classList.contains('wire');
  const watch = typeof MutationObserver === 'function' ? new MutationObserver(() => {
    const wire = svg.classList.contains('wire');
    if (wire !== wireWas) {
      wireWas = wire;
      paint(lastScene);
    }
  }) : null;
  watch?.observe(svg, { attributes: true, attributeFilter: ['class'] });
  return {
    update: paint,
    doc: () => last,
    onCanvas: () => canvasFrame,
    hit(clientX, clientY) {
      // Found in the frame's geometry (nothing of it is in the DOM): its point in the document, a few screen pixels of
      // reach for thin lines.
      const m = svg.getScreenCTM?.();
      if (!canvasFrame || !last || !m) return null;
      const inv = m.inverse(), x = inv.a * clientX + inv.c * clientY + inv.e, y = inv.b * clientX + inv.d * clientY + inv.f;
      return objectsAt(last.geometry, x, y, 3 / Math.max(Math.hypot(m.a, m.b), 1e-6))[0] ?? null;
    },
    surface: () => (canvasFrame ? external!.canvas : null),
    renderer: () => renderer,
    setRenderer(next) {
      if (next === renderer) return;
      renderer = next;
      paint(lastScene);
    },
    destroy() {
      watch?.disconnect();
      holder.remove();
    },
  };
}
