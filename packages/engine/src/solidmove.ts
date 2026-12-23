// Effects that know nothing of solids, on solids that stay whole: each copy stands on the page as a box, the effect
// works on the boxes, and what it did to each (moved, turned, grown, copied, coloured, faded, taken away) is done to the
// solid in space. An effect that bends or cuts the boxes has nothing to do here: the solids are left as they were. A
// solid's faces are never handed over one by one: there may be thousands in each.
import { parseColor } from './color';
import type { Geometry, Shape, SubPath, Vec2 } from './geometry';
import type { HistoryLookup } from './modifier';
import { cellTags, projected, turned, type Face, type SolidModel, type Vec3 } from './modifiers/extrude';
import type { ResolvedLight } from './scene';
import { cornersOf, inCopy, inverseRows, placedAt, rowsOf, showSolid, solidBatchOf } from './solidshape';
import { solidsOf } from './solidpaint';

/** What stands on the page for one drawing of one copy: `at`, its place in the list. */
type Stand = Shape & { at?: number };
const LEVELS = 16, WHOLE = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

const boxed = (points: readonly Vec2[]): SubPath[] => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of points) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const to = (x: number, y: number) => ({ c1: [x, y] as Vec2, c2: [x, y] as Vec2, p: [x, y] as Vec2 });
  return [{ start: [x0, y0], closed: true, segs: [to(x1, y0), to(x1, y1), to(x0, y1), to(x0, y0)] }];
};
/** The move (a, b, c, d, e, f) that took a box to where it is now; null when it is no longer that box, only moved. */
function moveOfBox(from: readonly SubPath[], to: readonly SubPath[]): [number, number, number, number, number, number] | null {
  const a = from[0], b = to[0];
  if (!a || !b || to.length !== from.length || b.segs.length !== a.segs.length || a.segs.length < 3) return null;
  const [x, y] = a.start, w = a.segs[0]!.p[0] - x, h = a.segs[2]!.p[1] - y;
  if (!w || !h) return null;
  const p = b.start, q = b.segs[0]!.p, r = b.segs[2]!.p, A = (q[0] - p[0]) / w, B = (q[1] - p[1]) / w, C = (r[0] - p[0]) / h, D = (r[1] - p[1]) / h;
  const m = [A, B, C, D, p[0] - A * x - C * y, p[1] - B * x - D * y] as [number, number, number, number, number, number];
  const near = 1e-3 * (Math.abs(w) + Math.abs(h)) + 1e-3, there = (u: Vec2, v: Vec2) => Math.abs(m[0] * u[0] + m[2] * u[1] + m[4] - v[0]) + Math.abs(m[1] * u[0] + m[3] * u[1] + m[5] - v[1]) < near;
  // (Its handles lie on its corners or along its sides, however an effect writes a straight line.)
  const along = (o: Vec2, e: Vec2, c: Vec2) => { const dx = e[0] - o[0], dy = e[1] - o[1], l = Math.hypot(dx, dy); return l < 1e-9 ? Math.hypot(c[0] - o[0], c[1] - o[1]) < near : Math.abs((c[0] - o[0]) * dy - (c[1] - o[1]) * dx) / l < near; };
  let o = b.start;
  for (const [i, s] of b.segs.entries()) { if (!there(a.segs[i]!.p, s.p) || !along(o, s.p, s.c1) || !along(o, s.p, s.c2)) return null; o = s.p; }
  return m;
}
const times = (a: readonly number[], b: readonly number[], o = 0): number[] => [0, 1, 2].flatMap((r) => [0, 1, 2, 3].map((c) => a[r * 4]! * b[o + c]! + a[r * 4 + 1]! * b[o + 4 + c]! + a[r * 4 + 2]! * b[o + 8 + c]! + (c === 3 ? a[r * 4 + 3]! : 0)));

/** Faces as seen through: their paints that much fainter, kept by the faces they came from. */
const faded = new WeakMap<readonly Face[], Map<number, Face[]>>();
function fainter(faces: Face[], by: number): Face[] {
  if (by === 1) return faces;
  let known = faded.get(faces);
  if (!known) faded.set(faces, (known = new Map()));
  let out = known.get(by);
  if (!out) {
    const bases = new Map<Shape, Shape>();
    out = faces.map((f) => { let base = bases.get(f.base); if (!base) bases.set(f.base, (base = { ...f.base, style: { ...f.base.style, opacity: String(Number(f.base.style.opacity ?? 1) * by) } })); return { ...f, base }; });
    known.set(by, out);
  }
  return out;
}

