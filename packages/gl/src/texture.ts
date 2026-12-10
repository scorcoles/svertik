// svertikGL's Texture effect (engine modifiers/texture.ts, Shape.texture): a procedural pattern worked out per pixel.
// The pattern and its mapping are the shader's shape (a change makes another); every number is a uniform, so
// animating Evolution or moving the pattern never builds anything again. Colours are sRGB as they come, as every
// other paint here (see meshes.ts).
import { IDENTITY, invert, parseColor, type Shape, type TextureFill } from '@svertik/engine';
import { Vector2, Vector3 } from 'three';
import { cos, dot, float, floor, fract, max, min, mix, modelWorldMatrix, positionLocal, select, sin, smoothstep, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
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
  // Into the pattern's own units: moved, turned, a cell across; the seed shifts it somewhere else.
  const d: N = p.sub(u.offset).toVar();
  const c: N = cos(u.rotation).toVar(), s: N = sin(u.rotation).toVar();
  const q: N = vec2(d.x.mul(c).add(d.y.mul(s)), d.y.mul(c).sub(d.x.mul(s))).div(max(u.size, float(1e-3))).toVar();
  if (pattern === 'checker') {
    const odd: N = fract(floor(q.x).add(floor(q.y)).mul(0.5)).mul(2);
    return mix(entry(u, float(0)), entry(u, float(1)), odd);
  }
  const seeded: N = q.add(vec2(u.seed.mul(13.17), u.seed.mul(7.31))).toVar();
  if (pattern === 'noise') {
    const t: N = u.evolution.mul(0.5);
    const n: N = noise3(vec3(seeded, t)).mul(0.65).add(noise3(vec3(seeded.mul(2.03), t.mul(1.7).add(5.1))).mul(0.35));
    const v: N = n.sub(0.5).mul(u.contrast).add(0.5).clamp(0, 1).mul(u.count.sub(1)).toVar();
    return mix(entry(u, v), entry(u, v.add(1)), fract(v));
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
  return mix(cells, entry(u, float(0)), line);
}

export interface TexturePass {
  material: MeshBasicNodeMaterial;
  /** This frame's pattern for `shape`, at `opacity`. */
  update(shape: Shape, opacity: number): void;
}

/** A single shape's fill painted with its Texture (the pass's other settings in `params`). */
export function texturePass(fill: TextureFill, params: Record<string, unknown>): TexturePass {
  const u = textureUniforms(), opacity = uniform(1) as N;
  const world: N = varying((modelWorldMatrix as N).mul(vec4(positionLocal as N, 1)) as N);
  const doc: N = vec3(world.xy.div(world.w), 1);
  const at: N = fill.mapping === 'world' ? doc.xy : vec2(u.across.dot(doc), u.down.dot(doc));
  const material = new MeshBasicNodeMaterial(params as never);
  material.colorNode = patternColour(fill.pattern, u, at);
  material.opacityNode = opacity;
  return {
    material,
    update(shape, o) {
      if (shape.texture) updateTexture(u, shape.texture, shape);
      opacity.value = o;
    },
  };
}
