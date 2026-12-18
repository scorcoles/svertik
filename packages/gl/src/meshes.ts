// svertikGL: the engine's geometry (cubic Bézier subpaths with SVG-like styles) as three.js meshes.
//
// Fills use stencil-and-cover, the usual way to draw vector paths on a GPU exactly: each contour is drawn as a fan
// of triangles into the stencil buffer only (front faces add one, back faces take one away: the winding number;
// or every triangle inverts, for evenodd), then a box over the shape paints its colour where the stencil says
// "inside" and sets it back to zero for the next shape. Any fill rule, any crossing or overlap comes out as in SVG,
// with no triangulation. Strokes are triangle strips (three's SVG stroker, with joins and caps) drawn where the
// stencil is still zero and marking it, so overlapping parts of a translucent stroke are painted once; a second
// pass clears their mark. This file builds geometry only (no GPU), so it runs and is tested in Node.
import { parseColor, type Geometry, type Shape, type SubPath } from '@svertik/engine';
import {
  AlwaysStencilFunc, BackSide, BufferAttribute, BufferGeometry, Color, DecrementWrapStencilOp, DoubleSide,
  FrontSide, Group, IncrementWrapStencilOp, InvertStencilOp, KeepStencilOp, LinearSRGBColorSpace, Mesh, MeshBasicMaterial, NotEqualStencilFunc, Path,
  LessDepth, ReplaceStencilOp,  ZeroStencilOp, type Side, type StencilOp,
} from 'three';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
// three's own triangulator (earcut), on plain numbers: its ShapeUtils wraps every point in an object first.
// (three ships no types for it: declared here, so every package that checks this file sees them.)
// @ts-ignore
import earcutUntyped from 'three/src/extras/lib/earcut.js';
/** Triangles (three indices each) of a polygon given as x, y pairs, its holes starting at `holeIndices`. */
const earcut = earcutUntyped as (data: ArrayLike<number>, holeIndices?: ArrayLike<number> | null, dim?: number) => number[];

/** A paint the GPU can draw: a colour and its opacity (gradients and patterns: their first colour for now). */
export interface Paint { color: Color; opacity: number }

const GRADIENT = /^url\(#?([^)]+)\)$/;
const paints = new Map<string, Paint | null>();

// Colours stay in sRGB, as the browser blends SVG and CSS: the view renders without colour conversion, so a
// translucent shape over another mixes exactly as in SVG (three's linear blending makes them lighter).
const linear = (rgba: readonly number[]) => new Color().setRGB(rgba[0]! / 255, rgba[1]! / 255, rgba[2]! / 255, LinearSRGBColorSpace);

/** The colour of `value` (fill or stroke) for this shape, or null for none. */
export function paintOf(shape: Shape, value: string | undefined): Paint | null {
  if (!value || value === 'none' || value === 'transparent') return null;
  // A plain colour: read once (a frame asks for the same few colours thousands of times). Nobody writes on them.
  const known = paints.get(value);
  if (known !== undefined) return known;
  if (value.charCodeAt(0) !== 117 /* u(rl) */) {
    const rgba = parseColor(value);
    const paint = rgba ? { color: linear(rgba), opacity: rgba[3] } : null;
    if (paints.size >= 4096) paints.clear();
    paints.set(value, paint);
    return paint;
  }
  const ref = GRADIENT.exec(value);
  if (ref) {
    // Until gradients have a GPU version: their first stop.
    const gradient = shape.gradients?.find((g) => g.id === ref[1]) ?? shape.gradients?.[0];
    const stop = gradient?.stops[0];
    const rgba = stop ? parseColor(stop.color) : null;
    return rgba ? { color: linear(rgba), opacity: rgba[3] * (stop!.opacity ?? 1) } : null;
  }
  const rgba = parseColor(value);
  return rgba ? { color: linear(rgba), opacity: rgba[3] } : null;
}

export const number = (value: string | undefined, fallback: number) => {
  const n = Number.parseFloat(value ?? '');
  return Number.isFinite(n) ? n : fallback;
};

/** How far from its curve a cut one may be, in screen px. */
const FLAT = 0.2;

/** A segment is straight when its handles lie on it: one point is enough. */
const straight = (x: number, y: number, c1: readonly number[], c2: readonly number[], p: readonly number[]) => {
  const dx = p[0]! - x, dy = p[1]! - y, len = Math.hypot(dx, dy) || 1;
  const off = (q: readonly number[]) => Math.abs((q[0]! - x) * dy - (q[1]! - y) * dx) / len;
  return off(c1) < 0.01 && off(c2) < 0.01;
};

/**
 * A subpath as a polyline (x, y pairs), its curves cut finely enough for `scale`; with `maxLength`, no piece longer
 * than that, straight ones too (a shape the GPU will bend needs points along its lines).
 */
export function flatten(sub: SubPath, scale = 1, maxLength = Infinity): number[] {
  const out = [sub.start[0], sub.start[1]];
  let [x, y] = sub.start;
  for (const { c1, c2, p } of sub.segs) {
    // (The control polygon's length: never shorter than the curve.)
    const length = Math.hypot(c1[0] - x, c1[1] - y) + Math.hypot(c2[0] - c1[0], c2[1] - c1[1]) + Math.hypot(p[0] - c2[0], p[1] - c2[1]);
    const pieces = Number.isFinite(maxLength) ? Math.min(4096, Math.ceil(length / maxLength)) : 1;
    if (straight(x, y, c1, c2, p)) {
      for (let i = 1; i <= pieces; i++) out.push(x + ((p[0] - x) * i) / pieces, y + ((p[1] - y) * i) / pieces);
    } else {
      // As fine as its bend needs to stay within FLAT of the curve (a gentle one takes few points), but no finer than
      // a point every 3 screen px. Each segment by its own length: an effect may leave long ones beside tiny ones.
      const most = Math.max(1, Math.min(4096, Math.ceil((length * scale) / 3)));
      const bend = Math.max(Math.hypot(x - 2 * c1[0] + c2[0], y - 2 * c1[1] + c2[1]), Math.hypot(c1[0] - 2 * c2[0] + p[0], c1[1] - 2 * c2[1] + p[1]));
      const per = Math.max(1, Math.min(most, Math.ceil(Math.sqrt((0.75 * bend * scale) / FLAT))));
      const n = Math.max(per, pieces);
      for (let i = 1; i <= n; i++) {
        const t = i / n, u = 1 - t;
        const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
        out.push(a * x + b * c1[0] + c * c2[0] + d * p[0], a * y + b * c1[1] + c * c2[1] + d * p[1]);
      }
    }
    [x, y] = p;
  }
  return out;
}

/** The fill's stencil triangles: a fan from each contour's first point (contours are closed for filling). */
export function fanGeometry(shape: Shape, scale = 1, maxLength = Infinity): BufferGeometry | null {
  const triangles: number[] = [];
  for (const sub of shape.subpaths) {
    if (!sub.segs.length) continue;
    const pts = flatten(sub, scale, maxLength);
    const x0 = pts[0]!, y0 = pts[1]!;
    for (let i = 2; i + 3 < pts.length; i += 2) triangles.push(x0, y0, 0, pts[i]!, pts[i + 1]!, 0, pts[i + 2]!, pts[i + 3]!, 0);
  }
  if (!triangles.length) return null;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(triangles), 3));
  return geometry;
}

