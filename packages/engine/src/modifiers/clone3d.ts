import type { Geometry, Shape, SubPath, Vec2 } from '../geometry';
import { defineModifier } from '../modifier';
import { drawFaces, projected, SOLID_VIEW_PARAMS, solidView, turned, type Face, type SolidModel, type SolidView } from './extrude';

type Vec3 = [number, number, number];
const { pivot: _pivot, shade: _shade, ...VIEW } = SOLID_VIEW_PARAMS;

/** A copy: where it goes (from the original, in its own space) and how it is turned about its middle. */
interface Copy { offset: Vec3; axis: 'x' | 'y' | 'z'; angle: number; row?: number; column?: number }

/** `q` turned `angle` radians about `axis` (the same turns a radial ring places its copies by). */
function spin(q: Vec3, axis: Copy['axis'], angle: number): Vec3 {
  if (!angle) return q;
  const c = Math.cos(angle), s = Math.sin(angle);
  const [x, y, z] = q;
  if (axis === 'y') return [x * c + z * s, y, -x * s + z * c];
  if (axis === 'x') return [x, y * c - z * s, y * s + z * c];
  return [x * c - y * s, x * s + y * c, z];
}

/**
 * Clone 3D: copies of the drawing placed in space, seen with one camera: a grid of Columns × Rows × Layers (Spacing
 * along each axis, in sizes of the drawing), a ring of Count round an Axis (Radius in sizes; Align turns each copy
 * as the ring does) or a line of Count, each Offset further. After a solid (Extrude, Revolve, Polyhedron, a 3D shape)
 * it copies the solid, seen and lit as it is, the faces of all copies drawn together from the furthest to the
 * nearest; a flat drawing is laid as a card in space, seen by its own View. Each copy is an element.
 */
