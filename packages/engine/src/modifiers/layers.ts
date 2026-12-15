import { brightnessGrid, scanSpans } from '../brightness';
import { flatten, type Geometry, type Shape, type SubPath, type Vec2 } from '../geometry';
import { fieldValues } from '../inflate-field';
import { defineModifier } from '../modifier';
import { levelOutlines } from '../offset';

/** Field texels along the drawing's longer side: fine enough that the layers' curves follow it closely. */
const DETAIL = 320;
/** Source Image: texels along the longer side of the map read (each one a look at every shape of the map). */
const MAP_DETAIL = 240;

/**
 * Layers: the drawing cut into a stack of layers, one inside the other: the drawing itself at the bottom, then the
 * part of it at least Step px in, 2 × Step, and so on (Source Distance: outlines parallel to it), or the part of it
 * at least that high once blown up as Relief › Inflate's membrane (Source Inflate: smooth hills, one on each lobe).
 * Each layer is an element, the bottom one first (element.index 0) and each next one over it, so an Each moves
 * (a Transform by element.index: a stack seen from aside) and colours them (Color › Palette by index), and Cast
 * Shadow lays each one's shadow on the ones below: paper cut in layers. Count stops them after so many (0: as many
 * as fit). Every filled shape of the drawing is taken together, as one outline. Source Image: the regions of the
 * drawing where another object (Map) is at least so bright, Count levels evenly from black to white (contour lines of
 * a picture, as isolines), its brightness first softened by Smoothing px: a linear gradient gives straight bands, and
 * a blurred word over it widens them where it is (the brightness changes slowly there).
 */
export const layers = defineModifier({
  type: 'layers',
  label: 'Layers',
  kind: 'generator',
  params: {
    source: { type: 'enum', default: 'distance', options: ['distance', 'inflate', 'image'] as const, label: 'Source', animatable: false },
    map: { type: 'node', default: '', label: 'Map', animatable: false, showIf: { source: ['image'] } },
    step: { type: 'number', default: 12, min: 1, max: 200, step: 0.5, unit: 'px', label: 'Step', sliderCurve: 'quadratic', random: [6, 30], showIf: { source: ['distance', 'inflate'] } },
    count: { type: 'number', default: 8, min: 0, max: 64, step: 1, label: 'Count', ramp: false, random: [4, 12] },
    smoothing: { type: 'number', default: 0, min: 0, max: 200, step: 1, unit: 'px', label: 'Smoothing', sliderCurve: 'quadratic', showIf: { source: ['image'] } },
  },
  apply(geo, p, ctx): Geometry {
    const filled = geo.shapes.filter((s) => (s.style.fill ?? 'black') !== 'none' && s.subpaths.some((sp) => sp.closed));
    if (!filled.length) return geo;
    const subpaths: SubPath[] = filled.flatMap((s) => s.subpaths.filter((sp) => sp.closed));
    const base = filled[0]!;
    const stack: Shape[] = [...geo.shapes.map((s) => ({ ...s, clone: 0 }))];
    const add = (outlines: SubPath[][]) => {
      outlines.forEach((paths, k) => {
        if (paths.length) stack.push({ ...base, subpaths: paths, clone: k + 1 });
      });
      return { viewBox: geo.viewBox, shapes: stack };
    };
    if (p.source === 'image') {
      // (Its paint counts: what it reads is how bright it is, so a change of colour or opacity cuts it again.)
      const map = p.map ? ctx.target?.(p.map, true) : null;
      if (!map) return geo;
      const field = brightnessField(subpaths, map, p.smoothing);
      if (!field) return geo;
      // (0: as many as a Count of 16.)
      const n = Math.max(1, Math.min(64, Math.round(p.count) || 16));
      return add(levelOutlines(field.values, field.width, field.height, field.box, Array.from({ length: n }, (_, k) => (k + 1) / (n + 1))));
    }
    if (!(p.step > 0)) return geo;
    const inflate = p.source === 'inflate';
    const field = fieldValues(subpaths, DETAIL, inflate);
    if (!field) return geo;
    // The top of the field, px: how many layers fit.
    const top = inflate ? field.top : field.depth;
    const most = Math.floor(top / p.step - 1e-6);
    const n = Math.max(0, Math.min(64, p.count > 0 ? Math.round(p.count) : most, most));
    // Each layer's level in the field's own values: the exact distance (px), so the terraces stay parallel; the
    // membrane's height squared as a fraction of its top's.
    const levels = Array.from({ length: n }, (_, k) => (inflate ? (((k + 1) * p.step) / top) ** 2 : (k + 1) * p.step));
    return add(levelOutlines(inflate ? field.swell : field.distance, field.width, field.height, field.box, levels));
  },
});

/**
 * How bright `map` is over the drawing (`subpaths`), on a grid: softened by `smoothing` px (three box blurs, about
 * a Gaussian of that radius), and below every level (−1) outside the drawing, so the layers end on its outline.
 */
export function brightnessField(subpaths: SubPath[], map: Geometry, smoothing: number) {
  const polys: Vec2[][] = subpaths.map((sp) => flatten(sp));
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const poly of polys) for (const [x, y] of poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const b = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  if (!(b.width > 0) || !(b.height > 0)) return null;
  const cell = Math.max(b.width, b.height) / MAP_DETAIL;
  const width = Math.max(2, Math.ceil(b.width / cell)), height = Math.max(2, Math.ceil(b.height / cell));
  const cw = b.width / width, ch = b.height / height;
  let values: Float32Array = brightnessGrid(map, b.x, b.y, cw, ch, width, height);
  const r = Math.round(smoothing / cell / Math.sqrt(3));
  if (r > 0) for (let pass = 0; pass < 3; pass++) values = boxBlur(boxBlur(values, width, height, r, 1), width, height, r, width, true);
  // (Outside the drawing: below every level. Its inside found by rows, then the rest marked.)
  const inside = new Uint8Array(width * height);
  scanSpans(polys, b.x, b.y, cw, ch, width, height, (j, from, to) => inside.fill(1, j * width + from, j * width + to));
  for (let k = 0; k < values.length; k++) if (!inside[k]) values[k] = -1;
  return { values, width, height, box: [b.x, b.y, b.width, b.height] as [number, number, number, number] };
}

/** A box blur of radius `r` along rows (`along` 1) or columns (`along` the row length), edges held. */
function boxBlur(src: Float32Array, width: number, height: number, r: number, along: number, columns = false): Float32Array {
  const out = new Float32Array(src.length);
  const len = columns ? height : width, lines = columns ? width : height;
  const lineStep = columns ? 1 : width;
  for (let l = 0; l < lines; l++) {
    const o = l * lineStep;
    const at = (k: number) => src[o + Math.max(0, Math.min(len - 1, k)) * along]!;
    let sum = 0;
    for (let k = -r; k <= r; k++) sum += at(k);
    for (let k = 0; k < len; k++) {
      out[o + k * along] = sum / (2 * r + 1);
      sum += at(k + r + 1) - at(k - r);
    }
  }
  return out;
}
