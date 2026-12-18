import { figureOf } from '../figure-cut';
import { flatten, line, type Geometry, type Shape, type SubPath } from '../geometry';
import { polylines, pointAt } from '../paths';
import { joined } from '../lines';
import { defineModifier } from '../modifier';
import { figures } from './separate';

/**
 * Draws straight chords between evenly sampled positions on each closed input contour. Inside: each chord is cut by
 * the outline, so only its parts within the figure are drawn (none over a hole or across a concave side).
 */
export const stringart = defineModifier({
  type: 'stringart', label: 'String Art', kind: 'generator', family: 'utils',
  params: {
    points: { type: 'number', default: 120, min: 8, max: 256, step: 1, label: 'Points', ramp: false, random: [48, 160] },
    skip: { type: 'number', default: 37, min: 1, max: 255, step: 1, label: 'Skip', ramp: false, random: [11, 53] },
    phase: { type: 'angle', default: 0, rate: 90, label: 'Phase' },
    inside: { type: 'boolean', default: true, label: 'Inside', animatable: false, random: false },
  },
  apply(geo, p, ctx): Geometry {
    const count = Math.max(8, Math.min(256, Math.round(p.points)));
    const skip = 1 + ((Math.max(1, Math.round(p.skip)) - 1) % (count - 1));
    const output: Shape[] = [];
    for (const source of geo.shapes) {
      for (const contours of p.inside ? figures(source) : [source.subpaths]) {
        const closed: SubPath[] = p.inside ? contours.filter((sp) => sp.closed) : [], figure = closed.length ? figureOf(closed.map((sp) => flatten(sp, Math.max(2, Math.min(8, Math.ceil(200 / sp.segs.length)))))) : null;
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
            const parts = p.inside ? figure?.parts(a, b, path.length * 2e-3) ?? [] : [[a, b] as const];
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
    // (Hundreds of lines nothing else tells apart: one shape, one draw.)
    return { viewBox: geo.viewBox, shapes: ctx.last ? joined(output) : output };
  },
});
