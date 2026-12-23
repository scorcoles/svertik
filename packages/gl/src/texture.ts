// svertikGL's Texture effect (engine modifiers/texture.ts, Shape.texture): a procedural pattern worked out per pixel.
// The pattern and its mapping are the shader's shape (a change makes another); every number is a uniform, so
// animating Evolution or moving the pattern never builds anything again. Colours are sRGB as they come, as every
// other paint here (see meshes.ts).
import { bounds, IDENTITY, invert, multiply, parseColor, parseExpression, type ExpressionTree, type Mat, type ReliefFill, type Shape, type SubPath, type TextureFill } from '@svertik/engine';
import { heightMapOf, mapHeight, reliefStep } from './height';
import { inflateField } from './inflate';
import { DataTexture, HalfFloatType, RGBAFormat, Vector2, Vector3, Vector4 } from 'three';
import { If, Fn, abs, atan, attribute, ceil, clamp, int, mx_cell_noise_float, mx_fractal_noise_float, mx_noise_float, mx_worley_noise_float, cos, dFdx, dFdy, dot, exp, float, floor, fract, length, max, min, mix, modelWorldMatrix, normalize, positionLocal, pow, select, sin, smoothstep, sqrt, tan, texture, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import { MeshBasicNodeMaterial } from 'three/webgpu';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** The most colours a Texture uses (the rest of its list is left out). */
export const MAX_TEXTURE_COLORS = 8;

export interface TextureUniforms {
  size: N; rotation: N; offset: N; seed: N; evolution: N; copyStep: N; contrast: N; jitter: N; edge: N; amount: N; warp: N; warpScale: N; count: N; colors: N[];
  /** Local mapping on a single shape: document → its own frame (the inverse of its patternTransform), two rows. */
  across: N; down: N;
  /** A solid's face (shape.surface): the projective third row of that mapping, and its light (factor, shine added). */
  through: N; shade: N; shine: N;
  /** Light changing across a face: t = clamp(x·page) and the factor and shine at its far end. */
  ramp: N; shadeTo: N; shineTo: N;
  /** A Custom formula's pixel.d: the drawing's distance field (as Relief › Inflate's) over its box, in its own frame. */
  field: N; fieldBox: N;
  /** How far the field's deepest point is from the outline, and how high Inflate's membrane stands, px in the drawing (Contours' bands are px apart). */
  fieldDepth: N; fieldHeight: N;
  /** Where the field's texture holds those two itself (solved on the GPU), and 1 if it does. */
  fieldSolved: N;
  /** Contours: Levels (its Source is the shader's shape). */
  levels: N;
  /** Strata: Lines, Detail, Stretch. */
  strata: N;
}

/** Whether a look reads how far inside the outline each point is (Contours, or a Custom formula with pixel.d). */
const readsDepth = (look: TextureLook): boolean => look.pattern === 'contours' || (look.pattern === 'custom' && !!look.formula?.includes('pixel.d'));

export function textureUniforms(): TextureUniforms {
  return {
    size: uniform(40), rotation: uniform(0), offset: uniform(new Vector2()), seed: uniform(1), evolution: uniform(0), copyStep: uniform(0),
    contrast: uniform(1), jitter: uniform(1), edge: uniform(0), amount: uniform(0.5), warp: uniform(0), warpScale: uniform(0.5), count: uniform(1),
    colors: Array.from({ length: MAX_TEXTURE_COLORS }, () => uniform(new Vector3())),
    across: uniform(new Vector3(1, 0, 0)), down: uniform(new Vector3(0, 1, 0)), through: uniform(new Vector3(0, 0, 1)), shade: uniform(1), shine: uniform(0), ramp: uniform(new Vector3(0, 0, 0)), shadeTo: uniform(1), shineTo: uniform(0),
    field: texture(FLAT_FIELD), fieldBox: uniform(new Vector4(0, 0, 1, 1)), fieldDepth: uniform(0), fieldHeight: uniform(0), fieldSolved: uniform(new Vector3()),
    levels: uniform(0), strata: uniform(new Vector3(24, 0.5, 0.65)),
  };
}

/** What a shape's own frame gives its pattern: where it lies (a solid's face: its surface, in perspective) and its light. */
export interface FaceValues { across: Vector3; down: Vector3; through: Vector3; shade: number; shine: number; ramp: Vector3; shadeTo: number; shineTo: number }
export function faceValues(shape?: Shape): FaceValues {
  const back = invert(shape?.patternTransform ?? IDENTITY);
  const s = shape?.surface;
  const m = s ? [0, 1, 2].flatMap((r) => [back[0] * s.map[r * 3]! + back[1] * s.map[r * 3 + 1]!, back[2] * s.map[r * 3]! + back[3] * s.map[r * 3 + 1]!, back[4] * s.map[r * 3]! + back[5] * s.map[r * 3 + 1]! + s.map[r * 3 + 2]!]) : null;
  const shade = s?.shade ?? 1, shine = s?.shine ?? 0, ramp = s?.ramp;
  return {
    across: m ? new Vector3(m[0]!, m[1]!, m[2]!) : new Vector3(back[0], back[2], back[4]),
    down: m ? new Vector3(m[3]!, m[4]!, m[5]!) : new Vector3(back[1], back[3], back[5]),
    through: m ? new Vector3(m[6]!, m[7]!, m[8]!) : new Vector3(0, 0, 1),
    shade, shine, ramp: new Vector3(ramp?.axis[0] ?? 0, ramp?.axis[1] ?? 0, ramp?.axis[2] ?? 0), shadeTo: ramp ? ramp.shadeTo : shade, shineTo: ramp ? ramp.shineTo : shine,
  };
}

/** This frame's values of `fill` (and, for a single shape, its frame: `shape`'s patternTransform). */
/**
 * `drawing`: its outline and the matrix into its own frame, for a Custom formula that reads pixel.d (a single shape's
 * are its subpaths and the inverse of its patternTransform; a Clone's copies give their shared drawing's).
 */
export function updateTexture(u: TextureUniforms, fill: TextureFill, shape?: Shape, drawing?: { subpaths: readonly SubPath[]; toLocal: Mat; local?: boolean }): void {
  u.size.value = fill.size;
  u.rotation.value = (fill.rotation * Math.PI) / 180;
  u.offset.value.set(fill.offset[0], fill.offset[1]);
  u.seed.value = fill.seed;
  u.evolution.value = fill.evolution;
  u.copyStep.value = fill.copyStep ?? 0;
  u.contrast.value = fill.contrast;
  u.jitter.value = fill.jitter;
  u.edge.value = fill.edge;
  u.amount.value = fill.amount ?? 0.5;
  u.warp.value = fill.warp ?? 0;
  u.warpScale.value = fill.warpScale ?? 0.5;
  const colors = fill.colors.slice(0, MAX_TEXTURE_COLORS);
  u.count.value = Math.max(1, colors.length);
  u.colors.forEach((c: N, i: number) => {
    const rgb = parseColor(colors[Math.min(i, colors.length - 1)] ?? '#000000');
    c.value.set(rgb ? rgb[0] / 255 : 0, rgb ? rgb[1] / 255 : 0, rgb ? rgb[2] / 255 : 0);
  });
  const back = invert(shape?.patternTransform ?? IDENTITY);
  const face = faceValues(shape);
  u.across.value.copy(face.across); u.down.value.copy(face.down); u.through.value.copy(face.through); u.ramp.value.copy(face.ramp);
  u.shade.value = face.shade; u.shine.value = face.shine; u.shadeTo.value = face.shadeTo; u.shineTo.value = face.shineTo;
  // How far inside the outline (pixel.d, Contours), only made when the look reads it.
  const outline = readsDepth(fill) ? drawing ?? (shape ? { subpaths: shape.subpaths, toLocal: back } : null) : null;
  // (The membrane only for Contours › Inflate; the rest read the distance.)
  const field = outline ? inflateField(ownOutline(outline.subpaths, outline.toLocal, !!outline.local), fill.pattern === 'contours' && fill.source === 'inflate') : null;
  u.field.value = field?.texture ?? FLAT_FIELD;
  if (field) u.fieldBox.value.set(...field.box);
  else u.fieldBox.value.set(0, 0, 1, 1);
  u.fieldDepth.value = field?.depth ?? 0;
  u.fieldHeight.value = field?.height ?? 0;
  u.fieldSolved.value.set(field?.solved?.[0] ?? 0, field?.solved?.[1] ?? 0, field?.solved ? 1 : 0);
  u.levels.value = fill.levels ?? 0;
  u.strata.value.set(fill.lines ?? 24, fill.detail ?? 0.5, fill.stretch ?? 0.65);
}

const hash = (p: N): N => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453));
const hash3 = (p: N): N => fract(sin(dot(p, vec3(127.1, 311.7, 74.7))).mul(43758.5453));

