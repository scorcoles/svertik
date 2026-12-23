// svertikGL's filters: what the engine writes as SVG filters (shadow, blur, glow…), computed here on the GPU.
//
// A filter applies to a group of shapes (`Shape.wrap` names the groups a shape is in, from outside in; the
// engine gives each group's filters as data in `Geometry.filters[id].steps`). The frame is then painted in
// pieces: shapes outside any group go straight to the canvas; a run of shapes of one group is painted alone on a
// transparent picture of the canvas's size, the group's filters run over that picture (each a full-picture pass,
// or a few), and the result is laid on the canvas where the group goes in painting order. Groups inside groups
// work the same way, one level in.
//
// Pictures hold colours multiplied by their opacity (what blending onto transparent leaves), as SVG filters work.
// They keep what each effect means and its controls, not SVG's arithmetic: a grain has the same size and
// character as the SVG renderer's, not the same pixels.
// A shape with a blend mode is a group too: painted alone, then mixed with what is behind it by the mode's formula
// (CSS Compositing and Blending). What is behind a blending shape is painted on a picture of its own, since
// what is being painted can't be read: a plain one (no smoothing; it is only read, never shown), while the
// painting itself goes on in one pass with the blending shapes among the others. No picture is painted on twice
// (a phone's GPU stores and loads all of one to go back to it), and none as large as the frame is smoothed.
// A group's pictures are only as large as its rectangle of the frame, and a group's result is laid where it goes
// as one more mesh of the painting it belongs to: the canvas is painted in one go. (A phone's GPU pays for the
// whole of a picture every time anything is painted on it, however small.)
// A mask is a group too: its object on one picture, what draws the mask on another, and the first laid on the
// canvas as much as the second is bright.
import { blurLevels, glitchMoment, MAX_SPOTS, parseColor, rgbShift, type FilterDef, type FilterStep } from '@svertik/engine';
import {
  BufferAttribute, BufferGeometry, CustomBlending, DataTexture, DoubleSide, Group, HalfFloatType, OrthographicCamera, LinearFilter, NearestFilter, Mesh, NoBlending, OneFactor, OneMinusSrcAlphaFactor, ZeroFactor, RenderTarget, Vector2, Vector3, Vector4,
  Color, type Camera, type Object3D, type Scene, type Texture,
} from 'three';
import type { Finish } from './solids';
import { Fn, If, Loop, abs, asin, atan, cos, dot, exp, float, floor, fract, fwidth, int, length, log, max, min, mix, sign, sqrt, normalize, pow, select, sin, smoothstep, step as edge, texture, uniform, uv, vec2, vec3, vec4, clamp } from 'three/tsl';
import { NodeMaterial, QuadMesh, type WebGPURenderer } from 'three/webgpu';
import { sortPixel } from './pixel-sorting';
import { createTurbulenceTables, turbulenceNode } from './turbulence';
import { warped } from './batch';
import { warpFor } from './each';
import { createNoiseTables } from './deform';
import { createCloth, updateCloth, stepCloth, clothGeometry, clothNodes, gridOf, type Cloth } from './cloth';

// TSL's node types are too strict to write this with; it works on untyped nodes.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** The effects computed here; a group whose filters are all others is drawn as if it had none. */
const DONE = new Set(['blur', 'shadow', 'glow', 'halo', 'innershadow', 'thicken', 'tone', 'grain', 'ink', 'displace', 'scrape', 'rgbsplit', 'pixelsorting', 'edges', 'neon', 'glass', 'emboss', 'reaction', 'feedback', 'cloth', 'lens']);

/** Under which key a filter's map (its step `i`'s other object) is painted: as a mask's drawing is. */
export const mapKey = (filter: string, i: number) => `${filter}#map${i}`;

/** The groups a mesh is painted in (ids of filters done here, and of masks), from outside in. */
export function wrapOf(wrap: readonly string[] | undefined, filters: Record<string, FilterDef> | undefined): string[] {
  if (!wrap?.length || !filters) return NONE;
  const out = wrap.filter((id) => {
    const f = filters[id];
    return !!f && (f.kind === 'mask' ? !!f.mask : !!f.steps?.some((s) => DONE.has(s.type)));
  });
  return out.length ? out : NONE;
}
const NONE: string[] = [];

/** A piece of the frame in painting order: meshes painted as they are, or a group with its own pieces. */
export type Piece<T> = { items: T[] } | { filter: string; pieces: Piece<T>[] };

/** The frame's pieces: runs of items with the same group at each level (`wraps[i]`: item i's groups). */
export function piecesOf<T>(items: readonly T[], wraps: readonly (readonly string[])[], depth = 0, from = 0, to = items.length): Piece<T>[] {
  const out: Piece<T>[] = [];
  for (let i = from; i < to;) {
    const id = wraps[i]![depth];
    let j = i + 1;
    while (j < to && wraps[j]![depth] === id) j++;
    if (id === undefined) out.push({ items: items.slice(i, j) });
    else out.push({ filter: id, pieces: piecesOf(items, wraps, depth + 1, i, j) });
    i = j;
  }
  return out;
}

/** Samples on each side of a blur or a Thicken: wider ones are sampled further apart. */
const TAPS = 16;
/** The shorter ones, for a blur a few pixels wide: what is past three of its deviations weighs nothing. */
const REACHES = [4, 8, TAPS];
/** The most colours of Neon's palette. */
const NEON_COLORS = 8;

const rgbOf = (value: unknown): { rgb: [number, number, number]; alpha: number } => {
  const c = typeof value === 'string' ? parseColor(value) : null;
  return c ? { rgb: [c[0] / 255, c[1] / 255, c[2] / 255], alpha: c[3] } : { rgb: [0, 0, 0], alpha: 1 };
};
const num = (value: unknown, fallback = 0) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);
const pair = (value: unknown): [number, number] => (Array.isArray(value) ? [num(value[0]), num(value[1])] : [0, 0]);

/** A shape that blends with what is behind it (`mix-blend-mode`): how, and its box in the document (null: anywhere). */
export interface Blend { mode: string; box: [number, number, number, number] | null }

/** What draws a mask: its meshes in painting order, and each one's groups. */
export interface MaskMeshes { meshes: readonly Object3D[]; wraps: readonly (readonly string[])[] }

/**
 * A picture smoothed by samples and painted in one go: only the result is kept, not its samples nor its depth (which
 * a phone's GPU then never takes out of its own memory).
 */
export const SMOOTHED = { samples: 4, storeMultisampledColorBuffer: false, storeMultisampledDepthBuffer: false, storeMultisampledStencilBuffer: false };

/** Depth of field: the side of the tiles it works out first how far to look in, in pixels. */
const LENS_TILE = 16;
/** Neon's rim copy by copy: how many looks around each pixel. */
const RIM_LOOKS = 16;

export interface Filters {
  /**
   * Paints the frame: `meshes` in painting order (all children of `scene`'s painter group), each with its groups
   * (`wraps`, see wrapOf). `scale`: canvas pixels per document unit. `view`: the document's rectangle on the
   * canvas (x, y, width, height). `masks`: by mask id, the meshes that draw it (in `scene` too) and their groups.
   * `blends`: the groups that are a shape blending with what is behind it.
   * The canvas is cleared with the renderer's clear colour first. `into`: painted on that picture instead of the canvas.
   */
  render(scene: Scene, camera: Camera, meshes: readonly Object3D[], wraps: readonly (readonly string[])[], filters: Record<string, FilterDef>, scale: number, view: [number, number, number, number], masks?: ReadonlyMap<string, MaskMeshes>, blends?: ReadonlyMap<string, Blend>, into?: RenderTarget | null): void;
  dispose(): void;
}

/**
 * `debug`, to look for a fault: `raw` paints groups apart and lays them back without running their filters;
 * `direct` paints them in pieces but straight on the canvas; `tint` lays a flat colour where a group would go.
 */
