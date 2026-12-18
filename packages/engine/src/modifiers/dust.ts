import type { Shape, Style, SubPath, Vec2 } from '../geometry';
import { defineModifier } from '../modifier';
import { line, placedCopy } from '../geometry';
import type { Mat } from '../matrix';
import { circlePath, fillIndex, insideFill, insideIndexed, rnd } from './halftone';

/**
 * Dust: fills the drawing with grains (circles, squares or irregular specks), a generator as Clone is. Their density
 * is highest at the edge and falls off over `falloff` px (shaped by `curve`) down to `interior` (a fraction of the
 * edge density) deep inside; `edge` picks the side: inside the shape, outside it (a halo) or both. Each grain is
 * an element, numbered as Clone's copies are, so what follows works grain by grain: a Field › Image holding a Keep
 * thins them out by a picture, Each or Color colours them, Noise, Wind or Explosion move them. Grains take the
 * shape's own fill (Paint Color: their own); size, opacity and their variation are controllable, and `edgeSize`
 * makes edge grains bigger or smaller than inner ones. `center` (a point dragged on the canvas, as a fraction of
 * the drawing's box) works as a light: in the middle of the shape the band is even all round the edge; moved off
 * it, the band gets thinner and sparser on the edge near it and wider and denser on the far edge (`focus` sets how
 * much, `focusCurve` sharpens it). Offset (px) lights it from the other side: the dust gathers in a crescent on the
 * side Offset points to. Seeded: the same seed always gives the same dust. With nothing after it, grains of the
 * same opacity share one path (light in an SVG); a renderer that draws copies (svertikGL) takes them as copies of
 * one grain, one draw for hundreds of thousands.
 */
/** CSS blend modes for the grain over what is under it (the kept source and the rest of the scene). */
const BLENDS = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'] as const;