/** A rectangle covering the shape (its points' box), to paint where the stencil marked it. */
export function coverGeometry(shape: Shape, pad = 0): BufferGeometry | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (p: readonly number[]) => { if (p[0]! < x0) x0 = p[0]!; if (p[0]! > x1) x1 = p[0]!; if (p[1]! < y0) y0 = p[1]!; if (p[1]! > y1) y1 = p[1]!; };
  for (const sub of shape.subpaths) { add(sub.start); for (const s of sub.segs) { add(s.c1); add(s.c2); add(s.p); } }
  if (!(x1 > x0 && y1 > y0)) return null;
  x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([x0, y0, 0, x1, y0, 0, x1, y1, 0, x0, y0, 0, x1, y1, 0, x0, y1, 0]), 3));
  return geometry;
}

/**
 * A shape's stroke as triangles, as wide as it says: the frame below (strokeFrame) at that width. Joins are drawn
 * only at real corners, so an outline cut in many short pieces (curves, what Noise or Spherize moved) costs two
 * vertices per piece.
 */
export function strokeGeometry(shape: Shape, scale = 1, maxLength = Infinity, as?: number): BufferGeometry | null {
  const position = strokePoints(shape, scale, maxLength, as);
  if (!position) return null;
  const out = new BufferGeometry();
  out.setAttribute('position', new BufferAttribute(position, 3));
  return out;
}

/**
 * A stroke's triangles as bare points (x, y, 0 each), for whoever puts them in a buffer of its own. `as`: that
 * wide, whatever the shape says.
 */
export function strokePoints(shape: Shape, scale = 1, maxLength = Infinity, as?: number): Float32Array | null {
  const width = as ?? number(shape.style['stroke-width'], 1);
  if (!(width > 0)) return null;
  // Round caps and joins as fine as the stroke's width on screen asks (a seventh of a pixel off the circle at
  // most): a thin line's cap is three triangles, not eight.
  const radius = (width * scale) / 2;
  const arc = Math.min(Math.PI / 2, Math.max(Math.PI / 24, 2 * Math.acos(Math.max(0, 1 - 0.15 / Math.max(radius, 0.15)))));
  const made = ribbon(shape, scale, maxLength, arc);
  if (!made) return null;
  const { center, push, index } = made;
  const position = new Float32Array(index.length * 3);
  for (let i = 0; i < index.length; i++) {
    const v = index[i]! * 3;
    position[i * 3] = center[v]! + push[v]! * width;
    position[i * 3 + 1] = center[v + 1]! + push[v + 1]! * width;
  }
  return position;
}

/**
 * One draw of a shape: its colour (none: stencil only), faces, stencil test and operation. `depth`: each instance
 * at its own depth, painted only where nothing of its own is yet (see painter.ts: translucent strokes together).
 */
export interface Pass { color?: Paint; opacity?: number; side?: Side; func: number; ref?: number; op: StencilOp; depth?: boolean }

/** A material for one pass: colour or stencil only, and what it does to the stencil. */
export function material(pass: Pass): MeshBasicMaterial {
  return new MeshBasicMaterial(materialParams(pass));
}

