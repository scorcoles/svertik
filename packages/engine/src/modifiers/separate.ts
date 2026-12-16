import { flatten, outlineBox, type Gradient, type Shape, type SubPath, type Vec2 } from '../geometry';
import { multiply, type Mat } from '../matrix';
import { defineModifier } from '../modifier';

/** How many times a closed outline goes around a point, with its sign. */
function winding(poly: Vec2[], [x, y]: Vec2): number {
  let w = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j]!, [bx, by] = poly[i]!;
    if (ay > y === by > y || x >= ((bx - ax) * (y - ay)) / (by - ay) + ax) continue;
    w += by > ay ? 1 : -1;
  }
  return w;
}
function signedArea(poly: Vec2[]): number {
  let s = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) s += poly[j]![0] * poly[i]![1] - poly[i]![0] * poly[j]![1];
  return s / 2;
}

/**
 * The figures of a compound path: its contours in lists, each an outline with the holes cut in it, by the path's
 * fill rule. What lies inside a hole is a figure of its own, and so is an open contour.
 */
export function figuresOf(subpaths: SubPath[], evenodd = false): SubPath[][] {
  if (subpaths.length < 2) return [subpaths];
  const rings = subpaths.map((sp) => {
    const poly = sp.closed ? flatten(sp, 8) : [], area = signedArea(poly), [x0, y0, x1, y1] = outlineBox([sp]);
    return { sp, poly, area, x0, y0, x1, y1 };
  });
  const turns = (r: (typeof rings)[number], q: Vec2) => (r.area && q[0] >= r.x0 && q[0] <= r.x1 && q[1] >= r.y0 && q[1] <= r.y1 ? winding(r.poly, q) : 0);
  const figures = new Map<number, SubPath[]>();
  const holes: [hole: number, owner: number][] = [];
  rings.forEach((ring, i) => {
    if (ring.area) {
      // Seen from a few points of it (it may touch or cross another): is it painted around it, and not within?
      const n = ring.poly.length, at = [0, 1, 2, 3, 4].map((k) => ring.poly[Math.floor((k * n) / 5)]!);
      const cuts = at.filter((q) => {
        let around = 0;
        rings.forEach((r, j) => { if (j !== i) around += turns(r, q); });
        return evenodd ? around % 2 !== 0 : around !== 0 && around + Math.sign(ring.area) === 0;
      });
      if (cuts.length > at.length / 2) {
        // Its figure: the smallest outline around it (that turns the other way, if that is what cuts it).
        let owner = -1;
        rings.forEach((r, j) => {
          if (j === i || (!evenodd && Math.sign(r.area) !== -Math.sign(ring.area)) || !turns(r, cuts[0]!)) return;
          if (owner < 0 || Math.abs(r.area) < Math.abs(rings[owner]!.area)) owner = j;
        });
        if (owner >= 0) return void holes.push([i, owner]);
      }
    }
    figures.set(i, [ring.sp]);
  });
  for (const [i, owner] of holes) {
    const figure = figures.get(owner);
    if (figure) figure.push(rings[i]!.sp);
    else figures.set(i, [rings[i]!.sp]);
  }
  return [...figures.values()];
}

/** The figures of an outline, worked out once while it is the same one (a still drawing under an animated effect). */
const known = [new WeakMap<SubPath[], SubPath[][]>(), new WeakMap<SubPath[], SubPath[][]>()] as const;
export function figures(shape: Shape): SubPath[][] {
  const evenodd = shape.style['fill-rule'] === 'evenodd', cache = known[evenodd ? 1 : 0];
  let out = cache.get(shape.subpaths);
  if (!out) cache.set(shape.subpaths, (out = figuresOf(shape.subpaths, evenodd)));
  return out;
}

/** A shape's paint on one of its figures: a gradient measured on the shape's box stays on that box. */
function paintOn(shape: Shape, subpaths: SubPath[], tag: string): Pick<Shape, 'style' | 'gradients'> {
  const whole = outlineBox(shape.subpaths), own = outlineBox(subpaths);
  const w = whole[2] - whole[0], h = whole[3] - whole[1], ow = own[2] - own[0], oh = own[3] - own[1];
  if (!(w > 0 && h > 0 && ow > 0 && oh > 0)) return { style: shape.style, gradients: shape.gradients };
  // From fractions of the whole's box to fractions of the figure's.
  const m: Mat = [w / ow, 0, 0, h / oh, (whole[0] - own[0]) / ow, (whole[1] - own[1]) / oh];
  const style = { ...shape.style };
  const gradients = shape.gradients!.map((g): Gradient => {
    if (g.gradientUnits === 'userSpaceOnUse') return g;
    const id = `${g.id}-${tag}`;
    for (const key of ['fill', 'stroke'] as const) if (style[key] === `url(#${g.id})`) style[key] = `url(#${id})`;
    return { ...g, id, matrix: g.matrix ? multiply(m, g.matrix) : m, gradientTransform: `matrix(${m.join(' ')})${g.gradientTransform ? ` ${g.gradientTransform}` : ''}` };
  });
  return { style, gradients };
}

/**
 * Separate: makes each figure of a compound path an element of its own (a logo of four pieces drawn as one Path: four
 * elements), without changing how it looks: an outline keeps its holes, and a gradient goes on across them all. What
 * follows in the stack (Gravity, Physics, Each, Color, Stagger…) then has each one apart; the object stays one.
 */
export const separate = defineModifier({
  type: 'separate',
  label: 'Separate',
  kind: 'deformer',
  params: {},
  apply(geo) {
    // A drawing already in elements, each a single figure, is left as it is.
    if (geo.shapes.every((s) => s.clone !== undefined && figures(s).length === 1)) return geo;
    const shapes: Shape[] = [];
    // Layers of one element over the same outline (a Paint over its fill) stay together, figure by figure.
    const numbers = new Map<string, number>(), outlines = new Map<SubPath[], number>();
    for (const shape of geo.shapes) {
      const parts = figures(shape);
      let outline = outlines.get(shape.subpaths);
      if (outline === undefined) outlines.set(shape.subpaths, (outline = outlines.size));
      parts.forEach((subpaths, i) => {
        const key = `${shape.clone ?? ''}:${outline}:${i}`;
        let clone = numbers.get(key);
        if (clone === undefined) numbers.set(key, (clone = numbers.size));
        if (parts.length === 1) return void shapes.push({ ...shape, clone });
        // (No longer a whole copy of its source, nor a cell of its grid.)
        const { instance: _i, gridRow: _r, gridColumn: _c, gridSpan: _s, cloneRing: _g, ...rest } = shape;
        shapes.push({ ...rest, subpaths, clone, ...(shape.gradients?.length ? paintOn(shape, subpaths, `${i}`) : {}) });
      });
    }
    return { ...geo, shapes };
  },
});
