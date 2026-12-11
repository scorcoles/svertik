// svertikGL's World effect (engine modifiers/world.ts, Shape.world): a small 3D world raymarched inside a fill.
// Each pixel casts a ray from the effect's own camera into a signed distance field (a sphere, blobs melting
// together, an endless lattice) and lights what it meets with Relief's shading (texture.ts `shade`), so a chrome
// blob and a chrome disc look alike. The scene, quality and background are the shader's shape (a change makes
// another); camera, light, blend and drift are uniforms, so animating them builds nothing again.
//
// Spaces: the drawing's own coordinates are mapped onto the world's box (its shorter side spans −1…1); the camera
// looks from +z (towards the viewer) with x right and y down, as Relief's normals; the world is the camera space
// turned by the camera's rotation. 3D never hides other objects: it is only what this fill shows.
import { IDENTITY, invert, parseColor, type Shape, type WorldFill } from '@svertik/engine';
import { Vector3 } from 'three';
import { Break, Fn, If, Loop, abs, cos, dFdx, dFdy, dot, exp, float, floor, fract, int, length, max, min, mix, modelWorldMatrix, normalize, positionLocal, select, sin, smoothstep, uniform, varying, vec3, vec4 } from 'three/tsl';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { reliefUniforms, shade, updateRelief, type ReliefUniforms } from './texture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** The most colours (and Blobs) a World uses. */
export const MAX_WORLD_COLORS = 8;
/** Steps per ray by Quality. */
const STEPS = { low: 48, medium: 96, high: 160 } as const;

export interface WorldUniforms {
  colors: N[]; count: N; balls: N; blend: N; evolution: N; cell: N; size: N;
  /** Camera: distance, tan of half the field of view, and its turn as three rows (world = rows · camera). */
  distance: N; spread: N; r0: N; r1: N; r2: N;
  /** The world's box in the drawing's own coordinates: centre and half its shorter side. */
  centre: N; half: N;
  /** A single shape: document → its own frame (the inverse of its patternTransform), two rows. */
  across: N; down: N;
}

export function worldUniforms(): WorldUniforms {
  return {
    colors: Array.from({ length: MAX_WORLD_COLORS }, () => uniform(new Vector3())), count: uniform(1), balls: uniform(5),
    blend: uniform(0.5), evolution: uniform(0), cell: uniform(1.5), size: uniform(0.35),
    distance: uniform(4), spread: uniform(0.41), r0: uniform(new Vector3(1, 0, 0)), r1: uniform(new Vector3(0, 1, 0)), r2: uniform(new Vector3(0, 0, 1)),
    centre: uniform(new Vector3()), half: uniform(1),
    across: uniform(new Vector3(1, 0, 0)), down: uniform(new Vector3(0, 1, 0)),
  };
}

/** The camera's turn (degrees about x, then y, then z) as the three rows of its matrix. */
export function cameraRows([x, y, z]: readonly [number, number, number]): [[number, number, number], [number, number, number], [number, number, number]] {
  const a = (x * Math.PI) / 180, b = (y * Math.PI) / 180, c = (z * Math.PI) / 180;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cc = Math.cos(c), sc = Math.sin(c);
  // Rz · Ry · Rx
  return [
    [cc * cb, cc * sb * sa - sc * ca, cc * sb * ca + sc * sa],
    [sc * cb, sc * sb * sa + cc * ca, sc * sb * ca - cc * sa],
    [-sb, cb * sa, cb * ca],
  ];
}

/** This frame's values of `fill` (and, for a single shape, its frame: `shape`'s patternTransform). */
export function updateWorld(u: WorldUniforms, fill: WorldFill, shape?: Shape): void {
  const colors = fill.colors.slice(0, MAX_WORLD_COLORS);
  u.count.value = Math.max(1, colors.length);
  u.colors.forEach((c: N, i: number) => {
    const rgb = parseColor(colors[Math.min(i, colors.length - 1)] ?? '#000000');
    c.value.set(rgb ? rgb[0] / 255 : 0, rgb ? rgb[1] / 255 : 0, rgb ? rgb[2] / 255 : 0);
  });
  u.balls.value = fill.count;
  u.blend.value = fill.blend;
  u.evolution.value = fill.evolution;
  u.cell.value = fill.cell;
  u.size.value = fill.size;
  u.distance.value = fill.distance;
  u.spread.value = Math.tan(((fill.fov * Math.PI) / 180) / 2);
  const [a, b, c] = cameraRows(fill.rotation);
  u.r0.value.set(...a); u.r1.value.set(...b); u.r2.value.set(...c);
  u.centre.value.set(fill.x + fill.width / 2, fill.y + fill.height / 2, 0);
  u.half.value = Math.max(1e-6, Math.min(fill.width, fill.height) / 2);
  const back = invert(shape?.patternTransform ?? IDENTITY);
  u.across.value.set(back[0], back[2], back[4]);
  u.down.value.set(back[1], back[3], back[5]);
}