export const clone3d = defineModifier({
  type: 'clone3d',
  label: 'Clone 3D',
  kind: 'generator',
  params: {
    mode: { type: 'enum', default: 'grid', options: ['grid', 'radial', 'line'] as const, label: 'Mode', animatable: false },
    columns: { type: 'number', default: 3, min: 1, max: 40, step: 1, label: 'Columns', ramp: false, showIf: { mode: ['grid'] } },
    rows: { type: 'number', default: 1, min: 1, max: 40, step: 1, label: 'Rows', ramp: false, showIf: { mode: ['grid'] } },
    layers: { type: 'number', default: 3, min: 1, max: 40, step: 1, label: 'Layers', ramp: false, showIf: { mode: ['grid'] } },
    spacingX: { type: 'number', default: 1.4, min: 0, max: 10, step: 0.05, unit: 'fraction', label: 'Spacing X', showIf: { mode: ['grid'] } },
    spacingY: { type: 'number', default: 1.4, min: 0, max: 10, step: 0.05, unit: 'fraction', label: 'Spacing Y', showIf: { mode: ['grid'] } },
    spacingZ: { type: 'number', default: 1.4, min: 0, max: 10, step: 0.05, unit: 'fraction', label: 'Spacing Z', showIf: { mode: ['grid'] } },
    count: { type: 'number', default: 8, min: 1, max: 200, step: 1, label: 'Count', ramp: false, showIf: { mode: ['radial', 'line'] } },
    axis: { type: 'enum', default: 'y', options: ['x', 'y', 'z'] as const, label: 'Axis', animatable: false, showIf: { mode: ['radial'] } },
    radius: { type: 'number', default: 1.5, min: 0, max: 20, step: 0.05, unit: 'fraction', label: 'Radius', showIf: { mode: ['radial'] } },
    align: { type: 'boolean', default: true, label: 'Align', showIf: { mode: ['radial'] } },
    offsetX: { type: 'number', default: 1.2, min: -10, max: 10, step: 0.05, unit: 'fraction', label: 'Offset X', showIf: { mode: ['line'] } },
    offsetY: { type: 'number', default: 0, min: -10, max: 10, step: 0.05, unit: 'fraction', label: 'Offset Y', showIf: { mode: ['line'] } },
    offsetZ: { type: 'number', default: -1.2, min: -10, max: 10, step: 0.05, unit: 'fraction', label: 'Offset Z', showIf: { mode: ['line'] } },
    ...VIEW,
  },
  apply(geo, p, ctx): Geometry {
    if (!geo.shapes.length) return geo;
    const model: SolidModel | undefined = geo.solid3d && geo.solid3d.shapes === geo.shapes ? geo.solid3d : undefined;
    // Its size: the solid's largest extent, or the drawing's.
    let size = Math.max(ctx.bounds.width, ctx.bounds.height);
    if (model) {
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (const f of model.faces) for (const q of f.points) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k]!, q[k]!); hi[k] = Math.max(hi[k]!, q[k]!); }
      size = Math.max(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!);
    }
    if (!(size > 0)) return geo;
    const copies: Copy[] = [];
    if (p.mode === 'radial') {
      const n = Math.max(1, Math.round(p.count)), r = p.radius * size;
      const axis = p.axis as Copy['axis'];
      // From the one nearest the viewer (the ring about Z: from the top) round.
      const start: Vec3 = axis === 'z' ? [0, -r, 0] : [0, 0, r];
      for (let k = 0; k < n; k++) {
        const a = (2 * Math.PI * k) / n;
        copies.push({ offset: spin(start, axis, a), axis, angle: p.align ? a : 0 });
      }
    } else if (p.mode === 'line') {
      const n = Math.max(1, Math.round(p.count));
      for (let k = 0; k < n; k++) copies.push({ offset: [p.offsetX * size * k, p.offsetY * size * k, p.offsetZ * size * k], axis: 'y', angle: 0 });
    } else {
      const C = Math.max(1, Math.round(p.columns)), R = Math.max(1, Math.round(p.rows)), L = Math.max(1, Math.round(p.layers));
      for (let l = 0; l < L; l++) for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
        copies.push({ offset: [(c - (C - 1) / 2) * p.spacingX * size, (r - (R - 1) / 2) * p.spacingY * size, ((L - 1) / 2 - l) * p.spacingZ * size], axis: 'y', angle: 0, row: r, column: c });
      }
    }
    // The camera stands back as far for the whole arrangement as the solid's (or the View's) does for one.
    const reach = Math.max(0, ...copies.map((c) => Math.hypot(c.offset[0], c.offset[1], c.offset[2])));
    const across = (size + 2 * reach) / size;
    if (model) {
      // The solid's copies, in its own space about its middle, then all seen and drawn together.
      const v: SolidView = { ...model.view, distance: model.view.distance * across }, mid: Vec3 = [v.pivot[0], v.pivot[1], 0];
      const place = (c: Copy) => (q: Vec3): Vec3 => {
        const s = spin([q[0] - mid[0], q[1] - mid[1], q[2]], c.axis, c.angle);
        return [s[0] + mid[0] + c.offset[0], s[1] + mid[1] + c.offset[1], s[2] + c.offset[2]];
      };
      const faces: Face[] = copies.flatMap((c, index) => {
        const at = place(c);
        return model.faces.map((f) => ({ ...f, points: f.points.map(at), ...(f.holes ? { holes: f.holes.map((h) => h.map(at)) } : {}), copy: index, ...(c.row !== undefined ? { row: c.row, column: c.column } : {}) }));
      });
      const turn = (q: Vec3[]) => q.map((x) => turned(v, x));
      const out = drawFaces(faces.map((f) => ({ ...f, points: turn(f.points), ...(f.holes ? { holes: f.holes.map(turn) } : {}) })), v, ctx.light, model.shade, geo.viewBox);
      return { ...out, solid3d: { shapes: out.shapes, faces, view: model.view, shade: model.shade } };
    }
    // A flat drawing: each copy a card in space, its points (and handles) seen through its own view.
    const own = solidView({ ...p, pivot: [0.5, 0.5] }, ctx.bounds);
    const v: SolidView = { ...own, distance: own.distance * across };
    const mid: Vec2 = v.pivot;
    const placed: { depth: number; shape: Shape }[] = [];
    copies.forEach((c, index) => {
      const at = (q: Vec2): Vec3 => {
        const s = spin([q[0] - mid[0], q[1] - mid[1], 0], c.axis, c.angle);
        return turned(v, [s[0] + mid[0] + c.offset[0], s[1] + mid[1] + c.offset[1], s[2] + c.offset[2]]);
      };
      const centre = at(mid);
      const scale = v.distance / Math.max(v.distance - centre[2], v.distance * 0.05);
      const seen = (q: Vec2) => projected(v, at(q));
      for (const shape of geo.shapes) {
        const subpaths: SubPath[] = shape.subpaths.map((sp) => ({ ...sp, start: seen(sp.start), segs: sp.segs.map((s) => ({ ...s, c1: seen(s.c1), c2: seen(s.c2), p: seen(s.p) })) }));
        const w = Number(shape.style['stroke-width']);
        const style = Number.isFinite(w) && shape.style['stroke-width'] !== undefined ? { ...shape.style, 'stroke-width': String(w * scale) } : shape.style;
        placed.push({ depth: centre[2], shape: { ...shape, subpaths, style, clone: index, ...(c.row !== undefined ? { gridRow: c.row, gridColumn: c.column } : {}) } });
      }
    });
    // (Stable: a copy's own shapes keep their order.)
    placed.sort((a, b) => a.depth - b.depth);
    return { ...geo, shapes: placed.map((x) => x.shape) };
  },
});