/** Smooth noise in 0–1 (value noise, the third axis is time: it changes in place as Evolution goes on). */
function noise3(p: N): N {
  const i: N = floor(p).toVar(), f: N = fract(p).toVar();
  const s: N = f.mul(f).mul(f.mul(-2).add(3)).toVar();
  const at = (x: number, y: number, z: number): N => hash3(i.add(vec3(x, y, z)));
  const lerpX = (y: number, z: number): N => mix(at(0, y, z), at(1, y, z), s.x);
  return mix(mix(lerpX(0, 0), lerpX(1, 0), s.y), mix(lerpX(0, 1), lerpX(1, 1), s.y), s.z);
}

/** Smooth noise along a line, 0–1; `k` picks another one. */
export function noise1(x: N, k: N): N {
  const i: N = floor(x).toVar(), f: N = fract(x).toVar();
  return mix(hash(vec2(i, k)), hash(vec2(i.add(1), k)), f.mul(f).mul(f.mul(-2).add(3)));
}

/** Entry `i` of the list (floored, kept within it). */
export function entry(u: TextureUniforms, i: N): N {
  const k: N = min(max(floor(i), float(0)), u.count.sub(1)).toVar();
  return u.colors.slice(0, -1).reduceRight((rest: N, c: N, at: number) => select(k.lessThan(at + 0.5), c, rest), u.colors[MAX_TEXTURE_COLORS - 1]);
}

/** What decides a Texture's shader: its pattern, and a Custom one's formula. */
export type TextureLook = Pick<TextureFill, 'pattern' | 'formula' | 'source'>;

/** The key of a look, for reusing meshes and batches: the same pattern and formula paint with the same shader. */
export const lookKey = (look: TextureLook): string => (look.pattern === 'custom' ? `custom:${look.formula ?? ''}` : look.pattern === 'contours' ? `contours:${look.source ?? 'distance'}` : look.pattern);

/** The colour of the pattern at the point `p` (px, in the frame the mapping says). */
export function patternColour(look: TextureLook, u: TextureUniforms, p: N): N {
  return patternSample(look, u, p).colour;
}

/** Its height there (0–1). */
export function patternHeight(look: TextureLook, u: TextureUniforms, p: N): N {
  return patternSample(look, u, p).height;
}

/** Smooth noise layered at finer and finer scales (fractal: smoke, marble, wood), 0–1. */
function fbm(p: N, t: N, octaves: number): N {
  let sum: N = float(0), weight = 0.5, total = 0, at: N = p;
  for (let i = 0; i < octaves; i++) {
    sum = sum.add(noise3(vec3(at, t.mul(1 + i * 0.35).add(i * 3.1))).mul(weight));
    total += weight;
    weight *= 0.5;
    at = vec2(at.x.mul(1.6).sub(at.y.mul(1.2)), at.x.mul(1.2).add(at.y.mul(1.6))).mul(1.02);
  }
  return sum.div(total);
}

/** The top (`b` the height's, `a` the distance's) a field solved on the GPU keeps in its own texture, where `at` says; 1 for the others. */
const topOf = (field: N, at: N, of: 'a' | 'b'): N => select(at.z.greaterThan(0.5), field.sample(at.xy).level(0)[of], float(1));

/** The colour `v` (0–1) runs through: the list as a gradient. */
export function ramp(u: TextureUniforms, v: N): N {
  const k: N = v.clamp(0, 1).mul(u.count.sub(1)).toVar();
  return mix(entry(u, k), entry(u, k.add(1)), fract(k));
}

/** A value steepened by Contrast around its middle. */
export const contrasted = (u: TextureUniforms, v: N): N => v.sub(0.5).mul(u.contrast).add(0.5);

/**
 * How much of a pixel is inside a band: `f`, how far it is from the band's middle (0–1, 1 halfway to the next), `soft`,
 * what the edge is smoothed over. The smoothing stays within the band's range, so at Amount 0 nothing is left of the
 * bands and at 1 nothing of the gaps.
 */
export const bandAt = (amount: N, soft: N, f: N): N => {
  const edge: N = mix(soft.negate(), soft.add(1), amount).toVar();
  return float(1).sub(smoothstep(edge.sub(soft), edge.add(soft), f));
};

/** The nearest and next nearest of the points scattered one per cell (moving with Evolution), and the nearest one's id. */
function voronoi(q: N, u: TextureUniforms, t: N): { d1: N; d2: N; id: N } {
  const cell: N = floor(q).toVar(), f: N = fract(q).toVar();
  let d1: N = float(9), d2: N = float(9), id: N = float(0);
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const o: N = vec2(i, j), at: N = cell.add(o);
    const h: N = vec2(hash(at), hash(at.add(vec2(19.19, 47.3)))).toVar();
    const point: N = o.add(0.5).add(sin(h.mul(6.2831).add(t)).mul(0.5).mul(u.jitter));
    const dist: N = point.sub(f).length().toVar();
    const closer: N = dist.lessThan(d1);
    d2 = select(closer, d1, min(d2, dist)).toVar();
    id = select(closer, hash(at.add(vec2(3.7, 1.3))), id).toVar();
    d1 = min(d1, dist).toVar();
  }
  return { d1, d2, id };
}

/**
 * The colour of the pattern at `p` and its height there (0–1, for Relief). Every pattern is worked out in its own
 * units (a cell across), moved, turned and bent by Warp first.
 */
/** Contours › Offset: steps towards the height each pixel shows once the layers are moved by theirs. */
const CONTOUR_STEPS = 6;

