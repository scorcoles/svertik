import type { Geometry, Shape, SubPath, Vec2 } from '../geometry';
import { flatten, insidePolygons } from '../geometry';
import { parseColor, toHex } from '../color';
import { defineModifier, deg, fromFraction } from '../modifier';
import { LIGHT_DEFAULTS, type ResolvedLight } from '../scene';

type Vec3 = [number, number, number];

/** A solid seen in 3D (Extrude, Revolve): where it turns about, how it turns, and the camera's distance. */
export interface SolidView { pivot: Vec2; rotateX: number; rotateY: number; rotateZ: number; distance: number }

/** A point of the solid (x, y in the drawing, z towards the viewer) turned as `view` says (Z, then X, then Y, as Transform 3D). */
export function turned(v: SolidView, [x0, y0, z0]: Vec3): Vec3 {
  let x = x0 - v.pivot[0], y = y0 - v.pivot[1], z = z0;
  const [sx, cx] = [Math.sin(deg(v.rotateX)), Math.cos(deg(v.rotateX))];
  const [sy, cy] = [Math.sin(deg(v.rotateY)), Math.cos(deg(v.rotateY))];
  const [sz, cz] = [Math.sin(deg(v.rotateZ)), Math.cos(deg(v.rotateZ))];
  [x, y] = [x * cz - y * sz, x * sz + y * cz];
  [y, z] = [y * cx - z * sx, y * sx + z * cx];
  [x, z] = [x * cy + z * sy, -x * sy + z * cy];
  return [x, y, z];
}

/** A turned point on the page, with perspective (the camera at `distance`, looking at z = 0). */
export function projected(v: SolidView, [x, y, z]: Vec3): Vec2 {
  const f = v.distance / Math.max(v.distance - z, v.distance * 0.05);
  return [v.pivot[0] + x * f, v.pivot[1] + y * f];
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** A face of a solid: its corners turned (in order), and the paint it takes its colour from. */
/** `twoSided`: seen from behind too (a surface with no inside, Revolve's), lit on the side it shows. */
export interface Face { points: Vec3[]; holes?: Vec3[][]; base: Shape; paint: 'fill' | 'stroke'; twoSided?: boolean }

/**
 * The faces of a solid drawn as flat shapes: the ones turned away left out, the rest from the furthest to the nearest,
 * each one lit by `light` (the document's; its default when it has none): as bright as its own colour facing the
 * viewer straight, darker turned away from the light, brighter towards it, with its shine. Each face is an element.
 * `shade` (0–1): how much the light changes them.
 */
export function drawFaces(faces: Face[], v: SolidView, light: ResolvedLight | undefined, shade: number, viewBox: Geometry['viewBox']): Geometry {
  const l = light ?? LIGHT_DEFAULTS;
  const a = deg(l.angle), e = deg(l.elevation);
  const toLight: Vec3 = [Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e)];
  const half = unit([toLight[0], toLight[1], toLight[2] + 1]);
  const flat = l.ambient + (1 - l.ambient) * Math.max(0.05, toLight[2]);
  const tint = parseColor(l.color) ?? [255, 255, 255, 1];
  const seen: { depth: number; shape: Shape }[] = [];
  for (const face of faces) {
    const pts = face.points;
    if (pts.length < 3) continue;
    // Its normal by Newell's method (any polygon, however many corners), towards the viewer when it faces them.
    let n: Vec3 = [0, 0, 0];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]!, q = pts[(i + 1) % pts.length]!;
      n = [n[0] + (p[1] - q[1]) * (p[2] + q[2]), n[1] + (p[2] - q[2]) * (p[0] + q[0]), n[2] + (p[0] - q[0]) * (p[1] + q[1])];
    }
    if (!(Math.hypot(n[0], n[1], n[2]) > 1e-9)) continue;
    n = unit(n);
    const centre: Vec3 = pts.reduce((s, p) => [s[0] + p[0] / pts.length, s[1] + p[1] / pts.length, s[2] + p[2] / pts.length], [0, 0, 0] as Vec3);
    // Seen from the camera (at z = distance): faces whose normal looks away are behind the solid.
    const eye = unit(sub([0, 0, v.distance], centre));
    if (dot(n, eye) <= 1e-4) {
      if (!face.twoSided) continue;
      n = [-n[0], -n[1], -n[2]];
    }
    const lit = (l.ambient + (1 - l.ambient) * Math.max(0, dot(n, toLight))) / flat;
    const shine = Math.max(0, Math.pow(Math.max(0, dot(n, half)), 32) - Math.pow(Math.max(0, half[2]), 32)) * l.shine;
    const style = { ...face.base.style };
    const key = face.paint === 'fill' ? 'fill' : 'stroke';
    const own = parseColor(style[key]) ?? [128, 128, 128, 1];
    const k = 1 + (Math.min(lit, 1.35) - 1) * shade;
    const colour = toHex([
      Math.round(Math.max(0, Math.min(255, own[0] * k + tint[0] * shine * shade))),
      Math.round(Math.max(0, Math.min(255, own[1] * k + tint[1] * shine * shade))),
      Math.round(Math.max(0, Math.min(255, own[2] * k + tint[2] * shine * shade))),
      own[3],
    ]);
    const ring = (list: Vec3[]): SubPath => {
      const at = list.map((p) => projected(v, p));
      return { start: at[0]!, closed: true, segs: at.slice(1).concat([at[0]!]).map((p) => ({ c1: p, c2: p, p })) };
    };
    style.fill = colour;
    // (Its own colour round its edge too: faces side by side show no seam between them.)
    style.stroke = colour;
    style['stroke-width'] = '0.6';
    style['stroke-linejoin'] = 'round';
    style['fill-rule'] = 'evenodd';
    delete style['stroke-dasharray'];
    const subpaths = [ring(pts), ...(face.holes ?? []).map(ring)];
    seen.push({ depth: centre[2], shape: { ...face.base, style, subpaths } });
  }
  seen.sort((x, y) => x.depth - y.depth);
  return { viewBox, shapes: seen.map((s, i) => ({ ...s.shape, clone: i })) };
}