export const dust = defineModifier({
  type: 'dust',
  label: 'Dust',
  kind: 'generator',
  params: {
    edge: { type: 'enum', default: 'inside', options: ['inside', 'outside', 'both'] as const, label: 'Edge', animatable: false },
    density: { type: 'number', default: 2000, min: 0, max: 5000, step: 10, label: 'Density', random: [800, 4000] },
    falloff: { type: 'number', default: 40, min: 0.5, max: 2000, step: 0.5, unit: 'px', label: 'Falloff', random: [10, 120] },
    curve: { type: 'number', default: 1.5, min: 0.1, max: 6, step: 0.05, label: 'Curve', random: [0.6, 3] },
    interior: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Interior', random: [0, 0.2] },
    center: { type: 'point', default: [0.5, 0.5], unit: 'fraction', step: 0.01, label: 'Center', random: false },
    offset: { type: 'point', default: [0, 0], unit: 'px', step: 0.5, label: 'Offset', handle: false, random: false },
    focus: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Focus', random: [0.5, 1] },
    focusCurve: { type: 'number', default: 1, min: 0.1, max: 6, step: 0.05, label: 'Focus curve', random: [0.6, 2.5] },
    distribution: { type: 'enum', default: 'random', options: ['random', 'even'] as const, label: 'Distribution', animatable: false },
    shape: { type: 'enum', default: 'circle', options: ['circle', 'square', 'speck'] as const, label: 'Mark', animatable: false },
    size: { type: 'number', default: 1.2, min: 0.05, max: 50, step: 0.05, unit: 'px', label: 'Size', random: [0.6, 3] },
    sizeJitter: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Size jitter', random: [0, 0.8] },
    edgeSize: { type: 'number', default: 1, min: 0.1, max: 4, step: 0.05, label: 'Edge size', random: [0.6, 2] },
    paint: { type: 'enum', default: 'source', options: ['source', 'color'] as const, label: 'Paint', animatable: false },
    color: { type: 'color', default: '#000000', solid: true, label: 'Color', showIf: { paint: ['color'] } },
    blend: { type: 'enum', default: 'normal', options: BLENDS, label: 'Blend', animatable: false },
    opacity: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Opacity', random: [0.6, 1] },
    opacityJitter: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Opacity jitter', random: [0, 0.6] },
    source: { type: 'enum', default: 'keep', options: ['keep', 'replace'] as const, label: 'Source', animatable: false },
    seed: { type: 'seed', default: 1 },
  },
  apply(geo, p, ctx) {
    if (!geo.shapes.length) return geo;
    const out: Shape[] = p.source === 'keep' ? [...geo.shapes] : [];
    if (!(p.density > 0) || !(p.opacity > 0)) return { viewBox: geo.viewBox, shapes: out };
    // A renderer that draws copies itself takes each group of grains as one grain and where each copy of it goes;
    // effects after it get every grain as an element (a placed copy, numbered on from the previous shape's); with
    // nothing after it, one path per opacity.
    const elements = !ctx.packed && !!ctx.following?.length;
    // (As elements each grain is an object of its own: past some tens of thousands, effects after it get slow.)
    let budget = ctx.packed ? MAX_PACKED : elements ? MAX_ELEMENTS : MAX_MARKS;
    let next = 0;
    geo.shapes.forEach((s, index) => {
      if (budget <= 0 || s.image) return;
      const marks = grainFor(s, p, index, budget, [ctx.bounds.x + p.center[0] * ctx.bounds.width, ctx.bounds.y + p.center[1] * ctx.bounds.height]);
      budget -= marks.count;
      const made = ctx.packed ? packedMarks(marks, p.shape) : elements ? grainElements(marks, p.shape, next) : drawnMarks(marks, p.shape);
      next += marks.count;
      for (const shape of made) out.push(shape);
    });
    // Packed, the grains of one look from every shape go together: as many packs as looks, however many shapes.
    if (ctx.packed) {
      const merged: Shape[] = [];
      const found = new Map<SubPath[], Map<string, number>>();
      for (const shape of out) {
        if (!shape.packed) { merged.push(shape); continue; }
        const key = JSON.stringify(shape.style);
        let byStyle = found.get(shape.packed.source);
        if (!byStyle) found.set(shape.packed.source, (byStyle = new Map()));
        const at = byStyle.get(key);
        if (at === undefined) { byStyle.set(key, merged.length); merged.push(shape); continue; }
        const a = merged[at]!.packed!, b = shape.packed;
        const matrices = new Float64Array(a.matrices.length + b.matrices.length);
        matrices.set(a.matrices); matrices.set(b.matrices, a.matrices.length);
        merged[at] = { ...merged[at]!, packed: { ...a, matrices, box: [Math.min(a.box[0], b.box[0]), Math.min(a.box[1], b.box[1]), Math.max(a.box[2], b.box[2]), Math.max(a.box[3], b.box[3])] } };
      }
      out.length = 0;
      for (const shape of merged) out.push(shape);
    }
    return { viewBox: geo.viewBox, shapes: out };
  },
});

/** At most this many marks per Grain, whatever the density: beyond it the SVG gets heavy to draw. */
const MAX_MARKS = 80000;
/** Packed (the GPU draws each group as copies of one mark), many more stay light. */
const MAX_PACKED = 500000;
/** Speck marks packed: this many irregular grains, each mark one of them. */
const SPECKS = 4;
/** Grains handed on as elements, when effects follow Dust. */
const MAX_ELEMENTS = 60000;
/** At most this many candidate points per shape (density is lowered evenly if the area needs more). */
const MAX_CANDIDATES = 800000;
/** How much the Center can widen (and narrow) the band along the edge. */
const WIDEST = 3;
const NARROWEST = 0.1;
/** Flattening tolerance for edges and inside tests, in px. */
const FLAT = 0.25;
/** Opacity jitter is quantised to this many steps, so marks can share paths. */
const OPACITY_STEPS = 8;

type Params = {
  edge: string;
  density: number;
  falloff: number;
  curve: number;
  interior: number;
  center: [number, number];
  offset: [number, number];
  focus: number;
  focusCurve: number;
  distribution: string;
  shape: string;
  size: number;
  sizeJitter: number;
  edgeSize: number;
  paint: string;
  color: string;
  blend: string;
  opacity: number;
  opacityJitter: number;
  seed: number;
};

/**
 * What does not depend on the Center, Focus, Curve, Interior, size, opacity or colour: the candidate points
 * on the chosen side, each with its distance to the nearest edge and that edge point. Computed once per
 * shape and kept (keyed by the parameters it depends on), so dragging the Center or tuning the look only
 * redoes the cheap last step.
 */