export function createFilters(renderer: WebGPURenderer, debug: 'raw' | 'direct' | 'tint' | null = null): Filters {
  const raw = debug !== null;
  const size = new Vector2();
  const blank = new DataTexture(new Uint8Array(4), 1, 1);
  blank.needsUpdate = true;
  /** A rectangle of the frame's picture in pixels (x, y from the top left). */
  type Rect = [number, number, number, number];
  // Pictures: for painting shapes (with depth and stencil, smoothed edges), and plain ones for the passes. Each
  // as large as the rectangle being worked on (`space`); kept by size, let go when unused for a while.
  let space: Rect = [0, 0, 1, 1];
  /** The sides each group's pictures had last, those it would have now, and since when. */
  const sides = new Map<string, { w: number; h: number; want: string; since: number }>();
  let tick = 0;
  const free = new Map<string, RenderTarget[]>();
  const all = new Map<RenderTarget, { key: string; used: number }>();
  /**
   * `painted`: for shapes, smoothed, in one go; `sheet`: the same, in several; `flat`: for shapes, not smoothed (only read); `plain`: for passes; `field`:
   * for passes that keep numbers and not colours (distances in pixels), read as they are, at half the size; `fine`:
   * the same at full size. `shrink`: that many times smaller (what a wide blur works on).
   */
  const take = (kind: 'painted' | 'sheet' | 'flat' | 'plain' | 'field' | 'fine' | 'ids', shrink = 1): RenderTarget => {
    const samples = kind === 'painted' || kind === 'sheet' ? 4 : 0;
    // (A field is kept at half the size: a quarter of the work, and what reads it puts the detail back.)
    const half = kind === 'field' ? 2 : shrink, numbers = kind === 'field' || kind === 'fine';
    const key = `${kind}:${space[2]}x${space[3]}:${samples}:${half}`;
    let target = free.get(key)?.pop();
    if (!target) {
      target = kind === 'ids'
        // (Not smoothed: a copy's number is never mixed with its neighbour's.)
        ? new RenderTarget(space[2], space[3], { depthBuffer: true, stencilBuffer: true, type: HalfFloatType })
        : numbers
        ? new RenderTarget(Math.ceil(space[2] / half), Math.ceil(space[3] / half), { depthBuffer: false, type: HalfFloatType })
        : kind !== 'plain'
          ? new RenderTarget(space[2], space[3], { ...(kind === 'painted' ? SMOOTHED : { samples }), depthBuffer: true, stencilBuffer: true })
          : new RenderTarget(Math.ceil(space[2] / half), Math.ceil(space[3] / half), { depthBuffer: false });
      target.texture.minFilter = target.texture.magFilter = numbers || kind === 'ids' ? NearestFilter : LinearFilter;
      target.texture.generateMipmaps = false;
      all.set(target, { key, used: tick });
    }
    all.get(target)!.used = tick;
    return target;
  };
  const give = (target: RenderTarget | null) => {
    const info = target && all.get(target);
    if (!target || !info) return;
    const list = free.get(info.key);
    if (list) list.push(target); else free.set(info.key, [target]);
  };

  // One pass: a full-picture quad with a material that reads other pictures.
  const quad = new QuadMesh(new NodeMaterial());
  /** For what has no copy map of its own: drawn, it leaves nothing. */
  const nothing = new NodeMaterial();
  nothing.colorWrite = false;
  nothing.depthWrite = false;
  // three paints a "quad mesh" on the canvas past its smoothing buffer (no samples), and what is painted next
  // through that buffer covers it: this quad is painted as any other mesh.
  (quad as { isQuadMesh: boolean }).isQuadMesh = false;
  const material = (fragment: N, blend = false) => {
    const m = new NodeMaterial();
    m.fragmentNode = fragment;
    m.depthTest = false;
    m.depthWrite = false;
    if (blend) {
      // Onto what is there: colours already multiplied by their opacity.
      m.transparent = true;
      m.blending = CustomBlending;
      m.blendSrc = m.blendSrcAlpha = OneFactor;
      m.blendDst = m.blendDstAlpha = OneMinusSrcAlphaFactor;
    } else m.blending = NoBlending;
    return m;
  };
  // A pass paints the rectangle `dst` of the frame on its target (a picture of that size) and reads pictures that
  // hold the rectangle `src`: places are those of the frame's picture (0–1) everywhere, whatever the pictures' sizes.
  const dstAt = uniform(new Vector4(0, 0, 1, 1)) as N, srcAt = uniform(new Vector4(0, 0, 1, 1)) as N;
  // What is read is kept inside `src` (half a pixel in).
  const lo = uniform(new Vector2(0, 0)) as N, hi = uniform(new Vector2(1, 1)) as N;
  const window = (dst: Rect, src: Rect) => {
    dstAt.value.set(dst[0] / size.x, dst[1] / size.y, dst[2] / size.x, dst[3] / size.y);
    srcAt.value.set(src[0] / size.x, src[1] / size.y, src[2] / size.x, src[3] / size.y);
    lo.value.set((src[0] + 0.5) / size.x, (src[1] + 0.5) / size.y);
    hi.value.set((src[0] + src[2] - 0.5) / size.x, (src[1] + src[3] - 0.5) / size.y);
  };
  /** `scissor`: only this rectangle of the target's own pixels is painted. */
  const run = (m: NodeMaterial, target: RenderTarget | null, dst: Rect = space, src: Rect = space, scissor: Rect | null = null) => {
    window(dst, src);
    if (target) {
      target.scissorTest = !!scissor;
      if (scissor) target.scissor.set(...scissor);
    } else renderer.setScissorTest(false);
    renderer.setRenderTarget(target);
    quad.material = m;
    // A pass covers its whole picture: nothing of what was there is kept (nor loaded).
    const keep = renderer.autoClear;
    renderer.autoClear = !!target && !scissor;
    quad.render(renderer);
    renderer.autoClear = keep;
    if (target) target.scissorTest = false;
  };
  const map = (): N => texture(blank);
  const at: N = dstAt.xy.add((uv() as N).mul(dstAt.zw));
  const read = (source: N, where: N): N => source.sample(clamp(where, lo, hi).sub(srcAt.xy).div(srcAt.zw));

  // A group's result where it goes, as a mesh among the others: a rectangle of the document with its picture.
  const overlay = new Group();
  const corners = new BufferGeometry();
  corners.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3));
  corners.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  corners.setIndex([0, 1, 2, 0, 2, 3]);
  // A blending shape goes the same way: its mesh takes the shape's picture and the picture of what is behind it
  // (`backAt`: the mesh's rectangle in that picture).
  interface Laid { mesh: Mesh; src: N; back: N; backAt: N; pool: Laid[] }
  const laidAll: Laid[] = [];
  const pools = new Map<string, Laid[]>();
  /** `mode`: null for a group's result, 'base' for what was painted before (replaces what is there), or a blend mode. */
  const takeLaid = (mode: string | null = null): Laid => {
    const key = mode ?? '';
    let pool = pools.get(key);
    if (!pool) pools.set(key, (pool = []));
    let l = pool.pop();
    if (!l) {
      const src = map(), back = map(), backAt = uniform(new Vector4(0, 0, 1, 1)) as N;
      const m = material(mode === null || mode === 'base' ? src.sample(uv()) : blended(mode, src.sample(uv()), back.sample(backAt.xy.add((uv() as N).mul(backAt.zw)))), true);
      // (Still in the list of see-through meshes, where the order of painting is kept.)
      if (mode === 'base') m.blendDst = m.blendDstAlpha = ZeroFactor;
      m.side = DoubleSide;
      const mesh = new Mesh(corners, m as never);
      mesh.frustumCulled = false;
      mesh.visible = false;
      overlay.add(mesh);
      laidAll.push((l = { mesh, src, back, backAt, pool }));
    }
    return l;
  };

  // A blur along one axis: `step` between samples (in the picture, 0–1), `spread` the deviation in samples.
  const blurs = REACHES.map((reach) => {
    const src = map(), step = uniform(new Vector2()) as N, spread = uniform(1) as N;
    let sum: N = vec4(0), total: N = float(0);
    for (let k = -reach; k <= reach; k++) {
      const w = exp(float(-k * k).div(spread.mul(spread).mul(2)));
      sum = sum.add(read(src, at.add(step.mul(k))).mul(w));
      total = total.add(w);
    }
    return { src, step, spread, material: material(sum.div(total)) };
  });
  // Thicken: the largest (or smallest) of the samples along one axis; `step` reaches its radius in TAPS samples.
  const morph = (grow: boolean) => {
    const src = map(), step = uniform(new Vector2()) as N;
    let acc: N = read(src, at);
    for (let k = -TAPS; k <= TAPS; k++) if (k) acc = (grow ? max : min)(acc, read(src, at.add(step.mul(k))));
    return { src, step, material: material(acc) };
  };
  const dilate = morph(true), erode = morph(false);
  // A colour behind the picture, where `shade`'s opacity says (moved by `offset`): Shadow, Glow, Thicken's outline.
  const under = (() => {
    const src = map(), shade = map(), offset = uniform(new Vector2()) as N, color = uniform(new Vector4()) as N, layers = uniform(1) as N;
    const own = read(src, at);
    // Several layers of the same halo, one over another.
    const a = float(1).sub(pow(float(1).sub(clamp(read(shade, at.sub(offset)).a.mul(color.w), 0, 1)), layers));
    return { src, shade, offset, color, layers, material: material(own.add(vec4(color.xyz.mul(a), a).mul(float(1).sub(own.a)))) };
  })();
  // Inner shadow, first: what is outside the picture (moved by `offset`), as opacity.
  const outside = (() => {
    const src = map(), offset = uniform(new Vector2()) as N;
    const a = float(1).sub(read(src, at.sub(offset)).a);
    return { src, offset, material: material(vec4(a, a, a, a)) };
  })();
  // …then that, blurred, as a colour over the picture, only inside it.
  const inner = (() => {
    const src = map(), shade = map(), color = uniform(new Vector4()) as N;
    const own = read(src, at);
    const a = read(shade, at).a.mul(color.w).mul(own.a);
    return { src, shade, color, material: material(vec4(color.xyz.mul(a), a).add(own.mul(float(1).sub(a)))) };
  })();
  // Tone: on the colours as they are (not multiplied by the opacity), as SVG's component transfer.
  const tone = (make: (c: N) => N) => {
    const src = map();
    const own = read(src, at);
    const c = own.xyz.div(max(own.a, float(1e-5)));
    return { src, material: material(vec4(clamp(make(c), 0, 1).mul(own.a), own.a)) };
  };
  const invert = tone((c) => vec3(1, 1, 1).sub(c));
  const levels = uniform(4) as N;
  // SVG's discrete table of k values: k equal steps of the input, the last one closed.
  const posterize = tone((c) => floor(min(c.mul(levels), levels.sub(1))).div(levels.sub(1)));
  const dark = uniform(new Vector4()) as N, light = uniform(new Vector4()) as N;
  const duotone = tone((c) => mix(dark.xyz, light.xyz, dot(c, vec3(0.2126, 0.7152, 0.0722))));
  // Area: the effect only inside a circle or a band, the picture before it elsewhere. `view`: the document's
  // rectangle on the picture; `shape`: centre x y, radius, falloff; `band`: its normal (0 0: a circle); `ends`:
  // how much effect inside and outside.
  // `spots`: Area › Points (x, y, amount, 1 when it counts), read when `points` is 1; `level`: a graded blur's step
  // (its number, how many, 1 on the first), when it has steps.
  const area = (() => {
    const before = map(), after = map(), view = uniform(new Vector4()) as N, shape = uniform(new Vector4()) as N, band = uniform(new Vector2()) as N, ends = uniform(new Vector2()) as N;
    const points = uniform(0) as N, level = uniform(new Vector3()) as N;
    const spots = Array.from({ length: MAX_SPOTS }, () => uniform(new Vector4()) as N);
    const here = view.xy.add(at.mul(view.zw));
    const p = here.sub(shape.xy);
    // Points: each weighs as 1 / distance² (spotAmount in the engine).
    let sum: N = float(0), weights: N = float(0);
    for (const spot of spots) {
      const off: N = here.sub(spot.xy);
      const k: N = spot.w.div(max(dot(off, off), float(1e-4)));
      sum = sum.add(spot.z.mul(k)); weights = weights.add(k);
    }
    const field: N = sum.div(max(weights, float(1e-9)));
    const f = max(shape.w, float(1e-3)), r = max(shape.z, float(1e-3));
    // A circle: full to 1 − falloff of the radius, none at the radius.
    const round = clamp(float(1).sub(length(p).div(r)).div(f), 0, 1);
    // A band 2 × radius wide: none at its edges, full from half the falloff in.
    const across = dot(p, band).div(r.mul(2)).add(0.5);
    const flat = clamp(min(across, float(1).sub(across)).div(f.div(2)), 0, 1);
    const inside = mix(mix(round, flat, clamp(length(band), 0, 1)), field, points);
    const m = mix(ends.y, ends.x, inside);
    return { before, after, view, shape, band, ends, points, spots, level, material: (() => {
      // As the engine's SVG writes it: the effect where the area says and the picture elsewhere, added (laid one
      // over the other, the fade between them would come out translucent).
      const faded = mix(read(before, at), read(after, at), m);
      // A graded blur's step: what came before, plus this step where the area's value is near its own (a tent).
      const tent = max(float(0), float(1).sub(abs(m.mul(level.y).sub(level.x))));
      const stepped = read(before, at).mul(float(1).sub(level.z)).add(read(after, at).mul(tent));
      return material(select(level.y.greaterThan(0.5), stepped, faded));
    })() };
  })();

  // A masked group: as much of it as the mask's picture is bright (`invert`: as it is not).
  const masking = (() => {
    const src = map(), mask = map(), invert = uniform(0) as N;
    const bright: N = dot(read(mask, at).xyz, vec3(0.2126, 0.7152, 0.0722));
    return { src, mask, invert, material: material(read(src, at).mul(mix(bright, float(1).sub(bright), invert))) };
  })();

  // A picture as it is (a piece of what is behind a blending shape, set apart to read it).
  const copy = (() => {
    const src = map();
    return { src, material: material(read(src, at)) };
  })();
  // A blending shape over what is behind it, per mode (made when first used): CSS Compositing and Blending's
  // formulas, on colours not multiplied by their opacity.
  const blended = (mode: string, s: N, b: N): N => {
    const cs: N = s.xyz.div(max(s.a, float(1e-5))), cb: N = b.xyz.div(max(b.a, float(1e-5)));
    const lum = (c: N): N => dot(c, vec3(0.3, 0.59, 0.11));
    const high = (c: N): N => max(c.x, max(c.y, c.z)), low = (c: N): N => min(c.x, min(c.y, c.z));
    const clip = (c: N): N => {
      const l = lum(c), n = low(c), x = high(c);
      const up: N = mix(c, l.add(c.sub(l).mul(l).div(max(l.sub(n), float(1e-5)))), edge(n, float(0)));
      return mix(up, l.add(up.sub(l).mul(float(1).sub(l)).div(max(x.sub(l), float(1e-5)))), edge(float(1), x).mul(edge(float(1e-5), x.sub(l))));
    };
    const setLum = (c: N, l: N): N => clip(c.add(l.sub(lum(c))));
    const setSat = (c: N, sat: N): N => c.sub(low(c)).div(max(high(c).sub(low(c)), float(1e-5))).mul(sat).mul(edge(float(1e-5), high(c).sub(low(c))));
    const sat = (c: N): N => high(c).sub(low(c));
    const screen = (x: N, y: N): N => x.add(y).sub(x.mul(y));
    const hard = (under: N, over: N): N => mix(under.mul(over.mul(2)), screen(under, over.mul(2).sub(1)), edge(vec3(0.5, 0.5, 0.5), over));
    const mixed: N = (() => {
      switch (mode) {
        case 'multiply': return cb.mul(cs);
        case 'screen': return screen(cb, cs);
        case 'overlay': return hard(cs, cb);
        case 'darken': return min(cb, cs);
        case 'lighten': return max(cb, cs);
        case 'color-dodge': return mix(min(vec3(1, 1, 1), cb.div(max(float(1).sub(cs), float(1e-5)))), vec3(0, 0, 0), edge(cb, vec3(0, 0, 0)));
        case 'color-burn': return mix(float(1).sub(min(vec3(1, 1, 1), float(1).sub(cb).div(max(cs, float(1e-5))))), vec3(1, 1, 1), edge(vec3(1, 1, 1), cb));
        case 'hard-light': return hard(cb, cs);
        case 'soft-light': {
          const d: N = mix(cb.mul(16).sub(12).mul(cb).add(4).mul(cb), sqrt(cb), edge(vec3(0.25, 0.25, 0.25), cb));
          return mix(cb.sub(float(1).sub(cs.mul(2)).mul(cb).mul(float(1).sub(cb))), cb.add(cs.mul(2).sub(1).mul(d.sub(cb))), edge(vec3(0.5, 0.5, 0.5), cs));
        }
        case 'difference': return abs(cb.sub(cs));
        case 'exclusion': return cb.add(cs).sub(cb.mul(cs).mul(2));
        case 'hue': return setLum(setSat(cs, sat(cb)), lum(cb));
        case 'saturation': return setLum(setSat(cb, sat(cs)), lum(cb));
        case 'color': return setLum(cs, lum(cb));
        case 'luminosity': return setLum(cb, lum(cs));
        default: return cs;
      }
    })();
    // Laid over what is there: the shape where nothing is behind, the mix where both are (what is behind alone
    // is already there).
    const rgb: N = s.xyz.mul(float(1).sub(b.a)).add(clamp(mixed, 0, 1).mul(s.a.mul(b.a)));
    return vec4(rgb, s.a);
  };

  const tint = material(vec4(0.5, 0, 0.25, 0.5));

  // Where a pixel is in the document (`frame`: the document's rectangle on the picture), and a pixel's size.
  const frame = uniform(new Vector4(0, 0, 1, 1)) as N, pixel = uniform(new Vector2(1, 1)) as N;
  const point: N = frame.xy.add(at.mul(frame.zw));
  const tables = createTurbulenceTables();
  // Grain › Tone: fine noise that lightens and darkens the drawing, only inside it. `amount`, `frequency`.
  const grainTone = (() => {
    const src = map(), table = map(), amount = uniform(0.35) as N, frequency = uniform(0.9) as N, mono = uniform(0) as N;
    const own = read(src, at);
    // The noise crowds around the middle grey: stretched to the whole range. `mono`: one channel for the three.
    const raw: N = turbulenceNode(table, point, frequency, 2);
    const g: N = clamp(mix(raw.xyz, vec3(raw.x, raw.x, raw.x), mono).mul(4).sub(1.5), 0, 1);
    const lit = clamp(own.add(vec4(g, 1).sub(0.5).mul(amount)), 0, 1);
    return { src, table, amount, frequency, mono, material: material(lit.mul(own.a)) };
  })();
  // Noise of its own, from a hash (no table, no lattice of zeros): a value per cell, smoothed; `fbm` sums octaves.
  // (Sums and products of fractions only: a sine of large numbers loses its last bits and draws a grid.)
  const hash = (p: N, seed: N): N => {
    const q: N = p.add(seed);
    const a: N = fract(vec3(q.x, q.y, q.x).mul(0.1031));
    const b: N = a.add(dot(a, vec3(a.y, a.z, a.x).add(33.33)));
    return fract(b.x.add(b.y).mul(b.z));
  };
  const value = (p: N, seed: N): N => {
    const i: N = floor(p), f: N = fract(p);
    const u: N = f.mul(f).mul(float(3).sub(f.mul(2)));
    return mix(mix(hash(i, seed), hash(i.add(vec2(1, 0)), seed), u.x), mix(hash(i.add(vec2(0, 1)), seed), hash(i.add(vec2(1, 1)), seed), u.x), u.y);
  };
  const fbm = (p: N, seed: N, octaves: number): N => {
    let sum: N = float(0), weight = 0;
    for (let o = 0; o < octaves; o++) { sum = sum.add(value(p.mul(2 ** o).add(o * 19.7), seed).mul(0.62 ** o)); weight += 0.62 ** o; }
    return sum.div(weight);
  };
  // Ink: how much ink stays at each point. `shape`: mottle, dry, edge, seed; `sizes`: 1 / scale, 1 / grain;
  // `marks`: the streaks' direction (cos, sin) and how strong they are.
  // `soft`: the drawing's opacity blurred (½ at the outline, 1 well inside).
  // What a drawing does not ask for is not worked out: a material with and without streaks, with and without rim,
  // made when first used. `reach`: the rim's width in the picture.
  const inked = (() => {
    const src = map(), reach = uniform(new Vector2()) as N, shape = uniform(new Vector4(0.4, 0.2, 0.3, 1)) as N, sizes = uniform(new Vector2(1 / 120, 1 / 1.5)) as N, marks = uniform(new Vector4(1, 0, 0, 0)) as N;
    // `color`: the ink's own colour (rgb) and how much of it (Tint), laid by the blend mode the material is made for.
    const color = uniform(new Vector4(0, 0, 0, 0)) as N;
    const made = new Map<string, NodeMaterial>();
    const of = (streaks: boolean, rimmed: boolean, mode: string | null): NodeMaterial => {
      const key = `${streaks ? 1 : 0}${rimmed ? 1 : 0}${mode ?? ''}`;
      const had = made.get(key);
      if (had) return had;
      const own = read(src, at);
      const seed: N = shape.w.mul(13.37);
      // Patches: slow noise with some detail, with more contrast than it comes with; and the paper's tooth on them
      // (fine noise), so they are not smooth clouds.
      const fine: N = fbm(point.mul(sizes.y), seed.add(5.1), 2);
      const cloud: N = clamp(fbm(point.mul(sizes.x), seed, 4).sub(0.5).mul(2.6).add(0.5), 0, 1);
      const patch: N = clamp(cloud.mul(fine.mul(0.7).add(0.65)), 0, 1);
      let kept: N = float(1).sub(shape.x.mul(float(1).sub(patch)));
      let thin: N = float(1).sub(cloud).mul(0.6);
      if (streaks) {
        // Streaks, along one direction: wide bands with less ink, as a roller or a brush leaves them, and thin
        // scratches, long and a grain or two wide.
        const along: N = vec2(point.x.mul(marks.x).add(point.y.mul(marks.y)), point.y.mul(marks.x).sub(point.x.mul(marks.y)));
        const band: N = value(along.mul(vec2(sizes.x.mul(0.2), sizes.x.mul(5))), seed.add(9.3));
        const line: N = value(along.mul(vec2(sizes.x.mul(0.35), sizes.y.mul(0.45))), seed.add(3.7));
        const scratch: N = clamp(line.sub(0.82).mul(14), 0, 1).mul(clamp(value(along.mul(vec2(sizes.x.mul(1.5), sizes.y.mul(0.2))), seed.add(6.1)).mul(3).sub(0.8), 0, 1));
        kept = kept.mul(float(1).sub(marks.z.mul(max(scratch.mul(0.85), clamp(float(0.6).sub(band).mul(2.2), 0, 1).mul(0.45)))));
        thin = thin.add(marks.z.mul(float(1).sub(band)).mul(0.3));
      }
      // Gaps: the fine noise against a bar that is higher where the patches (and the bands) have less ink.
      const bar: N = shape.y.mul(float(0.25).add(thin));
      kept = kept.mul(mix(float(1), clamp(fine.sub(bar).mul(9).add(0.5), 0, 1), edge(float(1e-4), shape.y)));
      if (rimmed) {
        // How much of the drawing there is around: ½ at the outline, 1 well inside. Eight samples on a ring, turned
        // and shortened by each pixel's own draw, so the rim is grainy and has no steps (a blur would be two more
        // passes of thirty-odd samples each).
        const draw: N = hash(floor(point.mul(sizes.y).mul(2)), seed.add(1.9));
        const turn: N = draw.mul(6.2832), far: N = reach.mul(draw.mul(0.5).add(0.5));
        let around: N = float(0);
        for (let k = 0; k < 8; k++) {
          const a: N = turn.add((k * Math.PI) / 4);
          around = around.add(read(src, at.add(vec2(cos(a), sin(a)).mul(far))).a);
        }
        const soft: N = around.div(8).div(max(own.a, float(1e-5))).min(1);
        // The rim is what the outline has over the inside, and it follows the patches (all of it from a Mottle of
        // 50 %): the ink settles where there is more of it, so the rim comes and goes along the outline.
        const gather: N = mix(float(1), clamp(cloud.mul(2).sub(0.5), 0, 1), min(shape.x.mul(2), float(1)));
        const inside: N = float(1).sub(shape.z.mul(0.5));
        kept = kept.mul(inside.add(min(float(1).add(shape.z.mul(0.5)).sub(shape.z.mul(soft)), float(1)).sub(inside).mul(gather)));
      }
      let inkedNode: N = own.mul(clamp(kept, 0, 1));
      if (mode) {
        // Stain: nothing taken away; where it would be, the ink's colour, Amount of it.
        const under: N = own.xyz.div(max(own.a, float(1e-5)));
        const laid: N = blended(mode, vec4(color.xyz, 1), vec4(under, 1)).xyz;
        inkedNode = vec4(mix(under, laid, float(1).sub(clamp(kept, 0, 1)).mul(color.w)).mul(own.a), own.a);
      }
      const m = material(inkedNode);
      made.set(key, m);
      return m;
    };
    return { src, reach, shape, sizes, marks, color, of, made };
  })();
  // Halo: how far each point is from the drawing, by jump flooding. Every pixel keeps the way (in pixels) to the
  // nearest pixel of the drawing it knows of, and how opaque that one is; each pass looks at eight pixels `jump`
  // away and keeps the nearest of theirs, with jumps halved from the reach down to one. `FAR`: none known yet.
  const FAR = 30000;
  const haloSeeds = (() => {
    // `flip` 1: inside the drawing, so what is looked for is the nearest pixel out of it. `step`: a cell of the
    // field, in the picture's coordinates; `pixels`: its size in pixels.
    const src = map(), flip = uniform(0) as N, step = uniform(new Vector2()) as N, pixels = uniform(new Vector2(1, 1)) as N;
    const cover = (q: N): N => { const o: N = read(src, q).a; return mix(o, float(1).sub(o), flip); };
    const a: N = cover(at);
    // Where the outline really is: along the way the opacity falls, as far as it takes to fall to ½ (its edge
    // pixels are partly covered). Each seed keeps the way to that point and not to its own middle, so the distance
    // is known to a fraction of a pixel and a slanted or round outline gives an even halo, not one in steps.
    const g: N = vec2(
      cover(at.add(vec2(step.x, 0))).sub(cover(at.sub(vec2(step.x, 0)))).div(pixels.x.mul(2)),
      cover(at.add(vec2(0, step.y))).sub(cover(at.sub(vec2(0, step.y)))).div(pixels.y.mul(2)),
    );
    const slope: N = length(g), lim: N = max(pixels.x, pixels.y);
    const sharp: N = select(slope.greaterThan(1e-4), float(1), float(0));
    const raw: N = a.sub(0.5).div(max(slope, float(1e-6)));
    const t: N = clamp(raw, lim.negate(), lim).mul(sharp);
    const way: N = g.div(max(slope, float(1e-6))).negate().mul(t);
    // Seeds: what is mostly covered, and what is partly covered with its outline within a cell.
    const seed: N = max(edge(0.5, a), edge(0.02, a).mul(sharp).mul(edge(lim.negate(), raw)));
    const none: N = float(1).sub(seed).mul(FAR);
    return { src, flip, step, pixels, material: material(vec4(way.add(vec2(none, none)), a, 1)) };
  })();
  const haloFlood = (() => {
    const field = map(), jump = uniform(new Vector2()) as N, pixels = uniform(new Vector2(1, 1)) as N;
    let best: N = read(field, at).xyz;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const where: N = at.add(vec2(dx, dy).mul(jump));
      const there: N = read(field, where);
      // (A place outside the picture is read at its edge, which is not where the jump says: left out.)
      const inside: N = edge(lo.x, where.x).mul(edge(where.x, hi.x)).mul(edge(lo.y, where.y)).mul(edge(where.y, hi.y));
      const way: N = there.xy.add(vec2(dx, dy).mul(pixels)).add(float(1).sub(inside).mul(FAR));
      best = select(dot(way, way).lessThan(dot(best.xy, best.xy)), vec3(way, there.z), best);
    }
    return { field, jump, pixels, material: material(vec4(best, 1)) };
  })();
  // …then the halo, only outside the drawing. `color`: rgb and density; `shape`: reach in pixels, falloff,
  // how much the reach and the density vary; `grain`: document units per pixel, 1 / the noise's scale, seed,
  // inside (1) or outside (0) the drawing.
  // The noise is read where the nearest point of the outline is, not where the pixel is: the same all the way out
  // from that point, so the halo reaches further here and less there along the outline, whatever its shape, and
  // has no seam (it is noise of the plane, not of an angle).
  const haloed = (() => {
    const src = map(), field = map(), color = uniform(new Vector4()) as N, shape = uniform(new Vector4(1, 2, 0, 0)) as N, grain = uniform(new Vector4(1, 1 / 120, 1, 0)) as N;
    // `offset`: the halo is measured from the drawing moved by it (so it is wider on that side, a crescent), and
    // still kept out of (or within) the drawing where it is.
    const offset = uniform(new Vector2()) as N, matter = uniform(new Vector4(0, 3, 0.5, 0)) as N, streak = uniform(new Vector4(0, 1 / 12, 0, 0)) as N;
    // The field is coarser than the picture (`cell`: its size in cells, and the size in pixels of what it holds):
    // what a cell keeps is the way from its own middle, so the way from this pixel is that plus the way to the
    // cell's middle. The distance then changes pixel by pixel, not cell by cell.
    const cell = uniform(new Vector4(1, 1, 1, 1)) as N;
    const whereIn: N = at.sub(offset).sub(srcAt.xy).div(srcAt.zw);
    const middle: N = floor(whereIn.mul(cell.xy)).add(0.5).div(cell.xy);
    const kept: N = read(field, at.sub(offset));
    const own = read(src, at), near: N = vec3(kept.xy.add(middle.sub(whereIn).mul(cell.zw)), kept.z);
    // (The way kept is to the outline itself: see haloSeeds.)
    const far: N = length(near.xy);
    const seed: N = grain.z.mul(13.37);
    // Matter: `matter` is turbulence, detail, roughness, evolution. Two sizes of it. Masses: the slow noise read at
    // the nearest point of the outline (`from`), which Turbulence reads at a place pushed about by another noise,
    // so they bend and do not run straight out. Structures: a finer noise of the plane, pushed about too, that
    // wears the halo away the further out it is (none at the outline, which stays as it is). (Pigment is another
    // effect's: a Grain nested in the Halo.)
    // Evolution (`matter.w`) moves what the noises read: the masses drift, and each size of the structures goes
    // its own way at its own pace, so they churn and do not slide past as one picture. (Not along the way out of
    // the outline: that way is known pixel by pixel, and far along it the steps show as a comb.)
    const flow: N = matter.w;
    const here: N = point.mul(grain.y).add(vec2(0.13, -0.07).mul(flow));
    const push: N = vec2(fbm(here.mul(1.7), seed.add(7.1), 2), fbm(here.mul(1.7), seed.add(23.9), 2)).sub(0.5).mul(2).mul(matter.x);
    const from: N = point.add(near.xy.mul(grain.x)).mul(grain.y).add(push.mul(0.7)).add(vec2(-0.05, 0.11).mul(flow));
    // (With more contrast than the noise comes with, as Ink's patches: around 1, from none to twice.)
    const wave = (shift: number): N => clamp(fbm(from, seed.add(shift), 2).sub(0.5).mul(1.9).add(0.5), 0, 1).mul(2);
    // Streaks: `streak` is how much, 1 / their width, the tangent of their lean. A fine noise along the outline,
    // the same all the way out from each of its points (or leaning: read further along the outline the further
    // out), gives each point its own reach: most short, a few up to twice as long. Threads, where the slow noise
    // above gives masses.
    const out0: N = near.xy.div(max(length(near.xy), float(1e-4)));
    const along: N = vec2(out0.y.negate(), out0.x).mul(far.mul(grain.x)).mul(streak.z);
    const thread: N = fbm(point.add(near.xy.mul(grain.x)).add(along).mul(streak.y), seed.add(88.8), 2);
    const spike: N = pow(clamp(thread.sub(0.5).mul(2.2).add(0.5), 0, 1), float(2.2)).mul(2);
    const reach: N = shape.x.mul(mix(float(1), wave(0), shape.z)).mul(mix(float(1), spike, streak.x));
    const density: N = color.w.mul(mix(float(1), wave(41.7), shape.w));
    // (Detail: how many sizes of it, each half the one before and Roughness as strong; a part of one counts.)
    const where: N = point.mul(grain.y).add(push.mul(0.5)).mul(3.1);
    let sum: N = float(0), weight: N = float(0);
    for (let o = 0; o < 5; o++) {
      const w: N = pow(matter.z, float(o)).mul(clamp(matter.y.sub(o), 0, 1));
      sum = sum.add(value(where.add(vec2(Math.cos(o * 2.4), Math.sin(o * 2.4)).mul(flow).mul(0.5 + o * 0.2)).mul(2 ** o).add(o * 19.7), seed.add(61.3)).mul(w));
      weight = weight.add(w);
    }
    const worn: N = float(1).sub(clamp(sum.div(max(weight, float(1e-4))).sub(0.5).mul(2.4).add(0.5), 0, 1));
    const out: N = far.mul(float(1).add(worn.mul(matter.x).mul(2.5)));
    const even: N = clamp(pow(float(1).sub(clamp(out.div(max(reach, float(1e-4))), 0, 1)), shape.y).mul(density), 0, 1);
    // Outside, kept off the drawing only when the drawing won't be laid over it (`bare` 1: hidden): over it, its
    // edge pixels already let the halo through as much as they don't cover, and taking it away here too would leave
    // a light seam along the outline. Inside, kept within the drawing.
    const bare = uniform(1) as N;
    const a: N = even.mul(mix(mix(float(1), float(1).sub(own.a), bare), own.a, grain.w));
    // (The halo alone: the effects nested in it apply to it, and the drawing is laid over it afterwards.)
    return { src, field, color, shape, grain, offset, matter, streak, cell, bare, material: material(vec4(color.xyz.mul(a), a)) };
  })();
  // …and the drawing over it.
  const haloUnder = (() => {
    // The halo with the picture so far (the drawing, and the halos before this one): under it, or over it when
    // it is inside the drawing (`side.x` 1). `side.y` 1: kept within the drawing again (after effects nested in
    // it, which may have spread it). `base`: the drawing as it reached the first Halo.
    const src = map(), below = map(), base = map(), side = uniform(new Vector2()) as N;
    const picture = read(src, at), halo: N = read(below, at);
    const within: N = halo.mul(mix(float(1), read(base, at).a, side.y));
    const over: N = within.add(picture.mul(float(1).sub(within.a)));
    // Blend: the halo laid over the picture so far by that mode, where they meet (one material per mode, made
    // when first used).
    const modes = new Map<string, NodeMaterial>();
    const blending = (mode: string): NodeMaterial => {
      let m = modes.get(mode);
      if (!m) {
        const laid: N = blended(mode, within, picture);
        modes.set(mode, (m = material(vec4(laid.xyz.add(picture.xyz.mul(float(1).sub(within.a))), within.a.add(picture.a.mul(float(1).sub(within.a)))))));
      }
      return m;
    };
    return { src, below, base, side, blending, modes, material: material(mix(picture.add(halo.mul(float(1).sub(picture.a))), over, side.x)) };
  })();
  const cleared = material(vec4(0, 0, 0, 0));
  // A deformer nested in a Halo: the halo's picture on a fine net of triangles, whose corners the deformer moves
  // as it moves the points of a drawing (batch.ts `warped`, the same numbers). One material per kind of deformer.
  const NET = 96;
  const net = (() => {
    const geometry = new BufferGeometry();
    const uvs = new Float32Array((NET + 1) * (NET + 1) * 2), index: number[] = [];
    for (let j = 0; j <= NET; j++) for (let i = 0; i <= NET; i++) { uvs[(j * (NET + 1) + i) * 2] = i / NET; uvs[(j * (NET + 1) + i) * 2 + 1] = j / NET; }
    for (let j = 0; j < NET; j++) for (let i = 0; i < NET; i++) { const a = j * (NET + 1) + i; index.push(a, a + 1, a + NET + 1, a + 1, a + NET + 2, a + NET + 1); }
    geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
    geometry.setAttribute('position', new BufferAttribute(new Float32Array((NET + 1) * (NET + 1) * 3), 3));
    geometry.setIndex(index);
    const mesh = new Mesh(geometry);
    mesh.frustumCulled = false;
    return { mesh, camera: new OrthographicCamera(-1, 1, 1, -1, 0, 1) };
  })();
  const netSrc = map();
  const nets = new Map<string, { material: NodeMaterial; values: { value: number }[] }>();
  const netOf = (kind: string) => {
    let found = nets.get(kind);
    if (!found) {
      const values = Array.from({ length: 8 }, () => uniform(0));
      const m = material(read(netSrc, at));
      m.side = DoubleSide;
      m.vertexNode = Fn(() => {
        const [x, y] = warped(kind, values as N[], point.x, point.y);
        // Back from the document to its place in the frame, in the pass, on the target.
        const where: N = vec2(x, y).sub(frame.xy).div(frame.zw).sub(dstAt.xy).div(dstAt.zw);
        // (A place of the frame runs downwards, the target's own axis upwards.)
        return vec4(where.x.mul(2).sub(1), float(1).sub(where.y.mul(2)), 0, 1);
      })();
      nets.set(kind, (found = { material: m, values }));
    }
    return found;
  };
  // Grain › Stipple, first: a seed in each document pixel, the more likely the more opaque the drawing is there.
  // `shape`: gain, curve, seed.
  const stippleSeeds = (() => {
    const src = map(), shape = uniform(new Vector4(1, 2, 1, 0)) as N;
    const cell: N = floor(point);
    // (The same hash as the noise above: a sine of large numbers left the dots in slanted rows.)
    const chance: N = hash(cell, shape.z.mul(17.13));
    const on: N = edge(chance, pow(read(src, at).a, shape.y).mul(shape.x).sub(0.0005));
    return { src, shape, material: material(vec4(on, on, on, on)) };
  })();
  // Grain › Dither: each channel on or off, as likely as its value, a draw per cell of `size` (and per channel, or
  // one for the three with `mono`), mixed in by `amount`.
  const grainDither = (() => {
    const src = map(), shape = uniform(new Vector4(1, 1, 1, 0)) as N;
    const own = read(src, at);
    const c: N = own.xyz.div(max(own.a, float(1e-5)));
    const cell: N = floor(point.div(max(shape.y, float(1e-3))));
    const seed: N = shape.z.mul(17.13);
    const r: N = hash(cell, seed), g: N = mix(hash(cell, seed.add(5.1)), r, shape.w), b: N = mix(hash(cell, seed.add(9.7)), r, shape.w);
    const on: N = vec3(edge(r, c.x), edge(g, c.y), edge(b, c.z));
    return { src, shape, material: material(vec4(mix(c, on, shape.x).mul(own.a), own.a)) };
  })();
  // …then the drawing's own colour at full strength on the dots (`cut`: from which opacity of `dots` it is one).
  const stippleDots = (() => {
    const src = map(), dots = map(), cut = uniform(0.5) as N;
    const own = read(src, at);
    const on = edge(cut, read(dots, at).a);
    return { src, dots, cut, material: material(vec4(own.xyz.div(max(own.a, float(1e-5))).mul(on), on)) };
  })();
  // Displace: every pixel taken from somewhere near, as two channels of noise say. `reach`: in the picture.
  const scrape = (() => {
    const src = map(), line = uniform(new Vector4()) as N, range = uniform(new Vector2()) as N;
    const distance = dot(point.sub(line.xy), line.zw);
    const where = at.sub(line.zw.mul(clamp(distance, range.x, range.y)).div(frame.zw));
    return { src, line, range, material: material(read(src, where)) };
  })();
  // RGB Split: red read from Distance along `dir` (so it shows moved the other way), blue from the other side, green
  // in place; with Band (`band`: px, jitter, chance, moment) each row of that height jumps further on its own, by
  // the same hash as SVG's map of rows. `light` 1: the CMY plates multiplied (a light background).
  const rgbSplit = (() => {
    const src = map(), dir = uniform(new Vector4()) as N, band = uniform(new Vector4()) as N, seeds = uniform(new Vector3()) as N;
    const row: N = floor(point.y.div(max(band.x, float(1))));
    const on: N = float(1).sub(edge(band.z, hash(vec2(row, band.w), seeds.x)));
    const jump: N = select(band.x.greaterThan(0), on.mul(band.y).mul(hash(vec2(row.add(0.5), band.w), seeds.y).mul(0.6).add(0.4)), float(0));
    const reach: N = dir.zw.mul(dir.x.add(jump)).div(frame.zw);
    const r = read(src, at.add(reach)), g = read(src, at), b = read(src, at.sub(reach));
    const a: N = max(r.a, max(g.a, b.a));
    const dark: N = vec4(r.x, g.y, b.z, a);
    const light: N = vec4(a.sub(r.a).add(r.x), a.sub(g.a).add(g.y), a.sub(b.a).add(b.z), a);
    return { src, dir, band, seeds, material: material(mix(dark, light, seeds.z)) };
  })();
  const sorting = (() => {
    const src = map(), axis = uniform(new Vector4()) as N, limits = uniform(new Vector4()) as N, weights = uniform(new Vector4()) as N;
    return { src, axis, limits, weights, material: material(sortPixel(src, at.sub(srcAt.xy).div(srcAt.zw), axis, limits, weights)) };
  })();
  const displace = [1, 2, 3, 4, 5, 6].map((octaves) => {
    const src = map(), table = map(), reach = uniform(new Vector2()) as N, frequency = uniform(0.025) as N, turn = uniform(0) as N;
    const n = turbulenceNode(table, point, frequency, octaves, turn);
    return { src, table, reach, frequency, turn, material: material(read(src, at.add(n.xy.sub(0.5).mul(reach)))) };
  });
  // The same square, sine and checker signals as periodicImage, sampled in document px.
  const periodic = (() => {
    const src = map(), axis = uniform(new Vector2()) as N, reach = uniform(new Vector2()) as N;
    const phase = uniform(0) as N, kind = uniform(0) as N;
    const u: N = dot(point, axis).sub(phase);
    const v: N = dot(point, vec2(axis.y.negate(), axis.x));
    const square = (x: N): N => float(1).sub(edge(float(0.5), fract(x)).mul(2));
    const signal: N = select(kind.greaterThan(1.5), square(u).mul(square(v)),
      select(kind.greaterThan(0.5), sin(u.mul(2 * Math.PI)), square(u)));
    return { src, axis, reach, phase, kind, material: material(read(src, at.sub(reach.mul(signal)))) };
  })();
  // Displace › Map › Object: the drawing moved as another object's picture (`picture`, over mid grey where it draws
  // nothing) says: Amount × (its brightness − ½) towards `dir`, or its red and green − ½ for x and y (`channels` 1),
  // each pixel taken from that far behind. `reach`: Amount in the picture (x, y).
  const displaceMapped = (() => {
    const src = map(), picture = map(), reach = uniform(new Vector2()) as N, dir = uniform(new Vector2(1, 0)) as N, channels = uniform(0) as N;
    const m: N = read(picture, at);
    const rgb: N = m.rgb.add(vec3(0.5, 0.5, 0.5).mul(float(1).sub(m.a)));
    const lum: N = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
    const off: N = select(channels.greaterThan(0.5), rgb.xy.sub(0.5), dir.mul(lum.sub(0.5)));
    return { src, picture, reach, dir, channels, material: material(read(src, at.sub(off.mul(reach)))) };
  })();
  // Depth of field: each pixel gathers what lies around it, on a spiral, as far as each of those pixels is blurred
  // (`picture`, see blurMap: grey in focus, white behind, black in front, as much as `most` pixels). What is behind
  // the pixel never spreads over it more than the pixel itself is blurred, so a sharp edge stays clean in front of a
  // blurred background, and a blurred edge in front spreads over what is behind. It looks only as far as something
  // blurred reaches there (`tiles`, worked out first at a sixteenth of the size): what is sharp, with nothing blurred
  // near it, costs nothing. `again`: a short second look, over what the first left between its samples.
  const lens = (() => {
    const src = map(), picture = map(), tiles = map(), most = uniform(1) as N, again = uniform(0) as N, px = uniform(new Vector2()) as N;
    // (Nothing drawn: the furthest of all, as blurred as can be.)
    const blurAt = (where: N): N => { const m: N = read(picture, where).level(0).toVar(); return select(m.a.lessThan(0.02), most, m.r.div(max(m.a, float(0.02))).sub(0.5).mul(2).mul(most)); };
    // The most blurred of what is drawn in each tile, as a share of `most`.
    const tiled = material(Fn(() => {
      const best: N = float(0).toVar();
      Loop({ start: 0, end: LENS_TILE * LENS_TILE, type: 'int', condition: '<' } as never, ({ i }: { i: N }) => {
        const off: N = vec2(float(i.mod(LENS_TILE)), float(i.div(LENS_TILE))).sub(LENS_TILE / 2 - 0.5);
        const m: N = read(picture, at.add(off.mul(px))).level(0).toVar();
        If(m.a.greaterThan(0.02), () => { best.assign(max(best, abs(m.r.div(m.a).sub(0.5)).mul(2))); });
      });
      return vec4(min(best, 1), 0, 0, 1);
    })() as N);
    // How far each tile has to look: to the furthest tile whose blur gets there, and twice its own.
    const reach = uniform(1, 'int') as N;
    const spread = material(Fn(() => {
      const best: N = float(0).toVar(), wide: N = reach.mul(2).add(1).toVar();
      Loop({ start: int(0), end: wide.mul(wide), type: 'int', condition: '<' } as never, ({ i }: { i: N }) => {
        const off: N = vec2(float(i.mod(wide).sub(reach)), float(i.div(wide).sub(reach))).toVar();
        const there: N = read(tiles, at.add(off.mul(px).mul(LENS_TILE))).level(0).r.toVar(), away: N = max(abs(off.x), abs(off.y)).toVar();
        If(away.lessThan(1.5), () => { best.assign(max(best, there.mul(2))); });
        If(there.mul(most).greaterThan(away.sub(2).mul(LENS_TILE)), () => { best.assign(max(best, there)); });
      });
      return vec4(min(best, 1), 0, 0, 1);
    })() as N);
    const m = material(Fn(() => {
      const wide: N = read(tiles, at).level(0).r.mul(most).toVar();
      const result: N = read(src, at).level(0).toVar();
      If(wide.greaterThan(0.6), () => {
      const many: N = floor(clamp(wide.mul(4), 12, 96)).toVar();
      const far: N = mix(wide, max(float(1), wide.div(sqrt(many)).mul(1.5)), again).toVar(), taps: N = mix(many, float(16), again).toVar();
      const here: N = blurAt(at).toVar(), own: N = abs(here).toVar();
      const total: N = float(far.div(taps).mul(0.5)).toVar(), sum: N = result.mul(total).toVar();
      Loop({ start: int(0), end: int(taps), type: 'int', condition: '<' } as never, ({ i }: { i: N }) => {
        const k: N = float(i).add(0.5), r: N = k.div(taps).mul(far).toVar(), turn: N = k.mul(2.39996323);
        const where: N = at.add(vec2(cos(turn), sin(turn)).mul(r).mul(px)).toVar();
        const there: N = blurAt(where).toVar(), size: N = abs(there).toVar();
        If(there.greaterThan(here), () => { size.assign(min(size, own.mul(2))); });
        // (Evenly spaced along the way out: the further, the more of the circle each one stands for.)
        const held: N = smoothstep(r.sub(0.5), r.add(0.5), size);
        sum.addAssign(mix(sum.div(total), read(src, where).level(0), held).mul(r));
        total.addAssign(r);
      });
      result.assign(sum.div(total));
      });
      return result;
    })() as N);
    return { src, picture, tiles, most, again, px, reach, tiled, spread, material: m };
  })();
  // Glass: fluted glass. `rib`: across the ribs (cos, sin), their width and the glass's offset (document px); `bend`:
  // refraction, shift (px along the rib), dispersion, frost (px along the rib); `toUv`: document px to the picture.
  // `shape`: the taper's rate (1/px, 0: even ribs), Center (document px) and Bulge. `form`: the layout (0 straight,
  // 1 rings, 2 spokes) and how many spokes; for spokes `rib.w` is the glass's turn (radians) instead of its offset.
  const glassPass = (() => {
    const src = map(), rib = uniform(new Vector4(1, 0, 40, 0)) as N, bend = uniform(new Vector4(1, 0, 0, 0)) as N, toUv = uniform(new Vector2()) as N, lens = uniform(1) as N;
    const shape = uniform(new Vector4(0, 0, 0, 0)) as N, form = uniform(new Vector2(0, 24)) as N, bare = uniform(0) as N;
    const centre: N = shape.yz;
    const ringed: N = form.x.equal(1), spoked: N = form.x.equal(2);
    const rel: N = point.sub(centre), radius: N = length(rel).toVar();
    const out: N = rel.div(max(radius, float(1e-3))).toVar(), round: N = vec2(out.y.negate(), out.x);
    // Rings: across is outwards from the Center and along goes round it. Spokes: across goes round it and along is
    // outwards. Straight: across the tilted ribs.
    const across: N = select(ringed, out, select(spoked, round, rib.xy)).toVar();
    const along: N = select(spoked, out, vec2(across.y.negate(), across.x)).toVar();
    // Spokes are as wide as their share of the circle where the point is (wider outwards), and are never tapered.
    const W: N = select(spoked, max(radius.mul(Math.PI * 2).div(form.y), float(1e-3)), rib.z).toVar();
    const rate: N = select(spoked, float(0), shape.x);
    // How far across the point is from the Center, in px and in ribs: with a taper each rib is narrower than the
    // one before it outwards, their widths falling as exp(−rate·distance), so a distance d is (e^(rate·|d|) − 1) /
    // (rate·width) ribs out (far enough out, ribs thinner than a pixel all count alike). Offset slides them by ribs
    // (out of the Center). Even ribs: d / width, from the document's origin as ever.
    const tapered: N = rate.greaterThan(1e-7);
    // (Spokes: the arc round the Center, in px where the point is: its turn times its radius.)
    const d: N = select(ringed, radius, select(spoked, atan(rel.y, rel.x).mul(radius), dot(point.sub(select(tapered, centre, vec2(0, 0))), across))).toVar();
    const ribs = (px: N): N => select(tapered, sign(px).mul(exp(min(rate.mul(abs(px)), float(80))).sub(1)).div(rate.mul(W)), px.div(W));
    const px = (u: N): N => select(tapered, sign(u).mul(log(float(1).add(rate.mul(W).mul(abs(u))))).div(rate), u.mul(W));
    // (Rings: half a rib more, so the middle one is a round lens centred on the Center. Spokes: turned by ribs.)
    const slid: N = select(spoked, rib.w.mul(form.y).div(Math.PI * 2), rib.w.div(rib.z).sub(select(ringed, float(0.5), float(0)))).toVar();
    const u: N = ribs(d).sub(slid).toVar();
    const k: N = floor(u).toVar();
    // How rib `kk` moves what is behind the point: its edges back in px, how wide it is and where in it the point is
    // (−½ at the start, ½ at the end; past them for a neighbouring rib).
    const ribAt = (kk: N): { moved: N; f: N; wide: N } => {
      const start: N = px(kk.add(slid)), end: N = px(kk.add(1).add(slid));
      const wide: N = max(end.sub(start), float(1e-3)).toVar();
      const f: N = d.sub(start).div(wide).sub(0.5).toVar();
      // Across it, by its profile (the engine's glassBend): Lens, a half cylinder's slope; Wedge, f itself.
      const x: N = clamp(f.mul(2), -0.96, 0.96);
      const bent: N = mix(f, x.mul(0.5).div(sqrt(float(1).sub(x.mul(x)))), lens);
      // Bulge: along the rib, what is behind it magnified about the Center, most in the rib's middle.
      const grow: N = max(float(1).add(shape.w.mul(float(1).sub(f.mul(f).mul(4)))), float(0.05));
      const reach: N = dot(point.sub(centre), along).mul(float(1).div(grow).sub(1));
      return { moved: across.mul(bend.x.negate().mul(wide).mul(bent)).add(along.mul(bend.y.mul(f).add(reach))), f, wide };
    };
    const own = ribAt(k);
    // The rib's edge is a jump in what is seen behind: a pixel across it takes the neighbouring rib for the part of
    // it beyond the edge (else a ring's or a tilted rib's edge shows as steps).
    // (A pixel's size across the ribs from the point's own, not from d's: a spoke's d jumps where the turn wraps.)
    const pixelAcross: N = fwidth(point.x).mul(abs(across.x).add(abs(across.y)));
    const beyond: N = clamp(float(0.5).sub(float(0.5).sub(abs(own.f)).mul(own.wide).div(max(pixelAcross, float(1e-4)))), 0, 0.5);
    const next = ribAt(k.add(select(own.f.greaterThan(0), float(1), float(-1))));
    // Each channel refracted a little more or less (dispersion), and a few samples along the rib (frost).
    const sample = (moved: N, k: N): N => {
      let sum: N = vec4(0);
      for (const t of [-1, -0.5, 0, 0.5, 1]) sum = sum.add(read(src, at.add(moved.mul(k).add(along.mul(bend.w.mul(t))).mul(toUv))));
      return sum.div(5);
    };
    const both = (k: N): N => mix(sample(own.moved, k), sample(next.moved, k), beyond);
    const r: N = both(float(1).add(bend.z)), g: N = both(float(1)), b: N = both(float(1).sub(bend.z));
    // Within the drawing only, as opaque as it is there; where a rib looks past the drawing (nothing there), the
    // point's own colour instead of a hole. (Each channel by its own opacity: with dispersion they are read at
    // different places.)
    const mine: N = read(src, at).toVar();
    const plain: N = mine.xyz.div(max(mine.a, float(1e-5)));
    const channel = (c: N, w: N, m: N): N => mix(m, c.div(max(w, float(1e-5))), clamp(w.mul(4).sub(2), 0, 1));
    const colour: N = vec3(channel(r.x, r.w, plain.x), channel(g.y, g.w, plain.y), channel(b.z, b.w, plain.z));
    // Lines alone have no surface to bend within: the lines themselves are bent, and what is between them stays clear.
    const lines: N = vec4(r.x, g.y, b.z, r.w.add(g.w).add(b.w).div(3));
    return { src, rib, bend, toUv, lens, shape, form, bare, material: material(mix(vec4(colour.mul(mine.a), mine.a), lines, bare)) };
  })();
  // Glass › Blocks: a grid of square lenses (glass blocks), each one bending what is behind it both ways by the
  // profile, and with Bulge magnifying it about its own middle. Glass's own uniforms: `rib` (the grid's turn, the
  // blocks' size and the offset across), `bend`, `toUv`, `lens`, `shape.w` (Bulge).
  const blockPass = (() => {
    const across: N = glassPass.rib.xy, along: N = vec2(across.y.negate(), across.x), W: N = glassPass.rib.z;
    const bendOf = (f: N): N => {
      const x: N = clamp(f.mul(2), -0.96, 0.96);
      return mix(f, x.mul(0.5).div(sqrt(float(1).sub(x.mul(x)))), glassPass.lens);
    };
    // Where a point is taken from, by the block it is in.
    const movedAt = (q: N): N => {
      const u: N = dot(q, across).sub(glassPass.rib.w).div(W), v: N = dot(q, along).div(W);
      const fu: N = fract(u).sub(0.5), fv: N = fract(v).sub(0.5);
      const bent: N = across.mul(bendOf(fu)).add(along.mul(bendOf(fv))).mul(glassPass.bend.x.negate().mul(W));
      const middle: N = across.mul(floor(u).add(0.5).mul(W).add(glassPass.rib.w)).add(along.mul(floor(v).add(0.5).mul(W)));
      const grow: N = max(float(1).add(glassPass.shape.w.mul(float(1).sub(fu.mul(fu).mul(4))).mul(float(1).sub(fv.mul(fv).mul(4)))), float(0.05));
      return bent.add(along.mul(glassPass.bend.y.mul(fu))).add(middle.sub(q).mul(float(1).sub(float(1).div(grow))));
    };
    // Four points of the pixel, so the blocks' edges have no steps; each channel refracted a little more or less
    // (dispersion), and frosted along the blocks' rows.
    const step: N = vec2(fwidth(point.x), fwidth(point.y)).mul(0.25);
    const sample = (k: N): N => {
      let sum: N = vec4(0);
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
        const q: N = point.add(step.mul(vec2(dx, dy)));
        const moved: N = movedAt(q);
        for (const t of [-1, 0, 1]) sum = sum.add(read(glassPass.src, at.add(q.sub(point).add(moved.mul(k)).add(along.mul(glassPass.bend.w.mul(t))).mul(glassPass.toUv))));
      }
      return sum.div(12);
    };
    const r: N = sample(float(1).add(glassPass.bend.z)), g: N = sample(float(1)), b: N = sample(float(1).sub(glassPass.bend.z));
    // Within the drawing only, as opaque as it is there; where a lens looks past the drawing (nothing there), the
    // point's own colour instead of a hole.
    const own: N = read(glassPass.src, at);
    // (Each channel by its own opacity: with dispersion they are read at different places.)
    const mine: N = own.xyz.div(max(own.a, float(1e-5)));
    const channel = (c: N, w: N, m: N): N => mix(m, c.div(max(w, float(1e-5))), clamp(w.mul(4).sub(2), 0, 1));
    const colour: N = vec3(channel(r.x, r.w, mine.x), channel(g.y, g.w, mine.y), channel(b.z, b.w, mine.z));
    const lines: N = vec4(r.x, g.y, b.z, r.w.add(g.w).add(b.w).div(3));
    return { material: material(mix(vec4(colour.mul(own.a), own.a), lines, glassPass.bare)) };
  })();
  // Emboss: light and shade from the slope of `height` (the drawing's opacity, blurred). `light`: its direction;
  // `shape`: how much it stands out, strength, shine, shininess; `flat`: what a flat area is lit by (kept as it is).
  const emboss = (() => {
    const src = map(), height = map(), source = map(), light = uniform(new Vector4(0, 0, 1, 0)) as N, shape = uniform(new Vector4(3, 0.8, 0.5, 20)) as N;
    const h = (dx: number, dy: number): N => read(height, at.add(pixel.mul(vec2(dx, dy)))).a;
    // Sobel: the slope along each axis.
    const sx = h(1, -1).add(h(1, 0).mul(2)).add(h(1, 1)).sub(h(-1, -1)).sub(h(-1, 0).mul(2)).sub(h(-1, 1)).mul(-0.25).mul(shape.x);
    const sy = h(-1, 1).add(h(0, 1).mul(2)).add(h(1, 1)).sub(h(-1, -1)).sub(h(0, -1).mul(2)).sub(h(1, -1)).mul(-0.25).mul(shape.x);
    const normal: N = normalize(vec3(sx, sy, 1));
    const diffuse: N = max(dot(normal, light.xyz), 0);
    const half: N = normalize(light.xyz.add(vec3(0, 0, 1)));
    const specular: N = pow(max(dot(normal, half), 0), shape.w);
    const own = read(src, at);
    // Flat areas keep their colour (the light's elevation would darken them): the diffuse light over the flat one.
    const lit = own.mul(mix(float(1), diffuse.div(max(light.z, float(0.05))), shape.y));
    const shine = specular.mul(shape.z).mul(read(source, at).a);
    return { src, height, source, light, shape, material: material(vec4(min(lit.xyz.add(shine), own.a), own.a)) };
  })();

  // Edges: how much the picture changes about each pixel (Sobel, `reach` away each way), channel by channel.
  // `shape`: strength, threshold, how much of the drawing stays, 1 when the outline counts; `color`: the line's and
  // `pick`: which colours (the difference itself, the drawing's there, that one).
  const edging = (() => {
    const src = map(), soft = map(), reach = uniform(1) as N, shape = uniform(new Vector4()) as N, color = uniform(new Vector3()) as N, pick = uniform(new Vector3(1, 0, 0)) as N;
    const own = read(src, at);
    const h = (dx: number, dy: number): N => read(soft, at.add(pixel.mul(vec2(dx, dy)).mul(reach)));
    const around = [h(-1, -1), h(0, -1), h(1, -1), h(-1, 0), h(1, 0), h(-1, 1), h(0, 1), h(1, 1)].map((c: N) => c.toVar());
    const [a, b, c, d, e, f, g, i] = around as [N, N, N, N, N, N, N, N];
    const sx: N = c.add(e.mul(2)).add(i).sub(a).sub(d.mul(2)).sub(f).div(4);
    const sy: N = f.add(g.mul(2)).add(i).sub(a).sub(b.mul(2)).sub(c).div(4);
    const all: N = around.reduce((x: N, y: N) => x.add(y)).toVar();
    // (Without the outline: nothing where the opacity itself changes.)
    const steep: N = clamp(sx.mul(sx).add(sy.mul(sy)).sqrt(), 0, 1).toVar();
    const most: N = max(max(steep.x, steep.y), max(steep.z, steep.w)).toVar();
    const inside: N = mix(clamp(float(1).sub(steep.w.mul(4)), 0, 1), float(1), shape.w);
    const line: N = clamp(most.sub(shape.y).div(max(float(1).sub(shape.y), float(1e-3))).mul(shape.x).mul(inside), 0, 1).toVar();
    const hue: N = steep.xyz.div(max(most, float(1e-4))).mul(pick.x).add(all.xyz.div(max(all.w, float(1e-4))).mul(pick.y)).add(color.mul(pick.z));
    const under: N = own.mul(shape.z);
    const result: N = vec4(clamp(hue, 0, 1).mul(line), line).add(under.mul(float(1).sub(line)));
    return { src, soft, reach, shape, color, pick, result, material: material(result) };
  })();
  // Neon, first: the picture through a lens as large as the drawing's box (`middle`, its half sides `across` and
  // `down`, in the document), its brightness read as a colour of the palette (`stops`, `count` of them; `shift` slides
  // along them and back, `repeat`: how many times they are gone through) or left in its own (`own`). The outline stays the drawing's.
  const neonTone = (() => {
    const src = map(), middle = uniform(new Vector2()) as N, across = uniform(new Vector2(1, 0)) as N, down = uniform(new Vector2(0, 1)) as N;
    const lens = uniform(0) as N, shift = uniform(0) as N, repeat = uniform(1) as N, ownColour = uniform(0) as N, count = uniform(2) as N;
    const stops = Array.from({ length: NEON_COLORS }, () => uniform(new Vector3()) as N);
    const here = read(src, at).toVar();
    // Copy by copy (`copies`: which copy of a Clone 3D is at each pixel, its middle and radius): a lens for each.
    const copies = map(), perCopy = uniform(0) as N, copy = read(copies, at).toVar();
    const own: N = perCopy.mul(edge(0.5, copy.w)).toVar();
    const centre: N = mix(middle, copy.xy, own).toVar();
    const d: N = point.sub(centre);
    const whole: N = length(vec2(dot(d, across).div(dot(across, across)), dot(d, down).div(dot(down, down))));
    const r: N = clamp(mix(whole, length(d).div(max(copy.z, 1e-3)), own), 1e-4, 1).toVar();
    // A ball: the middle larger, what is near the rim pressed together (arcsine, from the radius to the angle).
    const pull: N = mix(float(1), asin(r).div(r).mul(2 / Math.PI), lens);
    const look: N = centre.add(d.mul(pull)).sub(frame.xy).div(frame.zw).toVar();
    const seen = read(src, look).toVar();
    // (Where the lens would look at a hole of the drawing, or at another copy, what is there without it.)
    const same: N = mix(float(1), edge(abs(read(copies, look).w.sub(copy.w)), float(0.5)), own);
    const c: N = mix(here.xyz.div(max(here.a, float(1e-4))), seen.xyz.div(max(seen.a, float(1e-4))), seen.a.mul(same)).toVar();
    // (The picture's 256 levels, told apart by the lines as steps: a grain of one level softens them.)
    const grain: N = hash(floor(at.div(pixel)), float(5.1)).sub(0.5).div(255);
    const t: N = dot(c, vec3(0.2126, 0.7152, 0.0722)).add(grain).mul(repeat).add(shift);
    const along: N = float(1).sub(abs(float(1).sub(fract(t.div(2)).mul(2)))).mul(count.sub(1)).toVar();
    let ramp: N = stops[0]!;
    for (let k = 1; k < NEON_COLORS; k++) ramp = mix(ramp, stops[k]!, smoothstep(float(0), float(1), along.sub(k - 1)));
    return { src, copies, perCopy, middle, across, down, lens, shift, repeat, own: ownColour, count, stops, material: material(vec4(clamp(mix(ramp, c, ownColour), 0, 1).mul(here.a), here.a)) };
  })();
  // …then its lines with, over them, light along the outline, inside it (`soft`: the drawing, blurred).
  const neonRim = (() => {
    const shape = map(), soft = map(), color = uniform(new Vector3()) as N, amount = uniform(1) as N;
    // Copy by copy: how much around (`reach`, in the picture) is another copy or nothing, instead of the blurred outline.
    const copies = map(), perCopy = uniform(0) as N, reach = uniform(new Vector2()) as N;
    const a: N = read(shape, at).a;
    const mine: N = read(copies, at).w.toVar();
    const apart = Fn(() => {
      const other = float(0).toVar();
      for (let i = 0; i < RIM_LOOKS; i++) {
        const turn = (i / RIM_LOOKS) * Math.PI * 2, far = i % 2 ? 1 : 0.5;
        other.addAssign(edge(0.5, abs(read(copies, at.add(reach.mul(vec2(Math.cos(turn) * far, Math.sin(turn) * far)))).w.sub(mine))));
      }
      return other.div(RIM_LOOKS * 0.5).clamp(0, 1);
    })();
    const out: N = mix(float(1).sub(read(soft, at).a), apart, perCopy.mul(edge(0.5, mine)));
    const k: N = a.mul(smoothstep(float(0.03), float(0.5), out)).mul(amount);
    const light: N = vec4(color.mul(k), k);
    return { shape, soft, color, amount, copies, perCopy, reach, material: material(float(1).sub(float(1).sub(edging.result).mul(float(1).sub(light)))) };
  })();
  // Glow › From light, first: what is brighter than the threshold (by its brightest channel), in its own colour; its
  // opacity is how much light there is.
  const brights = (() => {
    const src = map(), low = uniform(0.5) as N;
    const own = read(src, at);
    const most: N = max(own.x, max(own.y, own.z));
    const k: N = clamp(most.sub(low).div(max(float(1).sub(low), float(1e-2))), 0, 1);
    return { src, low, material: material(vec4(own.xyz.mul(k), most.mul(k))) };
  })();
  // …then that, blurred wide and close, as light over the picture (a screen: it never goes past white).
  const lighting = (() => {
    const src = map(), wide = map(), close = map(), amount = uniform(1) as N, apart = uniform(new Vector2()) as N;
    const light: N = clamp(read(wide, at).add(read(close, at)).mul(amount).mul(0.5), 0, 1);
    const over = (picture: N) => material(float(1).sub(float(1).sub(picture).mul(float(1).sub(light))));
    // (`split`: the picture with its red and its blue moved `apart`, in the same pass: Neon.)
    const r: N = read(src, at.add(apart)), g: N = read(src, at), b: N = read(src, at.sub(apart));
    return { src, wide, close, amount, apart, material: over(read(src, at)), split: over(vec4(r.x, g.y, b.z, max(r.a, max(g.a, b.a)))) };
  })();

  const halved = (input: Texture): { texture: Texture; target: RenderTarget } => {
    const target = take('plain', 2);
    copy.src.value = input;
    run(copy.material, target);
    return { texture: target.texture, target };
  };
  /** The shortest blur that reaches `spread` (its deviation, in samples). */
  const blurFor = (spread: number) => blurs[REACHES.findIndex((reach) => reach >= 3 * spread - 0.01)] ?? blurs[blurs.length - 1]!;
  /** A picture blurred by `sx`, `sy` (deviations in canvas pixels), `input` being `shrunk` times smaller already. Takes a new picture when it does anything. */
  const blurred = (input: Texture, sx: number, sy: number, shrunk = 1): { texture: Texture; target: RenderTarget | null } => {
    let current = input, held: RenderTarget | null = null;
    // A wide one, even both ways, on a picture halved until the blur is some pixels wide there: nothing finer is left
    // in it, and it is a fraction of the work. (Halved step by step, each pixel the mean of four: a thin bright line
    // isn't lost between samples; the last halving is the first blur's own, whose samples fall between four pixels.)
    const shrink = Math.max(shrunk, sx !== sy || sx < 4 ? 1 : sx < 8 ? 2 : sx < 16 ? 4 : 8);
    for (let k = shrunk * 2; k < shrink; k *= 2) {
      const out = take('plain', k);
      copy.src.value = current;
      run(copy.material, out);
      give(held);
      held = out;
      current = out.texture;
    }
    for (const [wide, axis] of [[sx, 0], [sy, 1]] as const) {
      if (!(wide > 0.05)) continue;
      const sigma = wide / shrink;
      // A wide blur reads the picture every few pixels, which leaves a hard edge as faint steps that far apart:
      // done in two goes then (two blurs of sigma / √2 are one of sigma), the second with its samples spaced
      // otherwise, so its steps fall between the first's.
      const rounds = (3 * sigma) / TAPS > 4 ? 2 : 1;
      const each = sigma / Math.sqrt(rounds);
      for (let round = 0; round < rounds; round++) {
        const gap = Math.max(1, ((3 * each) / TAPS) * (round ? 0.83 : 1));
        const out = take('plain', shrink);
        const blur = blurFor(each / gap);
        blur.src.value = current;
        blur.step.value.set(axis ? 0 : (gap * shrink) / size.x, axis ? (gap * shrink) / size.y : 0);
        blur.spread.value = each / gap;
        run(blur.material, out);
        give(held);
        held = out;
        current = out.texture;
      }
    }
    return { texture: current, target: held };
  };
  /** A picture blurred by `sigma` (canvas pixels) along a line at `deg` degrees, clockwise from x (Blur › Angle). */
  const blurredAlong = (input: Texture, sigma: number, deg: number): { texture: Texture; target: RenderTarget | null } => {
    if (!(sigma > 0.05)) return { texture: input, target: null };
    const c = Math.cos((deg * Math.PI) / 180), sn = Math.sin((deg * Math.PI) / 180);
    let current = input, held: RenderTarget | null = null;
    // As `blurred` does along an axis: a wide one in two goes, the second's samples between the first's.
    const rounds = (3 * sigma) / TAPS > 4 ? 2 : 1;
    const each = sigma / Math.sqrt(rounds);
    for (let round = 0; round < rounds; round++) {
      const gap = Math.max(1, ((3 * each) / TAPS) * (round ? 0.83 : 1));
      const out = take('plain');
      const blur = blurFor(each / gap);
      blur.src.value = current;
      blur.step.value.set((c * gap) / size.x, (sn * gap) / size.y);
      blur.spread.value = each / gap;
      run(blur.material, out);
      give(held);
      held = out;
      current = out.texture;
    }
    return { texture: current, target: held };
  };
  /** Blur's own blur, as its Direction says (Angle: plus the object's rotation, as the engine's filter). */
  const blurOf = (input: Texture, p: Record<string, unknown>, rotation: number, sigma: number) =>
    p.direction === 'angle' ? blurredAlong(input, sigma, num(p.along) + rotation)
      : blurred(input, p.direction === 'vertical' ? 0 : sigma, p.direction === 'horizontal' ? 0 : sigma);
  const morphed = (input: Texture, radius: number, grow: boolean): { texture: Texture; target: RenderTarget | null } => {
    if (!(radius > 0.05)) return { texture: input, target: null };
    const pass = grow ? dilate : erode;
    let current = input, held: RenderTarget | null = null;
    for (const axis of [0, 1]) {
      const out = take('plain');
      pass.src.value = current;
      pass.step.value.set(axis ? 0 : radius / TAPS / size.x, axis ? radius / TAPS / size.y : 0);
      run(pass.material, out);
      give(held);
      held = out;
      current = out.texture;
    }
    return { texture: current, target: held };
  };

  /** One filter over a picture: the picture it leaves (the same one when it does nothing). */
  // The drawing as it reached the first Halo of the object: all its Halos measure from it, as layers.
  let shapeAt: RenderTarget | null = null;
  /** The first Halo hid the drawing: nothing of it goes over the Halos. */
  let shapeHidden = false;
  // …and the distances to it, worked out once for the Halos outside it and once for those inside (as far as the
  // one that reaches furthest needs). `chain`: the object's filters, to know that.
  // ── Reaction: a Gray–Scott reaction-diffusion that goes on from frame to frame ──────────────────────────────────
  // Its state (how much of the two substances, in red and green; the first as how much it lacks, 1 − u, which sits
  // near 0 where it is calm and so keeps the small steps of a slowed reaction in half floats) is kept per filter, on a grid of its own: a cell
  // is Spacing / 9 document units (the stripes come out about nine cells apart), so it looks the same at any zoom.
  interface Grown { a: RenderTarget; b: RenderTarget; w: number; h: number; seed: number; spacing: number; pattern: string; used: number }
  const grown = new Map<string, Grown>();
  /** Which filter and step is being run (for its state): set as each group's filters are. */
  let growing = '';
  const simTarget = (w: number, h: number) => {
    const t = new RenderTarget(w, h, { depthBuffer: false, type: HalfFloatType });
    t.texture.minFilter = t.texture.magFilter = LinearFilter;
    t.texture.generateMipmaps = false;
    return t;
  };
  /** A pass over a whole grid (not the frame's rectangle). */
  const runGrid = (m: NodeMaterial, target: RenderTarget) => {
    renderer.setRenderTarget(target);
    quad.material = m;
    const keep = renderer.autoClear;
    renderer.autoClear = true;
    quad.render(renderer);
    renderer.autoClear = keep;
  };
  const cell: N = uv();
  // Seeding: everywhere the first substance, and a few cells of the second to start from (a hash of the cell).
  const reactSeed = (() => {
    const texels = uniform(new Vector2(1, 1)) as N, seed = uniform(1) as N, block = uniform(3) as N;
    // (Seeds a third of a stripe across, however many cells a stripe has.)
    const at: N = floor(cell.mul(texels).div(block));
    const h: N = fract(sin(dot(at, vec2(12.9898, 78.233)).add(seed.mul(7.31))).mul(43758.5453));
    const v: N = edge(0.92, h).mul(0.5);
    return { texels, seed, block, material: material(vec4(v, v, 0, 1)) };
  })();
  // Carried over to a grid of another size (the frame changed): the pattern stretched, not lost.
  const reactCopy = (() => {
    const from = map();
    return { from, material: material(vec4(from.sample(cell).xy, 0, 1)) };
  })();
  // One step: diffusion (3 × 3 neighbourhood) slowed where the drawing is light (finer stripes there), and the reaction.
  const reactStep = (() => {
    const state = map(), drawing = map(), zone = map(), texel = uniform(new Vector2(1, 1)) as N, rates = uniform(new Vector4(0.029, 0.057, 0.45, 0)) as N;
    // Zones (other objects, where they cover): x how much denser there (0–1, by Dense), y how much it is kept out, z the finest.
    const zoned = uniform(new Vector3(0, 0, 0.2)) as N;
    const s0: N = state.sample(cell).xy;
    // (The Laplacian of 1 − u is minus that of u.)
    let lap: N = s0.mul(-1);
    for (const [dx, dy, w] of [[1, 0, 0.2], [-1, 0, 0.2], [0, 1, 0.2], [0, -1, 0.2], [1, 1, 0.05], [-1, 1, 0.05], [1, -1, 0.05], [-1, -1, 0.05]] as const)
      lap = lap.add(state.sample(cell.add(texel.mul(vec2(dx, dy)))).xy.mul(w));
    const seen: N = drawing.sample(cell);
    const light: N = clamp(dot(seen.xyz, vec3(0.2126, 0.7152, 0.0722)), 0, 1);
    // Stripes as far apart as the square root of diffusion over reaction: here (Spacing, Dense of it where the drawing
    // is white) they should be `q` times the nine cells they come out at as they are. The grid is fine enough for the
    // narrowest (four cells), so the wider ones get it by slowing the reaction rather than by diffusing faster, which
    // would blow up (rates.w: cells of the widest over nine).
    const covered: N = zone.sample(cell).a;
    const narrow: N = max(mix(float(1), rates.z, light).mul(float(1).sub(covered.mul(zoned.x))), zoned.z);
    const q: N = pow(narrow.mul(rates.w), float(2));
    const slow: N = min(q, float(1)), react: N = min(float(1).div(q), float(1));
    const u: N = float(1).sub(s0.x), v: N = s0.y, uvv: N = u.mul(v).mul(v);
    // (Stored as 1 − u: the change of u with its sign turned, the Laplacian of 1 − u already turned.)
    const nu: N = s0.x.add(lap.x.mul(slow)).sub(react.mul(uvv.negate().add(rates.x.mul(float(1).sub(u)))));
    const nv: N = v.add(lap.y.mul(0.5).mul(slow).add(react.mul(uvv.sub(rates.x.add(rates.y).mul(v)))));
    // (Kept out: the second substance fades there each step, so the pattern dies back to the zone's edge.)
    const kept: N = nv.mul(float(1).sub(covered.mul(zoned.y).mul(0.2)));
    return { state, drawing, zone, texel, rates, zoned, material: material(vec4(clamp(nu, 0, 1), clamp(kept, 0, 1), 0, 1)) };
  })();
  // What is seen: the pattern's outlines (or its stripes), in its colours, where the drawing is.
  const reactShow = (() => {
    const src = map(), state = map(), ink = uniform(new Vector4(1, 1, 1, 1)) as N, back = uniform(new Vector4(0, 0, 0, 1)) as N, shape = uniform(new Vector4(1.5, 0, 0, 0)) as N;
    const own: N = read(src, at);
    const local: N = at.sub(srcAt.xy).div(srcAt.zw);
    const v: N = state.sample(local).y;
    const across: N = max(fwidth(v), float(1e-5));
    const line: N = float(1).sub(smoothstep(shape.x.mul(0.5).sub(0.5), shape.x.mul(0.5).add(0.5), abs(v.sub(0.2)).div(across)));
    const band: N = smoothstep(float(0.2).sub(across), float(0.2).add(across), v);
    const k: N = mix(line, band, shape.y);
    const rgb: N = mix(back.xyz.mul(back.w), ink.xyz.mul(ink.w), k), alpha: N = mix(back.w, ink.w, k);
    return { src, state, ink, back, shape, material: material(vec4(rgb, alpha).mul(own.a)) };
  })();
  // ── Feedback: the picture before, turned, grown, moved and dimmed, under the picture now ─────────────────────────
  // Kept per filter in document coordinates (the rectangle it covered and when), so panning or zooming the canvas
  // doesn't shift it and a frame of another size reads it where it was.
  interface Fed { a: RenderTarget; b: RenderTarget; w: number; h: number; rect: [number, number, number, number]; time: number; used: number; look: string }
  const fed = new Map<string, Fed>();
  const feedStep = (() => {
    const cur = map(), prev = map(), prevRect = uniform(new Vector4(0, 0, 1, 1)) as N, frame = uniform(new Vector4(0, 0, 1, 1)) as N;
    const pivot = uniform(new Vector2()) as N, inv = uniform(new Vector4(1, 0, 0, 1)) as N, shift = uniform(new Vector2()) as N, keep = uniform(0) as N;
    // This pixel in the document, and where it was a frame ago (the motion undone about the pivot).
    const here: N = frame.xy.add(at.mul(frame.zw));
    const d: N = here.sub(shift).sub(pivot);
    const was: N = pivot.add(vec2(inv.x.mul(d.x).add(inv.y.mul(d.y)), inv.z.mul(d.x).add(inv.w.mul(d.y))));
    const q: N = was.sub(prevRect.xy).div(prevRect.zw);
    const inside: N = edge(float(0), q.x).mul(edge(float(0), q.y)).mul(edge(q.x, float(1))).mul(edge(q.y, float(1)));
    const history: N = prev.sample(clamp(q, 0, 1)).mul(keep.mul(inside));
    const now: N = read(cur, at);
    // (Premultiplied: what is drawn now over what was.)
    return { cur, prev, prevRect, frame, pivot, inv, shift, keep, material: material(now.add(history.mul(float(1).sub(now.a)))) };
  })();
  // ── Cloth: the group's picture printed on a sheet simulated by compute shaders (cloth.ts) ─────────────────────────
  interface Hung { cloth: Cloth; meshes: [solid: Mesh, soft: Mesh]; src: N; used: number }
  const hung = new Map<string, Hung>();
  const letGo = (h: Hung) => { h.cloth.dispose(); h.meshes[0].geometry.dispose(); for (const mesh of h.meshes) (mesh.material as unknown as NodeMaterial).dispose(); };
  const air = createNoiseTables();
  const hang = (cloth: Cloth): Hung => {
    const src = map();
    const nodes = clothNodes(cloth, (place: N) => read(src, place.sub(frame.xy).div(frame.zw)), (p: N, z: N) => {
      const where: N = p.sub(frame.xy).div(frame.zw).sub(dstAt.xy).div(dstAt.zw);
      return vec4(where.x.mul(2).sub(1), float(1).sub(where.y.mul(2)), z, 1);
    });
    const geometry = clothGeometry(cloth.nx, cloth.ny);
    const sheet = (color: N, solid: boolean) => {
      const m = material(color, true);
      m.vertexNode = nodes.position;
      m.side = DoubleSide;
      m.depthTest = true;
      m.depthWrite = solid;
      const mesh = new Mesh(geometry, m as never);
      mesh.frustumCulled = false;
      return mesh;
    };
    return { cloth, meshes: [sheet(nodes.solid, true), sheet(nodes.soft, false)], src, used: tick };
  };
  const PATTERNS: Record<string, [number, number]> = { labyrinth: [0.029, 0.057], spots: [0.0367, 0.0649], holes: [0.039, 0.058], coral: [0.0545, 0.062] };

  let chain: FilterStep[] = [];
  const fields: (RenderTarget | null)[] = [null, null];
  // How far a Halo may reach, in pixels (where it varies, up to twice its reach; a streak, twice again).
  const haloMost = (p: FilterStep['params']) => (1 + Math.max(0, Math.min(1, num(p.variation, 0)))) * (1 + Math.max(0, Math.min(1, num(p.streaks, 0))));
  const haloRange = (p: FilterStep['params'], scale: number) => (num(p.density, 0.8) > 0 ? Math.min(2000, Math.max(0, num(p.reach, 30)) * scale * haloMost(p)) : 0);
  const fieldOf = (shape: RenderTarget, inside: boolean, scale: number): RenderTarget => {
    const found = fields[inside ? 1 : 0];
    if (found) return found;
    let range = 1, fine = false;
    for (const step of chain) {
      if (step.type !== 'halo' || (step.params.side === 'inside') !== inside) continue;
      range = Math.max(range, haloRange(step.params, scale));
      // Threads a few pixels wide are told apart by which point of the outline is nearest: known to the pixel
      // only in a field of full size (at half, they come out in steps far from the outline).
      const q = step.params;
      if (num(q.streaks, 0) > 0 && num(q.streakWidth, 12) * scale < 16) fine = true;
      if ((num(q.variation, 0) > 0 || num(q.densityVariation, 0) > 0) && num(q.scale, 120) * scale < 32) fine = true;
    }
    const kind = fine ? 'fine' : 'field';
    let field = take(kind);
    const px = { x: space[2] / field.width, y: space[3] / field.height };
    haloSeeds.src.value = shape.texture;
    haloSeeds.flip.value = inside ? 1 : 0;
    haloSeeds.step.value.set(px.x / size.x, px.y / size.y);
    haloSeeds.pixels.value.set(px.x, px.y);
    run(haloSeeds.material, field);
    for (let jump = 2 ** Math.ceil(Math.log2(Math.max(1, range / Math.min(px.x, px.y)))); jump >= 1; jump /= 2) {
      const next = take(kind);
      haloFlood.field.value = field.texture;
      haloFlood.jump.value.set((jump * px.x) / size.x, (jump * px.y) / size.y);
      haloFlood.pixels.value.set(jump * px.x, jump * px.y);
      run(haloFlood.material, next);
      give(field);
      field = next;
    }
    return (fields[inside ? 1 : 0] = field);
  };
  /** A step's area into the area's uniforms: its circle, band or points, and which way round. */
  const placeArea = (s: FilterStep, view: [number, number, number, number]) => {
    const p = s.params;
    const turn = ((num(p.angle) + s.rotation) * Math.PI) / 180, c = s.center ?? [0, 0];
    area.view.value.set(...view);
    area.shape.value.set(c[0], c[1], Math.max(1e-3, num(p.radius, 0.3) * s.size), Math.min(1, Math.max(0.001, num(p.falloff, 0.5))));
    area.band.value.set(...(p.area === 'band' ? [-Math.sin(turn), Math.cos(turn)] as const : [0, 0] as const));
    // (Points have no Invert: each one's amount says how much.)
    const inverted = p.invert === true && p.area !== 'points';
    area.ends.value.set(inverted ? 0 : 1, inverted ? 1 : 0);
    area.points.value = p.area === 'points' ? 1 : 0;
    area.spots.forEach((u: N, i: number) => { const q = s.spots?.[i]; (u.value as Vector4).set(q?.[0] ?? 0, q?.[1] ?? 0, q?.[2] ?? 0, q ? 1 : 0); });
  };
  /** The picture with what is brighter than `threshold` in it giving off light, `around` px about it (Glow › From light). `apart`: its red and blue moved that many pixels (Neon's split). */
  const lightOf = (input: RenderTarget, around: number, threshold: number, strength: number, apart = 0): RenderTarget => {
    const sigma = Math.max(0, around) / 2;
    // (Its light is wide: worked out at half the size, each pixel the mean of four.)
    const half = sigma / 4 >= 2 ? 2 : 1;
    const bright = take('plain', half);
    brights.src.value = input.texture;
    brights.low.value = Math.max(0, Math.min(1, threshold));
    run(brights.material, bright);
    const close = blurred(bright.texture, sigma / 4, sigma / 4, half), wide = blurred(bright.texture, sigma, sigma, half);
    const out = take('plain');
    lighting.src.value = input.texture;
    lighting.wide.value = wide.texture;
    lighting.close.value = close.texture;
    lighting.amount.value = Math.max(0, strength);
    lighting.apart.value.set((apart * Math.SQRT1_2) / size.x, (apart * Math.SQRT1_2) / size.y);
    run(apart > 0 ? lighting.split : lighting.material, out);
    give(close.target); give(wide.target); give(bright);
    return out;
  };
  /** The lines where the picture changes (Edges). `width`: in canvas pixels. */
  const linesOf = (input: RenderTarget, o: { width: number; strength: number; threshold: number; keep: number; outline: boolean; colors?: unknown; color?: unknown }, painted: NodeMaterial = edging.material): RenderTarget => {
    const width = Math.max(0.5, o.width);
    // (Smoothed by as much as it looks around: a wide line has no steps in it.)
    // (A pixel or two of it: the picture at half the size, read between its pixels, is that already.)
    const some = width / 5, soft = some >= 0.8 && some < 2 ? halved(input.texture) : blurred(input.texture, some, some);
    const { rgb } = rgbOf(o.color ?? '#ffffff');
    const out = take('plain');
    edging.src.value = input.texture;
    edging.soft.value = soft.texture;
    edging.reach.value = Math.max(0.5, width / 2);
    edging.shape.value.set(Math.max(0, o.strength), Math.max(0, Math.min(1, o.threshold)), Math.max(0, Math.min(1, o.keep)), o.outline ? 1 : 0);
    edging.color.value.set(rgb[0], rgb[1], rgb[2]);
    edging.pick.value.set(o.colors === 'drawing' || o.colors === 'one' ? 0 : 1, o.colors === 'drawing' ? 1 : 0, o.colors === 'one' ? 1 : 0);
    run(painted, out);
    give(soft.target);
    return out;
  };
  /** The picture of the map the step being worked out reads (Displace › Map › Object), while it is. */
  let mapPicture: RenderTarget | null = null;
  /** Which copy of a Clone 3D is at each pixel of the group being filtered (see solids.ts, `copies`): null when none. */
  let copyMap: RenderTarget | null = null;
  const step = (s: FilterStep, input: RenderTarget, source: RenderTarget, scale: number, view: [number, number, number, number]): RenderTarget => {
    const p = s.params;
    const moved = (value: unknown) => { const [dx, dy] = pair(value); return [(dx * scale) / size.x, (dy * scale) / size.y] as const; };
    let out: RenderTarget = input;
    const zoned = ((p.area === 'radial' || p.area === 'band') && s.center) || (p.area === 'points' && s.spots?.length);
    if (s.type === 'blur' && zoned) {
      // With an area, the blur itself grows with it: the picture blurred by 0, 1/N … N/N of the amount, each where
      // the area's value is near its own (the engine's gradedBlur).
      const sigma = (Math.max(0, num(p.amount)) / 2) * scale, levels = blurLevels(Math.max(0, num(p.amount)));
      placeArea(s, view);
      let sum = take('plain');
      // (Nothing before the first step: one picture in both of a material's slots is not read again after.)
      area.before.value = blank; area.after.value = input.texture;
      area.level.value.set(0, levels, 1);
      run(area.material, sum);
      for (let i = 1; i <= levels; i++) {
        const made = blurOf(input.texture, p, s.rotation, (sigma * i) / levels);
        const next = take('plain');
        area.before.value = sum.texture; area.after.value = made.texture;
        area.level.value.set(i, levels, 0);
        run(area.material, next);
        give(sum); give(made.target);
        sum = next;
      }
      area.level.value.set(0, 0, 0);
      return sum;
    }
    if (s.type === 'blur') {
      const sigma = (Math.max(0, num(p.amount)) / 2) * scale;
      const made = blurOf(input.texture, p, s.rotation, sigma);
      if (made.target) out = made.target;
    } else if (s.type === 'glow' && p.from === 'light') {
      out = lightOf(input, num(p.size, 10) * scale, num(p.threshold, 0.5), num(p.strength, 0.8));
    } else if (s.type === 'edges') {
      out = linesOf(input, { width: num(p.width, 2) * scale, strength: num(p.strength, 2), threshold: num(p.threshold, 0.02), keep: num(p.keep), outline: p.outline !== false, colors: p.colors, color: p.color });
    } else if (s.type === 'neon' && s.sheet) {
      const { at: corner, across, down } = s.sheet;
      const toned = take('plain');
      neonTone.src.value = input.texture;
      neonTone.middle.value.set(corner[0] + (across[0] + down[0]) / 2, corner[1] + (across[1] + down[1]) / 2);
      neonTone.across.value.set(across[0] / 2 || 1e-3, across[1] / 2);
      neonTone.down.value.set(down[0] / 2, down[1] / 2 || 1e-3);
      neonTone.lens.value = Math.max(0, Math.min(1, num(p.lens, 0.8)));
      // (Two is a whole turn, there and back: kept small, however long it has played.)
      neonTone.shift.value = (((num(p.shift) + num(p.speed) * num(p.time)) % 2) + 2) % 2;
      neonTone.repeat.value = Math.max(1, num(p.repeat, 1.5));
      neonTone.own.value = p.coloring === 'drawing' ? 1 : 0;
      const colors = (Array.isArray(p.colors) && p.colors.length ? p.colors : ['#000000', '#ffffff']).slice(0, NEON_COLORS);
      neonTone.count.value = colors.length;
      neonTone.perCopy.value = neonRim.perCopy.value = copyMap ? 1 : 0;
      neonTone.copies.value = neonRim.copies.value = copyMap?.texture ?? blank;
      neonTone.stops.forEach((u: N, i: number) => u.value.set(...rgbOf(colors[Math.min(i, colors.length - 1)]).rgb));
      run(neonTone.material, toned);
      const rim = Math.max(0, num(p.rim, 14)) * scale;
      const soft = rim > 0 ? blurred(input.texture, rim, rim) : null;
      if (soft) {
        neonRim.shape.value = input.texture;
        neonRim.soft.value = soft.texture;
        neonRim.color.value.set(...rgbOf(p.rimColor ?? '#a9c4ff').rgb);
        neonRim.reach.value.set(rim / size.x, rim / size.y);
      }
      // (A level of the picture is a larger step of colour the more times the palette is gone through: not a line.)
      out = linesOf(toned, { width: num(p.width, 5) * scale, strength: num(p.lines, 3), threshold: p.coloring === 'drawing' ? 0.02 : Math.min(0.2, 0.03 + 0.012 * neonTone.repeat.value), keep: num(p.body, 0.5), outline: false }, soft ? neonRim.material : edging.material);
      give(toned);
      give(soft?.target ?? null);
      const lit = lightOf(out, num(p.size, 70) * scale, 0.2, Math.max(0, num(p.glow, 2.5)), Math.max(0, num(p.split, 3)) * scale);
      give(out);
      out = lit;
    } else if (s.type === 'shadow' || s.type === 'glow') {
      const glow = s.type === 'glow';
      const strength = num(p.strength, 0.8), layers = glow ? Math.max(1, Math.ceil(strength)) : 1;
      const { rgb, alpha } = rgbOf(p.color);
      const made = blurred(input.texture, (Math.max(0, num(glow ? p.size : p.blur)) / 2) * scale, (Math.max(0, num(glow ? p.size : p.blur)) / 2) * scale);
      out = take('plain');
      under.src.value = input.texture;
      under.shade.value = made.texture;
      under.offset.value.set(...(glow ? [0, 0] as const : moved(p.offset)));
      under.color.value.set(rgb[0], rgb[1], rgb[2], alpha * (glow ? Math.min(1, strength / layers) : num(p.opacity, 0.5)));
      under.layers.value = layers;
      run(under.material, out);
      give(made.target);
    } else if (s.type === 'halo') {
      const variation = Math.max(0, Math.min(1, num(p.variation, 0))), densityVariation = Math.max(0, Math.min(1, num(p.densityVariation, 0)));
      const streaks = Math.max(0, Math.min(1, num(p.streaks, 0)));
      // (Half-float numbers hold whole pixels up to 2048: it gets no further than that.)
      const reach = Math.min(2000 / haloMost(p), Math.max(0, num(p.reach, 30)) * scale), density = Math.max(0, Math.min(1, num(p.density, 0.8)));
      const hide = p.hide === true, inside = p.side === 'inside';
      const first = !shapeAt;
      const shape = (shapeAt ??= input);
      // (Hidden: the first Halo starts from nothing instead of the drawing.)
      const blank = first && hide;
      if (first) shapeHidden = hide;
      if (reach > 0 && density > 0) {
        const { rgb, alpha } = rgbOf(p.color);
        const field = fieldOf(shape, inside, scale);
        haloed.cell.value.set(field.width, field.height, space[2], space[3]);
        let alone = take('plain');
        haloed.src.value = shape.texture;
        haloed.field.value = field.texture;
        haloed.offset.value.set(...moved(p.offset));
        haloed.streak.value.set(streaks, 1 / Math.max(2, num(p.streakWidth, 12)), Math.tan((Math.max(-80, Math.min(80, num(p.lean, 0))) * Math.PI) / 180), 0);
        haloed.matter.value.set(Math.max(0, Math.min(1, num(p.turbulence, 0))), Math.max(1, Math.min(5, num(p.detail, 3))), Math.max(0, Math.min(1, num(p.roughness, 0.5))), num(p.evolution, 0));
        haloed.color.value.set(rgb[0], rgb[1], rgb[2], density * alpha);
        haloed.shape.value.set(reach, Math.max(0.2, num(p.falloff, 2)), variation, densityVariation);
        haloed.grain.value.set(1 / scale, 1 / Math.max(4, num(p.scale, 120)), Math.round(num(p.seed, 1)) % 1000, inside ? 1 : 0);
        haloed.bare.value = shapeHidden ? 1 : 0;
        run(haloed.material, alone);
        // The effects nested in it, over the halo alone.
        let nested = false;
        for (const child of s.children ?? []) {
          if (child.box) {
            // A deformer: the halo's picture, warped.
            const [bx, by, bw, bh] = child.box;
            const found = warpFor(child.type, child.params, { x: bx, y: by, width: bw, height: bh } as never);
            // (A Fold's light is the shader's own: the picture takes its shape.)
            const warp = Array.isArray(found) ? found[0] : found;
            if (!warp) continue;
            const made = netOf(warp.type);
            made.values.forEach((u, i) => (u.value = warp.values[i] ?? 0));
            const next = take('plain');
            run(cleared, next);
            netSrc.value = alone.texture;
            renderer.setRenderTarget(next);
            net.mesh.material = made.material;
            const keep = renderer.autoClear;
            renderer.autoClear = false;
            renderer.render(net.mesh, net.camera);
            renderer.autoClear = keep;
            give(alone);
            alone = next;
            nested = true;
            continue;
          }
          if (!DONE.has(child.type)) continue;
          nested = true;
          const next = step(child, alone, alone, scale, view);
          if (next !== alone) give(alone);
          alone = next;
        }
        if (blank) out = alone;
        else {
          out = take('plain');
          haloUnder.src.value = input.texture;
          haloUnder.below.value = alone.texture;
          haloUnder.base.value = shape.texture;
          haloUnder.side.value.set(inside ? 1 : 0, inside && nested ? 1 : 0);
          const mode = typeof p.blend === 'string' && p.blend !== 'normal' ? p.blend : null;
          run(mode ? haloUnder.blending(mode) : haloUnder.material, out);
          give(alone);
        }
      } else if (blank) {
        out = take('plain');
        run(cleared, out);
      }
    } else if (s.type === 'innershadow') {
      const { rgb, alpha } = rgbOf(p.color);
      const first = take('plain');
      outside.src.value = input.texture;
      outside.offset.value.set(...moved(p.offset));
      run(outside.material, first);
      const sigma = (Math.max(0, num(p.blur)) / 2) * scale;
      const made = blurred(first.texture, sigma, sigma);
      out = take('plain');
      inner.src.value = input.texture;
      inner.shade.value = made.texture;
      inner.color.value.set(rgb[0], rgb[1], rgb[2], alpha * num(p.opacity, 0.6));
      run(inner.material, out);
      give(first);
      give(made.target);
    } else if (s.type === 'thicken') {
      const amount = num(p.amount), radius = Math.abs(amount) * scale;
      if (p.mode === 'outline') {
        if (amount > 0) {
          // Around the group as it was before any of its filters.
          const { rgb, alpha } = rgbOf(p.color);
          const made = morphed(source.texture, radius, true);
          out = take('plain');
          under.src.value = input.texture;
          under.shade.value = made.texture;
          under.offset.value.set(0, 0);
          under.color.value.set(rgb[0], rgb[1], rgb[2], alpha);
          under.layers.value = 1;
          run(under.material, out);
          give(made.target);
        }
      } else {
        const made = morphed(input.texture, radius, amount > 0);
        if (made.target) out = made.target;
      }
    } else if (s.type === 'tone') {
      const pass = p.mode === 'invert' ? invert : p.mode === 'duotone' ? duotone : posterize;
      if (pass === posterize) levels.value = Math.max(2, Math.min(16, Math.round(num(p.levels, 4))));
      if (pass === duotone) {
        const a = rgbOf(p.dark).rgb, b = rgbOf(p.light).rgb;
        dark.value.set(a[0], a[1], a[2], 1);
        light.value.set(b[0], b[1], b[2], 1);
      }
      out = take('plain');
      pass.src.value = input.texture;
      run(pass.material, out);
    } else if (s.type === 'grain') {
      const grain = Math.max(0.25, num(p.size, 1));
      if (p.mode === 'dither') {
        out = take('plain');
        grainDither.src.value = input.texture;
        // (Cells no finer than the picture's pixels.)
        grainDither.shape.value.set(Math.max(0, Math.min(1, num(p.amount, 0.35))), Math.max(grain, 1 / scale), Math.round(num(p.seed, 1)), p.mono ? 1 : 0);
        run(grainDither.material, out);
      } else if (p.mode === 'stipple') {
        // Dots of `size`: single-pixel seeds, grown and rounded off; as many as cover the same share whatever the size.
        const r = Math.max(0, Math.round((grain - 1) / 2));
        const first = take('plain');
        stippleSeeds.src.value = input.texture;
        stippleSeeds.shape.value.set((2 * num(p.amount, 0.35)) / (2 * r + 1) ** 2, Math.max(0.5, num(p.curve, 2)), Math.round(num(p.seed, 1)), 0);
        run(stippleSeeds.material, first);
        const grown = morphed(first.texture, r * scale, true);
        const soft = r > 0 ? blurred(grown.texture, r * 0.5 * scale, r * 0.5 * scale) : { texture: grown.texture, target: null };
        out = take('plain');
        stippleDots.src.value = input.texture;
        stippleDots.dots.value = soft.texture;
        run(stippleDots.material, out);
        give(first);
        give(grown.target);
        give(soft.target);
      } else {
        out = take('plain');
        grainTone.src.value = input.texture;
        grainTone.table.value = tables.of(num(p.seed, 1));
        grainTone.amount.value = num(p.amount, 0.35);
        grainTone.mono.value = p.mono ? 1 : 0;
        // (Finer than the picture's pixels it would only alias, as a regular pattern of dots.)
        grainTone.frequency.value = 0.9 / Math.max(grain, 1.25 / scale);
        run(grainTone.material, out);
      }
    } else if (s.type === 'ink') {
      const rim = Math.max(0, Math.min(1, num(p.edge, 0.3))), streaks = Math.max(0, Math.min(1, num(p.streaks, 0)));
      const wide = Math.max(0.5, num(p.width, 8)) * scale;
      out = take('plain');
      inked.src.value = input.texture;
      inked.reach.value.set(wide / size.x, wide / size.y);
      inked.shape.value.set(num(p.mottle, 0.4), num(p.dry, 0.2), rim, Math.round(num(p.seed, 1)) % 1000);
      // (A grain finer than the picture's pixels would only alias: no smaller than one and a bit.)
      inked.sizes.value.set(1 / Math.max(4, num(p.scale, 120)), 1 / Math.max(0.5, num(p.grain, 1.5), 1.25 / scale));
      const turn = (num(p.angle, 0) * Math.PI) / 180;
      inked.marks.value.set(Math.cos(turn), Math.sin(turn), streaks, 0);
      const tint = p.marks === 'stain' ? Math.max(0, Math.min(1, num(p.tint, 1))) : 0;
      if (p.marks === 'stain') {
        const { rgb } = rgbOf(p.color ?? '#1b1f3a');
        inked.color.value.set(rgb[0], rgb[1], rgb[2], tint);
      }
      run(inked.of(streaks > 0, rim > 0, p.marks === 'stain' ? String(p.blend || 'normal') : null), out);
    } else if (s.type === 'scrape') {
      const turn = (num(p.angle) + s.rotation) * Math.PI / 180;
      const dx = Math.cos(turn), dy = Math.sin(turn), [x, y] = s.center ?? [0, 0];
      const length = Math.max(0, num(p.amount, 80)), offset = num(p.offset);
      scrape.src.value = input.texture;
      scrape.line.value.set(x + dx * offset, y + dy * offset, dx, dy);
      scrape.range.value.set(p.both ? -length : 0, length);
      out = take('plain');
      run(scrape.material, out);
    } else if (s.type === 'rgbsplit') {
      const turn = (num(p.angle) + s.rotation) * Math.PI / 180;
      const q = { distance: num(p.distance, 4), jitter: num(p.jitter, 0), chance: num(p.chance, 0.3), rate: num(p.rate, 8), band: num(p.band, 0), seed: num(p.seed, 1), time: num(p.time, 0) };
      rgbSplit.src.value = input.texture;
      rgbSplit.dir.value.set(rgbShift(q), 0, Math.cos(turn), Math.sin(turn));
      rgbSplit.band.value.set(q.jitter > 0 ? Math.max(0, q.band) : 0, q.jitter, q.chance, glitchMoment(q.time, q.rate));
      rgbSplit.seeds.value.set(q.seed, q.seed + 3.7, p.background === 'light' ? 1 : 0);
      out = take('plain');
      run(rgbSplit.material, out);
    } else if (s.type === 'pixelsorting') {
      const turn = (num(p.direction) + s.rotation) * Math.PI / 180;
      const dx = Math.cos(turn), dy = Math.sin(turn), vertical = Math.abs(dy) > Math.abs(dx);
      const major = vertical ? dy : dx, slope = (vertical ? dx : dy) / major;
      const count = Math.max(2, Math.min(32, Math.round(num(p.length, 16))));
      const stride = Math.max(1, Math.min(16, Math.round(num(p.stride, 1))));
      sorting.src.value = input.texture;
      sorting.axis.value.set(vertical ? 1 : 0, slope, count, stride);
      sorting.limits.value.set(num(p.low), num(p.high, 1), !!p.reverse !== (major < 0) ? 1 : 0, Math.round(num(p.offset)));
      const channel = ['red', 'green', 'blue', 'alpha'].indexOf(String(p.channel));
      if (channel < 0) sorting.weights.value.set(0.2126, 0.7152, 0.0722, 0);
      else sorting.weights.value.set(0, 0, 0, 0).setComponent(channel, 1);
      out = take('plain');
      run(sorting.material, out);
    } else if (s.type === 'glass') {
      const turn = ((num(p.angle) + s.rotation) * Math.PI) / 180;
      out = take('plain');
      glassPass.src.value = input.texture;
      const spokes = p.layout === 'spokes';
      glassPass.rib.value.set(Math.cos(turn), Math.sin(turn), Math.max(2, num(p.width, 40)), spokes ? turn : num(p.offset));
      glassPass.bend.value.set(num(p.refraction, 1), num(p.shift), Math.max(0, num(p.dispersion, 0.15)), Math.max(0, num(p.frost)) / 2);
      glassPass.toUv.value.set(scale / size.x, scale / size.y);
      glassPass.bare.value = s.bare ? 1 : 0;
      glassPass.lens.value = p.profile === 'wedge' ? 0 : 1;
      glassPass.form.value.set(p.layout === 'rings' ? 1 : spokes ? 2 : 0, Math.max(2, Math.round(num(p.spokes, 24))));
      // Taper: each rib that much narrower than the one before it, over one rib's width; about the Center (the
      // object's middle when the step has none).
      const taper = Math.max(0, Math.min(0.9, num(p.taper)));
      const at = s.center ?? [0, 0];
      glassPass.shape.value.set(taper > 0 ? -Math.log(1 - taper) / Math.max(2, num(p.width, 40)) : 0, at[0], at[1], Math.max(-1, Math.min(1, num(p.bulge))));
      run(p.layout === 'blocks' ? blockPass.material : glassPass.material, out);
    } else if (s.type === 'lens') {
      const reach = num(p.most) * scale;
      if (!mapPicture || reach < 0.3) return input;
      lens.picture.value = mapPicture.texture;
      lens.most.value = reach;
      lens.px.value.set(1 / size.x, 1 / size.y);
      const blurred = take('plain', LENS_TILE), looks = take('plain', LENS_TILE);
      run(lens.tiled, blurred);
      lens.tiles.value = blurred.texture;
      lens.reach.value = Math.ceil(reach / LENS_TILE) + 1;
      run(lens.spread, looks);
      lens.tiles.value = looks.texture;
      const first = take('plain');
      lens.src.value = input.texture; lens.again.value = 0;
      run(lens.material, first);
      out = take('plain');
      lens.src.value = first.texture; lens.again.value = 1;
      run(lens.material, out);
      give(blurred); give(looks);
      give(first);
    } else if (s.type === 'displace' && (p.from === 'stripes' || p.from === 'waves' || p.from === 'grid')) {
      const turn = (num(p.patternAngle) + s.rotation) * Math.PI / 180;
      const dir = (num(p.direction) + s.rotation) * Math.PI / 180;
      const period = Math.max(2, num(p.scale, 40)), reach = num(p.amount, 12) * scale / 2;
      out = take('plain');
      periodic.src.value = input.texture;
      periodic.axis.value.set(Math.cos(turn) / period, Math.sin(turn) / period);
      periodic.reach.value.set(Math.cos(dir) * reach / size.x, Math.sin(dir) * reach / size.y);
      periodic.phase.value = (num(p.phase) % 360) / 360;
      periodic.kind.value = p.from === 'grid' ? 2 : p.from === 'waves' ? 1 : 0;
      run(periodic.material, out);
    } else if (s.type === 'displace' && s.params.from === 'object') {
      const amount = num(s.params.amount, 12) * scale;
      out = take('plain');
      if (!mapPicture) {
        // (No map to read: nothing moves.)
        displaceMapped.reach.value.set(0, 0);
      } else displaceMapped.reach.value.set(amount / size.x, amount / size.y);
      displaceMapped.src.value = input.texture;
      displaceMapped.picture.value = mapPicture?.texture ?? input.texture;
      const turn = ((num(s.params.direction) + s.rotation) * Math.PI) / 180;
      displaceMapped.dir.value.set(Math.cos(turn), Math.sin(turn));
      displaceMapped.channels.value = s.params.read === 'red-green' ? 1 : 0;
      run(displaceMapped.material, out);
    } else if (s.type === 'displace') {
      const pass = displace[Math.max(1, Math.min(6, Math.round(num(p.detail, 2)))) - 1]!;
      const amount = num(p.amount, 12) * scale;
      out = take('plain');
      pass.src.value = input.texture;
      pass.table.value = tables.of(num(p.seed, 1));
      pass.reach.value.set(amount / size.x, amount / size.y);
      pass.frequency.value = 1 / Math.max(2, num(p.scale, 40));
      pass.turn.value = (num(p.evolution) - Math.floor(num(p.evolution))) * Math.PI * 2;
      run(pass.material, out);
    } else if (s.type === 'reaction') {
      const spacing = Math.max(4, num(p.spacing, 18)), dense = Math.max(0.2, Math.min(1, num(p.dense, 0.45)));
      // Zones: other objects (painted for it as a map, softened by Softness) where it is denser (Density > 0, by Dense
      // again) or kept out (< 0).
      const zones = !!mapPicture, density = zones ? Math.max(-1, Math.min(1, num(p.density, 0.5))) : 0;
      const denser = Math.max(0, density) * (1 - dense);
      const finest = Math.max(0.2, dense * (1 - denser));
      // Cells across a stripe where it is widest: nine, or more so that the narrowest still has four.
      const across = Math.max(9, 4 / finest), cellSize = spacing / across;
      // (Where it is widest the reaction runs that much slower: as many more steps to grow it at first; then Speed
      // steps a frame, which leaves the wide stripes moving slower, but grown they hardly move.)
      const slower = Math.min(4, (across / 9) ** 2);
      const w = Math.max(8, Math.min(1024, Math.round(space[2] / scale / cellSize))), h = Math.max(8, Math.min(1024, Math.round(space[3] / scale / cellSize)));
      const seed = Math.round(num(p.seed, 1));
      let g = grown.get(growing), fresh = false;
      // Other cells (Spacing, Dense) or another Pattern start it again, grown: a pattern stretched to a grid of other cells would have
      // stripes the wrong width (made several times coarser, they blur to an even grey and the reaction dies out),
      // and one pattern turning into another may die out on the way.
      const pattern = String(p.pattern);
      if (!g || g.seed !== seed || g.spacing !== cellSize || g.pattern !== pattern) {
        if (g) { g.a.dispose(); g.b.dispose(); }
        g = { a: simTarget(w, h), b: simTarget(w, h), w, h, seed, spacing: cellSize, pattern, used: tick };
        reactSeed.texels.value.set(w, h);
        reactSeed.seed.value = seed;
        reactSeed.block.value = Math.max(3, Math.round(across / 3));
        runGrid(reactSeed.material, g.a);
        grown.set(growing, g);
        fresh = true;
      } else if (g.w !== w || g.h !== h) {
        const a = simTarget(w, h), b = simTarget(w, h);
        reactCopy.from.value = g.a.texture;
        runGrid(reactCopy.material, a);
        g.a.dispose(); g.b.dispose();
        Object.assign(g, { a, b, w, h });
      }
      g.used = tick;
      const [feed, kill] = PATTERNS[String(p.pattern)] ?? PATTERNS.labyrinth!;
      reactStep.drawing.value = input.texture;
      reactStep.texel.value.set(1 / w, 1 / h);
      reactStep.rates.value.set(feed, kill, dense, across / 9);
      reactStep.zoned.value.set(denser, Math.max(0, -density), finest);
      const soft = zones ? blurred(mapPicture!.texture, (Math.max(0, num(p.softness, 8)) / 2) * scale, (Math.max(0, num(p.softness, 8)) / 2) * scale) : null;
      reactStep.zone.value = soft?.texture ?? blank;
      // A new pattern starts grown (seen at once, playing or not); then Speed steps a frame.
      for (let i = fresh ? Math.round(1200 * slower) : Math.max(1, Math.min(40, Math.round(num(p.speed, 12)))); i > 0; i--) {
        reactStep.state.value = g.a.texture;
        runGrid(reactStep.material, g.b);
        [g.a, g.b] = [g.b, g.a];
      }
      give(soft?.target ?? null);
      out = take('plain');
      const ink = rgbOf(p.color), back = rgbOf(p.background);
      reactShow.src.value = input.texture;
      reactShow.state.value = g.a.texture;
      reactShow.ink.value.set(ink.rgb[0], ink.rgb[1], ink.rgb[2], ink.alpha);
      reactShow.back.value.set(back.rgb[0], back.rgb[1], back.rgb[2], back.alpha);
      reactShow.shape.value.set(Math.max(0.25, num(p.width, 1.5)) * scale, p.draw === 'fill' ? 1 : 0, 0, 0);
      run(reactShow.material, out);
    } else if (s.type === 'feedback') {
      const w = Math.max(1, Math.round(space[2])), h = Math.max(1, Math.round(space[3]));
      // Where this picture lies in the document.
      const rect: [number, number, number, number] = [view[0] + (space[0] / size.x) * view[2], view[1] + (space[1] / size.y) * view[3], (space[2] / size.x) * view[2], (space[3] / size.y) * view[3]];
      const time = num(p.time, 0);
      const life = Math.max(0.02, num(p.persistence, 0.6)), spin = (num(p.turn, 0) * Math.PI) / 180, zoom = Math.max(0.1, 1 + num(p.zoom, 0));
      const [driftX, driftY] = pair(p.drift);
      const pivot = s.center ?? [rect[0] + rect[2] / 2, rect[1] + rect[3] / 2];
      const look = `${life}|${spin}|${zoom}|${driftX},${driftY}|${pivot.join(',')}`;
      let g = fed.get(growing);
      // The time between this frame and the one before, whichever way it runs (playing backwards leaves its trail
      // too); a jump of more than a second (a seek) lets go of what was.
      const dt = g ? Math.abs(time - g.time) : 0;
      const fresh = !g || dt > 1;
      // Its settings changed with time standing still (being edited): its history made again, as if the drawing had
      // stayed as it is now for a few seconds, so what they do shows at once.
      const redo = !!g && dt === 0 && g.look !== look;
      let old: Fed | null = null;
      if (!g || g.w !== w || g.h !== h) {
        old = g ?? null;
        g = { a: simTarget(w, h), b: simTarget(w, h), w, h, rect, time, used: tick, look };
        fed.set(growing, g);
      }
      g.used = tick;
      const live = g;
      feedStep.cur.value = input.texture;
      feedStep.frame.value.set(...view);
      feedStep.pivot.value.set(pivot[0], pivot[1]);
      /** The picture a time `by` after the one in `from` (whose rectangle is `fromRect`), dimmed by `keep`. */
      const set = (from: Fed, fromRect: [number, number, number, number], by: number, keep: number) => {
        const turn = spin * by, grow = Math.pow(zoom, by);
        const c = Math.cos(turn) / grow, sn = Math.sin(turn) / grow;
        feedStep.prev.value = from.a.texture;
        feedStep.prevRect.value.set(...fromRect);
        feedStep.inv.value.set(c, sn, -sn, c);
        feedStep.shift.value.set(driftX * by, driftY * by);
        feedStep.keep.value = keep;
      };
      /** Writes the picture set up as the one kept for the next frame. */
      const advance = () => {
        run(feedStep.material, live.b, space, space);
        [live.a, live.b] = [live.b, live.a];
        live.rect = rect;
      };
      if (redo) {
        // From nothing, a step of a thirtieth of a second at a time, for as long as it takes to fade (up to 4 s).
        const by = 1 / 30, keep = Math.pow(0.5, by / life);
        set(live, live.rect, by, 0);
        advance();
        for (let n = Math.min(120, Math.ceil((life * 5) / by)); n > 0; n--) { set(live, live.rect, by, keep); advance(); }
        set(live, live.rect, 0, 1);
      } else set(old ?? live, (old ?? live).rect, dt, fresh ? 0 : Math.pow(0.5, dt / life));
      out = take('plain');
      run(feedStep.material, out);
      if (!redo) advance();
      live.time = time;
      live.look = look;
      if (old) { old.a.dispose(); old.b.dispose(); }
    } else if (s.type === 'cloth' && s.sheet) {
      let h = hung.get(growing);
      const { nx, ny } = gridOf(s);
      if (!h || h.cloth.nx !== nx || h.cloth.ny !== ny) {
        if (h) letGo(h);
        hung.set(growing, (h = hang(createCloth(nx, ny, air))));
      }
      h.used = tick;
      updateCloth(h.cloth, s, air);
      stepCloth(h.cloth, (nodes) => { void renderer.compute(nodes as never); });
      out = take('sheet');
      out.scissorTest = false;
      h.src.value = input.texture;
      window(space, space);
      renderer.setRenderTarget(out);
      renderer.setClearColor(0x000000, 0);
      const keep = renderer.autoClear;
      renderer.autoClear = true;
      renderer.render(h.meshes[0] as never, net.camera);
      renderer.autoClear = false;
      renderer.render(h.meshes[1] as never, net.camera);
      renderer.autoClear = keep;
    } else if (s.type === 'emboss') {
      const sigma = (Math.max(0.25, num(p.depth, 4)) / 2) * scale;
      const made = blurred(source.texture, sigma, sigma);
      const turn = (num(p.angle, -135) * Math.PI) / 180, lift = (Math.max(5, Math.min(85, num(p.elevation, 45))) * Math.PI) / 180;
      out = take('plain');
      emboss.src.value = input.texture;
      emboss.height.value = made.texture;
      emboss.source.value = source.texture;
      emboss.light.value.set(Math.cos(turn) * Math.cos(lift), Math.sin(turn) * Math.cos(lift), Math.sin(lift), 0);
      // The slope is read a pixel apart: the same relief at any size of the canvas.
      emboss.shape.value.set(num(p.height, 3) * scale, Math.max(0, Math.min(1, num(p.strength, 0.8))), num(p.shine, 0.5), Math.max(1, Math.min(128, num(p.shininess, 20))));
      run(emboss.material, out);
      give(made.target);
    }
    // Area: only inside its circle or band.
    if (out !== input && zoned) {
      const mixed = take('plain');
      placeArea(s, view);
      area.before.value = input.texture;
      area.after.value = out.texture;
      run(area.material, mixed);
      give(out);
      out = mixed;
    }
    return out;
  };

  return {
    render(scene, camera, meshes, wraps, filters, scale, view, masks, blends, into = null) {
      if (into) size.set(into.width, into.height); else renderer.getDrawingBufferSize(size);
      frame.value.set(...view);
      pixel.value.set(1 / size.x, 1 / size.y);
      tick++;
      // A Reaction nobody has shown for a while is let go (its pattern would start again).
      if (tick % 120 === 0) for (const [key, g] of grown) if (tick - g.used > 600) { g.a.dispose(); g.b.dispose(); grown.delete(key); }
      if (tick % 120 === 0) for (const [key, g] of fed) if (tick - g.used > 600) { g.a.dispose(); g.b.dispose(); fed.delete(key); }
      if (tick % 120 === 0) for (const [key, h] of hung) if (tick - h.used > 600) { letGo(h); hung.delete(key); }
      if (tick % 120 === 0) for (const id of sides.keys()) if (!filters[id] && !blends?.has(id)) sides.delete(id);
      // Pictures nobody has used for a while are let go.
      if (tick % 120 === 0) for (const [target, info] of all) {
        if (tick - info.used < 240) continue;
        const list = free.get(info.key), i = list ? list.indexOf(target) : -1;
        if (i < 0) continue;
        list!.splice(i, 1);
        target.dispose();
        all.delete(target);
      }
      if (overlay.parent !== scene) scene.add(overlay);
      // Where every mesh is, worked out once: three does it again for each painting otherwise.
      const autoUpdate = scene.matrixWorldAutoUpdate;
      scene.updateMatrixWorld();
      scene.matrixWorldAutoUpdate = false;
      const whole: Rect = [0, 0, size.x, size.y];
      const lens = camera as Camera & { setViewOffset(fullWidth: number, fullHeight: number, x: number, y: number, width: number, height: number): void; clearViewOffset(): void };
      const autoClear = renderer.autoClear;
      const clearColor = renderer.getClearColor(new Color());
      const clearAlpha = renderer.getClearAlpha();
      renderer.autoClear = false;
      renderer.setScissorTest(false);
      const hideAll = () => {
        for (const mesh of meshes) mesh.visible = false;
        if (masks) for (const m of masks.values()) for (const mesh of m.meshes) mesh.visible = false;
        for (const l of laidAll) l.mesh.visible = false;
      };
      // The masks being painted: one that (through others) masks itself is left out the second time.
      const open = new Set<string>();
      // Few sizes (64, 80, 96, 112, 128, 160…): three prepares every mesh again for each picture it is painted on,
      // so the same pictures must come back frame after frame.
      const round = (n: number) => {
        if (n <= 64) return 64;
        const p = 2 ** Math.floor(Math.log2(n));
        return p * (Math.ceil((n / p) * 4) / 4);
      };
      /** A group's rectangle on the picture: its region and two pixels more, inside `within`, its sides rounded up. */
      const rectOf = (id: string, within: Rect): Rect | null => {
        const blend = blends?.get(id);
        let x0 = within[0], y0 = within[1], x1 = within[0] + within[2], y1 = within[1] + within[3];
        if (!blend || blend.box) {
          // A mask: where it lets anything through, and where its object paints.
          const mask = filters[id]?.mask;
          for (const b of blend?.box ? [blend.box] : mask ? [mask.box, mask.within, mask.box || mask.within ? undefined : filters[id]!.region] : [filters[id]!.region]) {
            if (!b) continue;
            const [x, y, w, h] = b;
            x0 = Math.max(x0, Math.floor(((x - view[0]) / view[2]) * size.x) - 2); y0 = Math.max(y0, Math.floor(((y - view[1]) / view[3]) * size.y) - 2);
            x1 = Math.min(x1, Math.ceil(((x + w - view[0]) / view[2]) * size.x) + 2); y1 = Math.min(y1, Math.ceil(((y + h - view[1]) / view[3]) * size.y) + 2);
          }
        }
        if (x1 <= x0 || y1 <= y0) return null;
        const w = round(x1 - x0), h = round(y1 - y0), had = sides.get(id), want = `${w}x${h}`;
        if (had && had.w >= w && had.h >= h && had.w * had.h <= 16 * w * h) {
          // It fits in what it had: its pictures aren't made again while it goes on shrinking (a camera going away), only once it has stopped.
          if (had.want !== want) { had.want = want; had.since = tick; }
          if (tick - had.since < 20) return [x0, y0, had.w, had.h];
        }
        sides.set(id, { w, h, want, since: tick });
        return [x0, y0, w, h];
      };
      /** A transparent picture of the rectangle being worked on, to paint on. */
      // A picture is cleared by the painting that first goes on it, in the same pass: cleared apart, a phone's
      // GPU stores all of it (every sample of a smoothed one) and loads it back to paint.
      const unclear = new Map<RenderTarget | null, Stage['clear'] | null>();
      const fresh = (clear?: Stage['clear'], kind: 'painted' | 'flat' = 'painted') => {
        const picture = take(kind);
        picture.scissorTest = false;
        unclear.set(picture, clear ?? null);
        return picture;
      };
      /** Clears on its own a picture nothing was painted on. */
      const settled = (target: RenderTarget | null) => {
        if (!unclear.has(target)) return;
        const clear = unclear.get(target);
        unclear.delete(target);
        renderer.setRenderTarget(target);
        if (clear) renderer.setClearColor(clear[0], clear[1]); else renderer.setClearColor(0x000000, 0);
        renderer.clear();
      };
      const orderOf = (pieces: Piece<Object3D>[]): number => {
        for (const piece of pieces) {
          if ('items' in piece) { if (piece.items.length) return piece.items[0]!.renderOrder; } else { const o = orderOf(piece.pieces); if (Number.isFinite(o)) return o; }
        }
        return Infinity;
      };
      /** `clear`: what the target was cleared with (absent: transparent). */
      interface Stage { target: RenderTarget | null; rect: Rect; clear?: [Color, number] }
      /** Paints pieces on a picture (or the canvas) holding `rect`: their meshes and their groups' results, in one go. */
      const compose = (pieces: Piece<Object3D>[], stage: Stage) => {
        // Everything of this painting, and what has come since the last picture of "what is behind".
        const shown: Object3D[] = [], laid: Laid[] = [], held: RenderTarget[] = [];
        let since: Object3D[] = [], sinceLaid: Laid[] = [];
        // What is behind the next run of blending shapes: the last such picture and what came after it.
        let base: RenderTarget | null = null;
        const paint = (target: RenderTarget | null, meshes: readonly Object3D[], overlays: readonly Laid[]) => {
          hideAll();
          for (const mesh of meshes) mesh.visible = true;
          for (const l of overlays) l.mesh.visible = true;
          if (target) { lens.setViewOffset(size.x, size.y, stage.rect[0], stage.rect[1], stage.rect[2], stage.rect[3]); target.scissorTest = false; } else lens.clearViewOffset();
          renderer.setRenderTarget(target);
          if (unclear.has(target)) {
            const clear = unclear.get(target);
            unclear.delete(target);
            if (clear) renderer.setClearColor(clear[0], clear[1]); else renderer.setClearColor(0x000000, 0);
            renderer.autoClear = true;
          }
          // Nothing but pictures already made goes on the canvas: there is no edge to smooth.
          const smoothing = renderer as unknown as { _samples: number }, samples = smoothing._samples;
          if (!target && !meshes.length) smoothing._samples = 0;
          try { renderer.render(scene, camera); } finally { smoothing._samples = samples; }
          renderer.autoClear = false;
        };
        /** The picture of what is behind, brought up to date. */
        const behind = () => {
          if (base && !since.length && !sinceLaid.length) return;
          space = stage.rect;
          const next = fresh(stage.clear, 'flat');
          const overlays = [...sinceLaid];
          let first: Laid | null = null;
          if (base) {
            first = takeLaid('base');
            first.src.value = base.texture;
            place(first.mesh, stage.rect);
            first.mesh.renderOrder = -Infinity;
            overlays.push(first);
            held.push(base);
          }
          paint(next, since, overlays);
          if (first) { first.mesh.visible = false; first.pool.push(first); }
          base = next;
          since = []; sinceLaid = [];
        };
        const finish = () => {
          if (shown.length || laid.length) paint(stage.target, shown, laid);
          for (const l of laid) { l.mesh.visible = false; l.pool.push(l); }
          for (const target of held) give(target);
          give(base);
        };
        const place = (mesh: Mesh, rect: Rect) => {
          mesh.position.set(view[0] + (rect[0] / size.x) * view[2], view[1] + (rect[1] / size.y) * view[3], 0);
          mesh.scale.set((rect[2] / size.x) * view[2], (rect[3] / size.y) * view[3], 1);
          mesh.updateMatrixWorld();
        };
        // Blending shapes one after another that don't touch read the same picture of what is behind them, and
        // are painted together with what follows.
        let pending: { rect: Rect; shape: RenderTarget; mode: string; order: number }[] = [];
        const settle = () => {
          const [bx, by, bw, bh] = stage.rect;
          for (const p of pending) {
            const l = takeLaid(p.mode);
            l.src.value = p.shape.texture;
            l.back.value = base!.texture;
            l.backAt.value.set((p.rect[0] - bx) / bw, (p.rect[1] - by) / bh, p.rect[2] / bw, p.rect[3] / bh);
            place(l.mesh, p.rect);
            l.mesh.renderOrder = p.order;
            laid.push(l);
            sinceLaid.push(l);
            held.push(p.shape);
          }
          pending = [];
        };
        const walk = (list: Piece<Object3D>[]) => {
          for (const piece of list) {
            if ('items' in piece) {
              settle();
              let glass: unknown = null;
              for (const mesh of piece.items) {
                // Glass (Material): what is painted before it, for it to look through. A solid's pieces share one.
                const clear = mesh.userData.glass as { finish: Finish; of: unknown } | undefined;
                if (clear && clear.of !== glass) {
                  behind();
                  clear.finish.back.value = base!.texture;
                  clear.finish.px.value.set(scale / stage.rect[2], scale / stage.rect[3]);
                }
                glass = clear?.of ?? null;
                shown.push(mesh); since.push(mesh);
              }
              continue;
            }
            const blend = blends?.get(piece.filter);
            const def = filters[piece.filter];
            if (debug === 'direct' || (def?.kind === 'mask' && (!masks?.get(piece.filter) || open.has(piece.filter)))) { walk(piece.pieces); continue; }
            const rect = rectOf(piece.filter, stage.rect);
            // Nothing of it here.
            if (!rect) continue;
            if (blend) {
              const order = orderOf(piece.pieces);
              if (!Number.isFinite(order)) continue;
              // What is behind it must be there to read: painted before the first of a run, and again when one
              // lies over another of its run.
              const touches = pending.some(({ rect: r }) => rect[0] < r[0] + r[2] && r[0] < rect[0] + rect[2] && rect[1] < r[1] + r[3] && r[1] < rect[1] + rect[3]);
              if (touches) settle();
              if (!pending.length) behind();
              space = rect;
              const shape = fresh();
              compose(piece.pieces, { target: shape, rect });
              pending.push({ rect, shape, mode: blend.mode, order });
              continue;
            }
            settle();
            const result = produce(piece, rect);
            if (!result) continue;
            const l = takeLaid();
            l.src.value = result.texture;
            // Where it goes in the document, among the group's own meshes.
            place(l.mesh, rect);
            l.mesh.renderOrder = orderOf(piece.pieces);
            laid.push(l);
            sinceLaid.push(l);
            held.push(result);
          }
        };
        walk(pieces);
        settle();
        finish();
        settled(stage.target);
      };
      /** A group's result: itself alone on a picture of `rect`, through its filters or its mask. */
      const produce = (piece: { filter: string; pieces: Piece<Object3D>[] }, rect: Rect): RenderTarget | null => {
        if (!Number.isFinite(orderOf(piece.pieces))) return null;
        space = rect;
        if (debug === 'tint') {
          const out = take('plain');
          run(tint, out);
          return out;
        }
        const mask = filters[piece.filter]?.kind === 'mask' ? masks?.get(piece.filter) : undefined;
        const painted = fresh();
        compose(piece.pieces, { target: painted, rect });
        if (mask) {
          // The object on one picture, what draws its mask on another.
          space = rect;
          const window = fresh();
          open.add(piece.filter);
          compose(piecesOf(mask.meshes, mask.wraps), { target: window, rect });
          open.delete(piece.filter);
          space = rect;
          const out = take('plain');
          masking.src.value = painted.texture;
          masking.mask.value = window.texture;
          masking.invert.value = filters[piece.filter]!.mask!.invert ? 1 : 0;
          run(masking.material, out);
          give(painted);
          give(window);
          return out;
        }
        space = rect;
        // Neon over a Clone 3D: which copy is where, painted with the copies' own material.
        if ((filters[piece.filter]?.steps ?? []).some((s) => s.type === 'neon')) {
          const meshes: Object3D[] = [];
          const gather = (list: Piece<Object3D>[]) => { for (const q of list) if ('items' in q) meshes.push(...q.items); else gather(q.pieces); };
          gather(piece.pieces);
          if (meshes.some((m) => (m as Mesh).userData.copyMap)) {
            const was = meshes.map((m) => (m as Mesh).material);
            for (const m of meshes) (m as Mesh).material = (m as Mesh).userData.copyMap ?? nothing;
            copyMap = take('ids');
            unclear.set(copyMap, null);
            compose(piece.pieces, { target: copyMap, rect });
            settled(copyMap);
            meshes.forEach((m, i) => { (m as Mesh).material = was[i] as Mesh['material']; });
            space = rect;
          }
        }
        let current: RenderTarget = painted;
        shapeAt = null;
        shapeHidden = false;
        chain = filters[piece.filter]?.steps ?? [];
        for (const [i, s] of chain.entries()) {
          if (raw || !DONE.has(s.type)) continue;
          growing = `${piece.filter}:${i}`;
          // Another object read as a map (Displace › Map › Object): painted alone on a picture of the same rect.
          const drawsMap = s.map ? masks?.get(mapKey(piece.filter, i)) : undefined;
          if (drawsMap) {
            space = rect;
            const map = fresh();
            // (It may have filters of its own, which go through here too: what this chain has so far waits.)
            const waiting: { shapeAt: RenderTarget | null; shapeHidden: boolean; chain: FilterStep[]; growing: string; fields: (RenderTarget | null)[] } = { shapeAt, shapeHidden, chain, growing, fields: [...fields] };
            fields[0] = fields[1] = null;
            open.add(piece.filter);
            compose(piecesOf(drawsMap.meshes, drawsMap.wraps), { target: map, rect });
            open.delete(piece.filter);
            ({ shapeAt, shapeHidden, chain, growing } = waiting);
            [fields[0], fields[1]] = [waiting.fields[0]!, waiting.fields[1]!];
            settled(map);
            mapPicture = map;
            space = rect;
          }
          const next = step(s, current, painted, scale, view);
          if (mapPicture) { give(mapPicture); mapPicture = null; }
          if (next !== current && current !== painted && current !== shapeAt) give(current);
          current = next;
        }
        if (shapeAt && shapeAt !== painted && shapeAt !== current) give(shapeAt);
        shapeAt = null;
        if (copyMap) { give(copyMap); copyMap = null; }
        for (const i of [0, 1]) { give(fields[i]!); fields[i] = null; }
        if (current !== painted) give(painted);
        return current;
      };

      const pieces = piecesOf(meshes, wraps);
      unclear.set(into, [clearColor, clearAlpha]);
      compose(pieces, { target: into, rect: whole, clear: [clearColor, clearAlpha] });
      lens.clearViewOffset();
      scene.matrixWorldAutoUpdate = autoUpdate;
      for (const mesh of meshes) mesh.visible = true;
      // What draws the masks, and the groups' results, are only ever painted here.
      if (masks) for (const m of masks.values()) for (const mesh of m.meshes) mesh.visible = false;
      for (const l of laidAll) l.mesh.visible = false;
      renderer.setRenderTarget(null);
      renderer.setClearColor(clearColor, clearAlpha);
      renderer.autoClear = autoClear;
    },
    dispose() {
      for (const g of grown.values()) { g.a.dispose(); g.b.dispose(); }
      grown.clear();
      for (const h of hung.values()) letGo(h);
      hung.clear();
      air.dispose();
      for (const target of all.keys()) target.dispose();
      all.clear();
      sides.clear();
      free.clear();
      overlay.removeFromParent();
      lens.tiled.dispose(); lens.spread.dispose();
      for (const l of laidAll) (l.mesh.material as unknown as NodeMaterial).dispose();
      corners.dispose();
      blank.dispose();
      for (const m of [...blurs, dilate, erode, under, outside, inner, invert, posterize, duotone, area, masking, copy, grainTone, stippleSeeds, stippleDots, emboss, glassPass, blockPass, scrape, rgbSplit, sorting, edging, neonTone, neonRim, brights, lighting, periodic, displaceMapped, lens, ...displace]) m.material.dispose();
      for (const m of inked.made.values()) m.dispose();
      for (const m of haloUnder.modes.values()) m.dispose();
      tables.dispose();
    },
  };
}