export function patternSample(look: TextureLook, u: TextureUniforms, p: N): { colour: N; height: N } {
  const pattern = look.pattern;
  // Into the pattern's own units: moved, turned, a cell across.
  const d: N = p.sub(u.offset).toVar();
  const c: N = cos(u.rotation).toVar(), s: N = sin(u.rotation).toVar();
  const flat: N = vec2(d.x.mul(c).add(d.y.mul(s)), d.y.mul(c).sub(d.x.mul(s))).div(max(u.size, float(1e-3))).toVar();
  const t: N = u.evolution.toVar();
  // Warp: noise pushes each point some cells aside (none at 0), so straight lines and squares turn liquid.
  const w: N = flat.mul(u.warpScale).add(vec2(u.seed.mul(5.3), u.seed.mul(2.9))).toVar();
  // (Worked out only when there is some: two noises a sample are most of a plain pattern's cost.)
  const push: N = Fn(() => {
    const by: N = vec2(0, 0).toVar();
    If(u.warp.greaterThan(0), () => { by.assign(vec2(noise3(vec3(w, t.mul(0.3))), noise3(vec3(w.add(vec2(31.7, 11.3)), t.mul(0.3).add(7.7)))).sub(0.5).mul(u.warp.mul(2))); });
    return by;
  })().toVar();
  const q: N = flat.add(push).toVar();
  // How much of a cell a pixel covers, for edges that stay soft without blurring.
  const aa: N = max(max(length(dFdx(flat)), length(dFdy(flat))), float(1e-4)).toVar();
  const seeded: N = q.add(vec2(u.seed.mul(13.17), u.seed.mul(7.31))).toVar();
  const first: N = entry(u, float(0));
  // The colour of band or cell `i` among the colours after the first (all of them when there is only one).
  // How far inside the drawing's outline this point is: 0 on it, 1 at the deepest (Contours, Custom's pixel.d).
  const depthAt = (at: N = p): N => min(max((u.field as N).sample(at.sub(u.fieldBox.xy).div(u.fieldBox.zw)).r, float(0)), float(1));
  const others = (i: N): N => { const n: N = max(u.count.sub(1), float(1)); return select(u.count.greaterThan(1.5), entry(u, float(1).add(i.sub(n.mul(floor(i.div(n)))))), first); };
  switch (pattern) {
    case 'checker': {
      const odd: N = fract(floor(q.x).add(floor(q.y)).mul(0.5)).mul(2);
      const f: N = fract(q).toVar(), rim: N = min(min(f.x, float(1).sub(f.x)), min(f.y, float(1).sub(f.y)));
      return { colour: mix(entry(u, float(0)), entry(u, float(1)), odd), height: smoothstep(0, 0.18, rim) };
    }
    case 'noise': {
      const tt: N = t.mul(0.5);
      const n: N = noise3(vec3(seeded, tt)).mul(0.65).add(noise3(vec3(seeded.mul(2.03), tt.mul(1.7).add(5.1))).mul(0.35));
      // (Its height unclipped: Contrast steepens the hills without flattening their tops into plateaus and cliffs.)
      return { colour: ramp(u, contrasted(u, n)), height: contrasted(u, n) };
    }
    case 'smoke': {
      const n: N = fbm(seeded, t.mul(0.4), 5);
      return { colour: ramp(u, contrasted(u, n)), height: contrasted(u, n) };
    }
    case 'bubbles': {
      // Worley (MaterialX): dark at each cell's point, light towards the edges between them, as soap foam.
      const n: N = mx_worley_noise_float(vec3(seeded, t.mul(0.5)), u.jitter, 0);
      const v: N = min(n.mul(1.4), float(1));
      return { colour: ramp(u, contrasted(u, v)), height: contrasted(u, v) };
    }
    case 'marble': {
      // Veins: a wave across, bent hard by layered noise.
      const n: N = fbm(seeded.mul(0.5), t.mul(0.3), 5);
      const v: N = float(1).sub(abs(sin(q.x.mul(2).add(n.mul(7)).mul(Math.PI))));
      const level: N = pow(v, float(5)).add(n.mul(0.35)).toVar();
      return { colour: ramp(u, contrasted(u, level)), height: contrasted(u, level) };
    }
    case 'wood': {
      // Growth rings around a trunk along x, wobbled by noise, with fine grain along them.
      const n: N = fbm(seeded.mul(vec2(0.35, 1.4)), t.mul(0.2), 4);
      const rings: N = fract(length(vec2(q.y, q.x.mul(0.08))).add(n.mul(1.4)));
      const grain: N = noise3(vec3(seeded.mul(vec2(0.6, 24)), t)).mul(0.25);
      const v: N = smoothstep(0, 0.8, rings).mul(0.75).add(grain).toVar();
      return { colour: ramp(u, contrasted(u, v)), height: contrasted(u, v) };
    }
    case 'strata': {
      // Lines that follow the level curves of a smooth relief: noise read by the relief's height, not by the place, at
      // finer and finer scales (the broad light and dark zones, the lines, and Detail's threads).
      const across: N = vec2(seeded.x, seeded.y.mul(float(1).sub(u.strata.z.mul(0.95))));
      const level: N = noise3(vec3(across, t)).toVar();
      const slope: N = max(abs(dFdx(level)), abs(dFdy(level))).toVar();
      // (A scale finer than the pixels fades out instead of sparkling.)
      const layer = (times: number, weight: N | number, k: number): N => {
        const f: N = u.strata.x.mul(times).toVar();
        return noise1(level.mul(f), u.seed.mul(3.7).add(k)).sub(0.5).mul(weight).mul(float(1).sub(smoothstep(0.35, 1, slope.mul(f))));
      };
      const v: N = layer(1 / 3, 0.7, 1.3).add(layer(2, 0.4, 5.1)).add(layer(6.6, u.strata.y.mul(0.8), 9.7)).add(layer(16.6, u.strata.y.mul(0.56), 17.9)).add(0.5).toVar();
      return { colour: ramp(u, contrasted(u, v)), height: contrasted(u, v) };
    }
    case 'stripes':
    case 'rings': {
      // Lines a cell apart (across x, or around the centre), Amount as wide; each band takes the next colour.
      const along: N = pattern === 'stripes' ? q.x : length(q);
      const f: N = abs(fract(along).sub(0.5)).mul(2);
      const inside: N = bandAt(u.amount, aa, f).toVar();
      // (Two bands that touch, at Amount 1: one colour into the next over a pixel.)
      const at: N = floor(along).toVar(), into: N = along.sub(at).toVar(), half: N = aa.mul(0.5).toVar();
      const before: N = float(1).sub(smoothstep(half.negate(), half, into)).toVar(), after: N = smoothstep(float(1).sub(half), half.add(1), into).toVar();
      const band = (n: number): N => others(at.add(n).add(u.seed));
      const own: N = band(0).mul(float(1).sub(before).sub(after)).add(band(-1).mul(before)).add(band(1).mul(after));
      return { colour: mix(first, own, inside), height: float(1).sub(smoothstep(0, max(u.amount, float(1e-3)), f)) };
    }
    case 'contours': {
      // Bands that follow the drawing inwards, a Size apart in px (as contour lines), Amount as wide, the first
      // starting on the outline; each band takes the next colour after the first, the gaps the first. Source: the
      // distance from the outline (parallel bands) or the Inflate membrane's height (hills), in px. Levels: so many
      // bands, then a flat top in a band's colour. Warp bends them, Evolution moves them inwards. Offset moves each
      // height by that height's share of it, the outline still and the top the whole Offset: the drawing seen a
      // little from aside (animate it for a perspective that turns).
      // (The source is the shader's shape: each reads only its own channel.)
      const swollen = look.source === 'inflate';
      const hmax: N = max((swollen ? u.fieldHeight : u.fieldDepth).mul(topOf(u.field, u.fieldSolved, swollen ? 'b' : 'a')), float(1e-3)).toVar();
      const band: N = max(u.size, float(1e-3));
      const cap: N = select(u.levels.greaterThan(0.5), u.levels.mul(band), hmax.mul(2)).toVar();
      const top: N = min(cap, hmax).toVar();
      const heightAt = (at: N): N => {
        const texel: N = (u.field as N).sample(at.sub(u.fieldBox.xy).div(u.fieldBox.zw)).level(0);
        return (swollen ? sqrt(min(max(texel.g, float(0)), float(1))) : min(max(texel.r, float(0)), float(1))).mul(hmax);
      };
      // The height h whose layer, moved Offset × h / top, lies under this pixel: from the top down (so the highest
      // such layer wins, as it hides the ones below), a few steps of h ← height(p − Offset × h / top).
      let level: N = top;
      for (let i = 0; i < CONTOUR_STEPS; i++) level = min(heightAt(p.sub(u.offset.mul(level.div(top)))), cap).toVar();
      const along: N = level.div(band).add(push.x).sub(t).toVar();
      const soft: N = max(abs(dFdx(along)).add(abs(dFdy(along))), float(1e-4));
      // (Distance to the nearest band's middle, as a fraction of half a band: Amount on the band's edges.)
      const f: N = abs(fract(along.sub(u.amount.mul(0.5)).add(0.5)).sub(0.5)).mul(2);
      const inside: N = max(bandAt(u.amount, soft, f), select(level.greaterThanEqual(cap), float(1), float(0))).toVar();
      return { colour: mix(first, others(floor(along.sub(u.amount.mul(0.5)).add(0.5)).add(u.seed)), inside), height: level.div(top) };
    }
    case 'dots': {
      // A dot in every cell, Amount as big (1: touching), each from the colours after the first.
      const cell: N = floor(q).toVar(), f: N = fract(q).sub(0.5);
      // (At 0 none is left, not even its smoothed edge.)
      const r: N = mix(aa.negate(), float(0.5), u.amount).toVar(), dist: N = length(f);
      const inside: N = float(1).sub(smoothstep(r.sub(aa), r.add(aa), dist)).toVar();
      const dome: N = sqrt(max(float(1).sub(pow(dist.div(max(r, float(1e-3))), float(2))), float(0)));
      return { colour: mix(first, others(floor(hash(cell.add(u.seed)).mul(97))), inside), height: dome.mul(inside) };
    }
    case 'caustics': {
      // Light gathered in a net of bright lines, as at the bottom of a pool: the edges of two drifting Voronois.
      const a1 = voronoi(seeded, u, t.mul(1.3));
      const b1 = voronoi(seeded.mul(1.7).add(vec2(4.1, 2.7)), u, t.mul(-0.9).add(2));
      const width: N = u.amount.mul(0.35).add(0.03);
      const line: N = float(1).sub(smoothstep(0, width, a1.d2.sub(a1.d1))).mul(0.6).add(float(1).sub(smoothstep(0, width, b1.d2.sub(b1.d1))).mul(0.4));
      const v: N = pow(line, float(1.6)).toVar();
      return { colour: ramp(u, v), height: v };
    }
    case 'glitter': {
      // A flake in some cells (Amount: how many), each catching the light now and then as Evolution goes on.
      const cell: N = floor(seeded).toVar(), h: N = hash(cell).toVar();
      const on: N = select(h.greaterThan(float(1).sub(u.amount)), float(1), float(0));
      const spark: N = pow(sin(t.mul(3).add(h.mul(40))).mul(0.5).add(0.5), float(8));
      const where: N = vec2(hash(cell.add(vec2(5.1, 9.2))), hash(cell.add(vec2(2.3, 7.7)))).mul(0.5).add(0.25);
      const flake: N = float(1).sub(smoothstep(0.08, 0.32, length(fract(seeded).sub(where)))).mul(on).mul(spark.mul(0.75).add(0.25)).toVar();
      return { colour: mix(first, others(floor(hash(cell.add(1.7)).mul(97))), flake), height: flake };
    }
    case 'custom': {
      // Your formula of pixel.x, y (in cells, after Warp), r, a (polar) and t (Evolution): a value through the colours.
      // (pixel.d: the distance field where this point of the drawing is, 0 on the outline, 1 at the deepest.)
      const inside: N = readsDepth(look) ? depthAt() : float(0);
      const v: N = look.formula ? customValue(look.formula, vec3(q, 0), t, inside) : float(0.5);
      const level: N = contrasted(u, v).toVar();
      return { colour: ramp(u, level), height: level };
    }
    default: {
      // Voronoi: cells in the colours after the first; the first draws the edges between them.
      const { d1, d2, id } = voronoi(seeded, u, t);
      const cells: N = select(u.count.greaterThan(1.5), entry(u, float(1).add(id.mul(u.count.sub(1)))), entry(u, float(0)));
      const width: N = u.edge.div(max(u.size, float(1e-3))), soft: N = float(1).div(max(u.size, float(1)));
      const line: N = select(u.edge.greaterThan(0), float(1).sub(smoothstep(width.mul(0.5), width.mul(0.5).add(soft), d2.sub(d1).mul(0.5))), float(0));
      return { colour: mix(cells, entry(u, float(0)), line), height: smoothstep(0, 0.45, d2.sub(d1)) };
    }
  }
}

