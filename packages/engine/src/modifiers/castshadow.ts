import { placedCopy, type Geometry, type Shape, type SubPath, type Vec2 } from '../geometry';
import type { Mat } from '../matrix';
import { defineModifier } from '../modifier';
import { falloff } from './feather';

/** Soft outlines per shadow, a band every ~2 px of Softness: enough for the falloff to show no steps. */
const bandsFor = (softness: number) => Math.max(4, Math.min(20, Math.round(softness / 2.5)));
/** Stretched shadows: so many copies, each a little longer, for a fade without steps however long it gets. */
const STRETCH_BANDS = 28;

/** Shadows already softened, by outline (moved to its first point) and softness: each band's outline and its share of the opacity. A moving stack reuses them. */
const kept = new Map<number, { paths: SubPath[]; share: number }[]>();

/**
 * Cast Shadow: each element (Clone copy, letter, Layers' layer, piece) casts its own soft shadow, drawn just
 * behind it: over the elements before it and under itself. So in a stack each layer shades the ones below, and
 * where several are close the shadows add up and the crevices darken. Offset moves the shadow (px), Softness is how
 * far it fades past the outline (px), in Color at Opacity. Vectors: the shadow is the outline, then outlines
 * further out more and more transparent (as Feather › Contour). Stretch (0: off) is light grazing past things that
 * stand up: the shadow is the element stretched away from its base (its side opposite Offset) towards Offset, up to
 * Stretch × its height at each point, fading as it goes; so its tall parts cast long shadows and its low parts short
 * ones (Ribs: the raised ribs darken the ones behind, the flat ones hardly). Then Softness is not used.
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
    stretch: { type: 'number', default: 0, min: 0, max: 5, step: 0.01, label: 'Stretch', sliderCurve: 'quadratic' },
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
        // (Its own outline when all of it is closed: a renderer that builds an outline once draws both from it.)
        subpaths: shape.subpaths.every((sp) => sp.closed) ? shape.subpaths : shape.subpaths.filter((sp) => sp.closed),
        style: { ...shape.style, fill: p.color, stroke: 'none', 'fill-opacity': String(opacity * own), opacity: '1' },
        texture: undefined, relief: undefined, imageFill: undefined, image: undefined,
      };
      if (p.stretch > 0 && (dx || dy)) return [...stretched(shadow, dx, dy, p.stretch), shape];
      return [...soft(shadow, softness).map((s) => moved(s, dx, dy)), shape];
    });
    return { viewBox: geo.viewBox, shapes };
  },
});

/** The shadow softened, its outlines from the cache when the same outline was softened before (anywhere). */
function soft(shadow: Shape, softness: number): Shape[] {
  if (!(softness > 0.5)) return [shadow];
  const o: Vec2 = shadow.subpaths[0]?.start ?? [0, 0];
  const key = outlineKey(shadow.subpaths, o, Math.round(softness * 100));
  const base = Number(shadow.style['fill-opacity'] ?? 1) || 1;
  let bands = kept.get(key);
  if (!bands) {
    bands = spread(shadow, softness, bandsFor(softness)).map((s) => ({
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

/** A number for the outline (moved to `o`, to 0.1 px) and the softness: the same outline anywhere gives the same. */
function outlineKey(subpaths: readonly SubPath[], o: Vec2, soft: number): number {
  let h = 2166136261 ^ soft;
  const add = (v: number) => { h = Math.imul(h ^ (Math.round(v * 10) | 0), 16777619); };
  add(subpaths.length);
  for (const sp of subpaths) {
    add(sp.start[0] - o[0]); add(sp.start[1] - o[1]); add(sp.segs.length);
    for (const g of sp.segs) { add(g.c1[0] - o[0]); add(g.c1[1] - o[1]); add(g.c2[0] - o[0]); add(g.c2[1] - o[1]); add(g.p[0] - o[0]); add(g.p[1] - o[1]); }
  }
  return h >>> 0;
}

function shift(sp: SubPath, dx: number, dy: number): SubPath {
  const m = (q: Vec2): Vec2 => [q[0] + dx, q[1] + dy];
  return { start: m(sp.start), closed: sp.closed, segs: sp.segs.map((g) => ({ c1: m(g.c1), c2: m(g.c2), p: m(g.p) })) };
}

const moved = (s: Shape, dx: number, dy: number): Shape => (dx || dy ? { ...s, subpaths: s.subpaths.map((sp) => shift(sp, dx, dy)) } : s);

/**
 * The shadow softened: its outline, then outlines further out, each `softness`/`n` more, more and more transparent
 * (as Feather › Contour, the same falloff), returned faintest first and the shape last. Each outline is the last one
 * moved along the normals of its points (corners limited, as a miter of 2): far cheaper than offsetting by a field,
 * and under the falloff the loops where a hollow folds over itself don't show (they are filled nonzero).
 */
function spread(shape: Shape, softness: number, n: number): Shape[] {
  // (A soft shadow needs no fine outline: simplified to a tenth of its softness, so the bands stay light.)
  const rings = shape.subpaths.filter((sp) => sp.closed).map((sp) => reduce(points(sp), Math.max(0.3, softness / 10))).filter((r) => r.length > 2);
  if (!rings.length) return [shape];
  const area = (r: Vec2[]) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j]![0] - r[i]![0]) * (r[j]![1] + r[i]![1]); return a / 2; };
  // Away from the fill: to one side of travel for every ring, the side the largest ring's outside is on (holes run
  // the other way, so the same side opens them up into themselves).
  const areas = rings.map(area);
  const main = areas.reduce((m, a, i) => (Math.abs(a) > Math.abs(areas[m]!) ? i : m), 0);
  const side = areas[main]! > 0 ? -1 : 1;
  const normals = rings.map((r) => r.map((_, i) => {
    const prev = r[(i - 1 + r.length) % r.length]!, here = r[i]!, next = r[(i + 1) % r.length]!;
    const e1 = norm(here[0] - prev[0], here[1] - prev[1]), e2 = norm(next[0] - here[0], next[1] - here[1]);
    // Each edge's normal (to the right of travel, times side), and the corner's as their mean, lengthened so the
    // offset edges stay parallel, up to twice.
    const n1: Vec2 = [-e1[1] * side, e1[0] * side], n2: Vec2 = [-e2[1] * side, e2[0] * side];
    const m = norm(n1[0] + n2[0], n1[1] + n2[1]);
    const cos = Math.max(0.5, m[0] * n2[0] + m[1] * n2[1]);
    return [m[0] / cos, m[1] / cos] as Vec2;
  }));
  const colour = shape.style['fill-opacity'];
  const own = Number(colour ?? 1);
  const shown = Array.from({ length: n + 1 }, (_, j) => (j === n ? 0 : falloff((j + 0.5) / n)));
  const out: Shape[] = [];
  for (let k = n - 1; k >= 0; k--) {
    const alpha = 1 - (1 - shown[k]!) / (1 - shown[k + 1]!);
    if (alpha <= 0.001) continue;
    const d = (softness * (k + 1)) / n;
    const subpaths: SubPath[] = rings.map((r, ri) => {
      const pts = r.map((q, i) => [q[0] + normals[ri]![i]![0] * d, q[1] + normals[ri]![i]![1] * d] as Vec2);
      return { start: pts[0]!, closed: true, segs: pts.slice(1).concat([pts[0]!]).map((q) => ({ c1: q, c2: q, p: q })) };
    });
    out.push({ ...shape, subpaths, style: { ...shape.style, 'fill-rule': 'nonzero', 'fill-opacity': String(alpha * own) } });
  }
  return [...out, shape];
}

/**
 * The shadow stretched away from its base towards (dx, dy): copies scaled along that direction about the base (its
 * furthest point the other way), each longer by `stretch` / bands of its height, faintest (longest) first, with the
 * falloff of the soft shadows, then moved by the offset. Curves stay curves (their control points scale too).
 */
function stretched(shadow: Shape, dx: number, dy: number, stretch: number): Shape[] {
  const [ux, uy] = norm(dx, dy);
  let base = Infinity;
  const each = (sp: SubPath, f: (q: Vec2) => void) => { f(sp.start); for (const g of sp.segs) { f(g.c1); f(g.c2); f(g.p); } };
  for (const sp of shadow.subpaths) each(sp, (q) => { base = Math.min(base, q[0] * ux + q[1] * uy); });
  if (!Number.isFinite(base)) return [shadow];
  const n = STRETCH_BANDS;
  const source = shadow.subpaths;
  const own = Number(shadow.style['fill-opacity'] ?? 1);
  const shown = Array.from({ length: n + 1 }, (_, j) => (j === n ? 0 : falloff((j + 0.5) / n)));
  const out: Shape[] = [];
  for (let k = n - 1; k >= 0; k--) {
    const alpha = 1 - (1 - shown[k]!) / (1 - shown[k + 1]!);
    if (alpha <= 0.001) continue;
    const g = (stretch * (k + 1)) / n;
    // (q + u · (q·u − base) · g + offset, as a matrix: each band is the shadow's own outline placed, so a renderer
    // that draws instances builds that outline once for all its bands, and their points are made only if read.)
    const matrix: Mat = [1 + g * ux * ux, g * ux * uy, g * ux * uy, 1 + g * uy * uy, dx - g * base * ux, dy - g * base * uy];
    const { subpaths: _subpaths, ...rest } = shadow;
    out.push(placedCopy({ ...rest, instance: { source, matrix }, style: { ...shadow.style, 'fill-opacity': String(alpha * own) } }, source, matrix, true));
  }
  return [...out, moved(shadow, dx, dy)];
}

function norm(x: number, y: number): Vec2 {
  const l = Math.hypot(x, y);
  return l > 1e-9 ? [x / l, y / l] : [0, 0];
}

/** A closed path as points: one per straight segment, eight along a curve (and no repeated end). */
function points(sp: SubPath): Vec2[] {
  const out: Vec2[] = [];
  let from = sp.start;
  for (const g of sp.segs) {
    // (Straight: both controls on its ends, whichever way round they were written.)
    const end = (c: Vec2) => (c[0] === from[0] && c[1] === from[1]) || (c[0] === g.p[0] && c[1] === g.p[1]);
    const straight = end(g.c1) && end(g.c2);
    if (!straight) for (let i = 1; i < 8; i++) {
      const t = i / 8, u = 1 - t;
      out.push([u * u * u * from[0] + 3 * u * u * t * g.c1[0] + 3 * u * t * t * g.c2[0] + t * t * t * g.p[0], u * u * u * from[1] + 3 * u * u * t * g.c1[1] + 3 * u * t * t * g.c2[1] + t * t * t * g.p[1]]);
    }
    out.push(g.p);
    from = g.p;
  }
  // (Without the start again at the end, nor points on top of each other.)
  return out.filter((q, i) => { const prev = out[(i - 1 + out.length) % out.length]!; return Math.abs(q[0] - prev[0]) + Math.abs(q[1] - prev[1]) > 1e-6; });
}

/** A closed polygon with the points that stray less than `tolerance` from the line through their neighbours left out (Douglas–Peucker). */
function reduce(ring: Vec2[], tolerance: number): Vec2[] {
  const n = ring.length;
  if (n < 5) return ring;
  // (Split at the first point and the one furthest from it, each half simplified as an open line.)
  let far = 0, best = -1;
  for (let i = 1; i < n; i++) { const d = (ring[i]![0] - ring[0]![0]) ** 2 + (ring[i]![1] - ring[0]![1]) ** 2; if (d > best) best = d, far = i; }
  const keep = new Uint8Array(n);
  keep[0] = keep[far] = 1;
  const t2 = tolerance * tolerance;
  const stack: [number, number][] = [[0, far], [far, n]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    if (b - a < 2) continue;
    const p = ring[a]!, q = ring[b % n]!;
    const dx = q[0] - p[0], dy = q[1] - p[1], len = dx * dx + dy * dy;
    let worst = -1, at = -1;
    for (let i = a + 1; i < b; i++) {
      const r = ring[i]!;
      const d = len > 0 ? ((r[0] - p[0]) * dy - (r[1] - p[1]) * dx) ** 2 / len : (r[0] - p[0]) ** 2 + (r[1] - p[1]) ** 2;
      if (d > worst) worst = d, at = i;
    }
    if (worst > t2) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return ring.filter((_, i) => keep[i]);
}

