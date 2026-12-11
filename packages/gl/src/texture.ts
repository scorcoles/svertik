// svertikGL's Texture effect (engine modifiers/texture.ts, Shape.texture): a procedural pattern worked out per pixel.
// The pattern and its mapping are the shader's shape (a change makes another); every number is a uniform, so
// animating Evolution or moving the pattern never builds anything again. Colours are sRGB as they come, as every
// other paint here (see meshes.ts).
import { IDENTITY, invert, parseColor, type ReliefFill, type Shape, type TextureFill } from '@svertik/engine';
import { Vector2, Vector3 } from 'three';
import { abs, cos, dFdx, dFdy, dot, exp, float, floor, fract, length, max, min, mix, modelWorldMatrix, normalize, positionLocal, pow, select, sin, smoothstep, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import { MeshBasicNodeMaterial } from 'three/webgpu';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** The most colours a Texture uses (the rest of its list is left out). */
export const MAX_TEXTURE_COLORS = 8;

export interface TextureUniforms {
  size: N; rotation: N; offset: N; seed: N; evolution: N; contrast: N; jitter: N; edge: N; count: N; colors: N[];
  /** Local mapping on a single shape: document → its own frame (the inverse of its patternTransform), two rows. */
  across: N; down: N;
}

export function textureUniforms(): TextureUniforms {
  return {
    size: uniform(40), rotation: uniform(0), offset: uniform(new Vector2()), seed: uniform(1), evolution: uniform(0),
    contrast: uniform(1), jitter: uniform(1), edge: uniform(0), count: uniform(1),
    colors: Array.from({ length: MAX_TEXTURE_COLORS }, () => uniform(new Vector3())),
    across: uniform(new Vector3(1, 0, 0)), down: uniform(new Vector3(0, 1, 0)),
  };
}

/** This frame's values of `fill` (and, for a single shape, its frame: `shape`'s patternTransform). */
export function updateTexture(u: TextureUniforms, fill: TextureFill, shape?: Shape): void {
  u.size.value = fill.size;
  u.rotation.value = (fill.rotation * Math.PI) / 180;
  u.offset.value.set(fill.offset[0], fill.offset[1]);
  u.seed.value = fill.seed;
  u.evolution.value = fill.evolution;
  u.contrast.value = fill.contrast;
  u.jitter.value = fill.jitter;
  u.edge.value = fill.edge;
  const colors = fill.colors.slice(0, MAX_TEXTURE_COLORS);
  u.count.value = Math.max(1, colors.length);
  u.colors.forEach((c: N, i: number) => {
    const rgb = parseColor(colors[Math.min(i, colors.length - 1)] ?? '#000000');
    c.value.set(rgb ? rgb[0] / 255 : 0, rgb ? rgb[1] / 255 : 0, rgb ? rgb[2] / 255 : 0);
  });
  const back = invert(shape?.patternTransform ?? IDENTITY);
  u.across.value.set(back[0], back[2], back[4]);
  u.down.value.set(back[1], back[3], back[5]);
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

/** Entry `i` of the list (floored, kept within it). */
function entry(u: TextureUniforms, i: N): N {
  const k: N = min(max(floor(i), float(0)), u.count.sub(1)).toVar();
  return u.colors.slice(0, -1).reduceRight((rest: N, c: N, at: number) => select(k.lessThan(at + 0.5), c, rest), u.colors[MAX_TEXTURE_COLORS - 1]);
}

/** The colour of `pattern` at the point `p` (px, in the frame the mapping says). */
export function patternColour(pattern: TextureFill['pattern'], u: TextureUniforms, p: N): N {
  return patternSample(pattern, u, p).colour;
}

/**
 * The colour of `pattern` at `p` and its height there (0–1, for Relief): Checker squares bevelled at their edges,
 * Noise as it is, Voronoi cells high in the middle and low along their edges.
 */
export function patternSample(pattern: TextureFill['pattern'], u: TextureUniforms, p: N): { colour: N; height: N } {
  // Into the pattern's own units: moved, turned, a cell across; the seed shifts it somewhere else.
  const d: N = p.sub(u.offset).toVar();
  const c: N = cos(u.rotation).toVar(), s: N = sin(u.rotation).toVar();
  const q: N = vec2(d.x.mul(c).add(d.y.mul(s)), d.y.mul(c).sub(d.x.mul(s))).div(max(u.size, float(1e-3))).toVar();
  if (pattern === 'checker') {
    const odd: N = fract(floor(q.x).add(floor(q.y)).mul(0.5)).mul(2);
    const f: N = fract(q).toVar(), rim: N = min(min(f.x, float(1).sub(f.x)), min(f.y, float(1).sub(f.y)));
    return { colour: mix(entry(u, float(0)), entry(u, float(1)), odd), height: smoothstep(0, 0.18, rim) };
  }
  const seeded: N = q.add(vec2(u.seed.mul(13.17), u.seed.mul(7.31))).toVar();
  if (pattern === 'noise') {
    const t: N = u.evolution.mul(0.5);
    const n: N = noise3(vec3(seeded, t)).mul(0.65).add(noise3(vec3(seeded.mul(2.03), t.mul(1.7).add(5.1))).mul(0.35));
    const level: N = n.sub(0.5).mul(u.contrast).add(0.5).clamp(0, 1).toVar();
    const v: N = level.mul(u.count.sub(1)).toVar();
    // (Its height unclipped: Contrast steepens the hills without flattening their tops into plateaus and cliffs.)
    return { colour: mix(entry(u, v), entry(u, v.add(1)), fract(v)), height: n.sub(0.5).mul(u.contrast).add(0.5) };
  }
  // Voronoi: the nearest of the points scattered one per cell (and the next nearest, for the edges between cells).
  const cell: N = floor(seeded).toVar(), f: N = fract(seeded).toVar();
  let d1: N = float(9), d2: N = float(9), id: N = float(0);
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const o: N = vec2(i, j), at: N = cell.add(o);
    const h: N = vec2(hash(at), hash(at.add(vec2(19.19, 47.3)))).toVar();
    const point: N = o.add(0.5).add(sin(h.mul(6.2831).add(u.evolution)).mul(0.5).mul(u.jitter));
    const dist: N = point.sub(f).length().toVar();
    const closer: N = dist.lessThan(d1);
    d2 = select(closer, d1, min(d2, dist)).toVar();
    id = select(closer, hash(at.add(vec2(3.7, 1.3))), id).toVar();
    d1 = min(d1, dist).toVar();
  }
  // Cells take the colours after the first (all of them when there is only one); the first draws the edges.
  const cells: N = select(u.count.greaterThan(1.5), entry(u, float(1).add(id.mul(u.count.sub(1)))), entry(u, float(0)));
  const width: N = u.edge.div(max(u.size, float(1e-3))), soft: N = float(1).div(max(u.size, float(1)));
  const line: N = select(u.edge.greaterThan(0), float(1).sub(smoothstep(width.mul(0.5), width.mul(0.5).add(soft), d2.sub(d1).mul(0.5))), float(0));
  return { colour: mix(cells, entry(u, float(0)), line), height: smoothstep(0, 0.45, d2.sub(d1)) };
}

export interface ReliefUniforms { depth: N; light: N; ambient: N; specular: N; shine: N; tint: N; reflection: N; metalness: N; sky: N; ground: N; envTurn: N; iridescence: N; thickness: N; shift: N }

export function reliefUniforms(): ReliefUniforms {
  return {
    depth: uniform(12), light: uniform(new Vector3(-0.5, -0.5, 0.7)), ambient: uniform(0.35), specular: uniform(0.4), shine: uniform(32), tint: uniform(new Vector3(1, 1, 1)),
    reflection: uniform(0), metalness: uniform(0), sky: uniform(new Vector3(0.87, 0.91, 0.96)), ground: uniform(new Vector3(0.29, 0.27, 0.26)), envTurn: uniform(0), iridescence: uniform(0), thickness: uniform(1), shift: uniform(new Vector2()),
  };
}

/** This frame's values of a Relief. */
export function updateRelief(u: ReliefUniforms, r: ReliefFill): void {
  u.depth.value = r.depth;
  const a = (r.angle * Math.PI) / 180, e = (r.elevation * Math.PI) / 180;
  // Towards the light: from where it comes (clockwise from the right, y down), up towards the viewer by the elevation.
  u.light.value.set(Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e));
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
  u.thickness.value = r.thickness ?? 1;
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
 * `colour` lit as a surface whose height (0–1, times Depth px) `heightAt` gives at a point of `frame` (the pattern's
 * or picture's own coordinates, here `frame`), at `at` (document px). The slope is sampled a pixel away in that
 * frame (smooth across hard edges, where neighbouring pixels' differences would show steps) and turned into the
 * document's through how both frames change across the screen: the light stays put in the document however the
 * shape is turned or scaled.
 */
export function lit(colour: N, heightAt: (p: N) => N, frame: N, at: N, u: ReliefUniforms, step: N | null = null): N {
  const ax: N = dFdx(frame), ay: N = dFdy(frame);
  const pixel: N = max(max(length(ax), length(ay)), float(1e-5));
  let fx: N, fy: N;
  if (step) {
    // On both sides, at least `step` away (a picture's: over a few of its pixels, so the slope doesn't jump from
    // one of them to the next).
    const e: N = max(pixel, step).toVar();
    fx = heightAt(frame.add(vec2(e, 0))).sub(heightAt(frame.sub(vec2(e, 0)))).mul(u.depth).div(e.mul(2));
    fy = heightAt(frame.add(vec2(0, e))).sub(heightAt(frame.sub(vec2(0, e)))).mul(u.depth).div(e.mul(2));
  } else {
    const e: N = pixel.toVar(), h0: N = heightAt(frame).mul(u.depth);
    fx = heightAt(frame.add(vec2(e, 0))).mul(u.depth).sub(h0).div(e);
    fy = heightAt(frame.add(vec2(0, e))).mul(u.depth).sub(h0).div(e);
  }
  // Its change across the screen, from its change across its own frame.
  const hx: N = fx.mul(ax.x).add(fy.mul(ax.y)), hy: N = fx.mul(ay.x).add(fy.mul(ay.y));
  const px: N = dFdx(at), py: N = dFdy(at);
  // The slope in document coordinates: the screen's changes of height through the screen's changes of place.
  const det: N = px.x.mul(py.y).sub(px.y.mul(py.x));
  const safe: N = select(abs(det).lessThan(1e-9), float(1e-9), det);
  const gx: N = py.y.mul(hx).sub(px.y.mul(hy)).div(safe), gy: N = px.x.mul(hy).sub(py.x.mul(hx)).div(safe);
  return shade(colour, normalize(vec3(gx.negate(), gy.negate(), 1)), u);
}

/**
 * `colour` lit with `normal` (x right, y down, z towards the viewer, who looks straight in): diffuse and specular
 * from the light, the studio it mirrors and its film. Relief's surfaces and World's 3D share it, so both light alike.
 */
export function shade(colour: N, normal: N, u: ReliefUniforms): N {
  const diffuse: N = max(dot(normal, u.light), float(0));
  const half: N = normalize(u.light.add(vec3(0, 0, 1)));
  const facing: N = max(normal.z, float(0)).toVar();
  // Iridescence: a thin film whose colour turns with the slope (how far the surface faces away from the viewer).
  const phase: N = u.thickness.mul(float(1).add(float(1).sub(facing).mul(1.5)));
  const film: N = vec3(0.5).add(cos(vec3(phase, phase.add(0.33), phase.add(0.67)).mul(6.2831)).mul(0.5));
  const sheen: N = mix(vec3(1), film, u.iridescence).toVar();
  // Metal: its reflections take its colour; plastic reflects a little, more at grazing angles (Fresnel).
  // (A film reflects more than bare plastic.)
  const f0: N = mix(mix(vec3(0.04), vec3(0.3), u.iridescence), colour, u.metalness);
  const fresnel: N = f0.add(vec3(1).sub(f0).mul(pow(float(1).sub(facing), 5))).mul(sheen);
  const shine: N = pow(max(dot(normal, half), float(0)), u.shine).mul(u.specular);
  // A studio it mirrors: the view reflected off the surface, turned, looks up (sky), down (ground) or along a bright horizon.
  const mirrored: N = vec3(normal.x.mul(normal.z).mul(2), normal.y.mul(normal.z).mul(2), normal.z.mul(normal.z).mul(2).sub(1));
  const c: N = cos(u.envTurn), sn: N = sin(u.envTurn);
  // (Up is −y, turned; a flat face sees straight back, a little above the horizon.)
  const up: N = mirrored.z.mul(0.35).sub(mirrored.x.mul(sn).add(mirrored.y.mul(c)).mul(0.6));
  // (And a little lighter on one side than the other, so a flat face isn't one even sky.)
  const side: N = mirrored.x.mul(c).sub(mirrored.y.mul(sn));
  const studio: N = mix(u.ground, u.sky, smoothstep(-0.55, 0.45, up)).mul(side.mul(0.12).add(1)).add(vec3(exp(abs(up.sub(0.05)).mul(-7)).mul(0.45)));
  const lightness: N = u.ambient.add(float(1).sub(u.ambient).mul(diffuse).mul(u.tint));
  const base: N = colour.mul(lightness).mul(float(1).sub(u.metalness.mul(u.reflection)));
  const highlight: N = u.tint.mul(shine).mul(mix(vec3(1), colour, u.metalness)).mul(sheen);
  const mirror: N = studio.mul(fresnel).mul(u.reflection);
  return mix(base, base.mul(film).mul(1.6), u.iridescence.mul(0.45)).add(highlight).add(mirror).add(film.mul(u.iridescence.mul(0.12))).clamp(0, 1);
}

export interface TexturePass {
  material: MeshBasicNodeMaterial;
  /** This frame's pattern for `shape`, at `opacity`. */
  update(shape: Shape, opacity: number): void;
}

/** A single shape's fill painted with its Texture (the pass's other settings in `params`). */
export function texturePass(fill: TextureFill, params: Record<string, unknown>, relieved = false): TexturePass {
  const u = textureUniforms(), r = reliefUniforms(), opacity = uniform(1) as N;
  const world: N = varying((modelWorldMatrix as N).mul(vec4(positionLocal as N, 1)) as N);
  const doc: N = vec3(world.xy.div(world.w), 1);
  const at: N = fill.mapping === 'world' ? doc.xy : vec2(u.across.dot(doc), u.down.dot(doc));
  const material = new MeshBasicNodeMaterial(params as never);
  const heightAt = (q: N): N => patternSample(fill.pattern, u, q).height;
  const seen: N = relieved ? parallaxed(heightAt, at, doc.xy, r) : at;
  const { colour } = patternSample(fill.pattern, u, seen);
  material.colorNode = relieved ? lit(colour, heightAt, seen, doc.xy, r) : colour;
  material.opacityNode = opacity;
  return {
    material,
    update(shape, o) {
      if (shape.texture) updateTexture(u, shape.texture, shape);
      if (shape.relief) updateRelief(r, shape.relief);
      opacity.value = o;
    },
  };
}