/**
 * A Custom formula (svertik's ƒx) as shader code, worked out per pixel: pixel.x and pixel.y in cells, pixel.r and
 * pixel.a (radians) around the pattern's origin, pixel.t the Evolution, pixel.d how far inside the drawing's outline
 * (0 on it, 1 at the deepest point). Its math functions are the GPU's; noise(x, y?, z?) is smooth noise in −1…1
 * and random(lo, hi, seed?) a hash of its seed. Anything else reads as 0 (the engine only passes formulas that parse).
 */
export function customValue(source: string, q: N, t: N, inside: N = float(0)): N {
  let tree: ExpressionTree;
  try { tree = parseExpression(source); } catch { return float(0.5); }
  const vars: Record<string, N> = { 'pixel.x': q.x, 'pixel.y': q.y, 'pixel.z': q.z ?? float(0), 'pixel.r': length(vec2(q.x, q.y)), 'pixel.a': atan(q.y, q.x), 'pixel.t': t, 'pixel.d': inside, pi: float(Math.PI), e: float(Math.E) };
  const unit = (v: N): N => min(float(1), max(float(0), v));
  const go = (node: ExpressionTree): N => {
    switch (node.kind) {
      case 'number': return float(node.value);
      case 'variable': return vars[node.name] ?? float(0);
      case 'unary': return node.op === '-' ? go(node.value).negate() : go(node.value);
      case 'binary': {
        const a = go(node.left), b = go(node.right);
        switch (node.op) {
          case '+': return a.add(b);
          case '-': return a.sub(b);
          case '*': return a.mul(b);
          case '/': return a.div(b);
          case '%': return a.sub(b.mul(floor(a.div(b))));
          default: return pow(a, b);
        }
      }
      case 'call': {
        const v = node.args.map(go);
        const [a, b, c, d, e] = v as [N, N, N, N, N];
        switch (node.name) {
          case 'abs': return abs(a);
          case 'atan': return atan(a);
          case 'atan2': return atan(a, b);
          case 'ceil': return ceil(a);
          case 'floor': return floor(a);
          case 'round': return floor(a.add(0.5));
          case 'sin': return sin(a);
          case 'cos': return cos(a);
          case 'tan': return tan(a);
          case 'sqrt': return sqrt(a);
          case 'exp': return exp(a);
          case 'pow': return pow(a, b);
          case 'deg': return a.mul(180 / Math.PI);
          case 'min': return v.reduce((m: N, x: N) => min(m, x));
          case 'max': return v.reduce((m: N, x: N) => max(m, x));
          case 'clamp': return min(c, max(b, a));
          case 'lerp': return a.add(b.sub(a).mul(c));
          case 'map': return d.add(a.sub(b).mul(e.sub(d)).div(select(c.equal(b), float(1e-6), c.sub(b))));
          case 'mod': return a.sub(b.mul(floor(a.div(b))));
          case 'step': return select(b.lessThan(a), float(0), float(1));
          case 'smoothstep': { const k = unit(c.sub(a).div(select(b.equal(a), float(1e-6), b.sub(a)))); return k.mul(k).mul(float(3).sub(k.mul(2))); }
          case 'easeIn': { const k = unit(a); return k.mul(k).mul(k); }
          case 'easeOut': { const k = float(1).sub(unit(a)); return float(1).sub(k.mul(k).mul(k)); }
          case 'easeInOut': { const k = unit(a), w = float(2).sub(k.mul(2)); return select(k.lessThan(0.5), k.mul(k).mul(k).mul(4), float(1).sub(w.mul(w).mul(w).div(2))); }
          case 'hypot': return sqrt(v.map((x: N) => x.mul(x)).reduce((sum: N, x: N) => sum.add(x)));
          // noise(x, seed?): along x; noise2(x, y, z?): over the plane (both −1…1, as the engine's).
          case 'noise': return noise3(vec3(a, (b ?? float(0)).mul(13.1), float(0))).mul(2).sub(1);
          case 'noise2': return noise3(vec3(a, b, c ?? float(0))).mul(2).sub(1);
          // perlin, fbm, worley and cells: MaterialX's noises (three.js), the engine's in about the same ranges.
          case 'perlin': return mx_noise_float(vec3(a, b, c ?? float(0)));
          case 'fbm': return mx_fractal_noise_float(vec3(a, b, c ?? float(0)), int(d ?? float(4)), 2, 0.5);
          case 'worley': return mx_worley_noise_float(vec3(a, b, c ?? float(0)), d ?? float(1), 0);
          case 'cells': return mx_cell_noise_float(vec3(a, b, c ?? float(0)));
          case 'random': { const h = hash(vec2(c ?? float(0), float(17.3))); return a.add(b.sub(a).mul(h)); }
          case 'pick': {
            const values = v.slice(1), n = values.length, i = floor(a), k = i.sub(floor(i.div(n)).mul(n));
            return values.slice(0, -1).reduceRight((rest: N, x: N, at: number) => select(k.lessThan(at + 0.5), x, rest), values[n - 1]);
          }
          default: return float(0);
        }
      }
      default: return float(0);
    }
  };
  return go(tree);
}