/** The view of a solid from Extrude's or Revolve's parameters, about the drawing's box. */
export function solidView(p: { rotateX: number; rotateY: number; rotateZ: number; perspective: number; pivot: [number, number] }, bounds: { x: number; y: number; width: number; height: number }): SolidView {
  return { pivot: fromFraction(bounds, p.pivot), rotateX: p.rotateX, rotateY: p.rotateY, rotateZ: p.rotateZ, distance: Math.max(1, p.perspective * Math.max(bounds.width, bounds.height)) };
}

const VIEW = {
  rotateX: { type: 'angle' as const, default: 25, label: 'Tilt X', group: 'View' },
  rotateY: { type: 'angle' as const, default: -30, label: 'Tilt Y', group: 'View' },
  rotateZ: { type: 'angle' as const, default: 0, label: 'Spin Z', group: 'View' },
  perspective: { type: 'number' as const, default: 3, min: 0.5, max: 20, step: 0.1, unit: 'fraction', label: 'Perspective', group: 'View', ramp: false },
  pivot: { type: 'point' as const, default: [0.5, 0.5] as [number, number], unit: 'fraction' as const, label: 'Pivot', group: 'View' },
  shade: { type: 'number' as const, display: 'percent' as const, default: 1, min: 0, max: 1, step: 0.01, label: 'Shade', group: 'Light' },
};
export const SOLID_VIEW_PARAMS = VIEW;

/** Points along a subpath, finer the larger the drawing (straight segments stay two points). */
export function outlineOf(sp: SubPath, size: number): Vec2[] {
  const per = Math.max(4, Math.min(24, Math.round(size / 40)));
  const out: Vec2[] = [sp.start];
  let p0 = sp.start;
  for (const s of sp.segs) {
    const straight = s.c1[0] === p0[0] && s.c1[1] === p0[1] && s.c2[0] === s.p[0] && s.c2[1] === s.p[1];
    if (straight) out.push(s.p);
    else out.push(...flatten({ start: p0, segs: [s], closed: false }, per).slice(1));
    p0 = s.p;
  }
  if (sp.closed && out.length > 1) {
    const a = out[0]!, b = out[out.length - 1]!;
    if (Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9) out.pop();
  }
  // (Points in a straight line are one side, not several: no stripes along a flat side.)
  const kept: Vec2[] = [];
  for (let i = 0; i < out.length; i++) {
    const p = out[i]!, a = kept[kept.length - 1], b = out[i + 1] ?? (sp.closed ? kept[0] : undefined);
    if (a && b) {
      const ux = p[0] - a[0], uy = p[1] - a[1], wx = b[0] - p[0], wy = b[1] - p[1];
      const lu = Math.hypot(ux, uy), lw = Math.hypot(wx, wy);
      if (lu < 1e-9 || (lw > 1e-9 && Math.abs(ux * wy - uy * wx) / (lu * lw) < 1e-4 && ux * wx + uy * wy > 0)) continue;
    }
    kept.push(p);
  }
  return kept.length >= 2 ? kept : out;
}