interface Prep {
  /** Per candidate: x, y, inside (0/1), distance for the density (to the edge, or with Offset to the moved edge), nearest edge x, y (NaN if none in reach), index, distance to the real edge. */
  data: Float64Array;
  n: number;
  mid: Vec2;
  limit: number;
  seed: number;
}
const STRIDE = 8;
const prepared = new WeakMap<Shape, { key: string; prep: Prep | null }>();

function prepare(s: Shape, p: Params, index: number): Prep | null {
  // Toggling Focus on or off changes how far the band can reach, so it is part of the key.
  const limit = p.falloff * (p.focus > 0 ? WIDEST : 1);
  const key = JSON.stringify([p.edge, p.density, p.falloff, p.distribution, p.seed, index, limit, p.offset]);
  const hit = prepared.get(s);
  if (hit && hit.key === key) return hit.prep;
  const prep = build(s, p, index, limit);
  prepared.set(s, { key, prep });
  return prep;
}

function build(s: Shape, p: Params, index: number, limit: number): Prep | null {
  const closed = s.subpaths.filter((sp) => sp.closed);
  // Fine flattening (0.25 px): coarser chords cut inside the real curve, leaving a bare crescent along the
  // edge for inside grain and letting outside grain creep into the shape.
  const polys = closed.map((sp) => flattenFine(sp, FLAT));
  // Edges: every subpath outline (closed ones as rings, open ones as polylines).
  const edges = s.subpaths.map((sp) => {
    const pts = flattenFine(sp, FLAT);
    if (sp.closed) pts.push(sp.start);
    return pts;
  });
  if (!edges.some((e) => e.length > 1)) return null;
  if (p.edge === 'inside' && !polys.length) return null;
  const evenodd = s.style['fill-rule'] === 'evenodd';
  // The inside test against only the outline's edges that span the point's row (a detailed outline, flattened to
  // a quarter of a px, has tens of thousands).
  let top = Infinity, bottom = -Infinity;
  for (const poly of polys) for (const q of poly) (top = Math.min(top, q[1])), (bottom = Math.max(bottom, q[1]));
  const rows = fillIndex(polys, top, bottom, 1024);
  const isInside = (q: Vec2) => (rows ? insideIndexed(rows, q, evenodd) : insideFill(polys, q, evenodd));
  const [ox, oy] = [Number(p.offset?.[0]) || 0, Number(p.offset?.[1]) || 0];
  const shifted = (ox !== 0 || oy !== 0) && polys.length > 0;

  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const e of edges) for (const q of e) (x0 = Math.min(x0, q[0])), (y0 = Math.min(y0, q[1])), (x1 = Math.max(x1, q[0])), (y1 = Math.max(y1, q[1]));
  const mid: Vec2 = [(x0 + x1) / 2, (y0 + y1) / 2];
  // Outside grain needs room around the shape: the widest band.
  if (p.edge !== 'inside') (x0 -= limit), (y0 -= limit), (x1 += limit), (y1 += limit);
  const w = Math.max(x1 - x0, 1e-6), h = Math.max(y1 - y0, 1e-6);

  // (Grain outside the shape reaches up to the widest band beyond its edges: the map covers it.)
  const ix = edgeIndex(edges, limit, p.edge !== 'inside' ? limit : 0);
  let density = p.density;
  if ((density * w * h) / 10000 > MAX_CANDIDATES) density = (MAX_CANDIDATES * 10000) / (w * h);

  // Candidate points: uniformly random, or one per cell of a jittered grid (more even coverage).
  const pts: number[] = [];
  const seed = (p.seed | 0) * 7919 + index * 104729;
  if (p.distribution === 'even') {
    const cell = Math.sqrt(10000 / density);
    const cols = Math.ceil(w / cell), rows = Math.ceil(h / cell);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) pts.push(x0 + (i + rnd(seed, i, j, 1)) * cell, y0 + (j + rnd(seed, i, j, 2)) * cell);
  } else {
    const n = Math.round((density * w * h) / 10000);
    for (let k = 0; k < n; k++) pts.push(x0 + rnd(seed, k, 0, 1) * w, y0 + rnd(seed, k, 0, 2) * h);
  }

  // Per grid cell, cached: a cell with no edge in it is wholly inside or outside (one test at its centre),
  // and one with no edge within reach is "far" (no search needed).
  const cellInside = new Map<number, boolean>();
  const cellFar = new Map<number, boolean>();
  const reach = Math.ceil(limit / ix.cell);
  const isFar = (ci: number, cj: number) => {
    for (let j = Math.max(0, cj - reach); j <= Math.min(ix.rows - 1, cj + reach); j++) {
      for (let i = Math.max(0, ci - reach); i <= Math.min(ix.cols - 1, ci + reach); i++) if (ix.buckets[j * ix.cols + i]) return false;
    }
    return true;
  };

  const total = pts.length / 2;
  const data = new Float64Array(total * STRIDE);
  let n = 0;
  for (let k = 0; k < total; k++) {
    const q: Vec2 = [pts[2 * k]!, pts[2 * k + 1]!];
    const ci = Math.floor((q[0] - ix.x0) / ix.cell), cj = Math.floor((q[1] - ix.y0) / ix.cell);
    const inGrid = ci >= 0 && cj >= 0 && ci < ix.cols && cj < ix.rows;
    const cellKey = inGrid ? cj * ix.cols + ci : -1;
    const clear = inGrid && !ix.buckets[cellKey];
    let inside: boolean;
    if (!polys.length || !inGrid) inside = false;
    else if (clear) {
      let v = cellInside.get(cellKey);
      if (v === undefined) cellInside.set(cellKey, (v = isInside([ix.x0 + (ci + 0.5) * ix.cell, ix.y0 + (cj + 0.5) * ix.cell])));
      inside = v;
    } else inside = isInside(q);
    if (p.edge === 'inside' && !inside) continue;
    if (p.edge === 'outside' && inside) continue;
    let far = false;
    if (clear) {
      let v = cellFar.get(cellKey);
      if (v === undefined) cellFar.set(cellKey, (v = isFar(ci, cj)));
      far = v;
    }
    const near = far ? null : nearest(ix, q, limit);
    // Offset: inside, the density's distance is to the outline moved back by it (a point outside that moved
    // shape is on the shaded crescent: edge); the real edge's distance still keeps marks from crossing it.
    let shade = near;
    if (shifted && inside) {
      const at: Vec2 = [q[0] + ox, q[1] + oy];
      if (!isInside(at)) shade = [0, q[0], q[1]];
      else {
        const m = nearest(ix, at, limit);
        shade = m ? [m[0], m[1] - ox, m[2] - oy] : null;
      }
    }
    const o = n * STRIDE;
    data[o] = q[0];
    data[o + 1] = q[1];
    data[o + 2] = inside ? 1 : 0;
    data[o + 3] = shade ? shade[0] : limit;
    data[o + 4] = shade ? shade[1] : NaN;
    data[o + 5] = shade ? shade[2] : NaN;
    data[o + 6] = k;
    data[o + 7] = near ? near[0] : limit;
    n++;
  }
  return { data, n, mid, limit, seed };
}

