// Solids coloured element by element and left whole: each copy of a Clone 3D, each piece of a Crack, each face of a lone
// solid in a colour of its own, worked out by the very effects that colour flat drawings.
import type { Geometry, Shape, SubPath, Vec2 } from './geometry';
import { cellTags, projected, turned, type CopyCell, type Face, type SolidModel, type Vec3 } from './modifiers/extrude';
import type { ResolvedLight } from './scene';
import { cornersOf, inCopy, placedAt, showSolid, solidBatchOf } from './solidshape';
import { cutFrom } from './solidmesh';

/** The solids a drawing is, whole or as their faces; null when it is anything else (or they have been moved since). */
export function solidsOf(geo: Geometry): SolidModel[] | null {
  if (geo.solid3d?.shapes === geo.shapes) return [geo.solid3d];
  const all = geo.solids3d;
  if (!all?.length || all.reduce((n, one) => n + one.shapes.length, 0) !== geo.shapes.length) return null;
  let i = 0;
  return all.every((one) => one.shapes.every((shape) => shape === geo.shapes[i++])) ? all : null;
}

/** What stands for one drawing of one element while it is coloured: `at`, its place in the list. */
type Stand = Shape & { at: number };
/** How a solid is told apart: by its copies (their colours go in `perCopy`), or by its faces, each of the element it says. */
type Split = { by: 'copy'; bases: Shape[]; ids: number[] } | { by: 'face'; element: number[]; elements: number };

const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
function splitOf(model: SolidModel, alike: boolean, from: number): Split {
  const { faces, copies } = model, bases = [...new Set(faces.map((f) => f.base))];
  if (copies && (!alike || bases.some((b) => b.perCopy))) return { by: 'copy', bases, ids: copies.places.map((place, i) => place.id ?? from + i) };
  // (All in the same colour: one element for each drawing it comes from.)
  const number = new Map<unknown, number>(), numbered = (keys: unknown[]): Split => {
    const element = keys.map((key) => { let n = number.get(key); if (n === undefined) number.set(key, (n = number.size)); return from + n; });
    return { by: 'face', element, elements: number.size };
  };
  if (alike) return numbered(faces.map((f) => f.base));
  // Copies made one drawing (bent together, say): theirs still.
  if (faces.some((f) => f.copy !== undefined)) return numbered(faces.map((f) => f.copy ?? 0));
  // Cut into triangles to be bent: the faces they were cut from. A surface made of small triangles: each drawing whole.
  const cut = model.body ? cutFrom(model.body) : undefined;
  if ((cut?.faces ?? faces).some((f) => f.corners)) return numbered(faces.map((f) => f.base));
  return numbered(cut && cut.from.length === faces.length ? [...cut.from] : range(faces.length));
}

const boxed = (points: readonly Vec2[]): SubPath[] => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of points) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  const to = (x: number, y: number) => ({ c1: [x, y] as Vec2, c2: [x, y] as Vec2, p: [x, y] as Vec2 });
  return [{ start: [x0, y0], closed: true, segs: [to(x1, y0), to(x1, y1), to(x0, y1), to(x0, y0)] }];
};
/** Where each element is seen, as a box on the page. */
function outlinesOf(model: SolidModel, split: Split): Map<number, SubPath[]> {
  const v = model.seen ?? model.view, seen = (q: Vec3): Vec2 => projected(v, turned(v, q)), out = new Map<number, SubPath[]>();
  if (split.by === 'copy') {
    const { lo, hi } = cornersOf(model.faces, model.body ?? model.faces), box = range(8).map((k): Vec3 => [k & 1 ? hi[0] : lo[0], k & 2 ? hi[1] : lo[1], k & 4 ? hi[2] : lo[2]]);
    split.ids.forEach((id, i) => out.set(id, boxed(box.map((q) => seen(placedAt(model.copies!.at, i * 12, q))))));
    return out;
  }
  const points = new Map<number, Vec2[]>();
  model.faces.forEach((f, i) => { const id = split.element[i]!, list = points.get(id) ?? []; if (!list.length) points.set(id, list); for (const q of f.points) list.push(seen(q)); });
  for (const [id, list] of points) out.set(id, boxed(list));
  return out;
}

/** Faces already coloured, kept by those they came from: while a solid only turns they are the same. */
// (By their place among the solids too: a Random Seed's variants share their faces.)
const kept = new WeakMap<readonly Face[], Map<number, { key: string; faces: Face[]; uvs?: object }>>();
/** What a mesh of faces told apart by element is kept by, for each way it was before. */
const apartBy = new WeakMap<object, object>();

