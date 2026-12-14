import { parseColor, toHex } from '../color';
import { bounds, flatten, insidePolygons, mapPoints, type Gradient, type Geometry, type Shape } from '../geometry';
import { defineModifier } from '../modifier';
import { offsetOutlines } from '../offset';

/**
 * Softens a filled shape outwards from its edge, keeping it solid inside, with vectors (no raster filter). Each
 * piece of a shape (an outline with the holes inside it: every blob of a Metaball) on its own. Contour: the fade
 * follows the real outline, as Bands outlines further and further out (from one distance field), more and more
 * transparent. Radial: one native radial gradient from the centre of the whole drawing (a text's whole word, a
 * Clone's whole set; inside an Each, each element's own), the drawing grown so its edge is where the fade ends.
 */
export const feather = defineModifier({
  type: 'feather',
  label: 'Feather',
  kind: 'style',
  params: {
    mode: { type: 'enum', default: 'contour', options: ['contour', 'radial'] as const, label: 'Mode', animatable: false },
    softness: { type: 'number', default: 0.2, min: 0, max: 0.6, step: 0.01, unit: 'fraction', label: 'Softness' },
    bands: { type: 'number', default: 12, min: 3, max: 32, step: 1, label: 'Bands', ramp: false, random: false, animatable: false, showIf: { mode: ['contour'] } },
  },
  apply(geo, p) {
    if (p.softness <= 0) return geo;
    const softness = Math.min(0.6, Math.max(0, p.softness));
    const core = 1 - softness;
    if (p.mode !== 'radial') return { ...geo, shapes: geo.shapes.flatMap(pieces).flatMap((shape) => contourFade(shape, softness, Math.round(p.bands))) };
    const fades = Array.from({ length: 17 }, (_, i) => {
      const t = i / 16;
      // Dense samples of a Gaussian-like falloff keep the native gradient free of visible bands.
      const opacity = i === 16 ? 0 : Math.exp(-4 * t * t);
      return { offset: core + softness * t, opacity };
    });
    // The whole drawing grown from its centre, so the solid core keeps its size and the fade lies outside it.
    const whole = bounds(geo);
    if (!(whole.width > 0 && whole.height > 0)) return geo;
    const cx = whole.x + whole.width / 2, cy = whole.y + whole.height / 2;
    const scale = 1 / core;
    const grown = mapPoints(geo, ([x, y]) => [cx + (x - cx) * scale, cy + (y - cy) * scale]);
    const box = bounds(grown);
    const r = (v: number) => Math.round(v * 1e6) / 1e6;
    const shapes = grown.shapes.map((result, i) => {
      const shape = geo.shapes[i]!;
      const color = parseColor(shape.style.fill);
      if (!color || color[3] <= 0) return result;
      const solid = toHex([color[0], color[1], color[2], 1]);
      // Measured on the whole drawing's box: mapped into this shape's own box (as Gradient does).
      const own = bounds({ viewBox: geo.viewBox, shapes: [result] });
      const same = own.x === box.x && own.y === box.y && own.width === box.width && own.height === box.height;
      const matrix: [number, number, number, number, number, number] | null = same || !(own.width > 0 && own.height > 0) ? null
        : [r(box.width / own.width), 0, 0, r(box.height / own.height), r((box.x - own.x) / own.width), r((box.y - own.y) / own.height)];
      const id = `svk-feather-${hash(`${solid}:${color[3]}:${softness}:${matrix?.join(',') ?? ''}`)}`;
      const gradient: Gradient = {
        id,
        kind: 'radial',
        cx: 0.5,
        cy: 0.5,
        r: 0.5,
        fx: 0.5,
        fy: 0.5,
        stops: fades.map(({ offset, opacity }) => ({ offset, color: solid, opacity: color[3] * opacity })),
        ...(matrix ? { matrix, gradientTransform: `matrix(${matrix.join(' ')})` } : {}),
      };
      return {
        ...result,
        style: { ...shape.style, fill: `url(#${id})` },
        gradients: [...(shape.gradients ?? []).filter((g) => g.id !== id), gradient],
      };
    });
    return { ...geo, shapes };
  },
});

