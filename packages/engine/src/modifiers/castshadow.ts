import type { Geometry, Shape, SubPath, Vec2 } from '../geometry';
import { defineModifier } from '../modifier';
import { softEdge } from './feather';

/** Soft outlines per shadow: enough for the falloff to show no steps. */
const BANDS = 10;

/** Shadows already softened, by outline (moved to its first point) and softness: each band's outline and its share of the opacity. A moving stack reuses them. */
const kept = new Map<string, { paths: SubPath[]; share: number }[]>();

/**
 * Cast Shadow: each element (Clone copy, letter, Layers' layer, piece) casts its own soft shadow, drawn just
 * behind it: over the elements before it and under itself. So in a stack each layer shades the ones below, and
 * where several are close the shadows add up and the crevices darken. Offset moves the shadow (px), Softness is how
 * far it fades past the outline (px), in Color at Opacity. Vectors: the shadow is the outline, then outlines
 * further out more and more transparent (as Feather › Contour).
 */
export const castshadow = defineModifier({
  type: 'castshadow',
  label: 'Cast Shadow',
  kind: 'style',
  params: {
    offset: { type: 'point', default: [0, 8], unit: 'px', step: 0.5, label: 'Offset', handle: false, reset: true, random: [-12, 12] },
    softness: { type: 'number', default: 10, min: 0, max: 100, step: 0.5, unit: 'px', label: 'Softness', sliderCurve: 'quadratic' },
    color: { type: 'color', default: '#000000', solid: true, label: 'Color' },
    opacity: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Opacity' },
  },
  apply(geo, p): Geometry {
    const opacity = Math.min(1, Math.max(0, p.opacity));
    if (!(opacity > 0)) return geo;
    const [dx, dy] = [Number(p.offset[0]) || 0, Number(p.offset[1]) || 0];
    const softness = Math.max(0, p.softness);
    const shapes = geo.shapes.flatMap((shape): Shape[] => {
      if ((shape.style.fill ?? 'black') === 'none' || !shape.subpaths.some((sp) => sp.closed)) return [shape];
      const own = Number(shape.style['fill-opacity'] ?? 1) * Number(shape.style.opacity ?? 1);
      const shadow: Shape = {
        ...shape,
        subpaths: shape.subpaths.filter((sp) => sp.closed),
        style: { ...shape.style, fill: p.color, stroke: 'none', 'fill-opacity': String(opacity * own), opacity: '1' },
        texture: undefined, relief: undefined, imageFill: undefined, image: undefined,
      };
      return [...soft(shadow, softness).map((s) => moved(s, dx, dy)), shape];
    });
    return { viewBox: geo.viewBox, shapes };
  },
});

/** The shadow softened, its outlines from the cache when the same outline was softened before (anywhere). */
function soft(shadow: Shape, softness: number): Shape[] {
  if (!(softness > 0.5)) return [shadow];
  const o: Vec2 = shadow.subpaths[0]?.start ?? [0, 0];
  const key = `${softness.toFixed(2)}|${outlineKey(shadow.subpaths, o)}`;
  const base = Number(shadow.style['fill-opacity'] ?? 1) || 1;
  let bands = kept.get(key);
  if (!bands) {
    bands = softEdge(shadow, softness, BANDS).map((s) => ({
      paths: s.subpaths.map((sp) => shift(sp, -o[0], -o[1])),
      share: Number(s.style['fill-opacity'] ?? 1) / base,
    }));
    if (kept.size > 512) kept.clear();
    kept.set(key, bands);
  }
  return bands.map(({ paths, share }) => ({
    ...shadow,
    subpaths: paths.map((sp) => shift(sp, o[0], o[1])),
    style: { ...shadow.style, 'fill-opacity': String(share * base) },
  }));
}

function outlineKey(subpaths: readonly SubPath[], o: Vec2): string {
  let out = `${subpaths.length}`;
  const r = (v: number, at: number) => (v - at).toFixed(1);
  for (const sp of subpaths) {
    out += `|${r(sp.start[0], o[0])},${r(sp.start[1], o[1])}`;
    for (const s of sp.segs) out += `;${r(s.c1[0], o[0])},${r(s.c1[1], o[1])},${r(s.c2[0], o[0])},${r(s.c2[1], o[1])},${r(s.p[0], o[0])},${r(s.p[1], o[1])}`;
  }
  return out;
}

function shift(sp: SubPath, dx: number, dy: number): SubPath {
  const m = (q: Vec2): Vec2 => [q[0] + dx, q[1] + dy];
  return { start: m(sp.start), closed: sp.closed, segs: sp.segs.map((g) => ({ c1: m(g.c1), c2: m(g.c2), p: m(g.p) })) };
}

const moved = (s: Shape, dx: number, dy: number): Shape => (dx || dy ? { ...s, subpaths: s.subpaths.map((sp) => shift(sp, dx, dy)) } : s);
