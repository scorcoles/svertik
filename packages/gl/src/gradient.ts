// svertikGL's gradients: a fill or stroke painted as SVG paints a linear or radial gradient, per pixel. The point
// is taken in the document (after the object's matrix, perspective included), then into the drawn shape's box
// (objectBoundingBox, the default; userSpaceOnUse: document coordinates as they are); the stops become a small
// texture (colours and opacity interpolated as the browser does, without premultiplying). Radial gradients with a
// focus follow SVG's two-circle cone. A gradient measured on another box (`matrix`: the whole drawing's) is read in
// it; not yet: the rest of gradientTransform (a Gradient's own Transform text). A Relief over a gradient fill lights
// it (rounded by Inflate or Dome).
import type { Gradient, Shape } from '@svertik/engine';
import { invert, parseColor } from '@svertik/engine';
import { ClampToEdgeWrapping, DataTexture, LinearFilter, RGBAFormat, UnsignedByteType } from 'three';
import { float, Fn, If, max, min, modelWorldMatrix, mod, positionLocal, pow, sqrt, texture, uniform, varying, vec2, vec3, vec4, select, abs } from 'three/tsl';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { relieved, reliefUniforms, updateRelief, type ReliefKind } from './texture';

const URL = /^url\(#?([^)]+)\)$/;

/** The gradient a paint value points to (following `href` for stops and attributes), or null. */
export function gradientOf(shape: Shape, value: string | undefined): Gradient | null {
  const m = value ? URL.exec(value) : null;
  if (!m) return null;
  const all = shape.gradients ?? [];
  let g = all.find((x) => x.id === m[1]) ?? null;
  if (!g) return null;
  // Inherit what it doesn't say from the one it refers to.
  for (let ref = g.href, depth = 0; ref && depth < 8; depth++) {
    const base = all.find((x) => x.id === ref);
    if (!base) break;
    g = { ...base, ...g, stops: g.stops.length ? g.stops : base.stops, href: base.href };
    ref = base.href;
  }
  return g;
}

const RAMP = 256;
/** A Gradient's Points the shader holds (the engine's GRADIENT_POINTS). */
const POINTS = 16;
const ramps = new Map<string, DataTexture>();

/** The stops as a 256-texel strip (cached by their values). */
function rampOf(g: Gradient): DataTexture {
  const key = JSON.stringify(g.stops);
  let tex = ramps.get(key);
  if (tex) return tex;
  const stops = g.stops.length ? [...g.stops].sort((a, b) => a.offset - b.offset) : [{ offset: 0, color: '#000000' }];
  const rgba = stops.map((s) => {
    const c = parseColor(s.color) ?? [0, 0, 0, 1];
    return [c[0], c[1], c[2], c[3] * (s.opacity ?? 1) * 255];
  });
  const data = new Uint8Array(RAMP * 4);
  for (let i = 0; i < RAMP; i++) {
    const t = i / (RAMP - 1);
    let k = 0;
    while (k < stops.length - 1 && stops[k + 1]!.offset < t) k++;
    const a = stops[k]!, b = stops[Math.min(k + 1, stops.length - 1)]!;
    const span = b.offset - a.offset;
    const f = t <= a.offset ? 0 : t >= b.offset ? 1 : span > 0 ? (t - a.offset) / span : 1;
    const ca = rgba[k]!, cb = rgba[Math.min(k + 1, stops.length - 1)]!;
    for (let j = 0; j < 4; j++) data[i * 4 + j] = Math.round(ca[j]! + (cb[j]! - ca[j]!) * f);
  }
  tex = new DataTexture(data, RAMP, 1, RGBAFormat, UnsignedByteType);
  tex.magFilter = tex.minFilter = LinearFilter;
  tex.wrapS = tex.wrapT = ClampToEdgeWrapping;
  tex.needsUpdate = true;
  if (ramps.size > 256) { ramps.values().next().value?.dispose(); ramps.delete(ramps.keys().next().value!); }
  ramps.set(key, tex);
  return tex;
}

/** The box of a shape's points (control points included), in its units: what a gradient's fractions are of. */
export function boxOf(shape: Pick<Shape, 'subpaths'>): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (p: readonly number[]) => { x0 = Math.min(x0, p[0]!); x1 = Math.max(x1, p[0]!); y0 = Math.min(y0, p[1]!); y1 = Math.max(y1, p[1]!); };
  for (const sp of shape.subpaths) { add(sp.start); for (const s of sp.segs) { add(s.c1); add(s.c2); add(s.p); } }
  return Number.isFinite(x0) ? [x0, y0, x1 - x0, y1 - y0] : [0, 0, 1, 1];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export interface GradientPass {
  material: MeshBasicNodeMaterial;
  /** This frame's gradient for `shape` (the shape as the engine drew it), at `opacity`. */
  update(shape: Shape, g: Gradient, opacity: number): void;
}

/** A gradient's values in a shader: what `gradientColour` reads and `updateGradient` sets. */
export interface GradientUniforms {
  box: N; a: N; b: N; units: N; across: N; down: N; ramp: N; places: N[]; colours: N[]; spots: N;
}

export function gradientUniforms(): GradientUniforms {
  return {
    box: uniform(vec4(0, 0, 1, 1)),
    // Linear: x1 y1 x2 y2. Radial: cx cy fx fy.
    a: uniform(vec4(0, 0, 1, 0)),
    // Radial: r, fr; kind (0 linear, 1 radial, 2 points); spread (0 pad, 1 reflect, 2 repeat).
    b: uniform(vec4(0.5, 0, 0, 0)),
    units: uniform(float(0)),
    // From the shape's box to the box the gradient is measured on (its `matrix` undone), two rows.
    across: uniform(vec4(1, 0, 0, 0)), down: uniform(vec4(0, 1, 0, 0)),
    ramp: texture(new DataTexture(new Uint8Array(4), 1, 1)),
    // Points: each one's place (x, y in the box) and opacity, and its colour; `spots.x` how many, `.y` the power.
    places: Array.from({ length: POINTS }, () => uniform(vec4(0, 0, 0, 0))),
    colours: Array.from({ length: POINTS }, () => uniform(vec4(0, 0, 0, 0))),
    spots: uniform(vec4(0, 2, 0, 0)),
  } as GradientUniforms;
}

/**
 * The gradient's colour and opacity (rgba) at `at`, a point in the units its box is in (the document for a shape;
 * a batch's drawing's own for its copies).
 */
export function gradientColour(u: GradientUniforms, at: N): N {
  const { box, a, b, units, across, down, ramp, places, colours, spots } = u;
  return Fn(() => {
    // objectBoundingBox: fractions of the shape's box; userSpaceOnUse: the units as they are.
    const own: N = select(units.equal(0), at.sub(box.xy).div(max(box.zw, vec2(1e-9, 1e-9))), at);
    const p: N = vec2(across.x.mul(own.x).add(across.y.mul(own.y)).add(across.z), down.x.mul(own.x).add(down.y.mul(own.y)).add(down.z));
    const t: N = float(0).toVar();
    const blended: N = vec4(0, 0, 0, 0).toVar();
    If(b.z.equal(2), () => {
      // Points: every colour weighed by how near its point is (inverse distance to the power, measured in the
      // box's own proportions so it is round on a wide box), each one its own colour at its place.
      const scale: N = box.zw.div(max(box.z, box.w));
      // (Each value kept in a variable of the shader: an expression that used the one before twice would double
      // the shader's code at every point.)
      const d2 = places.map((q: N) => { const d: N = p.sub(q.xy).mul(scale); return d.dot(d).add(1e-6).toVar(); });
      const least: N = float(1e9).toVar();
      d2.forEach((d: N, i: number) => { least.assign(min(least, select(float(i).lessThan(spots.x), d, float(1e9)))); });
      const sum: N = vec4(0, 0, 0, 0).toVar(), weight: N = float(0).toVar();
      d2.forEach((d: N, i: number) => {
        // (Against the nearest one: 1 there, less further away; no huge numbers whatever the power.)
        const w: N = pow(least.div(d), spots.y.mul(0.5)).mul(select(float(i).lessThan(spots.x), float(1), float(0))).toVar();
        sum.addAssign(vec4(colours[i]!.xyz.mul(w), places[i]!.z.mul(w)));
        weight.addAssign(w);
      });
      blended.assign(sum.div(max(weight, float(1e-9))));
    }).ElseIf(b.z.equal(0), () => {
      const d = a.zw.sub(a.xy);
      t.assign(p.sub(a.xy).dot(d).div(max(d.dot(d), 1e-12)));
    }).Else(() => {
      // The circle through p on the cone from the focus circle (fx, fy, fr) to the end one (cx, cy, r).
      const c = a.xy, f = a.zw, r = b.x, fr = b.y;
      const d = c.sub(f), q = p.sub(f), dr = r.sub(fr);
      const A = d.dot(d).sub(dr.mul(dr));
      const B = q.dot(d).add(fr.mul(dr));
      const C = q.dot(q).sub(fr.mul(fr));
      // A t² − 2 B t + C = 0: the larger root (SVG takes the largest t); A = 0, a single one.
      const linear = C.div(max(B.mul(2), 1e-12));
      const s = sqrt(max(B.mul(B).sub(A.mul(C)), 0));
      const root = max(B.add(s).div(A), B.sub(s).div(A));
      t.assign(select(abs(A).lessThan(1e-9), linear, root));
    });
    // Spread: pad holds the ends, repeat starts over, reflect goes back and forth.
    const reflected = mod(t, 2);
    const spread = select(b.w.equal(1), select(reflected.greaterThan(1), float(2).sub(reflected), reflected), select(b.w.equal(2), mod(t, 1), t));
    const v = spread.clamp(0, 1).mul((RAMP - 1) / RAMP).add(0.5 / RAMP);
    return select(b.z.equal(2), blended, ramp.sample(vec2(v, 0.5)));
  })();
}

/** Sets a gradient's values: `box`, the box (x, y, width, height) its objectBoundingBox fractions are of. */
export function updateGradient(u: GradientUniforms, g: Gradient, box: readonly [number, number, number, number]): void {
  u.box.value.set(box[0], box[1], box[2], box[3]);
  if (g.points?.length) {
    const list = g.points.slice(0, POINTS);
    list.forEach((q, i) => {
      const c = parseColor(q.color) ?? [0, 0, 0, 1];
      u.places[i]!.value.set(q.x, q.y, c[3] * (q.opacity ?? 1), 0);
      u.colours[i]!.value.set(c[0] / 255, c[1] / 255, c[2] / 255, 0);
    });
    u.spots.value.set(list.length, g.power ?? 2, 0, 0);
    u.b.value.set(0, 0, 2, 0);
  } else if (g.kind === 'radial') {
    const cx = g.cx ?? 0.5, cy = g.cy ?? 0.5;
    u.a.value.set(cx, cy, g.fx ?? cx, g.fy ?? cy);
    u.b.value.set(g.r ?? 0.5, g.fr ?? 0, 1, g.spreadMethod === 'reflect' ? 1 : g.spreadMethod === 'repeat' ? 2 : 0);
  } else {
    u.a.value.set(g.x1 ?? 0, g.y1 ?? 0, g.x2 ?? 1, g.y2 ?? 0);
    u.b.value.set(0, 0, 0, g.spreadMethod === 'reflect' ? 1 : g.spreadMethod === 'repeat' ? 2 : 0);
  }
  u.units.value = g.gradientUnits === 'userSpaceOnUse' ? 1 : 0;
  const back = g.matrix ? invert(g.matrix) : null;
  u.across.value.set(back ? back[0] : 1, back ? back[2] : 0, back ? back[4] : 0, 0);
  u.down.value.set(back ? back[1] : 0, back ? back[3] : 1, back ? back[5] : 0, 0);
  u.ramp.value = rampOf(g);
}

/** A colour pass painted with a gradient (the pass's other settings in `params`). */
export function gradientPass(params: Record<string, unknown>, relief: ReliefKind = ''): GradientPass {
  const r = reliefUniforms(relief);
  const u = gradientUniforms();
  const opacity = uniform(float(1)) as N;
  // The point in the document: the object's matrix applied, perspective divided.
  const world = varying((modelWorldMatrix as N).mul(vec4(positionLocal as N, 1)) as N) as N;
  const colour = gradientColour(u, world.xy.div(world.w));
  const material = new MeshBasicNodeMaterial(params as never);
  // Relief: the gradient lit as a flat surface, rounded by Inflate or Dome (it has no height of its own).
  material.colorNode = relief ? relieved(r, () => float(0), world.xy.div(world.w), world.xy.div(world.w), vec3(world.xy.div(world.w), 1)).lit((colour as N).rgb) : (colour as N).rgb;
  material.opacityNode = (colour as N).a.mul(opacity);
  return {
    material,
    update(shape, g, o) {
      updateGradient(u, g, boxOf(shape));
      opacity.value = o;
      if (relief && shape.relief) updateRelief(r, shape.relief, { subpaths: shape.subpaths, toLocal: invert(shape.patternTransform ?? [1, 0, 0, 1, 0, 0]) });
    },
  };
}

/**
 * The shader's radial t, on the CPU (the same steps, to test them): where p (in box fractions) lies on the cone
 * from the focus circle (f, fr) to the end circle (c, r).
 */
export function radialT(p: [number, number], c: [number, number], r: number, f: [number, number], fr: number): number {
  const d = [c[0] - f[0], c[1] - f[1]], q = [p[0] - f[0], p[1] - f[1]], dr = r - fr;
  const A = d[0]! * d[0]! + d[1]! * d[1]! - dr * dr;
  const B = q[0]! * d[0]! + q[1]! * d[1]! + fr * dr;
  const C = q[0]! * q[0]! + q[1]! * q[1]! - fr * fr;
  if (Math.abs(A) < 1e-9) return C / Math.max(B * 2, 1e-12);
  const s = Math.sqrt(Math.max(B * B - A * C, 0));
  return Math.max((B + s) / A, (B - s) / A);
}

/** For tests: the ramp's texel at `t` (0…1) as [r, g, b, a] in 0…255. */
export function rampAt(g: Gradient, t: number): number[] {
  const data = rampOf(g).image.data as Uint8Array;
  const i = Math.round(Math.min(1, Math.max(0, t)) * (RAMP - 1)) * 4;
  return [data[i]!, data[i + 1]!, data[i + 2]!, data[i + 3]!];
}
