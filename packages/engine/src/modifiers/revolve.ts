import type { Geometry, Vec2 } from '../geometry';
import { defineModifier } from '../modifier';
import { outlineOf, solidResult, SOLID_VIEW_PARAMS, type Face, type SolidView } from './extrude';
import { builtFaces } from '../solidshape';

const { pivot: _pivot, ...VIEW } = SOLID_VIEW_PARAMS;

/**
 * Revolve: the drawing as a profile turned about an axis into a solid (a half circle: a ball; a circle off the axis:
 * a ring; a slanted line: a cone), seen turned in 3D. Axis: vertical or horizontal, At: where across the drawing's
 * box it stands (0: its left or top edge). Sweep: how far round (less than 360°: an open solid, its ends closed with
 * the profile when it is filled), Segments: how many steps round. Its faces are drawn from the furthest to the
 * nearest, each an element, lit by the document's light (Document › Lighting; its default when off).
 */
export const revolve = defineModifier({
  type: 'revolve',
  label: 'Revolve',
  kind: 'generator',
  params: {
    axis: { type: 'enum', default: 'vertical', options: ['vertical', 'horizontal'] as const, label: 'Axis', animatable: false },
    at: { type: 'number', display: 'percent', default: 0, min: -3, max: 3, step: 0.01, label: 'At' },
    sweep: { type: 'number', default: 360, min: 1, max: 360, step: 1, unit: '°', label: 'Sweep' },
    close: { type: 'boolean', default: false, label: 'Close gaps' },
    segments: { type: 'number', default: 32, min: 3, max: 128, step: 1, label: 'Segments', ramp: false },
    ...VIEW,
  },
  apply(geo, p, ctx): Geometry {
    const b = ctx.bounds;
    if (!(b.width > 0 || b.height > 0)) return geo;
    const vertical = p.axis !== 'horizontal';
    // The axis: a line through the box at At; the solid turns about its middle.
    const ax = b.x + p.at * b.width, ay = b.y + p.at * b.height;
    const pivot: Vec2 = vertical ? [ax, b.y + b.height / 2] : [b.x + b.width / 2, ay];
    const size = Math.max(b.width, b.height);
    const v: SolidView = { pivot, rotateX: p.rotateX, rotateY: p.rotateY, rotateZ: p.rotateZ, distance: Math.max(1, p.perspective * size * 2) };
    const n = Math.max(3, Math.round(p.segments)), sweep = Math.max(1, Math.min(360, p.sweep));
    const full = sweep >= 360, steps = full ? n : Math.max(1, Math.round((n * sweep) / 360));
    // A profile point turned θ about the axis (z towards the viewer).
    const round = ([x, y]: Vec2, th: number): [number, number, number] => {
      const c = Math.cos(th), s = Math.sin(th);
      return vertical ? [ax + (x - ax) * c, y, (x - ax) * s] : [x, ay + (y - ay) * c, (y - ay) * s];
    };
    const at = (q: Vec2, k: number) => round(q, (((sweep * k) / steps) * Math.PI) / 180);
    const faces = builtFaces('revolve', geo, p, b, () => {
    const faces: Face[] = [];
    for (const shape of geo.shapes) {
      const filled = (shape.style.fill ?? 'black') !== 'none';
      const paint = filled ? 'fill' : 'stroke';
      if (!filled && !(shape.style.stroke && shape.style.stroke !== 'none')) continue;
      for (const sp of shape.subpaths) {
        let pts = outlineOf(sp, size), closed = sp.closed;
        if (pts.length < 2) continue;
        // Close gaps: an open profile is closed through the axis (its ends drawn in to it), so the solid has no
        // holes where its ends turn, and an open sweep's two cuts are closed too.
        if (p.close && !closed) {
          const onAxis = ([x, y]: Vec2): Vec2 => (vertical ? [ax, y] : [x, ay]);
          const near = (a: Vec2, c: Vec2) => Math.hypot(a[0] - c[0], a[1] - c[1]) < 1e-6 * size;
          const first = onAxis(pts[0]!), last = onAxis(pts[pts.length - 1]!);
          pts = [...(near(first, pts[0]!) ? [] : [first]), ...pts, ...(near(last, pts[pts.length - 1]!) ? [] : [last])];
          closed = true;
        }
        const ring = closed ? [...pts, pts[0]!] : pts;
        // Its surface: round the axis as long as the widest turn, down the profile as long as it is.
        const reach = Math.max(...ring.map(([x, y]) => Math.abs(vertical ? x - ax : y - ay)), 1);
        const across = (k: number) => ((sweep * k) / steps) * (Math.PI / 180) * reach;
        let down = 0;
        for (let i = 0; i + 1 < ring.length; i++) {
          const a = ring[i]!, c = ring[i + 1]!;
          const next = down + Math.hypot(c[0] - a[0], c[1] - a[1]);
          for (let k = 0; k < steps; k++) faces.push({ points: [at(a, k), at(c, k), at(c, k + 1), at(a, k + 1)], base: shape, paint, twoSided: true, smooth: true, uv: [[across(k), down], [across(k), next], [across(k + 1), next], [across(k + 1), down]] });
          down = next;
        }
        // An open solid's two ends: the profile itself, where it is filled.
        if (!full && closed && (filled || p.close) && pts.length > 2) {
          faces.push({ points: pts.map((q) => at(q, 0)), base: shape, paint, twoSided: true, uv: [...pts] });
          faces.push({ points: pts.map((q) => at(q, steps)), base: shape, paint, twoSided: true, uv: [...pts] });
        }
      }
    }
    return faces;
    });
    if (!faces.length) return geo;
    return solidResult(faces, v, ctx.light, p.shade, geo.viewBox, ctx.solids);
  },
});