/** The marks of one shape, by opacity level: x, y, radius, turn and a seed, five numbers each. */
interface Marks {
  count: number;
  groups: { style: Style; at: number[]; level: number }[];
  /** What selection and per-element effects read from the source (node, word, line, clone). */
  meta: Omit<Shape, 'subpaths' | 'style'>;
}

function grainFor(s: Shape, p: Params, index: number, budget: number, focusAt: Vec2): Marks {
  const { subpaths: _sp, style: _st, gradients, image: _im, ...rest } = s;
  // Paint Color: the marks in their own colour (with Source Keep, only they change, not the drawing).
  const own = p.paint === 'color';
  const meta = { ...rest, ...(gradients && !own ? { gradients } : {}) };
  const prep = prepare(s, p, index);
  if (!prep) return { count: 0, groups: [], meta };
  const { data, n, mid, seed } = prep;
  // Centre as a light: at an edge point e, the band scales by |e − centre| / |e − middle of the shape|.
  // That is 1 all round when the centre is in the middle; above 1 on the edge away from it, below near it.
  const scaleAt = (ex: number, ey: number) => {
    if (!(p.focus > 0) || Number.isNaN(ex)) return 1;
    const k = Math.hypot(ex - focusAt[0], ey - focusAt[1]) / Math.max(1e-6, Math.hypot(ex - mid[0], ey - mid[1]));
    return Math.max(NARROWEST, Math.min(WIDEST, 1 + p.focus * (Math.pow(k, p.focusCurve) - 1)));
  };

  const groups = new Map<number, { style: Style; at: number[]; level: number }>();
  const baseStyle: Style = { stroke: 'none', fill: own ? p.color : s.style.fill && s.style.fill !== 'none' ? s.style.fill : (s.style.stroke ?? '#000000') };
  const blend = p.blend !== 'normal' ? p.blend : s.style['mix-blend-mode'];
  if (blend) baseStyle['mix-blend-mode'] = blend;
  const baseOpacity = p.opacity * Number(s.style.opacity ?? 1);
  let count = 0;

  for (let c = 0; c < n && count < budget; c++) {
    const o = c * STRIDE;
    const inside = data[o + 2] === 1;
    const d = data[o + 3]!;
    const k = data[o + 6]!;
    // The band here: wider and denser on the edge away from the Center, thinner and sparser near it.
    const band = scaleAt(data[o + 4]!, data[o + 5]!);
    const t = Math.min(1, d / (p.falloff * band));
    // Density: full at the edge, falling with the curve; inside it settles at `interior`, outside at 0.
    const ramp = Math.pow(1 - t, p.curve) * Math.min(1, band);
    const keep = inside ? p.interior + (1 - p.interior) * ramp : ramp;
    if (!(rnd(seed, k, 1, 3) < keep)) continue;

    const scale = p.edgeSize + (1 - p.edgeSize) * t;
    const r = Math.max(0.01, 0.5 * p.size * scale * (1 + (rnd(seed, k, 1, 4) - 0.5) * 2 * p.sizeJitter));
    // Inside or outside only: the whole mark stays on its side (it may touch the edge, never cross it).
    if (p.edge !== 'both' && data[o + 7]! < r) continue;
    const op = baseOpacity * (1 - p.opacityJitter * rnd(seed, k, 1, 5));
    const level = Math.max(1, Math.round(op * OPACITY_STEPS));
    let group = groups.get(level);
    if (!group) {
      const style: Style = { ...baseStyle };
      const lv = level / OPACITY_STEPS;
      if (lv < 1) style.opacity = String(lv);
      groups.set(level, (group = { style, at: [], level }));
    }
    group.at.push(data[o]!, data[o + 1]!, r, rnd(seed, k, 1, 6), seed + k);
    count++;
  }
  return { count, groups: [...groups.values()], meta };
}