/** The settings of a pass's material (also for node materials: a deformed draw). */
export function materialParams({ color, opacity = 1, side = DoubleSide, func, ref = 0, op, depth = false }: Pass) {
  return {
    color: color?.color ?? 0x000000,
    opacity: color ? color.opacity * opacity : 1,
    // Every pass in the same (transparent) list: three draws opaque meshes before transparent ones, and
    // stencil passes must stay in painting order with the colour passes (renderOrder decides within a list).
    transparent: true,
    // (Flat drawings: both sides at once. Otherwise three draws, and prepares, each mesh twice.)
    forceSinglePass: true,
    colorWrite: !!color,
    depthTest: depth,
    depthWrite: depth,
    depthFunc: LessDepth,
    side,
    stencilWrite: true,
    stencilRef: ref,
    stencilFunc: func as never,
    stencilFail: KeepStencilOp,
    stencilZFail: KeepStencilOp,
    stencilZPass: op,
  };
}

/**
 * The whole frame as meshes in painting order (renderOrder: each shape's passes in turn; later shapes over earlier
 * ones, as in SVG). `scale` is screen pixels per document unit: how finely curves are cut. The renderer needs a
 * stencil buffer.
 */
export function meshesOf(geo: Geometry, scale = 1): Group {
  const group = new Group();
  let order = 0;
  const add = (geometry: BufferGeometry, pass: Pass) => {
    const mesh = new Mesh(geometry, material(pass));
    mesh.renderOrder = order++;
    mesh.frustumCulled = false;
    group.add(mesh);
  };
  for (const shape of geo.shapes) {
    if (shape.image) continue;
    const opacity = number(shape.style.opacity, 1);
    if (!(opacity > 0)) continue;
    const fill = paintOf(shape, shape.style.fill ?? '#000000');
    const fan = fill ? fanGeometry(shape, scale) : null;
    const cover = fan ? coverGeometry(shape) : null;
    if (fill && fan && cover) {
      if (shape.style['fill-rule'] === 'evenodd') add(fan, { func: AlwaysStencilFunc, op: InvertStencilOp });
      else {
        // The winding number: triangles turning one way add, the other way subtract (one mesh per face).
        add(fan, { side: FrontSide, func: AlwaysStencilFunc, op: IncrementWrapStencilOp });
        add(fan.clone(), { side: BackSide, func: AlwaysStencilFunc, op: DecrementWrapStencilOp });
      }
      // Paint where the count is not zero, and set it back to zero.
      add(cover, { color: fill, opacity: opacity * number(shape.style['fill-opacity'], 1), func: NotEqualStencilFunc, ref: 0, op: ZeroStencilOp });
    }
    const stroke = paintOf(shape, shape.style.stroke);
    const strip = stroke ? strokeGeometry(shape, scale) : null;
    if (stroke && strip) {
      // Each pixel once (overlaps of a translucent stroke don't darken), then clear the marks.
      // The stencil is zero between shapes, so "not 1" is "not painted yet"; the same ref writes the 1.
      add(strip, { color: stroke, opacity: opacity * number(shape.style['stroke-opacity'], 1), func: NotEqualStencilFunc, ref: 1, op: ReplaceStencilOp });
      add(strip.clone(), { func: AlwaysStencilFunc, op: ZeroStencilOp });
    }
  }
  return group;
}

