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
// Filters without a GPU version yet (Grain, Displace, Bevel) are skipped: the group is drawn without them.
// Masks are not done here.
import { parseColor, type FilterDef, type FilterStep } from '@svertik/engine';
import {
  CustomBlending, DataTexture, LinearFilter, NoBlending, OneFactor, OneMinusSrcAlphaFactor, RenderTarget, Vector2, Vector4,
  Color, type Camera, type Object3D, type Scene, type Texture,
} from 'three';
import { dot, exp, float, floor, length, max, min, mix, pow, texture, uniform, uv, vec3, vec4, clamp } from 'three/tsl';
import { NodeMaterial, QuadMesh, type WebGPURenderer } from 'three/webgpu';

// TSL's node types are too strict to write this with; it works on untyped nodes.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** The effects computed here; a group whose filters are all others is drawn as if it had none. */
const DONE = new Set(['blur', 'shadow', 'glow', 'innershadow', 'thicken', 'tone']);

/** The groups a mesh is painted in (ids of filters done here), from outside in. */
export function wrapOf(wrap: readonly string[] | undefined, filters: Record<string, FilterDef> | undefined): string[] {
  if (!wrap?.length || !filters) return NONE;
  const out = wrap.filter((id) => {
    const f = filters[id];
    return !!f && f.kind !== 'mask' && !!f.steps?.some((s) => DONE.has(s.type));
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

const rgbOf = (value: unknown): { rgb: [number, number, number]; alpha: number } => {
  const c = typeof value === 'string' ? parseColor(value) : null;
  return c ? { rgb: [c[0] / 255, c[1] / 255, c[2] / 255], alpha: c[3] } : { rgb: [0, 0, 0], alpha: 1 };
};
const num = (value: unknown, fallback = 0) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);
const pair = (value: unknown): [number, number] => (Array.isArray(value) ? [num(value[0]), num(value[1])] : [0, 0]);

export interface Filters {
  /**
   * Paints the frame: `meshes` in painting order (all children of `scene`'s painter group), each with its groups
   * (`wraps`, see wrapOf). `scale`: canvas pixels per document unit. `view`: the document's rectangle on the
   * canvas (x, y, width, height). The canvas is cleared with the renderer's clear colour first.
   */
  render(scene: Scene, camera: Camera, meshes: readonly Object3D[], wraps: readonly (readonly string[])[], filters: Record<string, FilterDef>, scale: number, view: [number, number, number, number]): void;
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
  // Pictures: for painting shapes (with depth and stencil, smoothed edges), and plain ones for the passes.
  const free: { painted: RenderTarget[]; plain: RenderTarget[] } = { painted: [], plain: [] };
  const all: RenderTarget[] = [];
  const kinds = new WeakMap<RenderTarget, 'painted' | 'plain'>();
  const take = (kind: 'painted' | 'plain'): RenderTarget => {
    let target = free[kind].pop();
    if (!target) {
      target = kind === 'painted'
        ? new RenderTarget(size.x, size.y, { samples: 4, depthBuffer: true, stencilBuffer: true })
        : new RenderTarget(size.x, size.y, { depthBuffer: false });
      target.texture.minFilter = target.texture.magFilter = LinearFilter;
      target.texture.generateMipmaps = false;
      kinds.set(target, kind);
      all.push(target);
    }
    return target;
  };
  const give = (target: RenderTarget | null) => { if (target) free[kinds.get(target) ?? 'plain'].push(target); };

  // One pass: a full-picture quad with a material that reads other pictures.
  const quad = new QuadMesh(new NodeMaterial());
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
  /** A rectangle of the picture in pixels (x, y from the top left), or null for all of it. */
  type Rect = [number, number, number, number] | null;
  /** Limits what is painted on `target` (the canvas: null) to a rectangle. */
  const clip = (target: RenderTarget | null, rect: Rect) => {
    if (target) {
      target.scissorTest = !!rect;
      if (rect) target.scissor.set(...rect);
    } else {
      const ratio = renderer.getPixelRatio();
      renderer.setScissorTest(!!rect);
      if (rect) renderer.setScissor(rect[0] / ratio, rect[1] / ratio, rect[2] / ratio, rect[3] / ratio);
    }
  };
  let working: Rect = null;
  const run = (m: NodeMaterial, target: RenderTarget | null, rect: Rect = working) => {
    clip(target, rect);
    renderer.setRenderTarget(target);
    quad.material = m;
    quad.render(renderer);
  };
  const map = (): N => texture(blank);
  const at = uv() as N;
  // A group's passes only work on its rectangle of the picture (the engine's filter region): what is read is
  // kept inside it (`lo`, `hi`, in the picture, half a pixel in), since outside it the pictures hold other things.
  const lo = uniform(new Vector2(0, 0)) as N, hi = uniform(new Vector2(1, 1)) as N;
  const read = (source: N, where: N): N => source.sample(clamp(where, lo, hi));

  // A blur along one axis: `step` between samples (in the picture, 0–1), `spread` the deviation in samples.
  const blur = (() => {
    const src = map(), step = uniform(new Vector2()) as N, spread = uniform(1) as N;
    let sum: N = vec4(0), total: N = float(0);
    for (let k = -TAPS; k <= TAPS; k++) {
      const w = exp(float(-k * k).div(spread.mul(spread).mul(2)));
      sum = sum.add(read(src, at.add(step.mul(k))).mul(w));
      total = total.add(w);
    }
    return { src, step, spread, material: material(sum.div(total)) };
  })();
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
  const area = (() => {
    const before = map(), after = map(), view = uniform(new Vector4()) as N, shape = uniform(new Vector4()) as N, band = uniform(new Vector2()) as N, ends = uniform(new Vector2()) as N;
    const p = view.xy.add(at.mul(view.zw)).sub(shape.xy);
    const f = max(shape.w, float(1e-3)), r = max(shape.z, float(1e-3));
    // A circle: full to 1 − falloff of the radius, none at the radius.
    const round = clamp(float(1).sub(length(p).div(r)).div(f), 0, 1);
    // A band 2 × radius wide: none at its edges, full from half the falloff in.
    const across = dot(p, band).div(r.mul(2)).add(0.5);
    const flat = clamp(min(across, float(1).sub(across)).div(f.div(2)), 0, 1);
    const inside = mix(round, flat, clamp(length(band), 0, 1));
    const m = mix(ends.y, ends.x, inside);
    return { before, after, view, shape, band, ends, material: (() => {
      // As the engine's SVG writes it: the effect where the area says, laid over the rest of the picture.
      const effect = read(after, at).mul(m);
      return material(effect.add(read(before, at).mul(float(1).sub(m)).mul(float(1).sub(effect.a))));
    })() };
  })();
  // A picture onto the canvas (or onto the group it is in).
  const lay = (() => {
    const src = map();
    return { src, material: material(read(src, at), true) };
  })();

  const tint = material(vec4(0.5, 0, 0.25, 0.5), true);

  /** A picture blurred by `sx`, `sy` (deviations in canvas pixels). Takes a new picture when it does anything. */
  const blurred = (input: Texture, sx: number, sy: number): { texture: Texture; target: RenderTarget | null } => {
    let current = input, held: RenderTarget | null = null;
    for (const [sigma, axis] of [[sx, 0], [sy, 1]] as const) {
      if (!(sigma > 0.05)) continue;
      const gap = Math.max(1, (3 * sigma) / TAPS);
      const out = take('plain');
      blur.src.value = current;
      blur.step.value.set(axis ? 0 : gap / size.x, axis ? gap / size.y : 0);
      blur.spread.value = sigma / gap;
      run(blur.material, out);
      give(held);
      held = out;
      current = out.texture;
    }
    return { texture: current, target: held };
  };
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
  const step = (s: FilterStep, input: RenderTarget, source: RenderTarget, scale: number, view: [number, number, number, number]): RenderTarget => {
    const p = s.params;
    const moved = (value: unknown) => { const [dx, dy] = pair(value); return [(dx * scale) / size.x, (dy * scale) / size.y] as const; };
    let out: RenderTarget = input;
    if (s.type === 'blur') {
      const sigma = (Math.max(0, num(p.amount)) / 2) * scale;
      const made = blurred(input.texture, p.direction === 'vertical' ? 0 : sigma, p.direction === 'horizontal' ? 0 : sigma);
      if (made.target) out = made.target;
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
    }
    // Area: only inside its circle or band.
    if (out !== input && (p.area === 'radial' || p.area === 'band') && s.center) {
      const mixed = take('plain');
      const turn = ((num(p.angle) + s.rotation) * Math.PI) / 180;
      area.before.value = input.texture;
      area.after.value = out.texture;
      area.view.value.set(...view);
      area.shape.value.set(s.center[0], s.center[1], Math.max(1e-3, num(p.radius, 0.3) * s.size), Math.min(1, Math.max(0.001, num(p.falloff, 0.5))));
      area.band.value.set(...(p.area === 'band' ? [-Math.sin(turn), Math.cos(turn)] as const : [0, 0] as const));
      area.ends.value.set(p.invert ? 0 : 1, p.invert ? 1 : 0);
      run(area.material, mixed);
      give(out);
      out = mixed;
    }
    return out;
  };

  return {
    render(scene, camera, meshes, wraps, filters, scale, view) {
      renderer.getDrawingBufferSize(size);
      // Pictures of another size (the canvas changed) are of no use.
      for (let i = all.length - 1; i >= 0; i--) {
        const target = all[i]!;
        if (target.width === size.x && target.height === size.y) continue;
        target.dispose();
        all.splice(i, 1);
        for (const list of [free.painted, free.plain]) { const at = list.indexOf(target); if (at >= 0) list.splice(at, 1); }
      }
      const autoClear = renderer.autoClear;
      const clearColor = renderer.getClearColor(new Color());
      const clearAlpha = renderer.getClearAlpha();
      renderer.autoClear = false;
      const show = (list: readonly Object3D[] | null) => {
        for (const mesh of meshes) mesh.visible = false;
        if (list) for (const mesh of list) mesh.visible = true;
      };
      /** A group's rectangle on the picture: its region and two pixels more, inside `within`. */
      const rectOf = (id: string, within: Rect): Rect => {
        const [x, y, w, h] = filters[id]!.region;
        const outer = within ?? [0, 0, size.x, size.y];
        const x0 = Math.max(outer[0], Math.floor(((x - view[0]) / view[2]) * size.x) - 2), y0 = Math.max(outer[1], Math.floor(((y - view[1]) / view[3]) * size.y) - 2);
        const x1 = Math.min(outer[0] + outer[2], Math.ceil(((x + w - view[0]) / view[2]) * size.x) + 2), y1 = Math.min(outer[1] + outer[3], Math.ceil(((y + h - view[1]) / view[3]) * size.y) + 2);
        return [x0, y0, Math.max(0, x1 - x0), Math.max(0, y1 - y0)];
      };
      const paint = (pieces: Piece<Object3D>[], target: RenderTarget | null, within: Rect) => {
        for (const piece of pieces) {
          if ('items' in piece) {
            show(piece.items);
            clip(target, within);
            renderer.setRenderTarget(target);
            renderer.render(scene, camera);
            continue;
          }
          if (debug === 'direct') { paint(piece.pieces, target, within); continue; }
          const rect = rectOf(piece.filter, within);
          // Nothing of it on the canvas.
          if (!rect || !rect[2] || !rect[3]) continue;
          if (debug === 'tint') { run(tint, target, rect); continue; }
          // The group alone on a transparent picture, its filters over it, and the result where the group goes.
          const painted = take('painted');
          clip(painted, null);
          renderer.setRenderTarget(painted);
          renderer.setClearColor(0x000000, 0);
          renderer.clear();
          paint(piece.pieces, painted, rect);
          working = rect;
          lo.value.set((rect[0] + 0.5) / size.x, (rect[1] + 0.5) / size.y);
          hi.value.set((rect[0] + rect[2] - 0.5) / size.x, (rect[1] + rect[3] - 0.5) / size.y);
          let current: RenderTarget = painted;
          for (const s of filters[piece.filter]?.steps ?? []) {
            if (raw || !DONE.has(s.type)) continue;
            const next = step(s, current, painted, scale, view);
            if (next !== current && current !== painted) give(current);
            current = next;
          }
          lay.src.value = current.texture;
          run(lay.material, target, rect);
          if (current !== painted) give(current);
          give(painted);
        }
      };
      clip(null, null);
      renderer.setRenderTarget(null);
      renderer.setClearColor(clearColor, clearAlpha);
      renderer.clear();
      clip(null, null);
      paint(piecesOf(meshes, wraps), null, null);
      clip(null, null);
      for (const mesh of meshes) mesh.visible = true;
      renderer.setRenderTarget(null);
      renderer.setClearColor(clearColor, clearAlpha);
      renderer.autoClear = autoClear;
    },
    dispose() {
      for (const target of all) target.dispose();
      all.length = 0;
      free.painted.length = free.plain.length = 0;
      blank.dispose();
      for (const m of [blur, dilate, erode, under, outside, inner, invert, posterize, duotone, area, lay]) m.material.dispose();
    },
  };
}