/** The marks as shapes: each group one shape of many small subpaths (light in an SVG). */
function drawnMarks(marks: Marks, shape: string): Shape[] {
  return marks.groups.map(({ style, at }) => {
    const subpaths: SubPath[] = [];
    for (let i = 0; i < at.length; i += 5) subpaths.push(mark(shape, [at[i]!, at[i + 1]!], at[i + 2]!, at[i + 3]!, at[i + 4]!));
    return { ...marks.meta, style, subpaths };
  });
}

/** The unit marks (radius 1 at the origin) the packed copies are drawn from, made once. */
const units = new Map<string, SubPath[]>();
/** (One per opacity too: copies of one source are drawn alike, so grains of another opacity need a source of their own.) */
function unitMark(shape: string, variant: number, level = 0): SubPath[] {
  const key = `${shape}|${variant}|${level}`;
  let found = units.get(key);
  if (!found) units.set(key, (found = [mark(shape, [0, 0], 1, 0, 7919 * (variant + 1))]));
  return found;
}

/** A grain's matrix (radius, turn, place) and which speck it is. */
function grainMatrix(at: number[], i: number, shape: string): { matrix: Mat; variant: number } {
  const x = at[i]!, y = at[i + 1]!, r = at[i + 2]!;
  const a = shape !== 'circle' ? at[i + 3]! * Math.PI * 2 : 0, c = Math.cos(a) * r, sn = Math.sin(a) * r;
  const variant = shape === 'speck' ? Math.min(SPECKS - 1, Math.floor(rnd(at[i + 4]!, 3, 7, 17) * SPECKS)) : 0;
  return { matrix: [c, sn, -sn, c, x, y], variant };
}

