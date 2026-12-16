import { flatten, insidePolygons, line, type Geometry, type Shape, type SubPath, type Vec2 } from '../geometry';
import { polylines, pointAt } from '../paths';
import { defineModifier } from '../modifier';
import { figures } from './separate';

/** The parts of the chord a–b inside a figure (its outline and holes as polygons). `size`: shorter ones than a sliver of it are left out. */
export function within(a: Vec2, b: Vec2, polys: Vec2[][], size: number): [Vec2, Vec2][] {
  const dx = b[0] - a[0], dy = b[1] - a[1], cuts = [0, 1];
  for (const poly of polys) for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const p = poly[j]!, q = poly[i]!;
    // Which side of the chord each end of this side of the outline is on.
    const u = (p[0] - a[0]) * dy - (p[1] - a[1]) * dx, v = (q[0] - a[0]) * dy - (q[1] - a[1]) * dx;
    if (u > 0 === v > 0) continue;
    const k = u / (u - v), x = p[0] + (q[0] - p[0]) * k, y = p[1] + (q[1] - p[1]) * k;
    const t = ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy);
    if (t > 0 && t < 1) cuts.push(t);
  }
  cuts.sort((m, n) => m - n);
  const at = (t: number): Vec2 => [a[0] + dx * t, a[1] + dy * t], length = Math.hypot(dx, dy);
  const out: [Vec2, Vec2][] = [];
  let from = -1;
  for (let i = 1; i < cuts.length; i++) {
    const t0 = cuts[i - 1]!, t1 = cuts[i]!;
    const inside = insidePolygons(polys, at((t0 + t1) / 2));
    if (inside && from < 0) from = t0;
    // (A hair outside, where the polygon leaves its curve, doesn't cut the line in two.)
    const ends = !inside && (t1 - t0) * length > size * 2e-3;
    if (from >= 0 && (ends || i === cuts.length - 1)) {
      const to = inside ? t1 : t0;
      if ((to - from) * length > size * 2e-3) out.push([at(from), at(to)]);
      from = -1;
    }
  }
  return out;
}

/**
 * Draws straight chords between evenly sampled positions on each closed input contour. Inside: each chord is cut by
 * the outline, so only its parts within the figure are drawn (none over a hole or across a concave side).
 */
export const stringart = defineModifier({
  type: 'stringart', label: 'String Art', kind: 'generator', family: 'utils',
  params: {
    points: { type: 'number', default: 120, min: 8, max: 256, step: 1, label: 'Points', ramp: false, random: [48, 160] },
    skip: { type: 'number', default: 37, min: 1, max: 255, step: 1, label: 'Skip', ramp: false, random: [11, 53] },
    phase: { type: 'angle', default: 0, label: 'Phase' },
    inside: { type: 'boolean', default: true, label: 'Inside', animatable: false, random: false },
  },
  apply(geo, p): Geometry {
    const count = Math.max(8, Math.min(256, Math.round(p.points)));
    const skip = 1 + ((Math.max(1, Math.round(p.skip)) - 1) % (count - 1));
    const output: Shape[] = [];
    for (const source of geo.shapes) {
      for (const contours of p.inside ? figures(source) : [source.subpaths]) {
        const closed: SubPath[] = p.inside ? contours.filter((sp) => sp.closed) : [], polys = closed.map((sp) => flatten(sp, Math.max(2, Math.min(8, Math.ceil(200 / sp.segs.length)))));
        const polylinesForShape = polylines({ viewBox: geo.viewBox, shapes: [{ ...source, subpaths: contours }] }, 20).filter((path) => path.closed && path.length > 1e-6);
        for (const path of polylinesForShape) {
          const offset = (((p.phase % 360) + 360) % 360 / 360) * path.length;
          const points = Array.from({ length: count }, (_, i) => pointAt(path, offset + (i / count) * path.length).p);
          const pairs = new Set<string>();
          for (let i = 0; i < count; i++) {
            const j = (i + skip) % count;
            if (i === j) continue;
            const key = i < j ? `${i}:${j}` : `${j}:${i}`;
            if (pairs.has(key)) continue;
            pairs.add(key);
            const a = points[i]!, b = points[j]!;
            if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6) continue;
            const parts = p.inside ? within(a, b, polys, path.length) : [[a, b] as const];
            if (!parts.length) continue;
            const stroke = source.style.stroke && source.style.stroke !== 'none'
              ? source.style.stroke
              : source.style.fill && source.style.fill !== 'none' ? source.style.fill : '#333333';
            const width = source.style.stroke && source.style.stroke !== 'none' ? source.style['stroke-width'] ?? '1.5' : '1.5';
            output.push({
              ...source,
              style: { ...source.style, fill: 'none', stroke, 'stroke-width': width },
              subpaths: parts.map(([from, to]) => ({ start: from, segs: [line(from, to)], closed: false })),
              clone: output.length,
            });
          }
        }
      }
    }
    return { viewBox: geo.viewBox, shapes: output };
  },
});