/**
 * Solids coloured by `run`, an effect that colours flat elements: it is given a box where each element is seen, in the
 * element's paint, and the colours it leaves on them go to the solid, which stays whole. `alike`: it does the same to every
 * element. `placed`: it reads where they are. `key`: what its colours depend on, if on nothing else.
 */
export function colouredSolids(geo: Geometry, solids: readonly SolidModel[], light: ResolvedLight | undefined, run: (flat: Geometry) => Geometry, { alike = false, placed = true, key }: { alike?: boolean; placed?: boolean; key?: string } = {}): Geometry {
  const whole = geo.shapes.every((shape) => !!solidBatchOf(shape));
  const show = (made: { faces: Face[]; uvs?: object }[]): Geometry => {
    const all = solids.map((model, i) => { const { shapes: _s, ...rest } = model, { faces, uvs } = made[i]!; return showSolid(geo.viewBox, { ...rest, faces, body: model.body ?? model.faces, uvs: uvs ?? model.uvs ?? model.body ?? model.faces }, light, whole); });
    if (all.length === 1) return { ...geo, ...all[0]! };
    return { ...geo, shapes: all.flatMap((one) => one.shapes), solid3d: undefined, solids3d: all.map((one) => one.solid3d!) };
  };
  const own = key === undefined ? undefined : `${key}|${solids.map(({ copies }) => (copies ? (solids.length > 1 ? copies.places.map((p) => p.id).join() : copies.places.length) : '')).join('|')}`;
  if (own !== undefined) { const had = solids.map((model, i) => kept.get(model.faces)?.get(i)); if (had.every((one) => one?.key === own)) return show(had as { faces: Face[] }[]); }

  const flat: Stand[] = [], emission = geo.shapes[0]?.emission;
  let from = 0;
  const stands = solids.map((model) => {
    const split = splitOf(model, alike, from), outlines = placed ? outlinesOf(model, split) : null, of = new Map<number, Map<Shape, number>>();
    const stand = (id: number, base: Shape, style: Shape['style'], cell: CopyCell) => {
      let mine = of.get(id);
      if (!mine) of.set(id, (mine = new Map()));
      if (mine.has(base)) return;
      mine.set(base, flat.length);
      flat.push({ subpaths: outlines?.get(id) ?? [], style, clone: id, at: flat.length, ...(emission !== undefined ? { emission } : {}), ...cellTags(cell) });
    };
    if (split.by === 'copy') split.ids.forEach((id, i) => { for (const base of split.bases) stand(id, base, inCopy(base, i).style, model.copies!.places[i]!); });
    else model.faces.forEach((f, i) => stand(split.element[i]!, f.base, f.base.style, f));
    from += split.by === 'copy' ? split.ids.length : split.elements;
    return { split, of };
  });
  const styles = flat.map((s) => s.style);
  for (const shape of run({ viewBox: geo.viewBox, shapes: flat }).shapes) { const at = (shape as Stand).at; if (at !== undefined) styles[at] = shape.style; }

  return show(solids.map((model, k) => {
    const { split, of } = stands[k]!, made = new Map<number, Shape>();
    let faces: Face[], uvs: object | undefined;
    if (split.by === 'copy') {
      const coloured = new Map(split.bases.map((base): [Shape, Shape] => {
        const now = split.ids.map((id) => styles[of.get(id)!.get(base)!]!), { perCopy: _p, ...rest } = base, perCopy: NonNullable<Shape['perCopy']> = {};
        // (The first one's stands for them all; those that differ, one by one.)
        for (const paint of ['fill', 'stroke'] as const) { const list = now.map((style) => style[paint] ?? '#000000'); if (list.some((c) => c !== list[0])) perCopy[paint] = list; }
        return [base, { ...rest, style: now[0] ?? base.style, ...(perCopy.fill || perCopy.stroke ? { perCopy } : {}) }];
      }));
      faces = model.faces.map((f) => ({ ...f, base: coloured.get(f.base)! }));
    } else {
      faces = model.faces.map((f, i) => {
        const at = of.get(split.element[i]!)!.get(f.base)!;
        let base = made.get(at);
        if (!base) made.set(at, (base = { ...f.base, style: styles[at]! }));
        return { ...f, base };
      });
      // Its triangles go by drawing: a drawing for each element now, another mesh.
      if (made.size !== new Set(model.faces.map((f) => f.base)).size) {
        const was = model.uvs ?? model.body ?? model.faces;
        uvs = apartBy.get(was);
        if (!uvs) apartBy.set(was, (uvs = {}));
      }
    }
    const one = { faces, ...(uvs ? { uvs } : {}) };
    if (own !== undefined) { let mine = kept.get(model.faces); if (!mine) kept.set(model.faces, (mine = new Map())); mine.set(k, { key: own, ...one }); }
    return one;
  }));
}