/**
 * Every grain a shape of its own, a placed copy of its unit grain (its points made only if something reads them),
 * numbered as an element from `first` in the order they were made.
 */
function grainElements(marks: Marks, shape: string, first: number): Shape[] {
  const out: Shape[] = [];
  const order: { at: number[]; i: number; style: Style; level: number }[] = [];
  for (const { style, at, level } of marks.groups) for (let i = 0; i < at.length; i += 5) order.push({ at, i, style, level });
  // (In the order they were drawn from the candidates, whatever their opacity: their seed says it.)
  order.sort((p, q) => p.at[p.i + 4]! - q.at[q.i + 4]!);
  order.forEach(({ at, i, style, level }, k) => {
    const { matrix, variant } = grainMatrix(at, i, shape);
    const source = unitMark(shape, variant, level);
    // (A grain is moved whole by the deformers after it, never bent: it leaves a gap, not a smear.)
    out.push(placedCopy({ ...marks.meta, style, instance: { source, matrix }, clone: first + k, rigidGroup: first + k, rigidAmount: 1, rigidPivot: 'center' }, source, matrix, true));
  });
  return out;
}

/**
 * The marks packed (see ModifierContext.packed): each group, and each speck variant, one unit mark and a matrix per
 * mark (its size, turn and place), so the renderer draws thousands of them as one.
 */
function packedMarks(marks: Marks, shape: string): Shape[] {
  const out: Shape[] = [];
  // A circle needs no turn; a square or speck is turned as mark() turns it.
  const turns = shape !== 'circle';
  for (const { style, at, level } of marks.groups) {
    const variants = shape === 'speck' ? SPECKS : 1;
    for (let v = 0; v < variants; v++) {
      const matrices: number[] = [];
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < at.length; i += 5) {
        const turn = at[i + 3]!;
        if (variants > 1 && Math.min(variants - 1, Math.floor(rnd(at[i + 4]!, 3, 7, 17) * variants)) !== v) continue;
        const x = at[i]!, y = at[i + 1]!, r = at[i + 2]!;
        const a = turns ? turn * Math.PI * 2 : 0, c = Math.cos(a) * r, sn = Math.sin(a) * r;
        matrices.push(c, sn, -sn, c, x, y);
        // (A speck reaches 1.15 of its radius.)
        const reach = r * 1.42;
        if (x - reach < x0) x0 = x - reach;
        if (y - reach < y0) y0 = y - reach;
        if (x + reach > x1) x1 = x + reach;
        if (y + reach > y1) y1 = y + reach;
      }
      if (!matrices.length) continue;
      out.push({ ...marks.meta, style, subpaths: [], packed: { source: unitMark(shape, v, level), matrices: Float64Array.from(matrices), box: [x0, y0, x1, y1] } });
    }
  }
  return out;
}

// ── Distance to the nearest edge, with the segments bucketed in a grid (only nearby cells are tested).

interface EdgeIndex {
  x0: number;
  y0: number;
  cell: number;
  cols: number;
  rows: number;
  buckets: (number[] | undefined)[];
  segs: number[];
  seen: Uint32Array;
  visit: number;
  /** A finer grid over the edges and the reach of the marks: per cell, the segment nearest its centre (−1: none). */
  owner: { x0: number; y0: number; cell: number; cols: number; rows: number; at: Int32Array };
}