/**
 * Extrude: the drawing pushed back Depth px into a solid and seen turned in 3D. Its fill is the front face (and the
 * back one, seen from behind), each stretch of its outline a side; an open line becomes a wall. Faces turned away
 * are left out and the rest drawn from the furthest to the nearest, each one an element, lit by the document's light
 * (Document › Lighting; its default when off).
 */
export const extrude = defineModifier({
  type: 'extrude',
  label: 'Extrude',
  kind: 'generator',
  params: {
    depth: { type: 'number', default: 60, min: 0, max: 2000, step: 1, unit: 'px', label: 'Depth', sliderCurve: 'quadratic', random: [20, 160] },
    ...VIEW,
  },
  apply(geo, p, ctx): Geometry {
    const v = solidView(p, ctx.bounds);
    const size = Math.max(ctx.bounds.width, ctx.bounds.height);
    const faces: Face[] = [];
    const t = (x: number, y: number, z: number) => turned(v, [x, y, z]);
    for (const shape of geo.shapes) {
      const filled = (shape.style.fill ?? 'black') !== 'none';
      const stroked = !!shape.style.stroke && shape.style.stroke !== 'none';
      const rings = shape.subpaths.map((sp) => ({ pts: outlineOf(sp, size), closed: sp.closed && filled }));
      const closed = rings.filter((r) => r.closed && r.pts.length > 2);
      const areaOf = (pts: Vec2[]) => { let a = 0; for (let i = 0; i < pts.length; i++) { const u = pts[i]!, w = pts[(i + 1) % pts.length]!; a += u[0] * w[1] - w[0] * u[1]; } return a / 2; };
      if (closed.length) {
        // Front and back: the fill, every ring of it in one face (even-odd: holes stay holes), the first ring turned
        // so the face looks out of the solid.
        const first = areaOf(closed[0]!.pts) >= 0;
        const ring = (pts: Vec2[], z: number, front: boolean) => { const q = pts.map(([x, y]) => t(x, y, z)); return first === front ? q : q.reverse(); };
        faces.push({ points: ring(closed[0]!.pts, 0, true), holes: closed.slice(1).map((r) => ring(r.pts, 0, true)), base: shape, paint: 'fill' });
        faces.push({ points: ring(closed[0]!.pts, -p.depth, false), holes: closed.slice(1).map((r) => ring(r.pts, -p.depth, false)), base: shape, paint: 'fill' });
      }
      if (!(p.depth > 0)) continue;
      for (const r of rings) {
        if (r.pts.length < 2 || (!r.closed && !stroked && !filled)) continue;
        const n = r.pts.length, edges = r.closed ? n : n - 1;
        // Which way the sides face: out of the fill. A ring inside an odd number of others is a hole, its sides face into it.
        const hole = r.closed && closed.filter((o) => o !== r && insidePolygons([o.pts], r.pts[0]!)).length % 2 === 1;
        const out = (areaOf(r.pts) >= 0) !== hole;
        const paint = r.closed ? 'fill' : 'stroke';
        for (let i = 0; i < edges; i++) {
          const a = r.pts[i]!, b = r.pts[(i + 1) % n]!;
          if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6) continue;
          const quad = [t(a[0], a[1], 0), t(b[0], b[1], 0), t(b[0], b[1], -p.depth), t(a[0], a[1], -p.depth)];
          const facing = out ? [...quad].reverse() : quad;
          faces.push({ points: facing, base: shape, paint });
          // An open wall is seen from both sides.
          if (!r.closed) faces.push({ points: [...facing].reverse(), base: shape, paint });
        }
      }
    }
    if (!faces.length) return geo;
    return drawFaces(faces, v, ctx.light, p.shade, geo.viewBox);
  },
});
