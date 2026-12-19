import type { Geometry, Shape } from '../geometry';
import { bounds } from '../geometry';
import { defineModifier } from '../modifier';
import { SOLID_VIEW_PARAMS, solidResult, solidView, type Face } from './extrude';
import { builtFaces } from '../solidshape';

type V = [number, number, number];

const PHI = (1 + Math.sqrt(5)) / 2;
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V): V => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** A face's corners turned to look out of the solid (away from its centre, the origin). */
const outward = (pts: V[], face: number[]): number[] => {
  let n: V = [0, 0, 0], c: V = [0, 0, 0];
  face.forEach((i, k) => {
    const a = pts[i]!, b = pts[face[(k + 1) % face.length]!]!;
    n = [n[0] + (a[1] - b[1]) * (a[2] + b[2]), n[1] + (a[2] - b[2]) * (a[0] + b[0]), n[2] + (a[0] - b[0]) * (a[1] + b[1])];
    c = [c[0] + a[0], c[1] + a[1], c[2] + a[2]];
  });
  return n[0] * c[0] + n[1] * c[1] + n[2] * c[2] >= 0 ? face : [...face].reverse();
};

/** The regular solids: their corners (any size) and faces (corners in order, each face seen from outside). */
const SOLIDS: Record<string, () => { points: V[]; faces: number[][] }> = {
  tetrahedron: () => ({ points: [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]], faces: [[0, 1, 2], [0, 3, 1], [0, 2, 3], [1, 3, 2]] }),
  cube: () => ({
    points: [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]],
    faces: [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [0, 4, 7, 3]],
  }),
  octahedron: () => ({
    points: [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]],
    faces: [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]],
  }),
  icosahedron: () => {
    const points: V[] = [[-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0], [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI], [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1]];
    const faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    return { points, faces };
  },
  // The icosahedron's dual: a corner at the middle of each of its faces, a face round each of its corners (in
  // order round it: by their angle about that corner's direction).
  dodecahedron: () => {
    const ico = SOLIDS.icosahedron!();
    const points = ico.faces.map((f) => f.reduce((s, i) => [s[0] + ico.points[i]![0] / 3, s[1] + ico.points[i]![1] / 3, s[2] + ico.points[i]![2] / 3] as V, [0, 0, 0] as V));
    const faces = ico.points.map((n) => {
      const around = ico.faces.flatMap((f, i) => (f.includes(ico.points.indexOf(n)) ? [i] : []));
      const l = Math.hypot(...n), z: V = [n[0] / l, n[1] / l, n[2] / l];
      const helper: V = Math.abs(z[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
      const u = unit(cross(helper, z)), w = cross(z, u);
      const angle = (i: number) => { const q = points[i]!; return Math.atan2(q[0] * w[0] + q[1] * w[1] + q[2] * w[2], q[0] * u[0] + q[1] * u[1] + q[2] * u[2]); };
      return around.sort((a, b) => angle(a) - angle(b));
    });
    return { points, faces };
  },
};

/**
 * Polyhedron: a regular solid (tetrahedron, cube, octahedron, dodecahedron, icosahedron) in place of the drawing, as
 * large as fits its box and in its paint, seen turned in 3D. Its faces are drawn from the furthest to the nearest,
 * each an element, lit by the document's light (Document › Lighting; its default when off).
 */
export const polyhedron = defineModifier({
  type: 'polyhedron',
  label: 'Polyhedron',
  kind: 'generator',
  params: {
    solid: { type: 'enum', default: 'icosahedron', options: ['tetrahedron', 'cube', 'octahedron', 'dodecahedron', 'icosahedron'] as const, label: 'Solid', animatable: false },
    ...SOLID_VIEW_PARAMS,
  },
  apply(geo, p, ctx): Geometry {
    const base: Shape | undefined = geo.shapes.find((s) => (s.style.fill ?? 'black') !== 'none') ?? geo.shapes[0];
    if (!base) return geo;
    const b = geo.shapes.length ? bounds(geo) : ctx.bounds;
    const v = solidView(p, ctx.bounds);
    const all = builtFaces('polyhedron', geo, p, ctx.bounds, () => {
    const made = (SOLIDS[p.solid] ?? SOLIDS.icosahedron!)();
    const far = Math.max(...made.points.map((q) => Math.hypot(q[0], q[1], q[2])));
    // As large as fits the box (its circumscribed sphere), about the box's middle.
    const r = Math.min(b.width, b.height) / 2 / far;
    const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
    const paint = (base.style.fill ?? 'black') !== 'none' ? 'fill' : 'stroke';
    const faces: Face[] = made.faces.map((face) => outward(made.points, face)).map((f) => {
      const corners = f.map((i): V => { const q = made.points[i]!; return [cx + q[0] * r, cy + q[1] * r, q[2] * r]; });
      // Its surface: the face's own plane, laid out from its first corner.
      const a = corners[0]!, u = unit([corners[1]![0] - a[0], corners[1]![1] - a[1], corners[1]![2] - a[2]]);
      const n = unit(cross(u, [corners[2]![0] - a[0], corners[2]![1] - a[1], corners[2]![2] - a[2]])), w = cross(n, u);
      const uv = corners.map((c): [number, number] => { const d = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]; return [cx + d[0]! * u[0] + d[1]! * u[1] + d[2]! * u[2], cy + d[0]! * w[0] + d[1]! * w[1] + d[2]! * w[2]]; });
      return { points: corners, base, paint, uv };
    });
    return faces;
    });
    return solidResult(all, v, ctx.light, p.shade, geo.viewBox, ctx.solids);
  },
});