export interface ReliefUniforms { solved: N; domeRise: N; dome: N; rise: N; box: N; texels: N; occlusion: N; field: N; toLocalX: N; toLocalY: N; depth: N; light: N; ambient: N; specular: N; shine: N; tint: N; reflection: N; metalness: N; sky: N; ground: N; envTurn: N; iridescence: N; thickness: N; shift: N; horizon: N; dispersion: N; split: N; spots: N; tile: N;
  /** Height › Object: the other object's picture, the points it is laid on → 0–1 across it (two rows), its Repeat, and 1 once there is one. `world`: those points are the document's. */
  map?: { map: N; across: N; down: N; tiling: N; texels: N; part: N; shown: N; world: boolean } }

/** No field: high everywhere (no slope, no occlusion), for a Relief without Inflate. */
const FLAT_FIELD = (() => {
  const t = new DataTexture(new Uint16Array([0x3c00, 0x3c00, 0x3c00, 0x3c00]), 1, 1, RGBAFormat, HalfFloatType);
  t.needsUpdate = true;
  return t;
})();

/** How a surface is lit: not at all, by its own height, or by another object's (Height › Object), laid on the drawing or in the document. */
export type ReliefKind = '' | 'own' | 'local' | 'world';
export const reliefKind = (r: ReliefFill | undefined | null): ReliefKind => (r ? r.map?.mapping ?? 'own' : '');

export function reliefUniforms(kind: ReliefKind = 'own'): ReliefUniforms {
  return {
    ...(kind === 'local' || kind === 'world' ? { map: { map: texture(FLAT_FIELD), across: uniform(new Vector3(1, 0, 0)), down: uniform(new Vector3(0, 1, 0)), tiling: uniform(0), texels: uniform(new Vector2(1, 1)), part: uniform(new Vector2(1, 1)), shown: uniform(0), world: kind === 'world' } } : {}),
    solved: uniform(new Vector3()), domeRise: uniform(0), dome: uniform(new Vector4(0, 0, 1, 1)), rise: uniform(0), box: uniform(new Vector4(0, 0, 1, 1)), texels: uniform(new Vector2(1, 1)), occlusion: uniform(0), field: texture(FLAT_FIELD), toLocalX: uniform(new Vector3(1, 0, 0)), toLocalY: uniform(new Vector3(0, 1, 0)), depth: uniform(12), light: uniform(new Vector3(-0.5, -0.5, 0.7)), ambient: uniform(0.35), specular: uniform(0.4), shine: uniform(32), tint: uniform(new Vector3(1, 1, 1)),
    reflection: uniform(0), metalness: uniform(0), sky: uniform(new Vector3(0.87, 0.91, 0.96)), ground: uniform(new Vector3(0.29, 0.27, 0.26)), envTurn: uniform(0), iridescence: uniform(0), thickness: uniform(1), shift: uniform(new Vector2()), horizon: uniform(1), dispersion: uniform(0), split: uniform(0), spots: uniform(0), tile: uniform(new Vector3()),
  };
}

/** This frame's values of a Relief. */
/**
 * This frame's values of a Relief. `drawing`: the outline Inflate rounds, and how to carry the document into its own
 * coordinates (`subpaths` are the document's, then; `local: true`, they are already the drawing's own, as a Clone's).
 */
const apply2 = (m: Mat, p: readonly [number, number]): [number, number] => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];

/** A drawing's outline in its own coordinates, kept per drawing and placement (the same array on every frame). */
const outlines = new WeakMap<readonly SubPath[], { key: string; own: readonly SubPath[] }>();
function ownOutline(subpaths: readonly SubPath[], back: Mat, local: boolean): readonly SubPath[] {
  if (local) return subpaths;
  const key = back.map((v) => v.toFixed(4)).join();
  const kept = outlines.get(subpaths);
  if (kept && kept.key === key) return kept.own;
  const own = subpaths.map((sp) => ({
    start: apply2(back, sp.start), closed: sp.closed,
    segs: sp.segs.map((g) => ({ c1: apply2(back, g.c1), c2: apply2(back, g.c2), p: apply2(back, g.p) })),
  }));
  outlines.set(subpaths, { key, own });
  return own;
}

/**
 * Where a height map goes: the matrix from it (0–1 across and down) to the points the shader gives it. On the drawing
 * (its own coordinates, or the document's through `toLocal` undone): where the fill's picture is (`picture`), or
 * covering its box without distortion. In the document: the map's own box.
 */
export function heightPlace(map: NonNullable<ReliefFill['map']>, box: readonly [number, number, number, number], drawing?: ReliefDrawing): Mat | null {
  if (map.mapping === 'world') return [box[2], 0, 0, box[3], box[0], box[1]];
  if (drawing?.picture) return drawing.picture;
  // (Copies: the box of the drawing they share, whose coordinates these are.)
  const b = map.frame && !drawing?.local ? { x: map.frame[0], y: map.frame[1], width: map.frame[2], height: map.frame[3] } : drawing ? boxOfOutline(drawing.subpaths) : null;
  if (!b || !(b.width > 0 && b.height > 0)) return null;
  const k = Math.max(b.width / box[2], b.height / box[3]), w = box[2] * k, h = box[3] * k;
  const place: Mat = [w, 0, 0, h, b.x + (b.width - w) / 2, b.y + (b.height - h) / 2];
  return drawing && !drawing.local ? multiply(invert(drawing.toLocal), place) : place;
}

const outlineBoxes = new WeakMap<readonly SubPath[], ReturnType<typeof bounds>>();
function boxOfOutline(subpaths: readonly SubPath[]): ReturnType<typeof bounds> {
  let b = outlineBoxes.get(subpaths);
  if (!b) outlineBoxes.set(subpaths, (b = bounds({ viewBox: [0, 0, 0, 0], shapes: [{ subpaths: subpaths as SubPath[], style: {} }] })));
  return b;
}

/** `picture`, `tiling`: where the fill's Image Fill has its picture (0–1 → the same points as `toLocal` takes) and its Repeat. */
export interface ReliefDrawing { subpaths: readonly SubPath[]; toLocal: Mat; local?: boolean; picture?: Mat | null; tiling?: number }