/** Entry `i` of the list (floored, kept within it). */
function entry(u: WorldUniforms, i: N): N {
  const k: N = min(max(floor(i), float(0)), u.count.sub(1)).toVar();
  return u.colors.slice(0, -1).reduceRight((rest: N, c: N, at: number) => select(k.lessThan(at + 0.5), c, rest), u.colors[MAX_WORLD_COLORS - 1]);
}

const hash3 = (p: N): N => fract(sin(dot(p, vec3(127.1, 311.7, 74.7))).mul(43758.5453));

/** What the field reads besides the point: plain values, so its WGSL function takes them as arguments. */
interface Knobs { balls: N; blend: N; evolution: N; cell: N; size: N }

/** Where ball `i` drifts to (each on its own slow Lissajous path), within reach of the middle. */
function ball(k: Knobs, i: number): N {
  const t: N = k.evolution;
  const phase = i * 1.731 + 0.37;
  return vec3(sin(t.mul(0.61 + 0.13 * i).add(phase * 2.1)), cos(t.mul(0.53 + 0.11 * i).add(phase * 3.7)), sin(t.mul(0.47 + 0.09 * i).add(phase * 5.3))).mul(0.75);
}

/** Smooth union: the two distances melted together over `k`. */
function smin(a: N, b: N, k: N): N {
  const h: N = max(k.sub(abs(a.sub(b))), float(0)).div(k);
  return min(a, b).sub(h.mul(h).mul(k).mul(0.25));
}

/** Ball `i`'s own distance at `p` (far away when it is not among the Count). */
const ballDistance = (k: Knobs, i: number, p: N): N => select(k.balls.greaterThan(i + 0.5), length(p.sub(ball(k, i))).sub(0.42), float(1e3));
const melt = (k: Knobs): N => k.blend.mul(1.2).add(0.02);

/** The scene's distance at `p` (world units). */
function distanceAt(scene: WorldFill['scene'], k: Knobs, p: N): N {
  if (scene === 'sphere') return length(p).sub(1);
  if (scene === 'lattice') {
    const cell: N = k.cell, id: N = floor(p.div(cell).add(0.5));
    const q: N = p.sub(id.mul(cell));
    // A rounded cube in each cell.
    const b: N = k.size.mul(cell).mul(0.5), r: N = b.mul(0.25);
    const e: N = abs(q).sub(vec3(b.sub(r)));
    return length(max(e, vec3(0))).add(min(max(e.x, max(e.y, e.z)), float(0))).sub(r);
  }
  // Blobs: up to eight balls melted together by Blend.
  let d: N = float(1e3);
  for (let i = 0; i < MAX_WORLD_COLORS; i++) d = smin(d, ballDistance(k, i, p), melt(k));
  return d;
}

/** The scene's colour at the surface point `p`. */
function colourAt(scene: WorldFill['scene'], u: WorldUniforms, p: N): N {
  if (scene === 'sphere') {
    // Bands from top to bottom through the colours.
    const v: N = normalize(p).y.mul(0.5).add(0.5).mul(u.count.sub(1));
    return mix(entry(u, v), entry(u, v.add(1)), smoothstep(0.35, 0.65, fract(v)));
  }
  if (scene === 'lattice') return entry(u, hash3(floor(p.div(u.cell).add(0.5))).mul(u.count));
  // Blobs: each ball its colour; they meet where the balls do.
  let colour: N = vec3(0), weight: N = float(0);
  for (let i = 0; i < MAX_WORLD_COLORS; i++) {
    const w: N = select(u.balls.greaterThan(i + 0.5), exp(ballDistance(u, i, p).mul(-6).div(melt(u).add(0.15))), float(0));
    colour = colour.add(entry(u, float(i)).mul(w));
    weight = weight.add(w);
  }
  return colour.div(max(weight, float(1e-5)));
}

// The distance as a WGSL function of its own (called in the ray loop and four times for the normal), so the shader
// carries it once. It reads no uniforms itself: inside such a function their names may not reach the right
// values, so they come in as arguments.
const distances = new Map<string, (p: N, k: Knobs) => N>();
function distanceOf(scene: WorldFill['scene']): (p: N, k: Knobs) => N {
  let got = distances.get(scene);
  if (!got) {
    const f = Fn(([p, balls, blend, evolution, cell, size]: N[]) => distanceAt(scene, { balls, blend, evolution, cell, size }, p))
      .setLayout({ name: `world_${scene}_d`, type: 'float', inputs: [{ name: 'p', type: 'vec3' }, { name: 'balls', type: 'float' }, { name: 'blend', type: 'float' }, { name: 'evolution', type: 'float' }, { name: 'cell', type: 'float' }, { name: 'size', type: 'float' }] });
    distances.set(scene, (got = (p: N, k: Knobs) => f(p, k.balls, k.blend, k.evolution, k.cell, k.size)));
  }
  return got;
}

/**
 * The colour World paints at `p` (the drawing's own coordinates), and how much of the pixel it covers (its edge
 * smoothed over a pixel; a far lattice fades out). `background`, the fill's colour, shows where it covers less.
 */