/** Frees the GPU side of a group made by meshesOf. */
export function disposeMeshes(group: Group): void {
  for (const object of group.children) {
    const mesh = object as Mesh<BufferGeometry, MeshBasicMaterial>;
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
  group.clear();
}

/** Joints that turn less than this (cos of the angle) share their two vertices: no join to draw. */
const SMOOTH = 0.95;
/** A round join or cap is cut in steps of this angle. */
const ARC = Math.PI / 8;

/**
 * The stroke as its centre line plus, for every vertex, how far the width pushes it (per unit of width): each
 * copy can then have its own width on the GPU (`center + push * width`; `position` is it at width 1). A ribbon
 * with two vertices per point and shared triangles (indexed), joins only at real corners and caps at open ends:
 * a line cut in many pieces (to be bent by the GPU) costs two vertices per piece. Null when there is no stroke.
 */
export function strokeFrame(shape: Shape, scale = 1, maxLength = Infinity): BufferGeometry | null {
  const made = ribbon(shape, scale, maxLength);
  if (!made) return null;
  const { center, push, index } = made;
  const position = new Float32Array(center.length);
  for (let i = 0; i < position.length; i++) position[i] = center[i]! + push[i]!;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('center', new BufferAttribute(new Float32Array(center), 3));
  geometry.setAttribute('push', new BufferAttribute(new Float32Array(push), 3));
  geometry.setIndex(index);
  return geometry;
}

/**
 * A dashed stroke's outline cut into its dashes (`stroke-dasharray`, `stroke-dashoffset`): each an open subpath of
 * straight pieces, drawn as any stroke (its caps are the dashes' caps). Null when the stroke isn't dashed.
 */
export function dashes(shape: Shape, scale = 1, maxLength = Infinity): SubPath[] | null {
  const text = shape.style['stroke-dasharray'];
  if (!text || text === 'none') return null;
  let pattern = String(text).split(/[\s,]+/).filter(Boolean).map(Number);
  if (!pattern.length || pattern.some((v) => !(v >= 0)) || !pattern.some((v) => v > 0)) return null;
  if (pattern.length % 2) pattern = [...pattern, ...pattern];
  const total = pattern.reduce((sum, v) => sum + v, 0);
  const offset = number(shape.style['stroke-dashoffset'], 0);
  const out: SubPath[] = [];
  for (const sub of shape.subpaths) {
    if (!sub.segs.length) continue;
    const flat = flatten(sub, scale, maxLength);
    if (sub.closed && (flat[0] !== flat[flat.length - 2] || flat[1] !== flat[flat.length - 1])) flat.push(flat[0]!, flat[1]!);
    // Where in the pattern the outline starts.
    let at = ((offset % total) + total) % total, k = 0;
    while (at >= pattern[k]!) { at -= pattern[k]!; k = (k + 1) % pattern.length; }
    let left = pattern[k]! - at, on = k % 2 === 0;
    let points: [number, number][] = on ? [[flat[0]!, flat[1]!]] : [];
    const close = () => {
      if (points.length > 1) out.push({ start: points[0]!, closed: false, segs: points.slice(1).map((q) => ({ c1: q, c2: q, p: q })) } as SubPath);
      points = [];
    };
    for (let i = 2; i < flat.length; i += 2) {
      let x = flat[i - 2]!, y = flat[i - 1]!;
      const x1 = flat[i]!, y1 = flat[i + 1]!;
      let length = Math.hypot(x1 - x, y1 - y);
      while (length > left) {
        const t = left / length;
        x += (x1 - x) * t; y += (y1 - y) * t;
        length -= left;
        if (on) { points.push([x, y]); close(); } else points = [[x, y]];
        k = (k + 1) % pattern.length;
        left = pattern[k]!;
        on = !on;
        // A pattern of zeros where it stands: nothing to walk.
        if (!(left > 0) && !(pattern[(k + 1) % pattern.length]! > 0)) break;
      }
      left -= length;
      if (on) points.push([x1, y1]);
    }
    close();
  }
  return out;
}

/** The ribbon of strokeFrame as plain numbers: three per vertex of `center` and `push`, three indices per triangle. */
function ribbon(shape: Shape, scale: number, maxLength: number, arc = ARC): { center: number[]; push: number[]; index: number[] } | null {
  const join = shape.style['stroke-linejoin'] ?? 'miter', cap = shape.style['stroke-linecap'] ?? 'butt';
  const limit = number(shape.style['stroke-miterlimit'], 4);
  const center: number[] = [], push: number[] = [], index: number[] = [];
  const vertex = (x: number, y: number, px: number, py: number) => { center.push(x, y, 0); push.push(px, py, 0); return center.length / 3 - 1; };
  const turned = (x: number, y: number, angle: number): [number, number] => { const c = Math.cos(angle), s = Math.sin(angle); return [x * c - y * s, x * s + y * c]; };
  /** A fan about (x, y): from the push (px, py), turning `angle` in all. */
  const fan = (x: number, y: number, px: number, py: number, angle: number, from?: number, to?: number) => {
    const steps = Math.max(1, Math.ceil(Math.abs(angle) / arc));
    const hub = vertex(x, y, 0, 0);
    let last = from ?? vertex(x, y, px, py);
    for (let k = 1; k <= steps; k++) {
      const [qx, qy] = turned(px, py, (angle * k) / steps);
      const next = k === steps && to !== undefined ? to : vertex(x, y, qx, qy);
      index.push(hub, last, next);
      last = next;
    }
  };
  for (const sub of dashes(shape, scale, maxLength) ?? shape.subpaths) {
    if (!sub.segs.length) continue;
    const flat = flatten(sub, scale, maxLength);
    const xs: number[] = [], ys: number[] = [];
    for (let i = 0; i < flat.length; i += 2) {
      const n = xs.length;
      if (n && Math.hypot(flat[i]! - xs[n - 1]!, flat[i + 1]! - ys[n - 1]!) < 1e-6) continue;
      xs.push(flat[i]!); ys.push(flat[i + 1]!);
    }
    let closed = !!sub.closed;
    if (closed && xs.length > 1 && Math.hypot(xs[0]! - xs[xs.length - 1]!, ys[0]! - ys[ys.length - 1]!) < 1e-6) { xs.pop(); ys.pop(); }
    const n = xs.length;
    if (n < 2) continue;
    if (n < 3) closed = false;
    const pieces = closed ? n : n - 1;
    // Each piece's direction and half normal (per unit of width).
    const dx: number[] = [], dy: number[] = [];
    for (let i = 0; i < pieces; i++) {
      const j = (i + 1) % n, len = Math.hypot(xs[j]! - xs[i]!, ys[j]! - ys[i]!) || 1;
      dx.push((xs[j]! - xs[i]!) / len); dy.push((ys[j]! - ys[i]!) / len);
    }
    // For each piece, its two vertices at its start and at its end (left, right).
    const start: [number, number][] = new Array(pieces), end: [number, number][] = new Array(pieces);
    const pair = (i: number, piece: number, back = 0): [number, number] => {
      const hx = -dy[piece]! / 2, hy = dx[piece]! / 2;
      return [vertex(xs[i]!, ys[i]!, hx + dx[piece]! * back, hy + dy[piece]! * back), vertex(xs[i]!, ys[i]!, -hx + dx[piece]! * back, -hy + dy[piece]! * back)];
    };
    for (let i = 0; i < n; i++) {
      const b = i < pieces ? i : -1, a = i > 0 ? i - 1 : closed ? pieces - 1 : -1;
      if (a < 0 || b < 0) {
        // An open end: square caps reach half a width further.
        const piece = a < 0 ? b : a, reach = cap === 'square' ? (a < 0 ? -0.5 : 0.5) : 0;
        const [l, r] = pair(i, piece, reach);
        if (a < 0) start[piece] = [l, r]; else end[piece] = [l, r];
        if (cap === 'round') {
          const hx = -dy[piece]! / 2, hy = dx[piece]! / 2;
          if (a < 0) fan(xs[i]!, ys[i]!, hx, hy, Math.PI, l, r); else fan(xs[i]!, ys[i]!, -hx, -hy, Math.PI, r, l);
        }
        continue;
      }
      const dot = dx[a]! * dx[b]! + dy[a]! * dy[b]!, cross = dx[a]! * dy[b]! - dy[a]! * dx[b]!;
      if (dot > SMOOTH) {
        // Nearly straight: one pair on the mitre, for both pieces.
        const k = 0.5 / (1 + dot), mx = (-dy[a]! - dy[b]!) * k, my = (dx[a]! + dx[b]!) * k;
        end[a] = start[b] = [vertex(xs[i]!, ys[i]!, mx, my), vertex(xs[i]!, ys[i]!, -mx, -my)];
        continue;
      }
      // A corner: each piece its own pair, and the join on the outside.
      const ea = (end[a] = pair(i, a)), sb = (start[b] = pair(i, b));
      const side = cross > 0 ? -1 : 1, which = side > 0 ? 0 : 1;
      const ax = (-dy[a]! / 2) * side, ay = (dx[a]! / 2) * side, bx = (-dy[b]! / 2) * side, by = (dx[b]! / 2) * side;
      const angle = Math.atan2(cross, dot);
      if (join === 'round') fan(xs[i]!, ys[i]!, ax, ay, angle, ea[which], sb[which]);
      else {
        const hub = vertex(xs[i]!, ys[i]!, 0, 0);
        // The mitre's tip, while it isn't longer than the limit allows.
        const reach = 1 / Math.max(1e-6, Math.cos(angle / 2));
        if (join === 'miter' && reach <= limit) {
          const k = 1 / Math.max(1e-6, 1 + dot);
          const tip = vertex(xs[i]!, ys[i]!, (ax + bx) * k, (ay + by) * k);
          index.push(hub, ea[which], tip, hub, tip, sb[which]);
        } else index.push(hub, ea[which], sb[which]);
      }
    }
    for (let i = 0; i < pieces; i++) {
      const [l0, r0] = start[i]!, [l1, r1] = end[i]!;
      index.push(l0, r0, l1, r0, r1, l1);
    }
  }
  return index.length ? { center, push, index } : null;
}

/** A fill as triangles that don't overlap: x, y pairs and three indices per triangle. */
export interface FillMesh { points: number[]; index: number[] }

/** Whether two pieces cross (touching at an end doesn't count). */
function crossing(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): boolean {
  const side = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => (qx - px) * (ry - py) - (qy - py) * (rx - px);
  const d1 = side(cx, cy, dx, dy, ax, ay), d2 = side(cx, cy, dx, dy, bx, by), d3 = side(ax, ay, bx, by, cx, cy), d4 = side(ax, ay, bx, by, dx, dy);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/** Whether a contour (x, y pairs) turns one way all along, once around: convex. */
function convex(pts: number[]): boolean {
  const n = pts.length;
  let sign = 0, turned = 0;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n, k = (i + 4) % n;
    const ux = pts[j]! - pts[i]!, uy = pts[j + 1]! - pts[i + 1]!, vx = pts[k]! - pts[j]!, vy = pts[k + 1]! - pts[j + 1]!;
    const cross = ux * vy - uy * vx;
    if (cross > 1e-12) { if (sign < 0) return false; sign = 1; } else if (cross < -1e-12) { if (sign > 0) return false; sign = -1; }
    turned += Math.abs(Math.atan2(cross, ux * vx + uy * vy));
  }
  // More than one turn: a star polygon that winds twice.
  return turned < 2 * Math.PI + 1e-3;
}

/**
 * The triangles between a convex outline and a convex hole inside it (x, y pairs; their points start at `base`
 * and `hole`): both walked round the hole's centre, a triangle each time one of them steps on.
 */
function band(outer: number[], inner: number[], base: number, hole: number, index: number[]): void {
  const n = outer.length / 2, m = inner.length / 2;
  let cx = 0, cy = 0;
  for (let i = 0; i < m; i++) { cx += inner[i * 2]!; cy += inner[i * 2 + 1]!; }
  cx /= m; cy /= m;
  // Each contour's points by angle, counter-clockwise from its first one at or after -π.
  const round = (pts: number[], count: number) => {
    let area = 0;
    for (let i = 0, j = count - 1; i < count; j = i, i++) area += pts[j * 2]! * pts[i * 2 + 1]! - pts[i * 2]! * pts[j * 2 + 1]!;
    const step = area > 0 ? 1 : -1;
    let first = 0, least = Infinity;
    const angle = (i: number) => Math.atan2(pts[i * 2 + 1]! - cy, pts[i * 2]! - cx);
    for (let i = 0; i < count; i++) { const a = angle(i); if (a < least) { least = a; first = i; } }
    const order: number[] = [], angles: number[] = [];
    for (let k = 0; k <= count; k++) {
      const i = (((first + step * k) % count) + count) % count;
      order.push(i);
      angles.push(k === count ? least + 2 * Math.PI : angle(i));
    }
    return { order, angles };
  };
  const A = round(outer, n), B = round(inner, m);
  let a = 0, b = 0;
  while (a < n || b < m) {
    if (a < n && (b >= m || A.angles[a + 1]! <= B.angles[b + 1]!)) { index.push(base + A.order[a]!, base + A.order[a + 1]!, hole + B.order[b]!); a++; }
    else { index.push(base + A.order[a]!, hole + B.order[b + 1]!, hole + B.order[b]!); b++; }
  }
}

/** Whether (x, y) is inside a contour (x, y pairs). */
function inside(pts: number[], x: number, y: number): boolean {
  let hit = false;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    const xi = pts[i]!, yi = pts[i + 1]!, xj = pts[j]!, yj = pts[j + 1]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/**
 * Outlines filled opaque of which none lies inside another (so none is a hole, by either rule), which may touch or
 * overlap one another: each is filled on its own, as a whole. Where two overlap their pixels are covered twice, which
 * an opaque fill doesn't show. (Pixels of a glyph that a Taper bent: their shared sides no longer match exactly.)
 */
export const overlapping = new WeakSet<SubPath[]>();
/** Whether no outline's box lies strictly inside another's (by their points, curves' handles left out). */
export function unnested(subpaths: SubPath[]): boolean {
  const boxes: [number, number, number, number][] = [];
  for (const sp of subpaths) {
    if (!sp.segs.length) continue;
    let x0 = sp.start[0], y0 = sp.start[1], x1 = x0, y1 = y0;
    for (const g of sp.segs) { const [x, y] = g.p; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    boxes.push([x0, y0, x1, y1]);
  }
  const e = 1e-6;
  for (const a of boxes) for (const b of boxes)
    if (a !== b && b[0] > a[0] + e && b[1] > a[1] + e && b[2] < a[2] - e && b[3] < a[3] - e) return false;
  return boxes.length > 0;
}

/** Pieces longer than this make `fillMesh` give up checking (it compares them all with each other). */
const MAX_CHECKED = 3000;

/**
 * The fill of a drawing as triangles, each pixel covered once: what many copies drawn together need (the
 * stencil way, exact for any outline, paints one shape at a time). For contours that don't cross themselves or
 * each other, with their holes by the fill rule; `check` looks for crossings and gives null when there are any.
 * With `maxLength` (a fill the GPU will bend), no piece of the outline is longer than it and the triangles inside
 * are cut to eight times that, so they follow the bend.
 */
/** `inner`: how much longer than the outline's pieces the edges inside may be (INNER; a picture, which shows every edge it is bent along, less). */
export function fillMesh(shape: Shape, scale = 1, maxLength = Infinity, check = false, checked = MAX_CHECKED, inner = INNER): FillMesh | null {
  const contours: { pts: number[]; sign: number }[] = [];
  for (const sub of shape.subpaths) {
    if (!sub.segs.length) continue;
    const flat = flatten(sub, scale, maxLength);
    const pts: number[] = [];
    for (let i = 0; i < flat.length; i += 2) {
      const n = pts.length;
      if (n && Math.hypot(flat[i]! - pts[n - 2]!, flat[i + 1]! - pts[n - 1]!) < 1e-9) continue;
      pts.push(flat[i]!, flat[i + 1]!);
    }
    if (pts.length > 2 && Math.hypot(pts[0]! - pts[pts.length - 2]!, pts[1]! - pts[pts.length - 1]!) < 1e-9) pts.length -= 2;
    if (pts.length < 6) continue;
    let area = 0;
    for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) area += pts[j]! * pts[i + 1]! - pts[i]! * pts[j + 1]!;
    if (Math.abs(area) < 1e-9) continue;
    contours.push({ pts, sign: area > 0 ? 1 : -1 });
  }
  if (!contours.length) return null;
  // Each contour's box: contours apart (many shapes drawn as one: a grid of rings) are never compared point by point.
  const boxes = contours.map(({ pts }) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < pts.length; i += 2) { const x = pts[i]!, y = pts[i + 1]!; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return [x0, y0, x1, y1] as const;
  });
  if (check) {
    // `checked`: the comparisons of two pieces it may make, as many as an outline of that many pieces would take.
    let left = (checked * checked) / 2;
    for (let a = 0; a < contours.length; a++) for (let b = a; b < contours.length; b++) {
      const A = boxes[a]!, B = boxes[b]!;
      if (A[0] > B[2] || B[0] > A[2] || A[1] > B[3] || B[1] > A[3]) continue;
      const p = contours[a]!.pts, q = contours[b]!.pts;
      // A convex contour (a circle, a box) doesn't cross itself.
      if (a === b && convex(p)) continue;
      if ((left -= (p.length * q.length) / (a === b ? 8 : 4)) < 0) return null;
      for (let i = 0, i0 = p.length - 2; i < p.length; i0 = i, i += 2) {
        const ax = p[i0]!, ay = p[i0 + 1]!, bx = p[i]!, by = p[i + 1]!;
        // A piece outside the other contour's box crosses nothing of it.
        if (a !== b && ((ax < B[0] && bx < B[0]) || (ax > B[2] && bx > B[2]) || (ay < B[1] && by < B[1]) || (ay > B[3] && by > B[3]))) continue;
        const lx = ax < bx ? ax : bx, hx = ax < bx ? bx : ax, ly = ay < by ? ay : by, hy = ay < by ? by : ay;
        for (let j = a === b ? i + 2 : 0, j0 = a === b ? i : q.length - 2; j < q.length; j0 = j, j += 2) {
          const cx = q[j0]!, cy = q[j0 + 1]!, dx = q[j]!, dy = q[j + 1]!;
          if ((cx < lx && dx < lx) || (cx > hx && dx > hx) || (cy < ly && dy < ly) || (cy > hy && dy > hy)) continue;
          if (crossing(ax, ay, bx, by, cx, cy, dx, dy)) return null;
        }
      }
    }
  }
  // Each contour's containers; the fill rule then says which side of it is painted.
  const evenodd = shape.style['fill-rule'] === 'evenodd';
  const around = contours.map((c, i) => {
    const x = c.pts[0]!, y = c.pts[1]!, out: number[] = [];
    for (let j = 0; j < contours.length; j++) {
      const B = boxes[j]!;
      if (j !== i && x >= B[0] && x <= B[2] && y >= B[1] && y <= B[3] && inside(contours[j]!.pts, x, y)) out.push(j);
    }
    return out;
  });
  const whole = overlapping.has(shape.subpaths);
  const role = contours.map((c, i) => {
    if (whole) return 'outer';
    const out = evenodd ? around[i]!.length : around[i]!.reduce((w, j) => w + contours[j]!.sign, 0);
    const within = evenodd ? out + 1 : out + c.sign;
    const painted = (w: number) => (evenodd ? w % 2 !== 0 : w !== 0);
    return painted(within) === painted(out) ? 'none' : painted(within) ? 'outer' : 'hole';
  });
  const points: number[] = [], index: number[] = [];
  contours.forEach((c, i) => {
    if (role[i] !== 'outer') return;
    // Its holes: the ones right inside it (their nearest painted container is this one).
    const holes = contours.filter((_, h) => {
      if (role[h] !== 'hole') return false;
      const outers = around[h]!.filter((j) => role[j] === 'outer');
      let nearest = -1;
      for (const j of outers) if (nearest < 0 || around[j]!.length > around[nearest]!.length) nearest = j;
      return nearest === i;
    });
    const base = points.length / 2;
    for (let k = 0; k < c.pts.length; k++) points.push(c.pts[k]!);
    if (!holes.length && convex(c.pts)) {
      // Convex and whole: a fan from its first point.
      for (let k = 1; k + 1 < c.pts.length / 2; k++) index.push(base, base + k, base + k + 1);
      return;
    }
    if (holes.length === 1 && convex(c.pts) && convex(holes[0]!.pts)) {
      // A ring (a convex hole in a convex outline): a band of triangles around the hole, no ears to look for.
      const h = holes[0]!.pts, hole = points.length / 2;
      for (let k = 0; k < h.length; k++) points.push(h[k]!);
      band(c.pts, h, base, hole, index);
      return;
    }
    const data = holes.length ? c.pts.slice() : c.pts, starts: number[] = [];
    for (const h of holes) {
      starts.push(data.length / 2);
      for (let k = 0; k < h.pts.length; k++) { data.push(h.pts[k]!); points.push(h.pts[k]!); }
    }
    const faces = earcut(data, starts, 2);
    for (let k = 0; k < faces.length; k++) index.push(base + faces[k]!);
  });
  if (!index.length) return null;
  if (Number.isFinite(maxLength)) refine(points, index, maxLength * inner, maxLength);
  return { points, index };
}

/** How much longer than the outline's pieces the edges inside a bent fill may be. */
const INNER = 8;
/** The same for a fill that is a picture. */
const PICTURE_INNER = 1.5;
/** The same for a Texture's pattern (a Relief's mirrors too): fine enough for its lines to bend with no kinks, at a quarter of the triangles. */
const TEXTURE_INNER = 3;

/** Triangles a fill is cut into at most, however short its pieces are asked to be. */
const MAX_TRIANGLES = 60000;

/**
 * Cuts every edge longer than `limit` in two (an edge is cut for both triangles that share it: no gaps); the
 * outline's own edges, longer than `edge` (the triangulation drops points along a straight side).
 */
function refine(points: number[], index: number[], limit: number, edge: number): void {
  // Never more inside than the cap takes (with room left for the outline): a large fill gets longer inner edges,
  // not an outline left in long pieces where the cutting stopped.
  let area = 0;
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t]! * 2, b = index[t + 1]! * 2, c = index[t + 2]! * 2;
    area += Math.abs((points[b]! - points[a]!) * (points[c + 1]! - points[a + 1]!) - (points[c]! - points[a]!) * (points[b + 1]! - points[a + 1]!)) / 2;
  }
  limit = Math.max(limit, Math.sqrt((area * 2.5) / (MAX_TRIANGLES * 0.6)));
  const mids = new Map<number, number>();
  const keyOf = (a: number, b: number) => (a < b ? a * 4194304 + b : b * 4194304 + a);
  let shared = new Set<number>();
  const long = (a: number, b: number) => Math.hypot(points[a * 2]! - points[b * 2]!, points[a * 2 + 1]! - points[b * 2 + 1]!) > (shared.has(keyOf(a, b)) ? limit : edge);
  const mid = (a: number, b: number) => {
    const key = keyOf(a, b);
    let m = mids.get(key);
    if (m === undefined) {
      m = points.length / 2;
      points.push((points[a * 2]! + points[b * 2]!) / 2, (points[a * 2 + 1]! + points[b * 2 + 1]!) / 2);
      mids.set(key, m);
    }
    return m;
  };
  for (let pass = 0; pass < 16; pass++) {
    const next: number[] = [];
    // Edges of two triangles are inside; of one, on the outline.
    const seen = new Set<number>();
    shared = new Set();
    for (let t = 0; t < index.length; t += 3) for (let k = 0; k < 3; k++) {
      const key = keyOf(index[t + k]!, index[t + ((k + 1) % 3)]!);
      if (seen.has(key)) shared.add(key); else seen.add(key);
    }
    let cut = false;
    for (let t = 0; t < index.length; t += 3) {
      let a = index[t]!, b = index[t + 1]!, c = index[t + 2]!;
      let ab = long(a, b), bc = long(b, c), ca = long(c, a);
      const n = +ab + +bc + +ca;
      if (!n) { next.push(a, b, c); continue; }
      cut = true;
      if (n === 3) {
        const x = mid(a, b), y = mid(b, c), z = mid(c, a);
        next.push(a, x, z, x, b, y, z, y, c, x, y, z);
        continue;
      }
      // Turned so that ab is long (and, with two, bc too).
      while (!ab || (n === 2 && !bc)) { [a, b, c] = [b, c, a]; [ab, bc, ca] = [bc, ca, ab]; }
      const x = mid(a, b);
      if (n === 1) next.push(a, x, c, x, b, c);
      else { const y = mid(b, c); next.push(x, b, y, a, x, y, a, y, c); }
    }
    index.length = 0;
    for (const i of next) index.push(i);
    if (!cut || index.length / 3 > MAX_TRIANGLES) break;
  }
}

