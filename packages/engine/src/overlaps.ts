// Fills whose contours cross (each other or themselves), and the same fills as clean surfaces.
//
// The GPU (svertikGL) fills a shape's contours together only when none of them crosses another: pieces that
// overlap (two bars of a hash drawn on top of each other, an X of two crossing bands) send every copy of that
// drawing back to the CPU, one shape at a time. `mergeOverlaps` gives such a fill the surface it paints, under its
// own fill rule (even-odd: the overlaps are holes; nonzero: they are painted), as contours that never cross.
import { cleanRing, ring, toSubPath } from './clip';
import { difference, union, xor, type MultiPolygon, type Ring } from './polygon';
import type { Geometry, Shape } from './geometry';

/** How finely curves are cut into straight pieces for the test and the merge, in drawing units. */
const STEP = 0.5;

const unpainted = (paint: string | undefined) => !paint || paint === 'none' || paint === 'transparent';

function crossing(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): boolean {
  const side = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => (qx - px) * (ry - py) - (qy - py) * (rx - px);
  const d1 = side(cx, cy, dx, dy, ax, ay), d2 = side(cx, cy, dx, dy, bx, by), d3 = side(ax, ay, bx, by, cx, cy), d4 = side(ax, ay, bx, by, dx, dy);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

type Box = readonly [number, number, number, number];
const boxOf = (r: Ring): Box => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of r) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return [x0, y0, x1, y1];
};
const apart = (a: Box, b: Box) => a[0] > b[2] || b[0] > a[2] || a[1] > b[3] || b[1] > a[3];

/** The closed contours of a filled shape as rings (straight pieces). */
function ringsOf(shape: Shape): Ring[] {
  return shape.subpaths.filter((sp) => sp.closed && sp.segs.length).map((sp) => ring(sp, STEP)).filter((r) => r.length >= 4);
}

/** Whether a filled shape has contours that cross: one another, or themselves. */
export function fillCrosses(shape: Shape): boolean {
  if (unpainted(shape.style.fill)) return false;
  const rings = ringsOf(shape);
  const boxes = rings.map(boxOf);
  for (let a = 0; a < rings.length; a++) for (let b = a; b < rings.length; b++) {
    if (a !== b && apart(boxes[a]!, boxes[b]!)) continue;
    const p = rings[a]!, q = rings[b]!;
    for (let i = 1; i < p.length; i++) {
      const [ax, ay] = p[i - 1]!, [bx, by] = p[i]!;
      for (let j = a === b ? i + 1 : 1; j < q.length; j++) {
        const [cx, cy] = q[j - 1]!, [dx, dy] = q[j]!;
        if (crossing(ax, ay, bx, by, cx, cy, dx, dy)) return true;
      }
    }
  }
  return false;
}

/** The shapes of a drawing (their indices) whose fills have contours that cross. */
export function overlappingFills(geo: Geometry): number[] {
  const out: number[] = [];
  geo.shapes.forEach((shape, i) => { if (fillCrosses(shape)) out.push(i); });
  return out;
}

/** The surface a fill paints, under its fill rule. */
function surfaceOf(shape: Shape): MultiPolygon {
  const rings = ringsOf(shape).map((r) => cleanRing(r, 1e-3)).filter((r) => r.length >= 4);
  if (!rings.length) return [];
  const [first, ...rest] = rings;
  if (shape.style['fill-rule'] === 'evenodd') return xor([[first!]], ...rest.map((r) => [[r]]));
  // Nonzero: the contours that turn the way most of the drawing does are painted (their overlaps too); those
  // that turn the other way are holes in them.
  const area = (r: Ring) => { let s = 0; for (let i = 1; i < r.length; i++) s += r[i - 1]![0] * r[i]![1] - r[i]![0] * r[i - 1]![1]; return s / 2; };
  const signed = rings.map(area);
  const main = Math.sign(signed.reduce((sum, a) => sum + a, 0)) || 1;
  const painted = rings.filter((_, i) => Math.sign(signed[i]!) === main), holes = rings.filter((_, i) => Math.sign(signed[i]!) !== main);
  if (!painted.length) return [];
  const [p0, ...more] = painted;
  const solid = union([[p0!]], ...more.map((r) => [[r]]));
  return holes.length ? difference(solid, ...holes.map((r) => [[r]])) : solid;
}

/**
 * The drawing with each fill whose contours cross made into the surface it paints (contours that never cross).
 * A stroked shape keeps its stroke on its own, as it was, after its merged fill. Curves become straight pieces.
 * Returns null when no fill needs it.
 */
export function mergeOverlaps(geo: Geometry): Geometry | null {
  const which = new Set(overlappingFills(geo));
  if (!which.size) return null;
  const shapes: Shape[] = [];
  geo.shapes.forEach((shape, i) => {
    if (!which.has(i)) return void shapes.push(shape);
    const subpaths = surfaceOf(shape).flatMap((polygon) => polygon.map(toSubPath).filter((sp): sp is NonNullable<typeof sp> => !!sp));
    const { stroke, ...fillStyle } = shape.style;
    if (subpaths.length) shapes.push({ ...shape, subpaths, style: { ...fillStyle, 'fill-rule': 'evenodd' } });
    if (!unpainted(stroke)) shapes.push({ ...shape, style: { ...shape.style, fill: 'none' } });
  });
  return { ...geo, shapes };
}
