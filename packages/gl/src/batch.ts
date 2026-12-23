// The shader of svertikGL's Each (each.ts): every copy placed, bent and coloured on the GPU, from its floats
// (each.ts's COPY), the frame's values (uniforms) and the Each's nested effects compiled into the shader itself.
// `copyOf` in each.ts is the same thing on the CPU, step by step: change them together.
import { ELEMENT_FIELDS, LIFT_TAPS } from '@svertik/engine';
import type { InstancedInterleavedBuffer } from 'three';
import { Texture as Picture, Vector2, Vector3, Vector4 } from 'three';
import { Fn, abs, atan, attribute, cbrt, clamp, cos, cross, dot, exp, float, floor, instancedBufferAttribute, instanceIndex, int, length, log2, max, min, mix, modelWorldMatrix, normalize, pow, select, sign, sin, smoothstep, sqrt, step, texture, textureSize, uniform, varying, varyingProperty, vec2, vec3, vec4 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { layeredNoiseNode, noiseNode, type NoiseTables } from './deform';
import { brightness, reliefStep } from './height';
import { patternSample, relieved, reliefUniforms, textureUniforms, type ReliefKind, type ReliefUniforms, type TextureLook, type TextureUniforms, type Unbent } from './texture';
import { adjusted, adjustUniforms, sampled, type AdjustUniforms } from './image';
import { gradientColour, gradientUniforms, type GradientUniforms } from './gradient';
import { COPY, MAX_FIELD_POINTS, elementSlot, wholeEnd, type EachProgram, type EachStep } from './each';
import { formulaNode, type Formula, type FormulaNodes } from './formula';

// TSL's node types are too strict to write this with; it works on untyped nodes.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** What changes per frame, set by the painter. */
export interface BatchUniforms {
  /** The program's frame values, by slot. */
  frame: N[];
  /** The first copy's depth (each next one a little nearer, see painter.ts), and the steps a copy takes: 2 with fill and stroke. */
  depth: N;
  layers: N;
  /**
   * A Swarm with Depth: how the camera sees the drawing's points and their px towards the viewer (three rows of a
   * 3×4), about where on the page and from how far; the stretch of depths its copies take for how near they are (the
   * first and how much for each 1 / px, see painter.ts); their grey in a map of blur; and between which depths of
   * the drawing the copies drawn here are (the others are drawn elsewhere).
   */
  space: { rows: [N, N, N]; centre: N; distance: N; slice: N; tone: N; between: N };
  /** The steps of depth from a copy to the next (more than `layers` when other batches' copies go between). */
  stride: N;
  /** The opacity of fills and of strokes. */
  fillOpacity: N;
  strokeOpacity: N;
  /** The stroke's width in the document, and the scale the mesh's own matrix adds to the copies'. */
  width: N;
  scale: N;
  /** Shape: how much each of its values stretches the drawing, per unit (the binding's). */
  stretch: N[];
  /** The warps after the copies are placed (each.ts Warp), eight numbers each: see `warped`. */
  warps: N[][];
  /** The warps of the drawing itself, before each copy is placed (each.ts EachBatch `pre`): the same. */
  pre: N[][];
  /** The tints over the copies' colours (each.ts Tint), four numbers each: see `tinted`. */
  tints: N[][];
  /** The colour fields over them (each.ts ColorField): the radius, how many points, and each point's place and colour. */
  fields: { radius: N; count: N; at: N[]; rgb: N[] }[];
  /**
   * Rigid Pieces (each.ts EachBatch `rigid`): the drawing's own centre, where each copy is pivoted, and the short
   * step its turn is measured across (x, y, step).
   */
  rigid: N;
  /** A Texture on the copies' fill (texture.ts), when there is one. */
  texture?: TextureUniforms;
  /** A gradient on the drawing's fill (gradient.ts), when it has one. */
  gradient?: GradientUniforms;
  /** An Image Fill on the copies' fill: picture → place (two rows), what lies under it, Repeat, 1 once loaded. */
  picture?: { map: N; across: N; down: N; under: N; tiling: N; shown: N; texels: N; adjust: AdjustUniforms };
  /** A Relief over that Texture or Image Fill. */
  relief?: ReliefUniforms;
  /** The object a Lift reads its height from (each.ts `liftmap`), painted by the view. */
  liftMap?: N;
  /** The distance grid an Attractor › Towards Outline reads (each.ts `attractfield`). */
  attractMap?: N;
}

export function batchUniforms(program: EachProgram, warps: readonly string[] = [], tints: readonly string[] = [], fields: readonly string[] = [], textured = false, pictured = false, relief: ReliefKind = '', pre: readonly string[] = [], graded = false): BatchUniforms {
  return {
    ...(relief ? { relief: reliefUniforms(relief) } : {}),
    ...(warps.includes('liftmap') ? { liftMap: texture(new Picture()) } : {}),
    ...(warps.includes('attractfield') ? { attractMap: texture(new Picture()) } : {}),
    ...(textured ? { texture: textureUniforms() } : {}),
    ...(graded ? { gradient: gradientUniforms() } : {}),
    ...(pictured ? { picture: { map: texture(new Picture()), across: uniform(new Vector3(1, 0, 0)), down: uniform(new Vector3(0, 1, 0)), under: uniform(new Vector4()), tiling: uniform(0), shown: uniform(0), texels: uniform(new Vector2(1, 1)), adjust: adjustUniforms() } } : {}),
    frame: Array.from({ length: program.formulas.slots }, () => uniform(0)),
    depth: uniform(0),
    layers: uniform(1),
    space: { rows: [uniform(new Vector4()), uniform(new Vector4()), uniform(new Vector4())], centre: uniform(new Vector2()), distance: uniform(1), slice: uniform(new Vector2()), tone: uniform(new Vector2()), between: uniform(new Vector2(-1e9, 1e9)) },
    stride: uniform(1),
    fillOpacity: uniform(1),
    strokeOpacity: uniform(1),
    width: uniform(1),
    scale: uniform(1),
    stretch: (program.steps.find((step) => step.type === 'stretch')?.parts ?? []).map(() => uniform(1)),
    warps: warps.map(() => Array.from({ length: 8 }, () => uniform(0))),
    pre: pre.map(() => Array.from({ length: 8 }, () => uniform(0))),
    tints: tints.map(() => Array.from({ length: 4 }, () => uniform(0))),
    fields: fields.map(() => ({ radius: uniform(1), count: uniform(0), at: Array.from({ length: MAX_FIELD_POINTS }, () => uniform(new Vector2())), rgb: Array.from({ length: MAX_FIELD_POINTS }, () => uniform(new Vector3())) })),
    rigid: uniform(new Vector3()),
  };
}

/** How far apart in depth two copies drawn together are. */
export const DEPTH_STEP = 1e-3;

type M6 = [N, N, N, N, N, N];
/** a · b for 2D matrices [a b c d e f] (b first). */
const compose = (a: M6, b: M6): M6 => [
  a[0].mul(b[0]).add(a[2].mul(b[1])),
  a[1].mul(b[0]).add(a[3].mul(b[1])),
  a[0].mul(b[2]).add(a[2].mul(b[3])),
  a[1].mul(b[2]).add(a[3].mul(b[3])),
  a[0].mul(b[4]).add(a[2].mul(b[5])).add(a[4]),
  a[1].mul(b[4]).add(a[3].mul(b[5])).add(a[5]),
].map((n) => n.toVar()) as M6;
const scaleOf = (m: M6): N => sqrt(abs(m[0].mul(m[3]).sub(m[1].mul(m[2]))));

/**
 * A warp of the whole drawing, after its copies are placed (the engine's deformers that follow an Each or a Clone,
 * left to the GPU: each.ts Warp). `u`: its numbers (eight at most).
 * - spherize (modifiers/spherize.ts): centre x and y, radius, strength (signed). Inside the circle a point goes
 *   out (or in) along its radius by the engine's profile; the edge stays.
 * - twist (twist.ts): centre x and y, radius, angle (radians). Turned about the centre, most at it, nothing at the edge.
 * - tunnel (tunnel.ts): centre x and y, radius, radians per px across, middle x and y (moved by shift), turn
 *   (radians), the drawing's height for disc or 0 (tunnelValues).
 * - cylinder (cylinder.ts): centre x and y, the cylinder's radius, its turn (radians), perspective.
 * - wave (wave.ts): amplitude, 2π / wavelength, direction and phase (radians). Moved across the direction.
 * - bend (bend.ts): centre x and y, the bend's radius, 1 along x or 0 along y.
 * - ripple (ripple.ts): amplitude, 2π / wavelength, phase (radians), decay per unit of distance, centre x and y.
 * - noise (noise.ts): amount, frequency (1 / px), evolution, the box's x and y, and its two rows of the noise tables
 *   (the painter's: each.ts gives the seed).
 * - taper (taper.ts): where its axis starts, 1 / its length, amount, the curve's exponent (1: none), the centre
 *   across it, 1 along y or 0 along x.
 * - shear (shear.ts): the tangents of both angles, centre x and y.
 * - compress (compress.ts): where the squeezed axis starts and its length, where the other starts and 1 / its
 *   length, start, end, the profile's power (negative: the other way), 1 along x or 0 along y.
 * - perspective (perspective.ts): a b c d e f g h of the map x' = (ax + by + c) / (gx + hy + 1), y' likewise with d e f.
 */
/**
 * The warps one after another, with Keep Bounds' brackets: at `keep` the point is held, and at `keepend` it goes
 * only part of the way the warps between took it, by its weight in the box (each.ts `warpAll` on the CPU).
 */
export function warpedAll(kinds: readonly string[], us: N[][], x: N, y: N, tables?: NoiseTables, liftMap?: N, attractMap?: N, pivot?: [N, N]): [N, N] {
  let p: [N, N] = [x, y];
  const held: { at: [N, N]; u: N[]; more?: N[] }[] = [];
  let skip = -1;
  kinds.forEach((kind, i) => {
    if (i <= skip) return;
    if (kind === 'whole') {
      // Moved whole (each.ts warpAll): by where the copy's centre, moved by what came before, goes.
      const end = wholeEnd(kinds.map((type) => ({ type })), i);
      const at = pivot ? warpedAll(kinds.slice(0, i), us.slice(0, i), pivot[0], pivot[1], tables, liftMap, attractMap) : p;
      const ax: N = at[0].toVar(), ay: N = at[1].toVar();
      const to = warpedAll(kinds.slice(i + 1, end), us.slice(i + 1, end), ax, ay, tables, liftMap, attractMap);
      p = [p[0].add(to[0].sub(ax)).toVar(), p[1].add(to[1].sub(ay)).toVar()];
      skip = end;
      return;
    }
    if (kind === 'wholeend') return;
    if (kind === 'foldlight' || kind === 'foldwave' || kind === 'liftview' || kind === 'liftmap' || kind === 'liftlight' || kind === 'weighmore') return;
    if (kind === 'fold') { p = folded(us[i]!, us[i + 1]!, p[0], p[1]); return; }
    if (kind === 'attractfield') { if (attractMap) p = attractedBy(us[i]!, attractMap, p[0], p[1]); return; }
    if (kind === 'lift' && tables) { p = lifted(us[i]!, us[i + 1]!, p[0], p[1], tables, kinds[i + 2] === 'liftmap' && liftMap ? { u: us[i + 2]!, map: liftMap } : undefined); return; }
    if (kind === 'keep') held.push({ at: p, u: us[i]! });
    else if (kind === 'weigh') held.push({ at: p, u: us[i]!, more: us[i + 1] });
    else if (kind === 'keepend') {
      const from = held.pop();
      if (from) p = from.more ? fieldFaded(from.u, from.more, from.at, p) : keepFaded(from.u, from.at, p);
    } else p = warped(kind, us[i]!, p[0], p[1], tables);
  });
  return p;
}

/**
 * Attractor › Towards Outline (attractor.ts outlinePoint): `u` the distance grid's corner, cell, columns, rows, reach
 * and strength (negative: repel); `map` the grid as a texture.
 */
function attractedBy(u: N[], map: N, x: N, y: N): [N, N] {
  const size: N = vec2(u[3]!, u[4]!);
  const far: N = u[5]!.mul(1.5);
  const at = (px: N, py: N): N => {
    const g: N = vec2(px.sub(u[0]!), py.sub(u[1]!)).div(u[2]!);
    const inside: N = step(0, g.x).mul(step(0, g.y)).mul(step(g.x, size.x.sub(1))).mul(step(g.y, size.y.sub(1)));
    return mix(far, map.sample(g.add(0.5).div(size)).level(0).r, inside);
  };
  const d: N = at(x, y).toVar(), e: N = u[2]!;
  const ox: N = x.add(e.mul(0.13)).toVar(), oy: N = y.add(e.mul(0.29)).toVar();
  const nx: N = at(ox.add(e), oy).sub(at(ox.sub(e), oy)).toVar(), ny: N = at(ox, oy.add(e)).sub(at(ox, oy.sub(e))).toVar();
  const len: N = max(length(vec2(nx, ny)), float(1e-9)).toVar();
  const fallOf = (t: N): N => { const k: N = clamp(float(1).sub(t.div(u[5]!)), 0, 1); return k.mul(k).mul(float(3).sub(k.mul(2))); };
  const push: N = u[6]!.mul(u[5]!.mul(fallOf(max(d, float(0)))).sub(min(d, float(0))));
  const pull: N = sign(d).mul(min(u[6]!.mul(u[5]!).mul(fallOf(abs(d))), abs(d)));
  const m: N = select(u[6]!.lessThan(0), push, pull).mul(step(1e-6, length(vec2(nx, ny)))).toVar();
  return [x.sub(nx.div(len).mul(m)).toVar(), y.sub(ny.div(len).mul(m)).toVar()];
}

/** From `a` towards `b` by the weight of `a` in a Field › Points (`u`, `m`: each.ts `fieldBy`). */
function fieldFaded(u: N[], m: N[], a: [N, N], b: [N, N]): [N, N] {
  const dx: N = a[0].sub(u[1]!).toVar(), dy: N = a[1].sub(u[2]!).toVar();
  const along: N = dx.mul(u[3]!).add(dy.mul(u[4]!)).toVar(), across: N = dy.mul(u[3]!).sub(dx.mul(u[4]!));
  const lx: N = along.div(u[5]!).toVar(), ly: N = across.div(u[6]!).toVar();
  const round: N = length(vec2(lx, ly)), square: N = max(abs(lx), abs(ly)), plane: N = max(along, float(0)).div(u[7]!);
  const d: N = select(u[0]!.greaterThan(1.5), square, select(u[0]!.greaterThan(0.5), plane, round));
  const t: N = clamp(float(1).sub(d).div(max(float(1).sub(m[0]!), float(1e-6))), 0, 1).toVar();
  const shaped: N = mix(t.mul(t).mul(float(3).sub(t.mul(2))), t, m[3]!);
  const w: N = clamp(mix(shaped, float(1).sub(shaped), m[1]!).mul(m[2]!), 0, 1).toVar();
  return [a[0].add(b[0].sub(a[0]).mul(w)).toVar(), a[1].add(b[1].sub(a[1]).mul(w)).toVar()];
}

/** From `a` towards `b` by the weight of `a` in the box `u` (x, y, width, height, softness): keepbounds.ts. */
function keepFaded(u: N[], a: [N, N], b: [N, N]): [N, N] {
  const soft = max(u[4]!, float(0.01));
  const across = (v: N, from: N, size: N) => smoothstep(float(0), soft, float(1).sub(abs(v.sub(from).mul(2).div(max(size, float(1e-9))).sub(1))));
  const w = across(a[0], u[0]!, u[2]!).mul(across(a[1], u[1]!, u[3]!)).toVar();
  return [a[0].add(b[0].sub(a[0]).mul(w)).toVar(), a[1].add(b[1].sub(a[1]).mul(w)).toVar()];
}

/**
 * How far along the sheet `s` (across a Fold's pleats, from its origin) is seen (fold.ts foldAlong): `u` the
 * fold's values, `w` its wave's terms.
 */
function foldAlong(u: N[], w: N[], s: N): N {
  const k: N = max(u[3]!, float(1e-6)), phase: N = u[4]!;
  let wave: N = float(0);
  for (let n = 1; n <= 3; n++) wave = wave.add(w[n]!.mul(sin(k.mul(s).add(phase).mul(2 * n)).sub(sin(phase.mul(2 * n)))).div(k.mul(n)));
  return select(u[5]!.greaterThan(0.5), s, s.add(wave)).mul(u[7]!).toVar();
}
/** Where a Fold puts a point (fold.ts foldPoint): towards its origin across the pleats. */
function folded(u: N[], w: N[], x: N, y: N): [N, N] {
  const c: N = cos(u[2]!).toVar(), s: N = sin(u[2]!).toVar(), dx: N = x.sub(u[0]!).toVar(), dy: N = y.sub(u[1]!).toVar();
  const along: N = dx.mul(c).add(dy.mul(s)), side: N = dy.mul(c).sub(dx.mul(s)).toVar();
  const t: N = foldAlong(u, w, along);
  // Perspective (fold.ts foldNear): the crests, nearer, seen taller; the creases shorter.
  const turn: N = max(u[3]!, float(1e-6)).mul(along).add(u[4]!);
  const at: N = turn.sub(floor(turn.div(2 * Math.PI)).mul(2 * Math.PI)).toVar();
  const height: N = select(u[5]!.greaterThan(0.5), abs(at.sub(Math.PI)).mul(2 / Math.PI).sub(1), cos(at));
  const seen: N = side.div(float(1).sub(w[4]!.mul(height)));
  return [u[0]!.add(t.mul(c)).sub(seen.mul(s)).toVar(), u[1]!.add(t.mul(s)).add(seen.mul(c)).toVar()];
}

/**
 * Where a Lift puts a point (engine's lift.ts liftPoint): raised by layered noise (`u`: height px, frequency,
 * evolution, the box's corner, the tables' row, octaves, how much of the noise) and seen tilted (`w`: centre, tilt,
 * turn, perspective, size); with `from`, over another object's brightness (its box, how much of its texture it
 * takes, 1 once painted: each.ts `liftmap`), read in the vertex stage from a coarser level.
 */
/** A Lift's height at a point (lift.ts liftPoint's `z`), from its noise and its object. */
function liftZ(u: N[], w: N[], x: N, y: N, tables: NoiseTables, from?: { u: N[]; map: N }): N {
  const noise = noiseNode(tables);
  const a = x.sub(u[3]!).mul(u[1]!).add(u[2]!).toVar(), b = y.sub(u[4]!).mul(u[1]!).toVar();
  let sum: N = float(0), total: N = float(0);
  for (let k = 0, weight = 1, f = 1; k < 4; k++, weight *= 0.5, f *= 2) {
    const on: N = select(float(k).lessThan(u[6]!), float(weight), float(0));
    sum = sum.add(noise(a.mul(f).add(k * 17.3), b.mul(f).add(k * 31.7), u[5]!).mul(on));
    total = total.add(on);
  }
  let ground: N = float(0);
  if (from) {
    // Softness (m7, px): the height read around the point as lift.ts `softened` does, tap by tap.
    const m = from.u, w0: N = max(m[2]!, float(1e-6)), h0: N = max(m[3]!, float(1e-6));
    // (Each tap reads the map already averaged over about half the softness: the taps join into a smooth slope, with no terraces.)
    const across: N = float((textureSize as (...a: unknown[]) => N)(from.map, int(0)).x).mul(from.u[4]!).div(w0);
    const blur: N = clamp(log2(max(m[7]!.mul(across).mul(0.5), float(1))), 1, 9).toVar();
    const tap = (dx: number, dy: number): N => {
      const at: N = vec2(x.add(m[7]!.mul(dx)).sub(m[0]!).div(w0), y.add(m[7]!.mul(dy)).sub(m[1]!).div(h0)).toVar();
      const inside: N = step(0, at.x).mul(step(at.x, 1)).mul(step(0, at.y)).mul(step(at.y, 1));
      return dot(from.map.sample(clamp(at, 0, 1).mul(vec2(m[4]!, m[5]!))).level(blur).rgb, vec3(0.2126, 0.7152, 0.0722)).mul(inside);
    };
    let soft: N = float(0);
    for (const [dx, dy, wt] of LIFT_TAPS) soft = soft.add(tap(dx, dy).mul(wt));
    // Edge (the view's w6, lift.ts `toEdge`): the slope wholly outside the outline (1) or inside it (−1), with Softness.
    const h: N = soft.div(LIFT_TAPS.reduce((t, [, , wt]) => t + wt, 0)).toVar();
    const moved: N = select(w[6]!.greaterThan(0.5), min(h.mul(2), float(1)), select(w[6]!.lessThan(-0.5), max(h.mul(2).sub(1), float(0)), h));
    ground = select(m[7]!.greaterThan(0), moved, h).mul(m[6]!);
  }
  return u[0]!.mul(ground.add(sum.div(max(total, float(1e-6))).mul(u[7]!))).toVar();
}

/** A Lift's point seen tilted: where it shows, and how near it comes (towards the viewer, px). */
function liftSeen(w: N[], x: N, y: N, z: N): [N, N, N] {
  const ct: N = cos(w[3]!).toVar(), st: N = sin(w[3]!).toVar(), dx: N = x.sub(w[0]!).toVar(), dy: N = y.sub(w[1]!).toVar();
  const along: N = dx.mul(ct).add(dy.mul(st)).toVar(), across: N = dy.mul(ct).sub(dx.mul(st)).toVar();
  const c: N = cos(w[2]!).toVar(), s: N = sin(w[2]!).toVar();
  const seen: N = across.mul(c).sub(z.mul(s)).toVar(), near: N = across.mul(s).add(z.mul(c)).toVar();
  const k: N = float(1).div(max(float(0.1), float(1).sub(w[4]!.mul(near).div(max(w[5]!, float(1e-6)))))).toVar();
  const pu: N = along.mul(k).toVar(), pw: N = seen.mul(k).toVar();
  return [w[0]!.add(pu.mul(ct)).sub(pw.mul(st)).toVar(), w[1]!.add(pu.mul(st)).add(pw.mul(ct)).toVar(), near];
}


function lifted(u: N[], w: N[], x: N, y: N, tables: NoiseTables, from?: { u: N[]; map: N }): [N, N] {
  const [px, py] = liftSeen(w, x, y, liftZ(u, w, x, y, tables, from));
  return [px, py];
}

/** How near the first Lift of these warps brings a point (px towards the viewer; 0 with none): its depth in the drawing. */
export function liftNear(kinds: readonly string[], us: N[][], x: N, y: N, tables: NoiseTables, liftMap?: N, attractMap?: N): N | null {
  const i = kinds.indexOf('lift');
  if (i < 0) return null;
  const [bx, by] = warpedAll(kinds.slice(0, i), us.slice(0, i), x, y, tables, liftMap, attractMap);
  const from = kinds[i + 2] === 'liftmap' && liftMap ? { u: us[i + 2]!, map: liftMap } : undefined;
  return liftSeen(us[i + 1]!, bx, by, liftZ(us[i]!, us[i + 1]!, bx, by, tables, from))[2];
}

export function warped(kind: string, u: N[], x: N, y: N, tables?: NoiseTables): [N, N] {
  if (kind === 'noise' && tables) {
    const noise = layeredNoiseNode(tables, u[7]!);
    const a = x.sub(u[3]!).mul(u[1]!).add(u[2]!).toVar(), b = y.sub(u[4]!).mul(u[1]!).toVar();
    return [x.add(noise(a, b, u[5]!).mul(u[0]!)).toVar(), y.add(noise(a, b.add(u[2]!), u[6]!).mul(u[0]!)).toVar()];
  }
  if (kind === 'spherize') {
    const dx = x.sub(u[0]).toVar(), dy = y.sub(u[1]).toVar();
    const r = length(vec2(dx, dy)).toVar();
    const d = min(r.div(max(u[2], float(1e-9))), float(1)).toVar();
    const k = min(abs(u[3]), float(1)), power = max(abs(u[3]), float(1));
    const bulge = select(u[3].greaterThan(0), sin(d.mul(Math.PI / 2)), float(1).sub(cos(d.mul(Math.PI / 2))));
    // (Past 100 %: the profile raised to the strength, away from the edge or from the centre.)
    const base = d.add(bulge.sub(d).mul(k)).clamp(0, 1).toVar();
    const lens = select(u[3].greaterThan(0), float(1).sub(float(1).sub(base).pow(power)), base.pow(power));
    const f = lens.mul(u[2]).div(max(r, float(1e-9)));
    const by = select(r.lessThan(u[2]).and(r.greaterThan(0)), f, float(1)).toVar();
    return [u[0].add(dx.mul(by)).toVar(), u[1].add(dy.mul(by)).toVar()];
  }
  if (kind === 'twist') {
    const dx = x.sub(u[0]).toVar(), dy = y.sub(u[1]).toVar();
    const t = max(float(1).sub(length(vec2(dx, dy)).div(max(u[2], float(1e-9)))), float(0)).toVar();
    const th = u[3].mul(t).mul(t).mul(float(3).sub(t.mul(2))).toVar();
    const c = cos(th).toVar(), s = sin(th).toVar();
    return [u[0].add(dx.mul(c)).sub(dy.mul(s)).toVar(), u[1].add(dx.mul(s)).add(dy.mul(c)).toVar()];
  }
  if (kind === 'tunnel') {
    // (modifiers/tunnel.ts tunnelPoint: around across, in down; Disc evenly, Tunnel ever faster.)
    const theta = u[6]!.add(u[3]!.mul(x.sub(u[4]!))).sub(Math.PI / 2).toVar();
    const down = y.sub(u[5]!).toVar();
    const r = select(u[7]!.greaterThan(0), u[2]!.mul(max(float(0.5).sub(down.div(max(u[7]!, float(1e-6)))), float(0))), u[2]!.mul(exp(u[3]!.mul(down).negate()))).toVar();
    return [u[0]!.add(r.mul(cos(theta))).toVar(), u[1]!.add(r.mul(sin(theta))).toVar()];
  }
  if (kind === 'cylinder') {
    const theta = x.sub(u[0]).div(u[2]).add(u[3]).toVar();
    // (1 in front, −1 behind: what is behind is drawn smaller.)
    const k = float(1).add(u[4].mul(cos(theta).sub(1)).mul(0.5)).toVar();
    return [u[0].add(u[2].mul(sin(theta)).mul(k)).toVar(), u[1].add(y.sub(u[1]).mul(k)).toVar()];
  }
  if (kind === 'wave') {
    const ux = cos(u[2]).toVar(), uy = sin(u[2]).toVar();
    const off = u[0].mul(sin(x.mul(ux).add(y.mul(uy)).mul(u[1]).add(u[3]))).toVar();
    return [x.sub(uy.mul(off)).toVar(), y.add(ux.mul(off)).toVar()];
  }
  if (kind === 'bend') {
    const along = u[3].greaterThan(0.5);
    // Along the axis and across it.
    const a = select(along, x.sub(u[0]), y.sub(u[1])).toVar(), v = select(along, y.sub(u[1]), u[0].sub(x)).toVar();
    const phi = a.div(u[2]).toVar(), r = u[2].sub(v).toVar();
    const na = r.mul(sin(phi)).toVar(), nv = u[2].sub(r.mul(cos(phi))).toVar();
    return [select(along, u[0].add(na), u[0].sub(nv)).toVar(), select(along, u[1].add(nv), u[1].add(na)).toVar()];
  }
  if (kind === 'attract') {
    // Towards (u0, u1) by strength u3 × reach u2, fading smoothly to nothing at the reach, never past it (attractor.ts).
    const dx = u[0].sub(x).toVar(), dy = u[1].sub(y).toVar(), d = length(vec2(dx, dy)).toVar();
    const t = clamp(float(1).sub(d.div(u[2])), 0, 1).toVar();
    const m = min(u[3].mul(u[2]).mul(t.mul(t).mul(float(3).sub(t.mul(2)))), d).div(max(d, float(1e-9))).toVar();
    return [x.add(dx.mul(m)).toVar(), y.add(dy.mul(m)).toVar()];
  }
  if (kind === 'ripple') {
    const dx = x.sub(u[4]).toVar(), dy = y.sub(u[5]).toVar();
    const r = length(vec2(dx, dy)).toVar();
    const off = u[0].mul(sin(r.mul(u[1]).sub(u[2]))).mul(exp(r.mul(u[3]).negate())).div(max(r, float(1e-9))).toVar();
    return [x.add(dx.mul(off)).toVar(), y.add(dy.mul(off)).toVar()];
  }
  if (kind === 'taper') {
    const upright = u[5].greaterThan(0.5);
    const t = select(upright, y, x).sub(u[0]).mul(u[1]).toVar();
    const shaped = select(abs(u[3].sub(1)).lessThan(1e-6), t, pow(max(t, float(0)), u[3]));
    const f = max(float(1).sub(u[2].mul(shaped)), float(0)).toVar();
    return [select(upright, u[4].add(x.sub(u[4]).mul(f)), x).toVar(), select(upright, y, u[4].add(y.sub(u[4]).mul(f))).toVar()];
  }
  if (kind === 'shear') return [x.add(u[0].mul(y.sub(u[3]))).toVar(), y.add(u[1].mul(x.sub(u[2]))).toVar()];
  if (kind === 'compress') {
    const along = u[7].greaterThan(0.5);
    // t: place across the squeezed axis; s: along the other one (where the centre goes from start to end).
    const t = select(along, x, y).sub(u[0]).div(u[1]).toVar();
    const s = clamp(select(along, y, x).sub(u[2]).mul(u[3]), 0, 1);
    const c = clamp(u[4].add(u[5].sub(u[4]).mul(s)), 0, 1).toVar();
    const k = abs(u[6]);
    const profile = (v: N): N => { const w = clamp(v, 0, 1).toVar(); return select(u[6].greaterThan(0), pow(w, k), float(1).sub(pow(float(1).sub(w), k))); };
    const side = float(1).sub(c).toVar();
    const above = select(side.greaterThan(0), c.add(profile(t.sub(c).div(max(side, float(1e-9)))).mul(side)), t);
    const below = select(c.greaterThan(0), c.sub(profile(c.sub(t).div(max(c, float(1e-9)))).mul(c)), t);
    const t2 = select(t.greaterThan(0).and(t.lessThan(1)), select(t.greaterThanEqual(c), above, below), t).toVar();
    const moved = u[0].add(t2.mul(u[1])).toVar();
    return [select(along, moved, x).toVar(), select(along, y, moved).toVar()];
  }
  if (kind === 'perspective') {
    const den = u[6].mul(x).add(u[7].mul(y)).add(1).toVar();
    return [u[0].mul(x).add(u[1].mul(y)).add(u[2]).div(den).toVar(), u[3].mul(x).add(u[4].mul(y)).add(u[5]).div(den).toVar()];
  }
  return [x, y];
}

/**
 * A colour pushed towards another, as the engine's Tint does it (color.ts mixColor): mixed in OKLCH with the hue
 * along the short way, a grey taking the other's hue, and the chroma lowered until the result fits in sRGB.
 * `u`: the other colour's lightness, chroma and hue (radians), and how much (0–1).
 */
const lin = (v: N): N => select(v.lessThanEqual(0.04045), v.div(12.92), pow(v.add(0.055).div(1.055), float(2.4)));

/**
 * A colour by how near the copy is to some points, as the engine's Color › Field (modifiers/color.ts): each point
 * weighs 1 at its place and nothing a radius away, the colour is the points' by their weights, and as much of it
 * as the nearest one's weight is mixed in (as a Tint: `tinted`). `at`: where the copy is.
 */
function fielded(c: N, u: BatchUniforms['fields'][number], at: N, share: N): N {
  const sum: N = vec3(0, 0, 0).toVar(), total: N = float(0).toVar(), most: N = float(0).toVar();
  u.at.forEach((point, k) => {
    const w: N = select(u.count.greaterThan(k + 0.5), max(float(1).sub(length(point.sub(at)).div(u.radius)), float(0)), float(0)).toVar();
    sum.addAssign(u.rgb[k].mul(w));
    total.addAssign(w);
    most.assign(max(most, w));
  });
  const to: N = sum.div(max(total, float(1e-9))).toVar();
  // The colour it gives as OKLCH (a grey has no hue to ask for).
  const R = lin(to.x).toVar(), G = lin(to.y).toVar(), B = lin(to.z).toVar();
  const l = cbrt(R.mul(0.4122214708).add(G.mul(0.5363325363)).add(B.mul(0.0514459929))).toVar();
  const m = cbrt(R.mul(0.2119034982).add(G.mul(0.6806995451)).add(B.mul(0.1073969566))).toVar();
  const s = cbrt(R.mul(0.0883024619).add(G.mul(0.2817188376)).add(B.mul(0.6299787005))).toVar();
  const L = l.mul(0.2104542553).add(m.mul(0.793617785)).sub(s.mul(0.0040720468)).toVar();
  const A = l.mul(1.9779984951).sub(m.mul(2.428592205)).add(s.mul(0.4505937099)).toVar();
  const Bb = l.mul(0.0259040371).add(m.mul(0.7827717662)).sub(s.mul(0.808675766)).toVar();
  const C = length(vec2(A, Bb)).toVar();
  const h = select(C.lessThan(1e-6), float(0), atan(Bb, A)).toVar();
  return tinted(c, [L, C, h], most.mul(share).toVar());
}

function tinted(c: N, u: N[], t: N): N {
  const gam = (v: N): N => select(v.lessThanEqual(0.0031308), v.mul(12.92), pow(v, float(1 / 2.4)).mul(1.055).sub(0.055));
  const R = lin(c.x).toVar(), G = lin(c.y).toVar(), B = lin(c.z).toVar();
  const l = cbrt(R.mul(0.4122214708).add(G.mul(0.5363325363)).add(B.mul(0.0514459929))).toVar();
  const m = cbrt(R.mul(0.2119034982).add(G.mul(0.6806995451)).add(B.mul(0.1073969566))).toVar();
  const s = cbrt(R.mul(0.0883024619).add(G.mul(0.2817188376)).add(B.mul(0.6299787005))).toVar();
  const La = l.mul(0.2104542553).add(m.mul(0.793617785)).sub(s.mul(0.0040720468)).toVar();
  const Aa = l.mul(1.9779984951).sub(m.mul(2.428592205)).add(s.mul(0.4505937099)).toVar();
  const Ba = l.mul(0.0259040371).add(m.mul(0.7827717662)).sub(s.mul(0.808675766)).toVar();
  const GRAY = 0.02;
  const Ca = length(vec2(Aa, Ba)).toVar();
  const ha = select(Ca.lessThan(GRAY), u[2], atan(Ba, Aa)).toVar();
  const hb = select(u[1].lessThan(GRAY), ha, u[2]);
  const d0 = hb.sub(ha).toVar();
  const d1 = select(d0.greaterThan(Math.PI), d0.sub(2 * Math.PI), d0).toVar();
  const dh = select(d1.lessThan(-Math.PI), d1.add(2 * Math.PI), d1);
  const L = mix(La, u[0], t).toVar(), C = mix(Ca, u[1], t).toVar(), h = ha.add(dh.mul(t)).toVar();
  const ch = cos(h).toVar(), sh = sin(h).toVar();
  const linear = (chroma: N): N => {
    const a = chroma.mul(ch), b = chroma.mul(sh);
    const l3 = L.add(a.mul(0.3963377774)).add(b.mul(0.2158037573)).toVar(), m3 = L.sub(a.mul(0.1055613458)).sub(b.mul(0.0638541728)).toVar(), s3 = L.sub(a.mul(0.0894841775)).sub(b.mul(1.291485548)).toVar();
    const lc = l3.mul(l3).mul(l3), mc = m3.mul(m3).mul(m3), sc = s3.mul(s3).mul(s3);
    return vec3(
      lc.mul(4.0767416621).sub(mc.mul(3.3077115913)).add(sc.mul(0.2309699292)),
      lc.mul(-1.2684380046).add(mc.mul(2.6097574011)).sub(sc.mul(0.3413193965)),
      lc.mul(-0.0041960863).sub(mc.mul(0.7034186147)).add(sc.mul(1.707614701)),
    ).toVar();
  };
  const fits = (v: N): N => min(min(v.x, v.y), v.z).greaterThanEqual(-1e-4).and(max(max(v.x, v.y), v.z).lessThanEqual(1 + 1e-4));
  // Out of sRGB: the most chroma that fits, halving the range a few times.
  let lo: N = float(0).toVar(), hi: N = C;
  for (let i = 0; i < 12; i++) {
    const mid = lo.add(hi).mul(0.5).toVar(), ok = fits(linear(mid));
    lo = select(ok, mid, lo).toVar();
    hi = select(ok, hi, mid).toVar();
  }
  const whole = linear(C);
  const out: N = select(fits(whole), whole, linear(lo)).clamp(0, 1).toVar();
  return select(t.lessThanEqual(0), c, vec3(gam(out.x), gam(out.y), gam(out.z)));
}

/**
 * The position, colour and opacity nodes of an Each's copies, for a geometry made by meshes.ts copyGeometry: the
 * fill's vertices as they are, the stroke's pushed as wide as each copy needs.
 */
export function batchNodes(program: EachProgram, buffer: InstancedInterleavedBuffer, uniforms: BatchUniforms, tables: NoiseTables, warps: readonly string[] = [], tints: readonly string[] = [], flock: { state: N; home: N; orient: N; settle?: N; turn?: boolean; deep?: boolean; /** In the order they come even with Depth (they add up as light). */ unsorted?: boolean; /** Painted in how blurred they are (Depth of field). */ toned?: boolean } | null = null, fields: readonly string[] = [], rigid = false, texture: (TextureLook & { mapping: 'local' | 'world'; stepped?: boolean }) | null = null, picture: 'local' | 'world' | null = null, pre: readonly string[] = [], graded = false, patchTables: NoiseTables = tables): { position: Node; color: Node; opacity: Node } {
  const { stride } = program;
  // A Swarm with Depth: where a copy is in front of the camera, and how near that is (1 / its distance).
  const inSpace = (p: N): N => { const q: N = vec4(p, 1), [a, b, c] = uniforms.space.rows; return vec3(dot(a, q), dot(b, q), dot(c, q)); };
  const nearOf = (z: N): N => float(1).div(max(uniforms.space.distance.sub(z), uniforms.space.distance.mul(0.05)));
  let nearness: N | null = null;
  // One attribute per four floats, however many times they are read (a draw has 16 at most).
  const slots = new Map<number, N>();
  const slot = (at: number): N => {
    let node = slots.get(at);
    if (!node) slots.set(at, (node = instancedBufferAttribute(buffer as never, 'vec4', stride, at)));
    return node;
  };
  const part = (at: number): N => slot(at - (at % 4))['xyzw'[at % 4]!];
  const nodes: FormulaNodes = {
    frame: (s) => uniforms.frame[s],
    column: (s) => part(COPY.columns + s),
    // A copy's centre is its box's: no floats of its own.
    element: (field) => (field === 'x' ? part(COPY.box).add(part(COPY.box + 2).mul(0.5)) : field === 'y' ? part(COPY.box + 1).add(part(COPY.box + 3).mul(0.5)) : part(elementSlot(field as Parameters<typeof elementSlot>[0]))),
  };
  if (program.patches.length) nodes.noise = noiseNode(patchTables);
  const value = (formula: Formula): N => formulaNode(formula, nodes);
  /** 0 on the fill's vertices, 1 on the stroke's. */
  const layer: N = (attribute('push', 'vec3') as N).z;

  // A Fold's light: where each point is before the deformers, for each pixel to find its pleat (see the light below).
  const shading = !rigid && (warps.includes('foldlight') || warps.includes('liftlight'));
  // (And a Relief's mirrors, which face as they did before the deformers bent the sheet they are on.)
  const mirrored = !!uniforms.relief && warps.length > 0 && !rigid;
  const mirrorX: N = mirrored ? varyingProperty('vec2', 'vMirrorX') : null, mirrorY: N = mirrored ? varyingProperty('vec2', 'vMirrorY') : null;
  const prePoint: N = shading ? varyingProperty('vec2', 'vFoldPre') : null;
  // A Fold of the drawing itself (before each copy is placed): the point on the drawing, and each such Fold's
  // across direction as the copy turns it (the light stays in the document).
  const preFolds = pre.flatMap((kind, i) => (kind === 'fold' && pre[i + 1] === 'foldwave' && pre[i + 2] === 'foldlight' ? [i] : []));
  const drawnPoint: N = preFolds.length ? varyingProperty('vec2', 'vFoldDrawn') : null;
  const preDirs: N[] = preFolds.map((i) => varyingProperty('vec2', `vFoldDir${i}`));
  const position = Fn(() => {
    const m0 = slot(COPY.matrix), m1 = slot(COPY.matrix + 4);
    const box: N = slot(COPY.box);
    let tilt: (EachStep & { type: 'project' }) | null = null;
    // Shape: the drawing stretched about its origin before anything else (see each.ts).
    let stretch: [N, N] | null = null;
    let before: M6 = [m0.x, m0.y, m0.z, m0.w, m1.x, m1.y];
    let after: M6 | null = null;
    let bend: { amount: N; scale: N; evolution: N; layers: N | 1 } | null = null;
    for (const step of program.steps) {
      if (step.type === 'transform') {
        const px = box.x.add(value(step.pivot[0]).mul(box.z)).toVar(), py = box.y.add(value(step.pivot[1]).mul(box.w)).toVar();
        const turn = value(step.rotation).mul(Math.PI / 180).toVar(), scale = value(step.scale).toVar();
        // (As the engine's Transform: scaled along the drawing's axes, turned, then moved.)
        const sx = step.even ? scale : scale.mul(value(step.scaleX)).toVar(), sy = step.even ? scale : scale.mul(value(step.scaleY)).toVar();
        const a = cos(turn).mul(sx).toVar(), b = sin(turn).mul(sx).toVar(), c = sin(turn).mul(sy).negate().toVar(), d = cos(turn).mul(sy).toVar();
        const t: M6 = [a, b, c, d, px.sub(a.mul(px)).sub(c.mul(py)).add(value(step.x)), py.sub(b.mul(px)).sub(d.mul(py)).add(value(step.y))];
        if (after) after = compose(t, after); else before = compose(t, before);
      } else if (step.type === 'project') {
        tilt = step;
        after = [float(1), float(0), float(0), float(1), float(0), float(0)];
      } else if (step.type === 'stretch') {
        let sx: N = float(1), sy: N = float(1);
        for (const [j, part] of step.parts.entries()) {
          const by = max(abs(value(part.value).mul(uniforms.stretch[j])), float(1e-6)).toVar();
          if (part.axis !== 'y') sx = sx.mul(by);
          if (part.axis !== 'x') sy = sy.mul(by);
        }
        stretch = [sx.toVar(), sy.toVar()];
      } else if (step.type === 'noise') {
        bend = { amount: value(step.amount), scale: value(step.scale), evolution: value(step.evolution).toVar(), layers: step.layers ? value(step.layers) : 1 };
        after = [float(1), float(0), float(0), float(1), float(0), float(0)];
      }
    }
    let closer: N = float(1), elsewhere: N | null = null;
    if (flock) {
      // Swarm (flock.ts): the copy turned the way it heads about its own centre, and taken to where it is now.
      const at: N = flock.state.toAttribute(), from: N = flock.home.toAttribute();
      let c: N = mix(float(1), at.z, flock.orient).toVar(), s: N = at.w.mul(flock.orient).toVar();
      let px: N = at.x, py: N = at.y;
      if (flock.settle) {
        // Arrange after it (each.ts Settle): that much of the way to its counterpart, turning as that one is.
        const to: N = flock.settle;
        px = mix(at.x, to.x, to.w).toVar(); py = mix(at.y, to.y, to.w).toVar();
        if (flock.turn) {
          const by: N = to.w.clamp(0, 1), tc: N = mix(c, cos(to.z), by).toVar(), ts: N = mix(s, sin(to.z), by).toVar();
          const long: N = max(length(vec2(tc, ts)), float(1e-6)).toVar();
          c = tc.div(long).toVar(); s = ts.div(long).toVar();
        }
      }
      if (flock.deep) {
        // With Depth: a card in space, turned the way it flies, seen as the camera sees it about its middle (a copy is
        // small: how the perspective changes there stands for all of it). Taken to its counterpart, it lies flat.
        const arrived: N = flock.settle ? (flock.settle as N).w.clamp(0, 1) : float(0);
        const up: N = from.w.mul(flock.orient).mul(float(1).sub(arrived)).toVar();
        const q: N = inSpace(vec3(px, py, from.z.mul(float(1).sub(arrived)))).toVar();
        const near: N = nearOf(q.z).toVar(), f: N = near.mul(uniforms.space.distance).toVar();
        const [ra, rb, rc] = uniforms.space.rows;
        const seen = (x: N, y: N, z: N): [N, N] => {
          const v: N = vec3(x, y, z).toVar(), d: N = vec3(dot(ra.xyz, v), dot(rb.xyz, v), dot(rc.xyz, v)).toVar();
          return [d.x.add(q.x.mul(d.z).mul(near)).mul(f).toVar(), d.y.add(q.y.mul(d.z).mul(near)).mul(f).toVar()];
        };
        const ahead = seen(c.mul(cos(up)), s.mul(cos(up)), sin(up)), aside = seen(s.negate(), c, float(0));
        closer = f;
        nearness = near;
        const high: N = from.z.mul(float(1).sub(arrived)).toVar();
        elsewhere = high.lessThan(uniforms.space.between.x).or(high.greaterThanEqual(uniforms.space.between.y));
        const cx: N = uniforms.space.centre.x.add(q.x.mul(f)), cy: N = uniforms.space.centre.y.add(q.y.mul(f));
        const t: M6 = [ahead[0], ahead[1], aside[0], aside[1], cx.sub(ahead[0].mul(from.x)).sub(aside[0].mul(from.y)), cy.sub(ahead[1].mul(from.x)).sub(aside[1].mul(from.y))];
        if (after) after = compose(t, after); else before = compose(t, before);
      } else {
      const t: M6 = [c, s, s.negate(), c, px.sub(c.mul(from.x)).add(s.mul(from.y)), py.sub(s.mul(from.x)).sub(c.mul(from.y))];
      if (after) after = compose(t, after); else before = compose(t, before);
      }
    }
    // The engine doesn't scale strokes with their shape: each copy's is made thinner by all that scales it.
    const scale = scaleOf(before).mul(after ? scaleOf(after) : 1).mul(uniforms.scale);
    const width = min(uniforms.width.mul(20), uniforms.width.mul(closer).div(max(float(1e-6), scale)));
    let centre = attribute('position', 'vec3') as N;
    const push = attribute('push', 'vec3') as N;
    if (pre.length) {
      // The drawing's own warps (a Fold before a Clone or an Echo): the outline's point moved before anything
      // else, the stroke pushed from it as before.
      if (drawnPoint) drawnPoint.assign(centre.xy);
      const [wx, wy] = warpedAll(pre, uniforms.pre, centre.x, centre.y);
      centre = vec3(wx, wy, centre.z).toVar();
      preFolds.forEach((i, k) => {
        const u = uniforms.pre[i]!, c: N = cos(u[2]!), s: N = sin(u[2]!);
        const dx: N = before[0].mul(c).add(before[2].mul(s)), dy: N = before[1].mul(c).add(before[3].mul(s));
        preDirs[k]!.assign(vec2(dx, dy).div(max(length(vec2(dx, dy)), float(1e-9))));
      });
    }
    let src: N;
    // (The outline's own point, without the stroke's push: what a warp moves.)
    const mid: N = stretch ? vec2(centre.x.mul(stretch[0]), centre.y.mul(stretch[1])) : centre;
    if (stretch) {
      // The outline stretched; the stroke still as wide all along it: pushed along the stretched outline's
      // normal (the old one, squeezed the other way), as far as before.
      const way: N = vec2(push.x.div(stretch[0]), push.y.div(stretch[1])).toVar();
      const far: N = length(push.xy).div(max(length(way), float(1e-9))).mul(width);
      src = vec2(centre.x.mul(stretch[0]).add(way.x.mul(far)), centre.y.mul(stretch[1]).add(way.y.mul(far))).toVar();
    } else src = centre.add(push.mul(width));
    const first = (src: N): [N, N] => [before[0].mul(src.x).add(before[2].mul(src.y)).add(before[4]).toVar(), before[1].mul(src.x).add(before[3].mul(src.y)).add(before[5]).toVar()];
    const rest = (x0: N, y0: N): [N, N] => {
    let x: N = x0, y: N = y0;
    if (bend && after) {
      // Noise, as the engine's (modifiers/noise.ts): on the copy's box, by its size.
      const noise = layeredNoiseNode(tables, bend.layers);
      const size = max(box.z, box.w).toVar();
      const frequency = bend.scale.div(max(size, float(1e-6))), amount = bend.amount.mul(size);
      const u = x.sub(box.x).mul(frequency).add(bend.evolution).toVar(), v = y.sub(box.y).mul(frequency).toVar();
      const dx = x.add(noise(u, v, m1.z).mul(amount)).toVar();
      const dy = y.add(noise(u, v.add(bend.evolution), m1.w).mul(amount)).toVar();
      x = after[0].mul(dx).add(after[2].mul(dy)).add(after[4]);
      y = after[1].mul(dx).add(after[3].mul(dy)).add(after[5]);
    }
    if (tilt && after) {
      // Transform 3D, as the engine's (modifiers/rotate3d.ts): scaled, turned about Z, X and Y, moved, then seen from `d` away.
      const px = box.x.add(value(tilt.pivot[0]).mul(box.z)).toVar(), py = box.y.add(value(tilt.pivot[1]).mul(box.w)).toVar();
      const d = value(tilt.perspective).mul(max(box.z, box.w)).toVar();
      const rx = value(tilt.rotateX).mul(Math.PI / 180).toVar(), ry = value(tilt.rotateY).mul(Math.PI / 180).toVar(), rz = value(tilt.rotateZ).mul(Math.PI / 180).toVar();
      const grown = value(tilt.scale).toVar(), x0 = x.sub(px).mul(grown).toVar(), y0 = y.sub(py).mul(grown).toVar();
      const x1 = x0.mul(cos(rz)).sub(y0.mul(sin(rz))).toVar(), y1 = x0.mul(sin(rz)).add(y0.mul(cos(rz))).toVar();
      const y2 = y1.mul(cos(rx)).toVar(), z2 = y1.mul(sin(rx)).toVar();
      const x3 = x1.mul(cos(ry)).add(z2.mul(sin(ry))).toVar(), z3 = z2.mul(cos(ry)).sub(x1.mul(sin(ry))).add(value(tilt.translateZ)).toVar();
      const f = d.div(max(d.sub(z3), d.mul(0.05))).toVar();
      const tx = px.add(x3.add(value(tilt.x)).mul(f)).toVar(), ty = py.add(y2.add(value(tilt.y)).mul(f)).toVar();
      x = after[0].mul(tx).add(after[2].mul(ty)).add(after[4]);
      y = after[1].mul(tx).add(after[3].mul(ty)).add(after[5]);
    }
    return [x, y];
    };
    const place = (src: N): [N, N] => rest(...first(src));
    let x: N, y: N;
    // Where the outline's own point goes, when it is already known (what a warp moves).
    let centred: [N, N] | null = null;
    const uneven = program.steps.some((step) => step.type === 'transform' && !step.even);
    if (tilt || uneven || bend) {
      // A copy tilted, bent by Noise or stretched more one way than the other: its stroke stays as wide all along it (the engine
      // strokes the outline as it ends up). The outline's point is placed, and the stroke's pushed from it as far
      // as it is wide, across the outline as placed: the push, which is across it, turns as what is across does.
      const edge = (wx: N, wy: N, det: N, wide: N): [N, N] => {
        const side = select(det.lessThan(0), float(-1), float(1));
        // (A copy that shrinks to nothing takes its stroke with it, as the others do.)
        const far = length(push.xy).mul(min(wide, uniforms.width.mul(20).mul(sqrt(abs(det))))).mul(side).div(max(length(vec2(wx, wy)), float(1e-12)));
        return [wx.mul(far), wy.mul(far)];
      };
      const sx: N = stretch ? stretch[0] : float(1), sy: N = stretch ? stretch[1] : float(1);
      if (tilt || bend) {
        // How that turns things there, measured a short step away along each axis of the drawing.
        const step = max(box.z, box.w).mul(2e-3).div(max(scaleOf(before).mul(max(sx, sy)), float(1e-6))).toVar();
        const at = place(mid), alongX = place(vec2(mid.x.add(step), mid.y)), alongY = place(vec2(mid.x, mid.y.add(step)));
        const cx: N = at[0].toVar(), cy: N = at[1].toVar();
        const jxx = alongX[0].sub(cx).div(step).toVar(), jxy = alongX[1].sub(cy).div(step).toVar(), jyx = alongY[0].sub(cx).div(step).toVar(), jyy = alongY[1].sub(cy).div(step).toVar();
        const off = edge(jyy.mul(push.x).sub(jxy.mul(push.y)), jxx.mul(push.y).sub(jyx.mul(push.x)), jxx.mul(jyy).sub(jyx.mul(jxy)), uniforms.width.div(max(float(1e-6), uniforms.scale)));
        centred = [cx, cy];
        x = cx.add(off[0]);
        y = cy.add(off[1]);
      } else {
        // The copy's matrix says it; what comes after it (Noise) takes the stroke along as it does the rest.
        const jxx = before[0].mul(sx), jxy = before[1].mul(sx), jyx = before[2].mul(sy), jyy = before[3].mul(sy);
        const at = first(mid);
        const off = edge(jyy.mul(push.x).sub(jxy.mul(push.y)), jxx.mul(push.y).sub(jyx.mul(push.x)), jxx.mul(jyy).sub(jyx.mul(jxy)), uniforms.width.div(max(float(1e-6), (after ? scaleOf(after) : float(1)).mul(uniforms.scale))));
        [x, y] = rest(at[0].add(off[0]).toVar(), at[1].add(off[1]).toVar());
      }
    } else [x, y] = place(src);
    // Each copy's centre, placed: what a `whole` bracket moves it by (Attractor › Move › Elements).
    const copyCentre: [N, N] | undefined = warps.includes('whole') ? (([cx, cy]) => [cx.toVar(), cy.toVar()] as [N, N])(place(vec2(uniforms.rigid.x, uniforms.rigid.y))) : undefined;
    // A Lift: how near each point comes, so the sheet's nearer parts hide what lies behind them (its own folds too).
    let liftDepth: N = float(0);
    if (warps.length && rigid) {
      // Rigid Pieces: each copy moved whole, as the engine's mapDeformer does: its pivot (the drawing's centre, placed)
      // goes where the warps take it, and the copy turns as they turn what is a short step to its right.
      const all = (ax: N, ay: N): [N, N] => warpedAll(warps, uniforms.warps, ax, ay, tables, uniforms.liftMap, uniforms.attractMap, copyCentre);
      const pivot = place(vec2(uniforms.rigid.x, uniforms.rigid.y));
      const px: N = pivot[0].toVar(), py: N = pivot[1].toVar();
      const at = all(px, py), along = all(px.add(uniforms.rigid.z), py);
      const turn = atan(along[1].sub(at[1]), along[0].sub(at[0])).toVar();
      const c = cos(turn).toVar(), s = sin(turn).toVar(), ox = x.sub(px).toVar(), oy = y.sub(py).toVar();
      x = at[0].add(ox.mul(c)).sub(oy.mul(s));
      y = at[1].add(ox.mul(s)).add(oy.mul(c));
    } else if (warps.length) {
      // Warps move the outline, and the stroke stays as wide as it was along it (as the engine's, which strokes
      // the moved outline): the outline's point warped, and the stroke's pushed from it as far as before, the way
      // the warp turns it.
      // How the warp turns things at that point is measured a short step away (the stroke's own width may be
      // a good part of a wave), and the push, which is across the outline, turns as what is across it does.
      const placed = centred ?? place(mid);
      const cx: N = placed[0].toVar(), cy: N = placed[1].toVar();
      if (prePoint) prePoint.assign(vec2(cx, cy));
      if (mirrored) {
        // How the drawing's own axes end up before the deformers, per unit of it.
        // (A long step: placing is straight, and a short one would lose itself in the numbers' precision.)
        const unit = max(max(abs(mid.x), abs(mid.y)).mul(0.25), float(1)).toVar();
        const right = place(vec2(mid.x.add(unit), mid.y)), down = place(vec2(mid.x, mid.y.add(unit)));
        mirrorX.assign(vec2(right[0].sub(cx), right[1].sub(cy)).div(unit));
        mirrorY.assign(vec2(down[0].sub(cx), down[1].sub(cy)).div(unit));
      }
      const li = warps.indexOf('lift');
      if (li >= 0) {
        const near = liftNear(warps, uniforms.warps, cx, cy, tables, uniforms.liftMap, uniforms.attractMap);
        // (Within this copy's own step of depth: nearer, further in front.)
        // (Its copy's steps of depth, `stride` / `layers` of them (painter.ts `span`): nearer, further in front.)
        if (near) liftDepth = clamp(near.div(max(uniforms.warps[li + 1]![5]!, float(1e-6))), -1, 1).mul(0.45).add(0.5).mul(uniforms.stride.div(max(uniforms.layers, float(1)))).mul(DEPTH_STEP);
      }
      const ox = x.sub(cx).toVar(), oy = y.sub(cy).toVar();
      const wide = length(vec2(ox, oy)).toVar();
      const step = max(wide.mul(0.05), float(0.01)).toVar();
      const all = (ax: N, ay: N): [N, N] => warpedAll(warps, uniforms.warps, ax, ay, tables, uniforms.liftMap, uniforms.attractMap, copyCentre);
      const at = all(cx, cy), alongX = all(cx.add(step), cy), alongY = all(cx, cy.add(step));
      const jxx = alongX[0].sub(at[0]).toVar(), jxy = alongX[1].sub(at[1]).toVar(), jyx = alongY[0].sub(at[0]).toVar(), jyy = alongY[1].sub(at[1]).toVar();
      // (Mirrored by the warp: the push still goes outwards.)
      const side = select(jxx.mul(jyy).sub(jyx.mul(jxy)).lessThan(0), float(-1), float(1));
      const wx = jyy.mul(ox).sub(jxy.mul(oy)).mul(side).toVar(), wy = jxx.mul(oy).sub(jyx.mul(ox)).mul(side).toVar();
      const far = wide.div(max(length(vec2(wx, wy)), float(1e-12)));
      x = at[0].add(wx.mul(far));
      y = at[1].add(wy.mul(far));
    }
    // A copy's stroke is over its own fill, and both under the next copy.
    // (With Depth: as near as it is, among the solids of its space.)
    const placed: N = nearness && !flock!.unsorted ? vec3(x, y, uniforms.space.slice.x.add((nearness as N).mul(uniforms.space.slice.y)).add(layer.mul(DEPTH_STEP)))
      : vec3(x, y, uniforms.depth.add(float(instanceIndex).mul(uniforms.stride).add(layer).mul(DEPTH_STEP)).add(liftDepth));
    // (Drawn elsewhere: all its corners in one place, nothing to paint.)
    return elsewhere ? select(elsewhere, vec3(0, 0, 0), placed) : placed;
  })();

  // Each colour: the copy's own through the Each's colourings in order: the entry at its index (floored, wrapping)
  // of a palette, or moved in HSL by a Shift (the engine's rgbToHsl and hslToRgb, color.ts).
  const colourOf = (at: number, target: 'fill' | 'stroke'): N => {
    let colour: N = vec3(part(at), part(at + 1), part(at + 2));
    for (const step of program.steps) {
      if ((step.type !== 'palette' && step.type !== 'shift') || (step.target !== target && step.target !== 'both')) continue;
      if (step.type === 'palette') {
        const { colors, index } = step, n = colors.length;
        colour = Fn(() => {
          const i = floor(value(index)).toVar();
          const k = i.sub(floor(i.div(n)).mul(n)).toVar();
          const entries: N[] = colors.map((c) => vec3(c[0], c[1], c[2]));
          return entries.slice(0, -1).reduceRight((rest: N, c: N, at: number) => select(k.lessThan(at + 0.5), c, rest), entries[n - 1]);
        })();
      } else {
        const c: N = colour.toVar();
        colour = Fn(() => {
          const hi = max(max(c.x, c.y), c.z).toVar(), lo = min(min(c.x, c.y), c.z).toVar();
          const l = hi.add(lo).mul(0.5).toVar(), d = hi.sub(lo).toVar(), safe = max(d, float(1e-9));
          const grey = d.lessThan(1e-9);
          const s = select(grey, float(0), select(l.greaterThan(0.5), d.div(max(float(2).sub(hi).sub(lo), float(1e-9))), d.div(max(hi.add(lo), float(1e-9)))));
          const h = select(grey, float(0), select(c.x.greaterThanEqual(hi), c.y.sub(c.z).div(safe).add(select(c.y.lessThan(c.z), float(6), float(0))), select(c.y.greaterThanEqual(hi), c.z.sub(c.x).div(safe).add(2), c.x.sub(c.y).div(safe).add(4)))).mul(60);
          const h2 = h.add(value(step.hue)).toVar(), s2 = s.add(value(step.saturation)).clamp(0, 1).toVar(), l2 = l.add(value(step.lightness)).clamp(0, 1).toVar();
          const a = s2.mul(min(l2, float(1).sub(l2))).toVar();
          const channel = (n: number): N => {
            const k0 = h2.div(30).add(n).toVar(), k = k0.sub(floor(k0.div(12)).mul(12)).toVar();
            return l2.sub(a.mul(max(float(-1), min(min(k.sub(3), float(9).sub(k)), float(1)))));
          };
          return vec3(channel(0), channel(8), channel(4));
        })();
      }
    }
    return colour;
  };
  let color: N = mix(colourOf(COPY.fill, 'fill'), colourOf(COPY.color, 'stroke'), layer);
  // Color › Field after a Swarm: by where the simulation has the copy now.
  // (`fill`, `stroke` or `both`, with `+` when it comes after an Arrange that follows the Swarm: by where that one takes the copy.)
  if (flock) fields.forEach((kind, i) => {
    const before: N = color, target = kind.replace('+', '');
    const flying: N = (flock.state.toAttribute() as N).xy;
    const at: N = kind.endsWith('+') && flock.settle ? mix(flying, flock.settle.xy, flock.settle.w) : flying;
    color = Fn(() => fielded(before.toVar(), uniforms.fields[i]!, at, target === 'both' ? float(1) : target === 'fill' ? float(1).sub(layer) : layer))();
  });
  // Tint after it: on the fill's vertices, the stroke's or both.
  tints.forEach((target, i) => {
    const u = uniforms.tints[i]!;
    color = tinted(color.toVar(), u, target === 'both' ? u[3] : target === 'fill' ? u[3].mul(float(1).sub(layer)) : u[3].mul(layer));
  });
  if (flock?.toned) {
    const p: N = inSpace(vec3((flock.state.toAttribute() as N).xy, (flock.home.toAttribute() as N).z));
    color = vec3(1, 1, 1).mul(uniforms.space.tone.x.add(nearOf(p.z).mul(uniforms.space.tone.y)).clamp(0, 1));
  }
  // Opacity nested in the Each: each one keeps that much of what there is.
  let opacity: N = mix(uniforms.fillOpacity, uniforms.strokeOpacity, layer);
  for (const step of program.steps) if (step.type === 'opacity') opacity = opacity.mul(value(step.opacity).clamp(0, 1));
  let shown: N = varying(color);
  // Where a pixel is in the document (Relief's light stays there).
  let docPos: N = null;
  const docAt = (): N => { if (!docPos) { const w: N = varying((modelWorldMatrix as N).mul(vec4((position as N).xy, 0, 1))); docPos = w.xy.div(w.w); } return docPos; };
  // (Where a Relief's height map is laid: the copies' shared drawing, or the document.)
  const reliefOn = (): N => (uniforms.relief?.map?.world ? vec3(docAt(), 1) : vec3(varying((attribute('position', 'vec3') as N).xy) as N, 1));
  const bent = (across: N | null, down: N | null): Unbent | null => (mirrored
    ? { x: (modelWorldMatrix as N).mul(vec4(mirrorX, 0, 0)).xy, y: (modelWorldMatrix as N).mul(vec4(mirrorY, 0, 0)).xy, across: across ?? vec2(1, 0), down: down ?? vec2(0, 1) }
    : null);
  if (texture && uniforms.texture) {
    // Texture: the fill's colour worked out per pixel, in the drawing's own frame (each copy alike, going along with
    // it) or in the document's (the copies are windows on one pattern). The stroke keeps its own.
    const at: N = texture.mapping === 'world'
      ? (() => { const w: N = varying((modelWorldMatrix as N).mul(vec4((position as N).xy, 0, 1))); return w.xy.div(w.w); })()
      : varying((attribute('position', 'vec3') as N).xy);
    // (Per copy: each one further into the evolution than the one before.)
    const own = uniforms.texture, rel = uniforms.relief;
    const tex = texture.stepped ? { ...own, evolution: own.evolution.add((varying(part(elementSlot('index'))) as N).mul(own.copyStep)) } : own;
    const heightAt = (q: N): N => patternSample(texture, tex, q).height;
    const surface = rel ? relieved(rel, heightAt, at, docAt(), reliefOn(), null, varying((attribute('position', 'vec3') as N).xy), texture.mapping === 'world' && !rel.map ? null : bent(null, null)) : null;
    const seen: N = surface?.seen ?? at;
    const { colour } = patternSample(texture, tex, seen);
    shown = mix(surface ? surface.lit(colour) : colour, shown, varying(layer));
  }
  let seen: N = varying(opacity) as N;
  if (graded && uniforms.gradient) {
    // A gradient fill: its colour and opacity per pixel, at the point on the drawing (before the deformers, so it
    // goes along with a Fold's pleats). The stroke keeps its own.
    const colour: N = gradientColour(uniforms.gradient, varying((attribute('position', 'vec3') as N).xy)).toVar();
    const fillLayer: N = float(1).sub(varying(layer) as N);
    shown = mix(shown, colour.rgb, fillLayer);
    seen = seen.mul(mix(float(1), colour.a, fillLayer));
  }
  if (picture && uniforms.picture) {
    // Image Fill: the picture over what lies under it, per pixel; in the drawing's own frame (each copy alike) or the document's.
    const u = uniforms.picture;
    const where: N = picture === 'world'
      ? (() => { const w: N = varying((modelWorldMatrix as N).mul(vec4((position as N).xy, 0, 1))); return vec3(w.xy.div(w.w), 1); })()
      : vec3(varying((attribute('position', 'vec3') as N).xy) as N, 1);
    const flat: N = vec2(u.across.dot(where), u.down.dot(where)).toVar();
    const heightAt = (q: N): N => brightness(u.map, q, u.tiling, u.texels).mul(u.shown);
    const surface = uniforms.relief ? relieved(uniforms.relief, heightAt, flat, docAt(), reliefOn(), reliefStep(u.texels), varying((attribute('position', 'vec3') as N).xy), picture === 'world' && !uniforms.relief.map ? null : bent(u.across.xy, u.down.xy)) : null;
    const uv: N = surface?.seen ?? flat;
    const { inside, texel } = sampled(u.map, uv, u.tiling);
    const a: N = texel.a.mul(inside).mul(u.shown), b: N = u.under.w.mul(float(1).sub(a)), alpha: N = a.add(b);
    const fillLayer: N = float(1).sub(varying(layer) as N);
    const colour: N = adjusted(u.adjust, texel.rgb).mul(a).add(u.under.xyz.mul(b)).div(max(alpha, 1e-5));
    shown = mix(shown, surface ? surface.lit(colour) : colour, fillLayer);
    seen = seen.mul(mix(float(1), alpha, fillLayer));
  }
  /**
   * A Fold's pleats lit from its Light: the pixel's place on the sheet (`bx`, `by`, before the deformers after the
   * Fold), how far the pleat turns there, and how much it then faces the light, with a shine where it faces the eye.
   * `dir`: the pleats' across direction in the document (a Fold of the drawing, turned with its copy), or none: the
   * Fold's own.
   */
  const foldLit = (u: N[], w: N[], l: N[], bx: N, by: N, dir: N | null) => {
      const c: N = cos(u[2]!).toVar(), s: N = sin(u[2]!).toVar(), k: N = max(u[3]!, float(1e-6));
      const dc: N = dir ? dir.x : c, ds: N = dir ? dir.y : s;
      const along: N = bx.sub(u[0]!).mul(c).add(by.sub(u[1]!).mul(s)).toVar();
      // How far this bit of sheet turns away: turn·sin(ks + phase) for soft pleats, ±turn for sharp faces.
      const wave: N = sin(k.mul(along).add(u[4]!)).toVar();
      const tilt: N = select(u[5]!.greaterThan(0.5), select(wave.greaterThanEqual(0), w[0]!, w[0]!.negate()), w[0]!.mul(wave)).toVar();
      // Less light reaches into each valley (where the turn is half way round): every pleat shades from its crest
      // down to the valley, more the more folded the sheet is. Sharp ones are flat faces, of the tone their turn
      // towards the light gives: only a hint of it there (at most a fifth darker, deep in the valley), so they read
      // as paper and not as curved.
      const round: N = k.mul(along).add(u[4]!).toVar();
      const at: N = round.sub(floor(round.div(2 * Math.PI)).mul(2 * Math.PI));
      const crest: N = abs(at.sub(Math.PI)).div(Math.PI).toVar();
      const deepest: N = select(u[5]!.greaterThan(0.5), min(w[0]!.div(Math.PI / 2), float(1)).mul(0.2), min(w[0]!.div(Math.PI / 2).mul(1.6), float(0.85)));
      const crease: N = float(1).sub(deepest.mul(float(1).sub(crest))).toVar();
      const st: N = sin(tilt).toVar(), ct: N = cos(tilt).toVar();
      const normal: N = (vec3 as (...a: N[]) => N)(st.mul(dc), st.mul(ds), ct).toVar();
      const elevation = 0.9;
      const light: N = vec3(cos(u[6]!).mul(Math.cos(elevation)), sin(u[6]!).mul(Math.cos(elevation)), Math.sin(elevation));
      // (A third of the light reaches every face: the one turned away is in shade, not black.)
      const lit: N = max(dot(normal, light), float(0)).div(Math.sin(elevation)).mul(0.7).add(0.3).toVar();
      const half: N = normalize(light.add(vec3(0, 0, 1)));
      const shine: N = pow(max(dot(normal, half), float(0)), float(48)).mul(l[6]!);
      const dark = vec3(l[0]!, l[1]!, l[2]!), bright = vec3(l[3]!, l[4]!, l[5]!);
      const shaded: N = mix(mix(mix(dark, shown, lit.clamp(0, 1)), bright, lit.sub(1).clamp(0, 1)), bright, shine.clamp(0, 1));
      shown = mix(shown, mix(dark, shaded, crease), l[7]!);
  };
  if (drawnPoint) preFolds.forEach((i, k) => {
    const [bx, by] = warpedAll(pre.slice(0, i), uniforms.pre.slice(0, i), drawnPoint.x, drawnPoint.y, tables);
    foldLit(uniforms.pre[i]!, uniforms.pre[i + 1]!, uniforms.pre[i + 2]!, bx, by, preDirs[k]!);
  });
  if (prePoint) warps.forEach((kind, i) => {
    if (kind !== 'fold' || warps[i + 1] !== 'foldwave' || warps[i + 2] !== 'foldlight') return;
    const [bx, by] = warpedAll(warps.slice(0, i), uniforms.warps.slice(0, i), prePoint.x, prePoint.y, tables, uniforms.liftMap, uniforms.attractMap);
    foldLit(uniforms.warps[i]!, uniforms.warps[i + 1]!, uniforms.warps[i + 2]!, bx, by, null);
  });
  // A Lift lit by the document's light: the sheet's slope where the pixel is (three points of it, as the view shows
  // them, in depth), lit from the light's direction. Flat ground keeps its colour: only slopes shade and brighten.
  if (prePoint) warps.forEach((kind, i) => {
    if (kind !== 'lift') return;
    const j = warps.indexOf('liftlight', i);
    if (j < 0 || j > i + 3 || warps.slice(i + 1, j).some((k) => k !== 'liftview' && k !== 'liftmap')) return;
    const u = uniforms.warps[i]!, w = uniforms.warps[i + 1]!, l = uniforms.warps[j]!;
    const from = warps[i + 2] === 'liftmap' && uniforms.liftMap ? { u: uniforms.warps[i + 2]!, map: uniforms.liftMap } : undefined;
    const [bx, by] = warpedAll(warps.slice(0, i), uniforms.warps.slice(0, i), prePoint.x, prePoint.y, tables, uniforms.liftMap, uniforms.attractMap);
    // (The slope measured over a few px, and over a fair part of the Softness: steps finer than that in the map don't streak it.)
    const e: N = max(max(w[5]!.div(150), float(1.5)), from ? from.u[7]!.mul(0.2) : float(0)).toVar();
    const at = (x: N, y: N): N => { const [px, py, near] = liftSeen(w, x, y, liftZ(u, w, x, y, tables, from)); return (vec3 as (...a: N[]) => N)(px, py, near); };
    const p0: N = at(bx, by).toVar(), px: N = at(bx.add(e), by), py: N = at(bx, by.add(e));
    const normal: N = normalize(cross(px.sub(p0), py.sub(p0))).toVar();
    // (The ground as the view tilts it, which keeps its colour: the light is measured against it.)
    const ground = (x: N, y: N): N => { const [gx, gy, near] = liftSeen(w, x, y, float(0)); return (vec3 as (...a: N[]) => N)(gx, gy, near); };
    const g0: N = ground(bx, by).toVar();
    const level: N = normalize(cross(ground(bx.add(e), by).sub(g0), ground(bx, by.add(e)).sub(g0))).toVar();
    const toLight: N = (vec3 as (...a: N[]) => N)(l[0]!, l[1]!, l[2]!);
    const flat: N = max(dot(level, toLight), float(0.05));
    const lit: N = max(dot(normal, toLight), float(0)).div(flat).mul(float(1).sub(l[3]!)).add(l[3]!).toVar();
    const half: N = normalize(toLight.add(vec3(0, 0, 1)));
    const shine: N = max(pow(max(dot(normal, half), float(0)), float(32)).sub(pow(max(dot(level, half), float(0)), float(32))), float(0)).mul(l[4]!).mul(0.6);
    const colour: N = (vec3 as (...a: N[]) => N)(l[5]!, l[6]!, l[7]!);
    // The drawing's own colour, darker turned away and at most a little brighter towards it (a dark ground stays dark), tinted by the light where lit, and its shine.
    const tinted: N = mix(vec3(1, 1, 1), colour, clamp(lit.sub(l[3]!), 0, 1));
    shown = clamp(shown.mul(tinted).mul(min(lit, float(1.35))).add(colour.mul(shine)), 0, 1);
  });
  return { position: position as unknown as Node, color: shown as unknown as Node, opacity: seen as unknown as Node };
}

// Keeps the element order the shader reads in step with the engine's list.
// (alive, age, species and state, which Life leaves, and a stroke's speed, pressure and time are not among them:
// formulas read them as columns.)
if (ELEMENT_FIELDS.length !== 19) throw new Error('svertikGL: element.* changed; update each.ts COPY');
