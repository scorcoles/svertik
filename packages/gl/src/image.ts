// Images on the GPU: an image object (`Shape.image`, a picture on its rectangle) and an image painted inside a
// shape (`Shape.imageFill`, the Image effect). Both are a fill whose colour comes from a picture: each pixel finds
// where it falls on the picture from its place in the document.
import { imageCorners, imageFillMatrix, invert, parseColor, type ImageAdjust, type Mat, type Shape } from '@svertik/engine';
import { LinearFilter, Texture, Vector2, Vector3, Vector4 } from 'three';
import { abs, attribute, clamp, dFdx, dFdy, dot, float, floor, fract, max, min, mix, modelWorldMatrix, positionLocal, pow, select, step, texture, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { brightness, reliefStep } from './height';
import { relieved, reliefUniforms, updateRelief, type ReliefKind } from './texture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

interface Picture { texture: Texture; width: number; height: number; used: number }

/** Pictures by address (kept while in use; see `sweepImages`), and who wants to know when one arrives. */
const pictures = new Map<string, Picture>();
const waiting = new Set<() => void>();
let tick = 0;

/** Calls `fn` whenever a picture has loaded, or something else drawn is ready finer (to paint again); returns how to stop. */
export function onImage(fn: () => void): () => void {
  waiting.add(fn);
  return () => { waiting.delete(fn); };
}

/** Something drawn is ready finer than it was painted (Inflate's field, see inflate.ts): paint again. */
export function paintAgain(): void {
  for (const fn of waiting) fn();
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
    // Its rectangle onto the footprint as the engine left it (start, right, …, bottom; see imageCorners).
    const corners = imageCorners(shape);
    if (!corners) return null;
    const [[x, y], [rx, ry], [bx, by]] = corners;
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

/** An image's adjustments as the shader takes them (see the engine's ImageAdjust): as they are, nothing changes. */
export interface AdjustUniforms { rows: N[]; exponent: N; curve: N; post: N }

export function adjustUniforms(): AdjustUniforms {
  return {
    rows: [new Vector4(1, 0, 0, 0), new Vector4(0, 1, 0, 0), new Vector4(0, 0, 1, 0)].map((v) => uniform(v) as N),
    exponent: uniform(1) as N,
    curve: uniform(new Vector4(1, 0, 0, 0)) as N,
    post: uniform(new Vector4(0, 0, -1, 0)) as N,
  };
}

/** This frame's adjustment (none: as it is). */
export function setAdjust(u: AdjustUniforms, a: ImageAdjust | undefined): void {
  const m = a?.matrix ?? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
  u.rows.forEach((row: N, i: number) => row.value.set(m[i * 4], m[i * 4 + 1], m[i * 4 + 2], m[i * 4 + 3]));
  u.exponent.value = 1 / (a?.gamma ?? 1);
  u.curve.value.set(1, a?.shadows ?? 0, a?.highlights ?? 0, 0);
  u.post.value.set(a?.vibrance ?? 0, a?.posterize ?? 0, a?.threshold ?? -1, 0);
}

/** A picture's colour (`rgb`, not premultiplied) through its adjustment: the engine's adjustPixel. */
export function adjusted(u: AdjustUniforms, rgb: N): N {
  // The curves (the gamma, then shadows and highlights), the matrix, Vibrance (duller colours saturated more than
  // vivid ones), Posterize (levels, 0 none) and Threshold (−1 none).
  const powered: N = pow(clamp(rgb, 0, 1), vec3(u.exponent));
  const curved: N = powered.add(powered.mul(powered.oneMinus()).mul(1.5).mul(powered.oneMinus().mul(u.curve.y).add(powered.mul(u.curve.z)))).clamp(0, 1);
  const [r0, r1, r2] = u.rows.map((row: N): N => dot(row.xyz, curved).add(row.w)) as [N, N, N];
  const mixed: N = vec3(r0, r1, r2).clamp(0, 1);
  const lum = (c: N): N => dot(c, vec3(0.2126, 0.7152, 0.0722));
  const spread: N = max(max(mixed.x, mixed.y), mixed.z).sub(min(min(mixed.x, mixed.y), mixed.z));
  const vivid: N = mix(vec3(lum(mixed)), mixed, float(1).add(u.post.x.mul(spread.oneMinus()))).clamp(0, 1);
  const levels: N = max(u.post.y, float(2));
  const stepped: N = select(u.post.y.greaterThan(0.5), floor(min(vivid.mul(levels), levels.sub(1))).div(levels.sub(1)), vivid);
  return select(u.post.z.greaterThan(-0.5), vec3(step(u.post.z, lum(stepped))), stepped);
}

/** A picture on a solid's surface: its colour over the fill at a place on it, and how much it covers there (`w`). */
export interface PicturePaint { at(place: N): N; /** Its brightness there, and how far apart (in the surface's units) that is worth reading. */ height(place: N): N; step: N; update(shape: Shape): void }
export function picturePaint(): PicturePaint {
  const across = uniform(new Vector3(1, 0, 0)) as N, down = uniform(new Vector3(0, 1, 0)) as N;
  const shown = uniform(0) as N, tiling = uniform(0) as N, under = uniform(new Vector3()) as N, adjust = adjustUniforms(), map = texture(new Texture()) as N;
  const texels = uniform(new Vector2(1, 1)) as N, apart = uniform(1) as N;
  return {
    step: apart,
    height(place) {
      const doc: N = vec3(place, 1);
      return brightness(map, vec2(across.dot(doc), down.dot(doc)), tiling, texels).mul(shown);
    },
    at(place) {
      const doc: N = vec3(place, 1), { inside, texel } = sampled(map, vec2(across.dot(doc), down.dot(doc)), tiling);
      const seen: N = texel.toVar(), a: N = seen.a.mul(inside).mul(shown);
      return vec4(mix(under, adjusted(adjust, seen.rgb), a), a);
    },
    update(shape) {
      const fill = shape.imageFill!, p = pictureOf(fill.href), place = p && p.width ? imagePlace(shape, p.width, p.height) : null, back = place ? invert(place) : null;
      if (p && back) { across.value.set(back[0], back[2], back[4]); down.value.set(back[1], back[3], back[5]); map.value = p.texture; texels.value.set(p.width, p.height); apart.value = 1.5 / Math.max(1e-6, Math.min(Math.hypot(back[0], back[2]) * p.width, Math.hypot(back[1], back[3]) * p.height)); }
      shown.value = p && back ? fill.fade ?? 1 : 0;
      tiling.value = tilingOf(shape);
      setAdjust(adjust, fill.adjust);
      const bg = parseColor(fill.background);
      under.value.set(bg ? bg[0] / 255 : 0, bg ? bg[1] / 255 : 0, bg ? bg[2] / 255 : 0);
    },
  };
}

export interface ImagePass {
  material: MeshBasicNodeMaterial;
  /** This frame's picture for `shape` (as the engine drew it), at `opacity`. */
  update(shape: Shape, opacity: number): void;
}

/** A colour pass painted with a picture (the pass's other settings in `params`). */
export function imagePass(params: Record<string, unknown>, relief: ReliefKind = '', copies = false): ImagePass {
  const r = reliefUniforms(relief);
  // Document → picture (0–1): u = across · (x, y, 1), v = down · (x, y, 1). `shown`: 1 once the picture is there.
  const across = uniform(new Vector3(1, 0, 0)) as N, down = uniform(new Vector3(0, 1, 0)) as N;
  const shown = uniform(0) as N, opacity = uniform(1) as N, tiling = uniform(0) as N, texels = uniform(new Vector2(1, 1)) as N;
  // What lies under the picture (the Image effect's background), not premultiplied.
  const under = uniform(new Vector4(0, 0, 0, 0)) as N;
  const adjust = adjustUniforms();
  const map = texture(new Texture()) as N;
  // (Copies: the point of their shared drawing, before each copy's matrix; the picture is laid on that drawing.)
  const world = copies ? null : varying((modelWorldMatrix as N).mul(vec4(positionLocal as N, 1)) as N) as N;
  const doc: N = copies ? vec3((varying(attribute('position', 'vec3') as N) as N).xy, 1) : vec3(world.xy.div(world.w), 1);
  const at: N = vec2(across.dot(doc), down.dot(doc));
  const heightAt = (q: N): N => brightness(map, q, tiling, texels).mul(shown);
  const surface = relief ? relieved(r, heightAt, at, doc.xy, doc, reliefStep(texels)) : null;
  const seen: N = surface?.seen ?? at;
  const { inside: within, texel: raw } = sampled(map, seen, tiling);
  const texel: N = vec4(adjusted(adjust, raw.rgb), raw.a);
  const inside: N = within.mul(shown);
  const a: N = texel.a.mul(inside), b: N = under.a.mul(float(1).sub(a));
  const alpha: N = a.add(b);
  const material = new MeshBasicNodeMaterial(params as never);
  const colour: N = texel.rgb.mul(a).add(under.rgb.mul(b)).div(max(alpha, 1e-5));
  // Relief: the picture's brightness as the height.
  material.colorNode = surface ? surface.lit(colour) : colour;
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
        texels.value.set(p.width, p.height);
      }
      shown.value = p && back ? shape.imageFill?.fade ?? 1 : 0;
      tiling.value = tilingOf(shape);
      opacity.value = o;
      setAdjust(adjust, shape.image?.adjust ?? shape.imageFill?.adjust);
      if (shape.relief) updateRelief(r, shape.relief, { subpaths: shape.subpaths, toLocal: invert(shape.patternTransform ?? [1, 0, 0, 1, 0, 0]), picture: place, tiling: tilingOf(shape) });
      const bg = shape.imageFill ? parseColor(shape.imageFill.background) : null;
      under.value.set(bg ? bg[0] / 255 : 0, bg ? bg[1] / 255 : 0, bg ? bg[2] / 255 : 0, bg ? bg[3] : 0);
    },
  };
}