export function updateRelief(u: ReliefUniforms, r: ReliefFill, drawing?: ReliefDrawing): void {
  if (u.map) {
    const got = r.map ? heightMapOf(r.map.key) : null;
    const place = got ? heightPlace(r.map!, got.box, drawing) : null;
    const back = place && Math.abs(place[0] * place[3] - place[1] * place[2]) > 1e-9 ? invert(place) : null;
    if (got && back) {
      u.map.map.value = got.texture;
      u.map.across.value.set(back[0], back[2], back[4]);
      u.map.down.value.set(back[1], back[3], back[5]);
      u.map.texels.value.set(...got.texels);
      u.map.part.value.set(...got.part);
      u.map.tiling.value = r.map!.mapping === 'local' && drawing?.picture ? drawing.tiling ?? 0 : 0;
    }
    u.map.shown.value = got && back ? 1 : 0;
  }
  u.depth.value = r.depth;
  const inflate = Math.min(3, Math.max(0, r.inflate ?? 0)), occlusion = Math.min(1, Math.max(0, r.occlusion ?? 0));
  const back = drawing?.toLocal ?? IDENTITY;
  u.toLocalX.value.set(back[0], back[2], back[4]);
  u.toLocalY.value.set(back[1], back[3], back[5]);
  const field = drawing && (inflate > 0 || occlusion > 0) ? inflateField(ownOutline(drawing.subpaths, back, !!drawing.local), inflate > 0) : null;
  u.field.value = field?.texture ?? FLAT_FIELD;
  if (field) { u.box.value.set(...field.box); const { width, height } = field.texture.image as { width: number; height: number }; u.texels.value.set(width, height); }
  u.rise.value = field ? field.height * inflate : 0;
  u.solved.value.set(field?.solved?.[0] ?? 0, field?.solved?.[1] ?? 0, field?.solved ? 1 : 0);
  u.occlusion.value = field ? occlusion : 0;
  // Dome: a sphere over the whole drawing's box (in the document), its height its smaller half side times Dome.
  const box = r.domeBox, dome = Math.min(1, Math.max(0, r.dome ?? 0));
  // (In the drawing's own coordinates, those its box was measured in: not a Clone's copies, each in its own.)
  if (box && dome > 0 && !drawing?.local) {
    const hx = (box[2] - box[0]) / 2, hy = (box[3] - box[1]) / 2;
    u.dome.value.set((box[0] + box[2]) / 2, (box[1] + box[3]) / 2, hx, hy);
    u.domeRise.value = Math.min(hx, hy) * dome;
  } else u.domeRise.value = 0;
  const a = (r.angle * Math.PI) / 180, e = (r.elevation * Math.PI) / 180;
  // Towards the light: from where it comes (clockwise from the right, y down), up towards the viewer by the elevation.
  u.light.value.set(Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e));
  u.split.value = r.lights === 'rgb' ? 1 : 0;
  u.ambient.value = r.ambient;
  u.specular.value = r.specular;
  // Roughness: from a small sharp highlight to a broad dull one.
  u.shine.value = 4 + (1 - Math.min(1, Math.max(0, r.roughness))) ** 2 * 160;
  const rgb = parseColor(r.light);
  u.tint.value.set(rgb ? rgb[0] / 255 : 1, rgb ? rgb[1] / 255 : 1, rgb ? rgb[2] / 255 : 1);
  u.reflection.value = r.reflection ?? 0;
  u.metalness.value = r.metalness ?? 0;
  const sky = parseColor(r.sky ?? '#dfe8f5'), ground = parseColor(r.ground ?? '#4a4642');
  if (sky) u.sky.value.set(sky[0] / 255, sky[1] / 255, sky[2] / 255);
  if (ground) u.ground.value.set(ground[0] / 255, ground[1] / 255, ground[2] / 255);
  u.envTurn.value = ((r.envRotation ?? 0) * Math.PI) / 180;
  u.iridescence.value = r.iridescence ?? 0;
  u.horizon.value = Math.min(1, Math.max(0, r.horizon ?? 1));
  u.dispersion.value = Math.min(1, Math.max(0, r.dispersion ?? 0));
  u.thickness.value = r.thickness ?? 1;
  // (As cells across a unit of the slope's disc, whose area is π.)
  u.spots.value = Math.sqrt(Math.max(0, r.spots ?? 0) / Math.PI);
  u.tile.value.set(Math.max(0, r.tile ?? 0), Math.max(0, r.gap ?? 0), Math.min(1, Math.max(0, r.tilt ?? 0)));
  // Parallax: seen from `view`, the high parts shift away from it (px in the document, per unit of height).
  const v = ((r.view ?? 270) * Math.PI) / 180, amount = r.parallax ?? 0;
  u.shift.value.set(-Math.cos(v) * amount, -Math.sin(v) * amount);
}

/**
 * Where to look in `frame` (the pattern's or picture's own coordinates) so its height shows Parallax: the point
 * moved by the shift (document px, per unit of height above the middle) carried into that frame through how both
 * change across the screen. One step: cheap, and steady while the shift is a fraction of the pattern's detail.
 */
export function parallaxed(heightAt: (p: N) => N, frame: N, at: N, u: ReliefUniforms): N {
  const ax: N = dFdx(frame), ay: N = dFdy(frame), px: N = dFdx(at), py: N = dFdy(at);
  const det: N = px.x.mul(py.y).sub(px.y.mul(py.x));
  const safe: N = select(abs(det).lessThan(1e-9), float(1e-9), det);
  const o: N = u.shift.mul(heightAt(frame).sub(0.5));
  // The document offset as a screen one, then as a frame one.
  const wx: N = py.y.mul(o.x).sub(py.x.mul(o.y)).div(safe), wy: N = px.x.mul(o.y).sub(px.y.mul(o.x)).div(safe);
  return frame.add(ax.mul(wx)).add(ay.mul(wy));
}

/**
 * A drawing before its deformers: where its own `x` and `y` axes go in the document, per unit, and its pattern's or
 * picture's frame along them (`across` and `down`: its two coordinates' change per unit of each axis).
 */
export interface Unbent { x: N; y: N; across: N; down: N }

/**
 * `colour` lit as a surface whose height (0–1, times Depth px) `heightAt` gives at a point of `frame` (the pattern's
 * or picture's own coordinates, here `frame`), at `at` (document px). The slope is sampled a pixel away in that
 * frame (smooth across hard edges, where neighbouring pixels' differences would show steps) and turned into the
 * document's through how both frames change across the screen: the light stays put in the document however the
 * shape is turned or scaled. `unbent`: how the
 * drawing lies before any deformer, which is how its mirrors (Tile) face, so each stays flat however it is bent.
 */