/**
 * A shape split into its pieces: each outline at an even depth (not inside another, or inside a hole) with the
 * outlines right inside it, its holes. A shape of one outline, or with open paths, stays as it is.
 */
function pieces(shape: Shape): Shape[] {
  const subs = shape.subpaths;
  if (subs.length < 2 || subs.some((sp) => !sp.closed)) return [shape];
  const polys = subs.map((sp) => flatten(sp, 4));
  const within = (i: number, j: number) => i !== j && polys[j]!.length > 2 && insidePolygons([polys[j]!], polys[i]![0]!);
  const depth = polys.map((_, i) => polys.reduce((n, _p, j) => n + (within(i, j) ? 1 : 0), 0));
  const outers = depth.flatMap((d, i) => (d % 2 === 0 ? [i] : []));
  if (outers.length < 2) return [shape];
  return outers.map((o) => ({
    ...shape,
    subpaths: subs.filter((_, i) => i === o || (depth[i] === depth[o]! + 1 && within(i, o))),
  }));
}

/** Opacity of the fade at t (0 at the edge, 1 at its outer end): a Gaussian-like falloff, as in Radial. */
export const falloff = (t: number) => (t >= 1 ? 0 : Math.exp(-4 * t * t));

/**
 * Contour: the piece, solid, over `bands` outlines further out (up to the width Radial would fade over), each one
 * translucent so that where they overlap the opacity follows the falloff: band j (between outlines j−1 and j)
 * shows 1 − Π(1 − aₖ) over the outlines k ≥ j that cover it.
 */
function contourFade(shape: Shape, softness: number, bands: number): Shape[] {
  const box = bounds({ viewBox: [0, 0, 0, 0], shapes: [shape] });
  return softEdge(shape, (Math.min(box.width, box.height) / 2) * (softness / (1 - softness)), bands);
}

/**
 * A filled shape faded outwards over `width` px past its outline (the shape itself solid, then `bands` outlines
 * further out, translucent so that where they overlap the opacity follows a Gaussian-like falloff), as Feather ›
 * Contour does: the shapes to draw, the faintest first. Cast Shadow softens its shadows with it.
 */
export function softEdge(shape: Shape, width: number, bands: number): Shape[] {
  const color = parseColor(shape.style.fill);
  if (!color || color[3] <= 0 || !shape.subpaths.some((sp) => sp.closed)) return [shape];
  if (!(width > 0.5)) return [shape];
  const box = bounds({ viewBox: [0, 0, 0, 0], shapes: [shape] });
  const n = Math.max(3, Math.min(32, bands));
  const levels = Array.from({ length: n }, (_, k) => (width * (k + 1)) / n);
  // A soft edge needs no fine grid: the distance field is smooth, so cells of a fifth of the fade still place
  // the outlines well, and the cost stays low for many shapes.
  const longest = Math.max(box.width, box.height);
  const outlines = offsetOutlines(shape.subpaths, levels, Math.max(24, Math.min(120, longest / Math.max(1.5, width / 5))));
  const shown = Array.from({ length: n + 1 }, (_, j) => (j === n ? 0 : falloff((j + 0.5) / n)));
  const layers: Shape[] = [];
  for (let k = n - 1; k >= 0; k--) {
    const alpha = 1 - (1 - shown[k]!) / (1 - shown[k + 1]!);
    const subpaths = outlines[k] ?? [];
    if (!subpaths.length || alpha <= 0.001) continue;
    layers.push({ ...shape, subpaths, style: { ...shape.style, fill: toHex([color[0], color[1], color[2], 1]), stroke: 'none', 'fill-opacity': String(alpha * color[3] * Number(shape.style['fill-opacity'] ?? 1)) } });
  }
  return [...layers, shape];
}

function hash(source: string): string {
  let h = 2166136261;
  for (let i = 0; i < source.length; i++) h = Math.imul(h ^ source.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}
