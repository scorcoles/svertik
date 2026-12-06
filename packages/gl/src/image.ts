// Images on the GPU: an image object (`Shape.image`, a picture on its rectangle) and an image painted inside a
// shape (`Shape.imageFill`, the Image effect). Both are a fill whose colour comes from a picture: each pixel finds
// where it falls on the picture from its place in the document.
import { invert, multiply, parseColor, type Mat, type Shape } from '@svertik/engine';
import { LinearFilter, Texture, Vector3, Vector4 } from 'three';
import { float, max, modelWorldMatrix, positionLocal, step, texture, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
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

function pictureOf(href: string): Picture | null {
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
  const fill = shape.imageFill;
  if (!fill || !(fill.width > 0) || !(fill.height > 0) || !(width > 0) || !(height > 0)) return null;
  const fit = fill.fit === 'stretch' ? 1 : fill.fit === 'cover' ? Math.max(fill.width / width, fill.height / height) : Math.min(fill.width / width, fill.height / height);
  const iw = (fill.fit === 'stretch' ? fill.width : width * fit) * fill.scale, ih = (fill.fit === 'stretch' ? fill.height : height * fit) * fill.scale;
  const inBox: Mat = [iw, 0, 0, ih, fill.x + (fill.width - iw) * fill.position[0], fill.y + (fill.height - ih) * fill.position[1]];
  return shape.patternTransform ? multiply(shape.patternTransform, inBox) : inBox;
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
  const shown = uniform(0) as N, opacity = uniform(1) as N;
  // What lies under the picture (the Image effect's background), not premultiplied.
  const under = uniform(new Vector4(0, 0, 0, 0)) as N;
  const map = texture(new Texture()) as N;
  const world = varying((modelWorldMatrix as N).mul(vec4(positionLocal as N, 1)) as N) as N;
  const doc: N = vec3(world.xy.div(world.w), 1);
  const at: N = vec2(across.dot(doc), down.dot(doc));
  const inside: N = step(0, at.x).mul(step(at.x, 1)).mul(step(0, at.y)).mul(step(at.y, 1)).mul(shown);
  const texel: N = map.sample(at.clamp(0, 1));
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
      opacity.value = o;
      const bg = shape.imageFill ? parseColor(shape.imageFill.background) : null;
      under.value.set(bg ? bg[0] / 255 : 0, bg ? bg[1] / 255 : 0, bg ? bg[2] / 255 : 0, bg ? bg[3] : 0);
    },
  };
}
