// Heights a Relief reads from a picture: an Image Fill's own brightness, or another object (Relief › Height › Object)
// that the view paints apart, before the frame, for the surfaces that use it.
import type { Texture } from 'three';
import { abs, clamp, dFdx, dFdy, dot, exp2, float, floor, fract, length, log2, max, min, select, step, vec2, vec3 } from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** The picture's brightness at `at` (0 outside it, without Repeat): Relief's height. */
export function brightness(map: N, at: N, tiling: N, texels: N): N {
  // From a softer level of the picture (a step coarser than it shows at, never finer than a texel and a half): the
  // edges of its pixels, which a lit surface would follow as steps, are smoothed; its colour stays sharp.
  const { uv, edge, lod } = softly(at, tiling, texels);
  const texel: N = map.sample(uv).level(lod);
  return dot(texel.rgb, LUMA).mul(texel.a).mul(edge);
}

const LUMA = vec3(0.2126, 0.7152, 0.0722) as N;

function softly(at: N, tiling: N, texels: N): { uv: N; edge: N; lod: N } {
  const footprint: N = max(max(length(dFdx(at).mul(texels)), length(dFdy(at).mul(texels))), float(1));
  const wrapped: N = fract(at), turned: N = abs(fract(at.mul(0.5)).mul(2).sub(1)).oneMinus();
  const uv: N = select(tiling.lessThan(0.5), at.clamp(0, 1), select(tiling.lessThan(1.5), wrapped, turned));
  const edge: N = step(0, at.x).mul(step(at.x, 1)).mul(step(0, at.y)).mul(step(at.y, 1));
  return { uv, edge: select(tiling.lessThan(0.5), edge, float(1)), lod: log2(footprint).add(1.5) };
}

/**
 * The height of a map painted by the view at `at` (0–1 across the object it draws). `part`: how much of its texture
 * that object takes (from its top left corner). Its colours come premultiplied, so where it draws nothing is 0.
 * Beyond it: 0 in the document (`world`); laid on a drawing, its border goes on, or the drawing's edge would be a cliff.
 */
export function mapHeight(map: N, at: N, tiling: N, texels: N, part: N, world: boolean): N {
  const { uv, edge, lod } = softly(at, tiling, texels);
  // (Not up to its very border, where the softer level mixes in what lies beyond the object.)
  const inset: N = min(exp2(floor(lod).add(1)).mul(0.5).div(texels), vec2(0.5));
  return dot(map.sample(clamp(uv, inset, inset.oneMinus()).mul(part)).level(lod).rgb, LUMA).mul(world ? edge : float(1));
}

/** How far apart a picture's relief is measured (1–0 across it): a pixel and a half of it. */
export const reliefStep = (texels: N): N => float(1.5).div(max(min(texels.x, texels.y), float(1)));

/** An object painted as a height: its texture, the box it draws (document px: x, y, width, height), how much of the texture that box takes and how many texels it is. */
export interface HeightMap { texture: Texture; box: [number, number, number, number]; part: [number, number]; texels: [number, number] }

let current: ReadonlyMap<string, HeightMap> | null = null;
/** The heights of the frame being laid out (each view has its own GPU, so its own textures): set before its painters update. */
export function useHeights(maps: ReadonlyMap<string, HeightMap> | null): void { current = maps; }
export const heightMapOf = (key: string): HeightMap | null => current?.get(key) ?? null;