export function lit(colour: N, heightAt: (p: N) => N, frame: N, at: N, u: ReliefUniforms, step: N | null = null, local: N | null = null, unbent: Unbent | null = null): N {
  const ax: N = dFdx(frame), ay: N = dFdy(frame);
  const own: N = (local ?? vec2(u.toLocalX.dot(vec3(at, 1)), u.toLocalY.dot(vec3(at, 1)))).toVar();
  const ox: N = dFdx(own), oy: N = dFdy(own);
  // Mirrors: everything below is read at the middle of this pixel's tile (a square of the drawing's own coordinates),
  // so the whole tile faces one way; with no Tile, at the pixel itself.
  const tiled: N = select(u.tile.x.greaterThan(0), float(1), float(0)).toVar(), side: N = max(u.tile.x, float(1e-3));
  const cell: N = floor(own.div(side)).toVar();
  const middle: N = mix(own, cell.add(0.5).mul(side), tiled).toVar(), off: N = middle.sub(own).toVar();
  const turn: N = ox.x.mul(oy.y).sub(ox.y.mul(oy.x)), whole: N = select(abs(turn).lessThan(1e-9), float(1e-9), turn);
  // (That middle in the pattern's or picture's frame: as many screen pixels away as it is here.)
  // (Known exactly where the drawing is unbent; from the pixel beside it otherwise, which is rough where it is squeezed.)
  const there: N = unbent ? frame.add(vec2(unbent.across.dot(off), unbent.down.dot(off))) : frame.add(ax.mul(off.x.mul(oy.y).sub(off.y.mul(oy.x)).div(whole))).add(ay.mul(off.y.mul(ox.x).sub(off.x.mul(ox.y)).div(whole)));
  // (Its slope across the tile, not across a pixel of it.)
  const span: N = side.mul(unbent ? length(vec2(unbent.across.x, unbent.down.x)) : length(ax).div(max(length(ox), float(1e-5)))).mul(0.5).mul(tiled);
  const pixel: N = mix(max(max(length(ax), length(ay)), float(1e-5)), max(span, float(1e-5)), tiled);
  let fx: N, fy: N;
  if (step) {
    // On both sides, at least `step` away (a picture's: over a few of its pixels, so the slope doesn't jump from
    // one of them to the next).
    const e: N = max(pixel, step).toVar();
    fx = heightAt(there.add(vec2(e, 0))).sub(heightAt(there.sub(vec2(e, 0)))).mul(u.depth).div(e.mul(2));
    fy = heightAt(there.add(vec2(0, e))).sub(heightAt(there.sub(vec2(0, e)))).mul(u.depth).div(e.mul(2));
  } else {
    const e: N = pixel.toVar(), h0: N = heightAt(there).mul(u.depth);
    fx = heightAt(there.add(vec2(e, 0))).mul(u.depth).sub(h0).div(e);
    fy = heightAt(there.add(vec2(0, e))).mul(u.depth).sub(h0).div(e);
  }
  // Its change across the screen, from its change across its own frame.
  let hx: N = fx.mul(ax.x).add(fy.mul(ax.y)), hy: N = fx.mul(ay.x).add(fy.mul(ay.y));
  // Inflate: the drawing's own surface, rounded from its outline (its field, over its box in its own coordinates),
  // its slope added to the pattern's; Occlusion darkens it towards the outline.
  const uv: N = middle.sub(u.box.xy).div(u.box.zw).toVar();
  // (The field's green is the inflated membrane's height squared, as a fraction of its top's: see inflate.ts.)
  const height = (q: N): N => sqrt(min(max((u.field as N).sample(q).g, float(0)), float(1)));
  const tx: N = float(1).div(u.texels.x), ty: N = float(1).div(u.texels.y);
  const rise: N = u.rise.mul(topOf(u.field, u.solved, 'b')).toVar();
  const lx: N = height(uv.add(vec2(tx, 0))).sub(height(uv.sub(vec2(tx, 0)))).mul(rise).div(tx.mul(2).mul(u.box.z));
  const ly: N = height(uv.add(vec2(0, ty))).sub(height(uv.sub(vec2(0, ty)))).mul(rise).div(ty.mul(2).mul(u.box.w));
  hx = hx.add(lx.mul(ox.x).add(ly.mul(ox.y)));
  hy = hy.add(lx.mul(oy.x).add(ly.mul(oy.y)));
  // Dome: the whole drawing as one sphere over its box, in its own coordinates (all its pieces share it).
  const du: N = middle.x.sub(u.dome.x).div(u.dome.z), dv: N = middle.y.sub(u.dome.y).div(u.dome.w);
  const up: N = max(sqrt(max(float(1).sub(du.mul(du)).sub(dv.mul(dv)), float(0))), float(0.05));
  const dx: N = u.domeRise.mul(du).div(u.dome.z.mul(up)).negate(), dy: N = u.domeRise.mul(dv).div(u.dome.w.mul(up)).negate();
  hx = hx.add(dx.mul(ox.x).add(dy.mul(ox.y)));
  hy = hy.add(dx.mul(oy.x).add(dy.mul(oy.y)));
  const shade_: N = mix(float(1), smoothstep(0, 0.5, height(uv)), u.occlusion);
  const px: N = dFdx(at), py: N = dFdy(at);
  // The slope in document coordinates: the screen's changes of height through the screen's changes of place.
  const det: N = px.x.mul(py.y).sub(px.y.mul(py.x));
  const safe: N = select(abs(det).lessThan(1e-9), float(1e-9), det);
  let gx: N = py.y.mul(hx).sub(px.y.mul(hy)).div(safe), gy: N = px.x.mul(hy).sub(py.x.mul(hx)).div(safe);
  if (unbent) {
    // The mirrors': the slope along the drawing's own axes, turned as the drawing lies.
    const sx: N = unbent.across.x.mul(fx).add(unbent.down.x.mul(fy)).add(lx).add(dx), sy: N = unbent.across.y.mul(fx).add(unbent.down.y.mul(fy)).add(ly).add(dy);
    const area: N = unbent.x.x.mul(unbent.y.y).sub(unbent.x.y.mul(unbent.y.x)), size: N = select(abs(area).lessThan(1e-9), float(1e-9), area);
    gx = mix(gx, unbent.y.y.mul(sx).sub(unbent.x.y.mul(sy)).div(size), tiled);
    gy = mix(gy, unbent.x.x.mul(sy).sub(unbent.y.x.mul(sx)).div(size), tiled);
  }
  // Each mirror leans its own way, and the joints between them are dark (over about a pixel, however they are stretched).
  const lean: N = vec2(hash(cell.add(0.37)), hash(cell.add(17.71))).sub(0.5).mul(u.tile.z).mul(tiled);
  const inside: N = side.mul(0.5).sub(abs(own.sub(middle))), blur: N = abs(ox).add(abs(oy)).mul(0.5).toVar();
  const joint = (d: N, w: N): N => smoothstep(u.tile.y.mul(0.5).sub(w), u.tile.y.mul(0.5).add(w), d);
  const glass: N = mix(float(1), joint(inside.x, blur.x).mul(joint(inside.y, blur.y)), tiled.mul(select(u.tile.y.greaterThan(0), float(1), float(0))));
  return shade(colour, normalize(vec3(gx.negate().add(lean.x), gy.negate().add(lean.y), 1)), u).mul(shade_).mul(glass);
}

/**
 * `colour` lit with `normal` (x right, y down, z towards the viewer, who looks straight in): diffuse and specular
 * from the light, the studio it mirrors and its film. Relief's surfaces use it.
 */
export function shade(colour: N, normal: N, u: ReliefUniforms): N {
  const { base, film, highlight, mirror } = surface(colour, normal, u);
  return mix(base, base.mul(film).mul(1.6), u.iridescence.mul(0.45)).add(highlight).add(mirror).add(film.mul(u.iridescence.mul(0.12))).clamp(0, 1);
}

