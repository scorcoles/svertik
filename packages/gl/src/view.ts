// svertikGL's view: a <canvas> that paints the engine's frames with the GPU. three.js's WebGPU renderer, which
// falls back to WebGL2 where the browser has no WebGPU. An orthographic camera on the frame's viewBox, with y
// pointing down as in SVG.
import { parseColor, type Geometry } from '@svertik/engine';
import { Color, LinearSRGBColorSpace, OrthographicCamera, Scene } from 'three';
import { WebGPURenderer } from 'three/webgpu';
import { createFilters } from './filters';
import { createPainter, type PainterStats } from './painter';

export interface GLView {
  /** Which GPU interface is painting: WebGPU, or WebGL2 as the fallback. */
  readonly backend: 'webgpu' | 'webgl2';
  /**
   * Paints a frame. Shapes with a `local` (an engine made with `{ locals: true }`) are kept between frames while
   * they only move. Returns how long building and submitting it took (ms), and how many shapes were kept or built.
   */
  render(geo: Geometry): { ms: number } & PainterStats;
  /** The canvas's size in CSS px (it follows its element by default; call after a layout change). */
  resize(): void;
  dispose(): void;
}

export interface GLViewOptions {
  /** Clear colour when the frame has no background (default: transparent). */
  clear?: string;
  /** Force WebGL2 even where WebGPU exists (to compare). */
  forceWebGL?: boolean;
  /** To look for a fault in the filters: `off` paints without them, `raw` paints their groups apart but runs none. */
  filters?: 'off' | 'raw' | 'direct' | 'tint';
}

export async function createGLView(canvas: HTMLCanvasElement, options: GLViewOptions = {}): Promise<GLView> {
  const renderer = new WebGPURenderer({ canvas, antialias: true, alpha: true, stencil: true, forceWebGL: !!options.forceWebGL });
  // No colour conversion on output: colours arrive in sRGB and blend there, as in SVG (see meshes.ts).
  renderer.outputColorSpace = LinearSRGBColorSpace;
  await renderer.init();
  const backend: GLView['backend'] = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'webgpu' : 'webgl2';
  const scene = new Scene();
  const camera = new OrthographicCamera(0, 1, 0, 1, -1000, 1000);
  const painter = createPainter();
  scene.add(painter.group);
  const filters = createFilters(renderer, options.filters && options.filters !== 'off' ? options.filters : null);
  let width = 0, height = 0;

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    width = Math.max(1, Math.round(rect.width));
    height = Math.max(1, Math.round(rect.height));
    renderer.setPixelRatio(Math.min(2, globalThis.devicePixelRatio || 1));
    renderer.setSize(width, height, false);
  };
  resize();

  return {
    backend,
    render(geo) {
      const t0 = performance.now();
      // The viewBox fitted into the canvas without distortion (as SVG's xMidYMid meet).
      const [vx, vy, vw, vh] = geo.viewBox;
      const fit = Math.min(width / Math.max(1e-6, vw), height / Math.max(1e-6, vh));
      const halfW = width / fit / 2, halfH = height / fit / 2;
      const cx = vx + vw / 2, cy = vy + vh / 2;
      // top < bottom: y grows downwards, as in the document.
      camera.left = cx - halfW; camera.right = cx + halfW; camera.top = cy - halfH; camera.bottom = cy + halfH;
      camera.updateProjectionMatrix();
      const background = geo.background ?? options.clear;
      const rgba = background ? parseColor(background) : null;
      if (rgba) renderer.setClearColor(new Color().setRGB(rgba[0] / 255, rgba[1] / 255, rgba[2] / 255, LinearSRGBColorSpace), rgba[3]);
      else renderer.setClearColor(0x000000, 0);
      const stats = painter.update(geo, fit * renderer.getPixelRatio());
      // With filters, the frame is painted in pieces (see filters.ts); without, at once.
      const meshes = painter.group.children;
      const wraps = meshes.map((mesh) => mesh.userData.wrap as string[]);
      if (options.filters !== 'off' && geo.filters && wraps.some((w) => w.length)) filters.render(scene, camera, meshes, wraps, geo.filters, fit * renderer.getPixelRatio(), [camera.left, camera.top, camera.right - camera.left, camera.bottom - camera.top]);
      else renderer.render(scene, camera);
      return { ms: performance.now() - t0, ...stats };
    },
    resize,
    dispose() {
      painter.dispose();
      filters.dispose();
      renderer.dispose();
    },
  };
}