interface Stood { shapes: Stand[]; of: { model: number; copy: number; base: number }[]; bases: Shape[][]; centres: Vec3[][] }
/** The copies of some solids as boxes on the page, one for each drawing of each. */
function standing(solids: readonly SolidModel[], emission: Shape['emission']): Stood {
  const out: Stood = { shapes: [], of: [], bases: [], centres: [] };
  let from = 0;
  solids.forEach((model, k) => {
    const v = model.seen ?? model.view, at = model.copies?.at ?? WHOLE, places = model.copies?.places ?? [{}], bases = [...new Set(model.faces.map((f) => f.base))];
    const { lo, hi } = cornersOf(model.faces, model.body ?? model.faces), box = Array.from({ length: 8 }, (_, i): Vec3 => [i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]]);
    const mid: Vec3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
    out.bases.push(bases);
    out.centres.push(places.map((_, i) => turned(v, placedAt(at, i * 12, mid))));
    places.forEach((place, i) => {
      const subpaths = boxed(box.map((q) => projected(v, turned(v, placedAt(at, i * 12, q)))));
      bases.forEach((base, j) => {
        out.of.push({ model: k, copy: i, base: j });
        out.shapes.push({ subpaths, style: model.copies ? inCopy(base, i).style : base.style, clone: place.id ?? from + i, at: out.shapes.length, ...(emission !== undefined ? { emission } : {}), ...cellTags(place) });
      });
    });
    from += places.length;
  });
  return out;
}

/** An effect's look at its own past, with the solids there as boxes too. */
function past(history: HistoryLookup): HistoryLookup {
  return { ...history, at: (t: number) => { const then = history.at(t), solids = then && solidsOf(then.geo); return then && solids ? { ...then, geo: { viewBox: then.geo.viewBox, shapes: standing(solids, then.geo.shapes[0]?.emission).shapes } } : then; } };
}

/**
 * What an effect (`run`, as it works on flat drawings) makes of a drawing that holds solids left whole to the renderer,
 * which stay so. `run` is given the boxes and the effect's past as it should see it.
 */