function edgeIndex(edges: Vec2[][], falloff: number, reach = 0): EdgeIndex {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  let count = 0;
  for (const e of edges) {
    count += Math.max(0, e.length - 1);
    for (const q of e) (x0 = Math.min(x0, q[0])), (y0 = Math.min(y0, q[1])), (x1 = Math.max(x1, q[0])), (y1 = Math.max(y1, q[1]));
  }
  const w = Math.max(x1 - x0, 1e-6), h = Math.max(y1 - y0, 1e-6);
  // Cells about the falloff in size, but never more than 96 a side nor fewer segments than needed.
  const cell = Math.max(falloff / 2, w / 96, h / 96, Math.sqrt((w * h) / Math.max(1, count)));
  const cols = Math.max(1, Math.ceil(w / cell)), rows = Math.max(1, Math.ceil(h / cell));
  const buckets: (number[] | undefined)[] = new Array(cols * rows);
  const segs: number[] = [];
  for (const e of edges) {
    for (let i = 1; i < e.length; i++) {
      const [ax, ay] = e[i - 1]!, [bx, by] = e[i]!;
      const at = segs.length;
      segs.push(ax, ay, bx, by);
      const ia = clamp(Math.floor((Math.min(ax, bx) - x0) / cell), 0, cols - 1), ib = clamp(Math.floor((Math.max(ax, bx) - x0) / cell), 0, cols - 1);
      const ja = clamp(Math.floor((Math.min(ay, by) - y0) / cell), 0, rows - 1), jb = clamp(Math.floor((Math.max(ay, by) - y0) / cell), 0, rows - 1);
      for (let j = ja; j <= jb; j++) for (let i2 = ia; i2 <= ib; i2++) (buckets[j * cols + i2] ??= []).push(at);
    }
  }
  return { x0, y0, cell, cols, rows, buckets, segs, seen: new Uint32Array(segs.length / 4), visit: 0, owner: owners(segs, x0 - reach, y0 - reach, w + 2 * reach, h + 2 * reach) };
}

/** Distance squared from (x, y) to segment `at` of `segs`. */
function segDist2(segs: number[], at: number, x: number, y: number): number {
  const ax = segs[at]!, ay = segs[at + 1]!, ex = segs[at + 2]! - ax, ey = segs[at + 3]! - ay;
  const len2 = ex * ex + ey * ey;
  const u = len2 ? Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / len2)) : 0;
  return (x - ax - u * ex) ** 2 + (y - ay - u * ey) ** 2;
}

/** At most this many cells a side in the owners' grid. */
const OWNER_CELLS = 256;

/**
 * Which segment is nearest each cell's centre, over the box given: the cells a segment crosses take it, and two
 * sweeps (down and up) pass each cell's segment on to its neighbours when it is nearer to them (a distance
 * transform that keeps the segment, not just the distance). A point then only measures its 3×3 cells' segments.
 */
function owners(segs: number[], x0: number, y0: number, w: number, h: number): EdgeIndex['owner'] {
  const cell = Math.max(0.5, w / OWNER_CELLS, h / OWNER_CELLS);
  const cols = Math.max(1, Math.ceil(w / cell)), rows = Math.max(1, Math.ceil(h / cell));
  const at = new Int32Array(cols * rows).fill(-1), d = new Float64Array(cols * rows).fill(Infinity);
  const centre = (i: number, j: number): [number, number] => [x0 + (i + 0.5) * cell, y0 + (j + 0.5) * cell];
  const offer = (i: number, j: number, seg: number) => {
    const k = j * cols + i, [cx, cy] = centre(i, j), dd = segDist2(segs, seg, cx, cy);
    if (dd < d[k]!) (d[k] = dd), (at[k] = seg);
  };
  for (let seg = 0; seg < segs.length; seg += 4) {
    const ax = segs[seg]!, ay = segs[seg + 1]!, bx = segs[seg + 2]!, by = segs[seg + 3]!;
    const steps = Math.max(1, Math.ceil((2 * Math.hypot(bx - ax, by - ay)) / cell));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      // (An edge on the grid's far rim belongs to its last cells.)
      offer(clamp(Math.floor((ax + (bx - ax) * t - x0) / cell), 0, cols - 1), clamp(Math.floor((ay + (by - ay) * t - y0) / cell), 0, rows - 1), seg);
    }
  }
  const pass = (from: number, k: number) => { const seg = at[from]!; if (seg >= 0 && seg !== at[k]) { const j = (k / cols) | 0, i = k - j * cols, [cx, cy] = centre(i, j), dd = segDist2(segs, seg, cx, cy); if (dd < d[k]!) (d[k] = dd), (at[k] = seg); } };
  for (let round = 0; round < 2; round++) {
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const k = j * cols + i;
      if (i > 0) pass(k - 1, k);
      if (j > 0) { pass(k - cols, k); if (i > 0) pass(k - cols - 1, k); if (i < cols - 1) pass(k - cols + 1, k); }
    }
    for (let j = rows - 1; j >= 0; j--) for (let i = cols - 1; i >= 0; i--) {
      const k = j * cols + i;
      if (i < cols - 1) pass(k + 1, k);
      if (j < rows - 1) { pass(k + cols, k); if (i < cols - 1) pass(k + cols + 1, k); if (i > 0) pass(k + cols - 1, k); }
    }
  }
  return { x0, y0, cell, cols, rows, at };
}

