// Images on the GPU: an image object (`Shape.image`, a picture on its rectangle) and an image painted inside a
// shape (`Shape.imageFill`, the Image effect). Both are a fill whose colour comes from a picture: each pixel finds
// where it falls on the picture from its place in the document.
import { imageFillMatrix, invert, parseColor, type Mat, type Shape } from '@svertik/engine';
import { LinearFilter, Texture, Vector3, Vector4 } from 'three';
import { abs, dFdx, dFdy, float, fract, max, modelWorldMatrix, positionLocal, select, step, texture, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import { MeshBasicNodeMaterial } from 'three/webgpu';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

interface Picture { texture: Texture; width: number; height: number; used: number }

/** Pictures by address (kept while in use; see `sweepImages`), and who wants to know when one arrives. */
const pictures = new Map<string, Picture>();
const waiting = new Set<() => void>();
let tick = 0;

/** Calls `fn` whenever a picture has loaded (to paint again); returns how to stop. */
export function onImage(fn: () => void): () => void {
  waiting.add(fn);
  return () => { waiting.delete(fn); };
}

/** A frame has passed: pictures nobody has asked for in a long while are let go. */
export function sweepImages(): void {
  tick++;
  if (tick % 600) return;
  for (const [href, p] of pictures) if (tick - p.used > 1800) { p.texture.dispose(); pictures.delete(href); }
}

export function pictureOf(href: string): Picture | null {
  let p = pictures.get(href);
  if (!p) {
    if (typeof Image === 'undefined') return null;
    const img = new Image();
    // The GPU only takes pictures it may read.
    if (!href.startsWith('data:') && !href.startsWith('blob:')) img.crossOrigin = 'anonymous';
    const tex = new Texture(img);
    // Rows as they come (the first at the top); colours as they are (sRGB end to end, see meshes.ts).
    tex.flipY = false;
    tex.magFilter = LinearFilter;
    const made: Picture = (p = { texture: tex, width: 0, height: 0, used: tick });
    img.onload = () => {
      made.width = img.naturalWidth;
      made.height = img.naturalHeight;
      tex.needsUpdate = true;
      for (const fn of waiting) fn();
    };
    img.src = href;
    pictures.set(href, p);
  }
  p.used = tick;
  return p;
}

/**
 * Where a picture goes: the matrix from the picture (0–1 across and down) to the document, for a picture of
 * `width` × `height` px. Null when it has no size.
 */
export function imagePlace(shape: Shape, width: number, height: number): Mat | null {
  if (shape.image) {
    // Its rectangle onto the footprint as the engine left it (start, right, …, bottom).
    const sp = shape.subpaths[0];
    if (!sp || sp.segs.length < 3) return null;
    const [x, y] = sp.start, [rx, ry] = sp.segs[0]!.p, [bx, by] = sp.segs[2]!.p;
    return [rx - x, ry - y, bx - x, by - y, x, y];
  }
  return imageFillMatrix(shape, width, height);
}

/** An Image Fill's Repeat as the shader takes it: 0 none, 1 repeat, 2 mirror. */
export const tilingOf = (shape: Shape): number => (shape.imageFill?.repeat === 'repeat' ? 1 : shape.imageFill?.repeat === 'mirror' ? 2 : 0);

/**
 * The picture at `at` (0–1 across it), with `tiling` (see tilingOf): beyond it, nothing, the picture again, or the
 * picture turned over tile by tile. (Sampled with the slope of the unwrapped place, so tile seams stay sharp.)
 */
export function sampled(map: N, at: N, tiling: N): { inside: N; texel: N } {
  const wrapped: N = fract(at);
  const turned: N = abs(fract(at.mul(0.5)).mul(2).sub(1)).oneMinus();
  const uv: N = select(tiling.lessThan(0.5), at.clamp(0, 1), select(tiling.lessThan(1.5), wrapped, turned));
  const edge: N = step(0, at.x).mul(step(at.x, 1)).mul(step(0, at.y)).mul(step(at.y, 1));
  return { inside: select(tiling.lessThan(0.5), edge, float(1)), texel: map.sample(uv).grad(dFdx(at), dFdy(at)) };
}

export interface ImagePass {
  material: MeshBasicNodeMaterial;
  /** This frame's picture for `shape` (as the engine drew it), at `opacity`. */
  update(shape: Shape, opacity: number): void;
}

/** A colour pass painted with a picture (the pass's other settings in `params`). */
export function imagePass(params: Record<string, unknown>): ImagePass {
  // Document → picture (0–1): u = across · (x, y, 1), v = down · (x, y, 1). `shown`: 1 once the picture is there.
  const across = uniform(new Vector3(1, 0, 0)) as N, down = uniform(new Vector3(0, 1, 0)) as N;
  const shown = uniform(0) as N, opacity = uniform(1) as N, tiling = uniform(0) as N;
  // What lies under the picture (the Image effect's background), not premultiplied.
  const under = uniform(new Vector4(0, 0, 0, 0)) as N;
  const map = texture(new Texture()) as N;
  const world = varying((modelWorldMatrix as N).mul(vec4(positionLocal as N, 1)) as N) as N;
  const doc: N = vec3(world.xy.div(world.w), 1);
  const at: N = vec2(across.dot(doc), down.dot(doc));
  const { inside: within, texel } = sampled(map, at, tiling);
  const inside: N = within.mul(shown);
  const a: N = texel.a.mul(inside), b: N = under.a.mul(float(1).sub(a));
  const alpha: N = a.add(b);
  const material = new MeshBasicNodeMaterial(params as never);
  material.colorNode = texel.rgb.mul(a).add(under.rgb.mul(b)).div(max(alpha, 1e-5));
  material.opacityNode = alpha.mul(opacity);
  return {
    material,
    update(shape, o) {
      const href = shape.image?.href ?? shape.imageFill?.href ?? '';
      const p = href ? pictureOf(href) : null;
      const place = p && p.width ? imagePlace(shape, p.width, p.height) : null;
      const back = place ? invert(place) : null;
      if (p && back) {
        across.value.set(back[0], back[2], back[4]);
        down.value.set(back[1], back[3], back[5]);
        map.value = p.texture;
      }
      shown.value = p && back ? 1 : 0;
      tiling.value = tilingOf(shape);
      opacity.value = o;
      const bg = shape.imageFill ? parseColor(shape.imageFill.background) : null;
      under.value.set(bg ? bg[0] / 255 : 0, bg ? bg[1] / 255 : 0, bg ? bg[2] / 255 : 0, bg ? bg[3] : 0);
    },
  };
}