export function movedSolids(geo: Geometry, light: ResolvedLight | undefined, history: HistoryLookup | undefined, run: (flat: Geometry, history: HistoryLookup | undefined) => Geometry): Geometry {
  const solids = solidsOf(geo), then = history && past(history);
  if (!solids) {
    // (Among other drawings, in a group: each solid one element, drawn wherever its box is taken.)
    const flat = geo.shapes.map((shape, at): Stand => { if (!solidBatchOf(shape)) return shape; const { batch: _b, ...rest } = shape; return { ...rest, at }; });
    const made = run({ ...geo, shapes: flat, solid3d: undefined, solids3d: undefined }, then);
    let bent = false;
    const shapes = made.shapes.flatMap((shape: Stand): Shape[] => {
      if (shape.at === undefined) return [shape];
      const { at, ...rest } = shape, was = geo.shapes[at]!;
      if (moveOfBox(was.subpaths, shape.subpaths)) return [{ ...rest, style: { ...was.style, ...(shape.style.opacity !== undefined ? { opacity: shape.style.opacity } : {}) }, batch: was.batch }];
      bent = true;
      return [];
    });
    return bent ? geo : { viewBox: made.viewBox, shapes };
  }
  // What the renderer drops isn't where it is drawn from: it goes on as it falls.
  if (solids.some((model) => model.copies?.fall)) return geo;
  const stood = standing(solids, geo.shapes[0]?.emission), made = run({ viewBox: geo.viewBox, shapes: stood.shapes }, then).shapes as Stand[];
  if (made.length === stood.shapes.length && made.every((shape, i) => shape === stood.shapes[i])) return geo;

  /** What comes out of each solid: which copy it was, how it was moved, and each drawing's style. */
  const out = solids.map(() => [] as { copy: number; move: [number, number, number, number, number, number]; styles: (Shape['style'] | undefined)[] }[]);
  const nth = new Map<number, number>(), placedOf = new Map<string, { styles: (Shape['style'] | undefined)[] }>();
  for (const shape of made) {
    const of = shape.at === undefined ? undefined : stood.of[shape.at];
    if (!of) return geo;
    const move = moveOfBox(stood.shapes[shape.at!]!.subpaths, shape.subpaths), n = nth.get(shape.at!) ?? 0;
    if (!move) return geo;
    nth.set(shape.at!, n + 1);
    const key = `${of.model}|${of.copy}|${n}`;
    let item = placedOf.get(key);
    if (!item) { const one = { copy: of.copy, move, styles: [] as (Shape['style'] | undefined)[] }; placedOf.set(key, (item = one)); out[of.model]!.push(one); }
    item.styles[of.base] = shape.style;
  }
  const several = solids.length > 1, whole = geo.shapes.every((shape) => !!solidBatchOf(shape)), all: Geometry[] = [];
  let id = 0;
  solids.forEach((model, k) => {
    const v = model.seen ?? model.view, view = rowsOf((q) => turned(v, q)), back = inverseRows(view), bases = stood.bases[k]!, at = model.copies?.at ?? WHOLE, places = model.copies?.places ?? [{}];
    if (!back) return;
    const first = (i: number) => Number(bases[0]!.style.opacity ?? 1) > 0 ? Number(out[k]![i]!.styles[0]?.opacity ?? 1) / Number(bases[0]!.style.opacity ?? 1) : 1;
    const levels = new Map<number, number[]>();
    out[k]!.forEach(({ move: m }, i) => {
      const by = Math.round(Math.max(0, first(i)) * LEVELS) / LEVELS;
      if (by <= 0 || Math.abs(m[0] * m[3] - m[1] * m[2]) < 1e-9) return;
      const list = levels.get(by);
      if (list) list.push(i); else levels.set(by, [i]);
    });
    // (Copies as faint as each other are drawn together.)
    for (const [level, mine] of levels) {
      const placed: number[] = [], cells: NonNullable<SolidModel['copies']>['places'] = [];
      for (const i of mine) {
        const { copy, move: m } = out[k]![i]!, c = stood.centres[k]![copy]!, f = v.distance / Math.max(v.distance - c[2], v.distance * 0.05);
        // On the page about its centre; in space, as large, as near and as deep for its size.
        const x = v.pivot[0] + c[0] * f, y = v.pivot[1] + c[1] * f, s = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
        const to: Vec3 = [(m[0] * x + m[2] * y + m[4] - v.pivot[0]) / f, (m[1] * x + m[3] * y + m[5] - v.pivot[1]) / f, c[2]];
        const moved = [m[0], m[2], 0, to[0] - m[0] * c[0] - m[2] * c[1], m[1], m[3], 0, to[1] - m[1] * c[0] - m[3] * c[1], 0, 0, s, to[2] - s * c[2]];
        placed.push(...times(back, times(moved, times(view, at, copy * 12))));
        const { id: _id, ...cell } = places[copy]!;
        cells.push({ ...cell, ...(several || levels.size > 1 ? { id: id++ } : {}) });
      }
      const dyes = bases.map((base, j) => {
        const perCopy: NonNullable<Shape['perCopy']> = {}, style = { ...base.style };
        for (const paint of ['fill', 'stroke'] as const) {
          if (!base.style[paint] || base.style[paint] === 'none') continue;
          const list = mine.map((i) => { const { copy, styles } = out[k]![i]!, now = styles[j]?.[paint], was = (model.copies ? inCopy(base, copy) : base).style[paint]!; return now && parseColor(now) ? now : was; });
          if (list.some((one) => one !== list[0])) perCopy[paint] = list;
          style[paint] = list[0]!;
        }
        return { perCopy, style, same: !perCopy.fill && !perCopy.stroke && !base.perCopy && style.fill === base.style.fill && style.stroke === base.style.stroke };
      });
      let faces: Face[] = model.faces;
      if (dyes.some((one) => !one.same)) {
        const now = new Map(bases.map((base, j): [Shape, Shape] => { const { perCopy: _p, ...rest } = base, { perCopy, style } = dyes[j]!; return [base, { ...rest, style, ...(perCopy.fill || perCopy.stroke ? { perCopy } : {}) }]; }));
        faces = model.faces.map((face) => ({ ...face, base: now.get(face.base)! }));
      }
      const { shapes: _s, ...rest } = model;
      all.push(showSolid(geo.viewBox, { ...rest, faces: fainter(faces, level), body: model.body ?? model.faces, uvs: model.uvs ?? model.body ?? model.faces, copies: { at: placed, places: cells } }, light, whole));
    }
  });
  if (all.length === 1) return { ...geo, ...all[0]!, solids3d: undefined };
  return { ...geo, shapes: all.flatMap((one) => one.shapes), solid3d: undefined, solids3d: all.length ? all.map((one) => one.solid3d!) : undefined };
}