/**
 * A drawing's fill and stroke as one geometry for copies drawn together (svertikGL's Each): the fill's triangles
 * first, then the stroke's, so each copy paints its fill and then its stroke over it. As `strokeFrame`: `center`
 * and `push` (a fill's vertices aren't pushed); `push.z` says which it is, 0 fill and 1 stroke.
 */
export function copyGeometry(shape: Shape, scale: number, maxLength: number, parts: { fill: boolean; stroke: boolean; fine?: boolean }): BufferGeometry | null {
  // (A picture or a pattern bent by the warps shows the triangles it is cut into: inside, as fine as its outline.
  // `fine`: a Lift, whose steep slopes show any longer edge as a kink, inside as fine as its outline.)
  const fill = parts.fill ? fillMesh(shape, scale, maxLength, false, MAX_CHECKED, !Number.isFinite(maxLength) ? INNER : parts.fine ? 1 : shape.imageFill || shape.marble ? PICTURE_INNER : shape.texture ? TEXTURE_INNER : INNER) : null;
  const stroke = parts.stroke ? strokeFrame(shape, scale, maxLength) : null;
  if (!fill && !stroke) return null;
  const filled = fill ? fill.points.length / 2 : 0, stroked = stroke ? stroke.getAttribute('center').count : 0;
  const center = new Float32Array((filled + stroked) * 3), push = new Float32Array((filled + stroked) * 3);
  const index: number[] = [];
  if (fill) {
    for (let i = 0; i < filled; i++) { center[i * 3] = fill.points[i * 2]!; center[i * 3 + 1] = fill.points[i * 2 + 1]!; }
    for (const i of fill.index) index.push(i);
  }
  if (stroke) {
    center.set(stroke.getAttribute('center').array as Float32Array, filled * 3);
    const from = stroke.getAttribute('push').array as Float32Array;
    for (let i = 0; i < stroked; i++) { push[(filled + i) * 3] = from[i * 3]!; push[(filled + i) * 3 + 1] = from[i * 3 + 1]!; push[(filled + i) * 3 + 2] = 1; }
    const indices = stroke.index!.array;
    for (let i = 0; i < indices.length; i++) index.push(filled + indices[i]!);
    stroke.dispose();
  }
  const geometry = new BufferGeometry();
  // The centres are the positions: a draw has 16 vertex attributes at most, and a copy's data takes most of them.
  geometry.setAttribute('position', new BufferAttribute(center, 3));
  geometry.setAttribute('push', new BufferAttribute(push, 3));
  geometry.setIndex(index);
  return geometry;
}