/** The nearest edge point to `q` within `limit`: [distance, x, y], or null if none is that close. */
function nearest(ix: EdgeIndex, [x, y]: Vec2, limit: number): [number, number, number] | null {
  const o = ix.owner;
  const ci = clamp(Math.floor((x - o.x0) / o.cell), 0, o.cols - 1), cj = clamp(Math.floor((y - o.y0) / o.cell), 0, o.rows - 1);
  let best = limit * limit, found = -1;
  for (let j = Math.max(0, cj - 1); j <= Math.min(o.rows - 1, cj + 1); j++) {
    for (let i = Math.max(0, ci - 1); i <= Math.min(o.cols - 1, ci + 1); i++) {
      const seg = o.at[j * o.cols + i]!;
      if (seg < 0 || seg === found) continue;
      const d2 = segDist2(ix.segs, seg, x, y);
      if (d2 < best) (best = d2), (found = seg);
    }
  }
  if (found < 0) return null;
  const s = ix.segs, ax = s[found]!, ay = s[found + 1]!, ex = s[found + 2]! - ax, ey = s[found + 3]! - ay;
  const len2 = ex * ex + ey * ey;
  const u = len2 ? Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / len2)) : 0;
  return [Math.sqrt(best), ax + u * ex, ay + u * ey];
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// ── Flattening: split each cubic until its control points are within `tol` of the chord (the curve then
// is too: it lies in their hull). Halftone's flatten measures polygon length, which barely grows on short
// arcs, so a circle came out as ~34 chords, 0.4 px inside the real curve.

function flattenFine(sp: SubPath, tol: number): Vec2[] {
  const out: Vec2[] = [sp.start];
  let p0 = sp.start;
  for (const seg of sp.segs) {
    split(p0, seg.c1, seg.c2, seg.p, tol, 0, out);
    p0 = seg.p;
  }
  return out;
}

function split(p0: Vec2, c1: Vec2, c2: Vec2, p3: Vec2, tol: number, depth: number, out: Vec2[]) {
  const dx = p3[0] - p0[0], dy = p3[1] - p0[1];
  const len = Math.hypot(dx, dy);
  const off = (c: Vec2) => (len > 1e-9 ? Math.abs((c[0] - p0[0]) * dy - (c[1] - p0[1]) * dx) / len : Math.hypot(c[0] - p0[0], c[1] - p0[1]));
  if (depth >= 12 || Math.max(off(c1), off(c2)) <= tol) {
    out.push(p3);
    return;
  }
  const m = (a: Vec2, b: Vec2): Vec2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const a = m(p0, c1), b = m(c1, c2), c = m(c2, p3);
  const d = m(a, b), e = m(b, c), mid = m(d, e);
  split(p0, a, d, mid, tol, depth + 1, out);
  split(mid, e, c, p3, tol, depth + 1, out);
}

// ── Marks

function mark(shape: string, [cx, cy]: Vec2, r: number, turn: number, seed: number): SubPath {
  if (shape === 'circle') return circlePath(cx, cy, r, false);
  const a = turn * Math.PI * 2;
  if (shape === 'square') return polygon(cx, cy, [r * Math.SQRT2, r * Math.SQRT2, r * Math.SQRT2, r * Math.SQRT2], a + Math.PI / 4);
  // Speck: an irregular 5–7 sided grain of sand.
  const sides = 5 + Math.floor(rnd(seed, 3, 7, 11) * 3);
  const radii = Array.from({ length: sides }, (_, i) => r * (0.55 + 0.6 * rnd(seed, i, 7, 13)));
  return polygon(cx, cy, radii, a);
}

function polygon(cx: number, cy: number, radii: number[], start: number): SubPath {
  const pts: Vec2[] = radii.map((rr, i) => {
    const a = start + (i / radii.length) * Math.PI * 2;
    return [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr];
  });
  const segs = pts.map((q, i) => line(q, pts[(i + 1) % pts.length]!));
  return { start: pts[0]!, segs, closed: true };
}