/** What `shade` adds up: its own colour lit, the film's, the light's shine and the studio it mirrors (`fresnel`: how much of it at this slope). */
export function surface(colour: N, normal: N, u: ReliefUniforms): { base: N; film: N; highlight: N; mirror: N; fresnel: N } {
  // Lights › RGB: red where the light is, green and blue a third of a turn further each, so every way a slope faces
  // has its hue and a flat face, lit by the three alike, none.
  const third = (c: number, s: number): N => vec3(u.light.x.mul(c).sub(u.light.y.mul(s)), u.light.x.mul(s).add(u.light.y.mul(c)), u.light.z);
  const green: N = mix(u.light, third(-0.5, 0.8660254), u.split).toVar(), blue: N = mix(u.light, third(-0.5, -0.8660254), u.split).toVar();
  const each = (f: (light: N) => N): N => vec3(f(u.light), f(green), f(blue));
  const diffuse: N = each((light) => max(dot(normal, light), float(0)));
  const facing: N = max(normal.z, float(0)).toVar();
  // Iridescence: a thin film whose colour turns with the slope (how far the surface faces away from the viewer).
  const phase: N = u.thickness.mul(float(1).add(float(1).sub(facing).mul(1.5)));
  const film: N = vec3(0.5).add(cos(vec3(phase, phase.add(0.33), phase.add(0.67)).mul(6.2831)).mul(0.5));
  const sheen: N = mix(vec3(1), film, u.iridescence).toVar();
  // Metal: its reflections take its colour; plastic reflects a little, more at grazing angles (Fresnel).
  // (A film reflects more than bare plastic.)
  const f0: N = mix(mix(vec3(0.04), vec3(0.3), u.iridescence), colour, u.metalness);
  const fresnel: N = f0.add(vec3(1).sub(f0).mul(pow(float(1).sub(facing), 5))).mul(sheen);
  const shine: N = each((light) => pow(max(dot(normal, normalize(light.add(vec3(0, 0, 1)))), float(0)), u.shine)).mul(u.specular);
  // A studio it mirrors: the view reflected off the surface, turned, looks up (sky), down (ground) or along a bright horizon.
  const mirrored: N = vec3(normal.x.mul(normal.z).mul(2), normal.y.mul(normal.z).mul(2), normal.z.mul(normal.z).mul(2).sub(1));
  const c: N = cos(u.envTurn), sn: N = sin(u.envTurn);
  // (Up is −y, turned; a flat face sees straight back, a little above the horizon.)
  const up: N = mirrored.z.mul(0.35).sub(mirrored.x.mul(sn).add(mirrored.y.mul(c)).mul(0.6));
  // (And a little lighter on one side than the other, so a flat face isn't one even sky.)
  const side: N = mirrored.x.mul(c).sub(mirrored.y.mul(sn));
  // Horizon: how wide the step from ground to sky is (1: the soft one it always had; 0: a sharp line).
  const reach: N = max(u.horizon, float(0.01)).mul(0.5).toVar();
  const studioAt = (h: N): N => mix(u.ground, u.sky, smoothstep(reach.negate().sub(0.05), reach.sub(0.05), h)).mul(side.mul(0.12).add(1)).add(vec3(exp(abs(h.sub(0.05)).mul(float(-3.5).div(reach))).mul(0.45)));
  // Dispersion: each colour mirrored a little apart (red one way, blue the other), more at grazing angles as in a
  // prism; where the studio is even the three agree, so only a sharp change (the horizon) shows a rainbow.
  const apart: N = u.dispersion.mul(0.25).mul(float(1).add(float(1).sub(facing).mul(2))).toVar();
  // Spots: round lights hung around it, one in each cell of the ways a slope can face, each its own size and brightness.
  const facingAt: N = vec2(normal.x.mul(c).sub(normal.y.mul(sn)), normal.x.mul(sn).add(normal.y.mul(c))).mul(u.spots).add(vec2(0.31, 0.57)).toVar();
  const spotAt = (shift: N): N => {
    const q: N = facingAt.add(shift.mul(u.spots)).toVar(), k: N = floor(q).toVar();
    const size: N = hash(k.add(3.1)).mul(0.22).add(0.12).toVar();
    const centre: N = vec2(hash(k.add(5.3)), hash(k.add(9.7))).sub(0.5).mul(0.3).add(0.5);
    return smoothstep(size, size.mul(0.6), length(q.sub(k).sub(centre))).mul(hash(k.add(13.9)).mul(0.8).add(0.7));
  };
  const spots: N = vec3(spotAt(apart.mul(-0.3)), spotAt(float(0)), spotAt(apart.mul(0.3))).mul(u.tint).mul(select(u.spots.greaterThan(0), float(1), float(0)));
  const studio: N = vec3(studioAt(up.sub(apart)).x, studioAt(up).y, studioAt(up.add(apart)).z).add(spots);
  const lightness: N = u.ambient.add(float(1).sub(u.ambient).mul(diffuse).mul(u.tint));
  const base: N = colour.mul(lightness).mul(float(1).sub(u.metalness.mul(u.reflection)));
  const highlight: N = u.tint.mul(shine).mul(mix(vec3(1), colour, u.metalness)).mul(sheen);
  const mirror: N = studio.mul(fresnel).mul(u.reflection);
  return { base, film, highlight, mirror, fresnel };
}

export interface TexturePass {
  material: MeshBasicNodeMaterial;
  /** This frame's pattern for `shape`, at `opacity`. */
  update(shape: Shape, opacity: number): void;
}

/**
 * A fill under a Relief: where to look for its colour in its own `frame` (`seen`, moved by Parallax) and that colour
 * lit. The height is the fill's own (`heightAt`, in that frame) or, with a map, the other object's, at `place` (the
 * point the map is laid on: x, y, 1). The rest as `lit` takes it.
 */
export function relieved(u: ReliefUniforms, heightAt: (p: N) => N, frame: N, at: N, place: N, step: N | null = null, local: N | null = null, unbent: Unbent | null = null): { seen: N; lit: (colour: N) => N } {
  const m = u.map;
  if (!m) {
    const seen: N = parallaxed(heightAt, frame, at, u);
    return { seen, lit: (colour) => lit(colour, heightAt, seen, at, u, step, local, unbent) };
  }
  const on: N = vec2(m.across.dot(place), m.down.dot(place)).toVar();
  const mapped = (q: N): N => mapHeight(m.map, q, m.tiling, m.texels, m.part, m.world).mul(m.shown);
  const here: N = mapped(on).toVar();
  return {
    seen: parallaxed(() => here, frame, at, u),
    lit: (colour) => lit(colour, mapped, parallaxed(() => here, on, at, u), at, u, reliefStep(m.texels), local, unbent && { ...unbent, across: m.across.xy, down: m.down.xy }),
  };
}

/** A paint worked out at any point of its drawing (a Marble's liquid), lit by a Relief: its colour node. `step`: how far apart (px) its slope is read, what it is known at. */
export function reliefOver(u: ReliefUniforms, ink: { colour(at: N): N; height(at: N): N; step: N }): N {
  const own: N = varying((attribute('position', 'vec3') as N).xy) as N;
  const world: N = varying((modelWorldMatrix as N).mul(vec4(positionLocal as N, 1)) as N), doc: N = world.xy.div(world.w);
  const surface = relieved(u, ink.height, own, doc, vec3(u.map?.world ? doc : own, 1), ink.step, own);
  return surface.lit(ink.colour(surface.seen));
}

/** A single shape's fill painted with its Texture (the pass's other settings in `params`). */
export function texturePass(fill: TextureFill, params: Record<string, unknown>, relief: ReliefKind = '', copies = false, shared = false): TexturePass {
  const u = textureUniforms(), r = reliefUniforms(relief), opacity = uniform(1) as N;
  // Shared by the faces of a solid (one material, built once): each face's frame and light read from its mesh.
  if (shared) {
    const own = <K extends keyof FaceValues>(key: K) => (u[key] as N).onObjectUpdate(({ object }: { object: { userData: { face?: FaceValues } } }) => object.userData.face?.[key] ?? (u[key] as N).value);
    for (const key of ['across', 'down', 'through', 'ramp', 'shade', 'shine', 'shadeTo', 'shineTo'] as const) u[key] = own(key);
  }
  // (Copies: the point of their shared drawing, before each copy's matrix; the pattern is laid on that drawing.)
  const world: N = copies ? null : varying((modelWorldMatrix as N).mul(vec4(positionLocal as N, 1)) as N);
  const doc: N = copies ? vec3((varying(attribute('position', 'vec3') as N) as N).xy, 1) : vec3(world.xy.div(world.w), 1);
  const at: N = fill.mapping === 'world' ? doc.xy : vec2(u.across.dot(doc), u.down.dot(doc)).div(copies ? 1 : u.through.dot(doc));
  const material = new MeshBasicNodeMaterial(params as never);
  const heightAt = (q: N): N => patternSample(fill, u, q).height;
  const surface = relief ? relieved(r, heightAt, at, doc.xy, doc) : null;
  const seen: N = surface?.seen ?? at;
  const { colour } = patternSample(fill, u, seen);
  const painted: N = surface ? surface.lit(colour) : colour;
  // (A face of a solid: its light, changing across it where it is shaded smoothly or lit by a bulb.)
  const along: N = copies ? null : clamp(u.ramp.dot(doc), 0, 1);
  // (The faces that share it: the light at each vertex, its corner's, blended across the face: neighbours meet.)
  const light: N = shared ? (varying(attribute('light', 'vec2') as N) as N) : null;
  material.colorNode = copies ? painted : shared ? painted.mul(light.x).add(light.y) : painted.mul(mix(u.shade, u.shadeTo, along)).add(mix(u.shine, u.shineTo, along));
  material.opacityNode = opacity;
  return {
    material,
    update(shape, o) {
      if (shape.texture) updateTexture(u, shape.texture, shape);
      if (shape.relief) updateRelief(r, shape.relief, { subpaths: shape.subpaths, toLocal: invert(shape.patternTransform ?? IDENTITY) });
      opacity.value = o;
    },
  };
}
