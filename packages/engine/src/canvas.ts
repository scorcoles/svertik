// A mount whose frames go to a painter from outside the engine (svertikGL), on its own <canvas> laid over the
// viewBox. The <svg> is the stage: its size, its fit, its pointer events and its coordinates.

import { objectsAt } from './hit-test';
import type { Engine } from './engine';
import type { DocumentResult } from './document';
import type { Geometry } from './geometry';
import type { SceneV1 } from './scene';
import { wireBodyKinds, wireColors } from './wire';

/**
 * A painter from outside the engine (svertikGL): its own <canvas> and what paints each frame's
 * geometry on it. What is under the pointer in its frames is found in their geometry (hit-test.ts).
 */
export interface ExternalPainter {
  canvas: HTMLCanvasElement;
  paint(geo: Geometry): void;
  /** Whether the next frames are moments looked for (a seek while held) and not the scene playing on: simulations then go back too. */
  scrub?(on: boolean): void;
  /** A frame as outlines only (Wire), `width` in the document's units. */
  wire(geo: Geometry, color: (node: string | undefined) => string, width: number): Geometry;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

export interface Mounted {
  update(scene: SceneV1): void;
  doc(): DocumentResult | null;
  /** The object under a point on screen (found in the frame's geometry), or null. */
  hit(clientX: number, clientY: number): string | null;
  /** The element that receives the pointer (to set its cursor). */
  surface(): HTMLCanvasElement;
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

/** Like `engine.mount`, each frame on the painter's canvas, which sits in a <foreignObject> over all the <svg> shows. */
export function mountCanvas(engine: Engine, svg: SVGSVGElement, scene: SceneV1, painter: ExternalPainter): Mounted {
  let last: DocumentResult | null = null;
  const doc = svg.ownerDocument;
  const holder = doc.createElementNS(SVG_NS, 'foreignObject');
  holder.setAttribute('data-svertik-canvas', '');
  painter.canvas.style.cssText = 'display:block;width:100%;height:100%';
  holder.appendChild(painter.canvas);
  svg.appendChild(holder);

  let lastScene = scene;
  let wireFor: SceneV1 | null = null;
  let wireLook = new Map<string, string>();
  const paint = (s: SceneV1) => {
    lastScene = s;
    last = engine.evaluateDocument(s);
    const geo = last.geometry;
    svg.setAttribute('viewBox', geo.viewBox.join(' '));
    // The canvas covers all of the stage the <svg> shows, not just the document: what lies outside the document
    // is seen there (Contain's bands; Clip hides it on the <svg> itself).
    const [vx, vy, vw, vh] = stageOf(svg, geo.viewBox);
    const set = (k: string, v: number) => { if (holder.getAttribute(k) !== String(v)) holder.setAttribute(k, String(v)); };
    set('x', vx); set('y', vy); set('width', vw); set('height', vh);
    let frame: Geometry = geo;
    if (svg.classList.contains('wire')) {
      // As the editor's canvas: a colour per object (bodies of a simulation yellow if fixed, cyan if they move), a
      // pixel of the screen wide, over Wire's own dark stage (no background of the document).
      if (wireFor !== s) { wireFor = s; const kinds = wireBodyKinds(s); wireLook = new Map([...wireColors(s)].map(([id, color]) => [id, kinds.get(id) === 'fixed' ? '#facc15' : kinds.get(id) === 'mobile' ? '#22d3ee' : color])); }
      const m = svg.getScreenCTM?.();
      const { background: _background, ...bare } = geo;
      frame = painter.wire(bare, (node) => wireLook.get(node ?? '') ?? '#22d3ee', 1 / Math.max(m ? Math.hypot(m.a, m.b) : 1, 1e-6));
    }
    painter.paint(vw === frame.viewBox[2] && vh === frame.viewBox[3] ? frame : { ...frame, viewBox: [vx, vy, vw, vh] });
  };
  paint(scene);
  // Wire switched on or off (W): repaint now, even on a still frame.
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
    hit(clientX, clientY) {
      // Found in the frame's geometry (nothing of it is in the DOM): its point in the document, a few screen pixels of
      // reach for thin lines.
      const m = svg.getScreenCTM?.();
      if (!last || !m) return null;
      const inv = m.inverse(), x = inv.a * clientX + inv.c * clientY + inv.e, y = inv.b * clientX + inv.d * clientY + inv.f;
      return objectsAt(last.geometry, x, y, 3 / Math.max(Math.hypot(m.a, m.b), 1e-6))[0] ?? null;
    },
    surface: () => painter.canvas,
    destroy() {
      watch?.disconnect();
      holder.remove();
    },
  };
}
