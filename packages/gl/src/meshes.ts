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
  LessDepth, ReplaceStencilOp, Vector2, ZeroStencilOp, type Side, type StencilOp,
} from 'three';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';

/** A paint the GPU can draw: a colour and its opacity (gradients and patterns: their first colour for now). */
export interface Paint { color: Color; opacity: number }

const GRADIENT = /^url\(#?([^)]+)\)$/;

// Colours stay in sRGB, as the browser blends SVG and CSS: the view renders without colour conversion, so a
// translucent shape over another mixes exactly as in SVG (three's linear blending makes them lighter).
const linear = (rgba: readonly number[]) => new Color().setRGB(rgba[0]! / 255, rgba[1]! / 255, rgba[2]! / 255, LinearSRGBColorSpace);

/** The colour of `value` (fill or stroke) for this shape, or null for none. */
export function paintOf(shape: Shape, value: string | undefined): Paint | null {
  if (!value || value === 'none' || value === 'transparent') return null;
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

/** How finely a subpath's curves are cut: about one point every 3 screen px (`scale`: px per unit). */
function divisionsFor(sub: SubPath, scale: number): number {
  let length = 0;
  let [x, y] = sub.start;
  for (const seg of sub.segs) {
    // The control polygon's length: never shorter than the curve.
    length += Math.hypot(seg.c1[0] - x, seg.c1[1] - y) + Math.hypot(seg.c2[0] - seg.c1[0], seg.c2[1] - seg.c1[1]) + Math.hypot(seg.p[0] - seg.c2[0], seg.p[1] - seg.c2[1]);
    [x, y] = seg.p;
  }
  return Math.max(1, Math.min(4096, Math.ceil((length * scale) / 3)));
}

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
  const per = Math.max(1, Math.ceil(divisionsFor(sub, scale) / Math.max(1, sub.segs.length)));
  let [x, y] = sub.start;
  for (const { c1, c2, p } of sub.segs) {
    const pieces = Number.isFinite(maxLength) ? Math.min(4096, Math.ceil((Math.hypot(c1[0] - x, c1[1] - y) + Math.hypot(c2[0] - c1[0], c2[1] - c1[1]) + Math.hypot(p[0] - c2[0], p[1] - c2[1])) / maxLength)) : 1;
    if (straight(x, y, c1, c2, p)) {
      for (let i = 1; i <= pieces; i++) out.push(x + ((p[0] - x) * i) / pieces, y + ((p[1] - y) * i) / pieces);
    } else {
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

/** The stroke as triangles (each subpath with its joins and caps), or null when it has none. */
export function strokeGeometry(shape: Shape, scale = 1, maxLength = Infinity): BufferGeometry | null {
  const width = number(shape.style['stroke-width'], 1);
  if (!(width > 0)) return null;
  const style = SVGLoader.getStrokeStyle(width, '#000', (shape.style['stroke-linejoin'] ?? 'miter') as 'miter', (shape.style['stroke-linecap'] ?? 'butt') as 'butt', number(shape.style['stroke-miterlimit'], 4));
  const parts: BufferGeometry[] = [];
  for (const sub of shape.subpaths) {
    if (!sub.segs.length) continue;
    const flat = flatten(sub, scale, maxLength);
    const points: Vector2[] = [];
    for (let i = 0; i < flat.length; i += 2) points.push(new Vector2(flat[i], flat[i + 1]));
    // pointsToStroke reads a closed outline from its last point equal to the first.
    if (sub.closed && points.length > 1 && !points[0]!.equals(points[points.length - 1]!)) points.push(points[0]!.clone());
    if (points.length < 2) continue;
    const part = SVGLoader.pointsToStroke(points, style, 12, 0.001);
    if (part) parts.push(part);
  }
  if (!parts.length) return null;
  if (parts.length === 1) return parts[0]!;
  const total = parts.reduce((n, g) => n + g.getAttribute('position').count, 0);
  const positions = new Float32Array(total * 3);
  let at = 0;
  for (const g of parts) {
    positions.set(g.getAttribute('position').array as Float32Array, at);
    at += g.getAttribute('position').count * 3;
    g.dispose();
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new BufferAttribute(positions, 3));
  return out;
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

/**
 * The stroke as its centre line plus, for every vertex, how far the width pushes it (per unit of width): built at
 * widths 1 and 2, whose vertices differ only by that push (joins and caps grow with the width). Each copy can then
 * have its own width on the GPU. Null when the two don't match vertex for vertex.
 */
export function strokeFrame(shape: Shape, scale = 1, maxLength = Infinity): BufferGeometry | null {
  const at = (width: number) => strokeGeometry({ ...shape, style: { ...shape.style, 'stroke-width': String(width) } }, scale, maxLength);
  const one = at(1), two = at(2);
  if (!one || !two) return null;
  const a = one.getAttribute('position'), b = two.getAttribute('position');
  if (a.count !== b.count) return null;
  const center = new Float32Array(a.count * 3), push = new Float32Array(a.count * 3);
  for (let i = 0; i < a.count; i++) {
    const dx = b.getX(i) - a.getX(i), dy = b.getY(i) - a.getY(i);
    center[i * 3] = a.getX(i) - dx;
    center[i * 3 + 1] = a.getY(i) - dy;
    push[i * 3] = dx;
    push[i * 3 + 1] = dy;
  }
  two.dispose();
  one.setAttribute('center', new BufferAttribute(center, 3));
  one.setAttribute('push', new BufferAttribute(push, 3));
  return one;
}