export function worldColour(fill: Pick<WorldFill, 'scene' | 'quality' | 'background'>, u: WorldUniforms, r: ReliefUniforms, p: N, background: N): { colour: N; alpha: N } {
  // (Inside a function of its own: the ray's loop and its stops are statements, which TSL keeps only there.)
  const out: N = Fn(() => {
    const { colour, alpha } = marched(fill, u, r, p, background);
    return vec4(colour, alpha);
  })().toVar();
  return { colour: out.xyz, alpha: out.w };
}

function marched(fill: Pick<WorldFill, 'scene' | 'quality' | 'background'>, u: WorldUniforms, r: ReliefUniforms, p: N, background: N): { colour: N; alpha: N } {
  // Onto the box, the shorter side across −1…1; the ray through it from the camera.
  const uv: N = p.sub(u.centre.xy).div(u.half).toVar();
  const pixel: N = max(length(dFdx(uv)), length(dFdy(uv))).mul(u.spread).toVar();
  const local: N = normalize(vec3(uv.mul(u.spread), -1)).toVar();
  const turn = (v: N): N => vec3(dot(u.r0, v), dot(u.r1, v), dot(u.r2, v));
  const origin: N = turn(vec3(0, 0, u.distance)).toVar(), dir: N = turn(local).toVar();
  const distance = distanceOf(fill.scene);
  const far: N = fill.scene === 'lattice' ? u.cell.mul(40).add(u.distance) : u.distance.add(3);
  const t: N = float(0).toVar(), best: N = float(1e3).toVar(), at: N = float(0).toVar(), hit: N = float(0).toVar();
  Loop({ start: int(0), end: int(STEPS[fill.quality]), type: 'int', condition: '<' }, () => {
    const d: N = distance(origin.add(dir.mul(t)), u).toVar();
    // The nearest the ray has come to a surface for how far it has gone: its edge, softened over a pixel.
    const ratio: N = d.div(max(t, float(1e-3))).toVar();
    at.assign(select(ratio.lessThan(best), t, at));
    best.assign(min(best, ratio));
    hit.assign(select(d.lessThan(t.mul(pixel).mul(0.5).add(1e-4)), float(1), float(0)));
    If(hit.greaterThan(0.5), () => { Break(); });
    t.addAssign(d.mul(0.9));
    // (Lattice: it may never end, so it stops at its far distance.)
    If(t.greaterThan(far), () => { Break(); });
  });
  const where: N = select(hit.greaterThan(0.5), t, at).toVar();
  const point: N = origin.add(dir.mul(where)).toVar();
  // Its normal from the field around it, back into camera space for the light.
  const e = 1e-3;
  const g = (o: N): N => distance(point.add(o), u);
  const grad: N = vec3(1, -1, -1).mul(g(vec3(e, -e, -e))).add(vec3(-1, -1, 1).mul(g(vec3(-e, -e, e)))).add(vec3(-1, 1, -1).mul(g(vec3(-e, e, -e)))).add(vec3(1, 1, 1).mul(g(vec3(e, e, e))));
  const nw: N = normalize(grad).toVar();
  const normal: N = normalize(u.r0.mul(nw.x).add(u.r1.mul(nw.y)).add(u.r2.mul(nw.z)));
  const lit: N = shade(colourAt(fill.scene, u, point), normal, r);
  const edge: N = select(hit.greaterThan(0.5), float(1), float(1).sub(smoothstep(0, pixel.mul(1.5), best)));
  const fade: N = fill.scene === 'lattice' ? exp(where.div(u.cell).mul(-0.06)) : float(1);
  const cover: N = edge.mul(fade).clamp(0, 1).toVar();
  return fill.background === 'transparent' ? { colour: lit, alpha: cover } : { colour: mix(background, lit, cover), alpha: float(1) };
}

export interface WorldPass {
  material: MeshBasicNodeMaterial;
  /** Its uniforms (to look at: tests, debugging). */
  uniforms: WorldUniforms;
  /** This frame's world for `shape`, at `opacity`. */
  update(shape: Shape, opacity: number): void;
}

/** A single shape's fill painted with its World (the pass's other settings in `params`). */
export function worldPass(fill: WorldFill, params: Record<string, unknown>): WorldPass {
  const u = worldUniforms(), r = reliefUniforms(), opacity = uniform(1) as N, ground = uniform(new Vector3()) as N;
  const world: N = varying((modelWorldMatrix as N).mul(vec4(positionLocal as N, 1)) as N);
  const doc: N = vec3(world.xy.div(world.w), 1);
  const own: N = vec3(u.across.dot(doc), u.down.dot(doc), 0).xy;
  const material = new MeshBasicNodeMaterial(params as never);
  const { colour, alpha } = worldColour(fill, u, r, own, ground);
  material.colorNode = colour;
  material.opacityNode = opacity.mul(alpha);
  return {
    material,
    uniforms: u,
    update(shape, o) {
      if (shape.world) { updateWorld(u, shape.world, shape); updateRelief(r, shape.world.light); }
      const rgb = parseColor(String(shape.style.fill ?? '#000000'));
      ground.value.set(rgb ? rgb[0] / 255 : 0, rgb ? rgb[1] / 255 : 0, rgb ? rgb[2] / 255 : 0);
      opacity.value = o;
    },
  };
}
