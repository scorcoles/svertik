// Random Seed on flat drawings: each element (a Clone copy, a letter, a tile) carries a seed that is added to those of
// the effects after it, which are done to that element by itself. A variant is worked out once, on the drawing its
// copies are placed from, and placed as they are: thousands of them cost as many as there are variants.
import { bounds, instanceOf, placedCopy, withTags, type Bounds, type Geometry, type Shape, type SubPath } from './geometry';
import { interaction } from './interaction';
import { multiply, type Mat } from './matrix';
import type { ModifierDef, ParamSpec } from './modifier';
import { rng } from './random';
import { solidBatchOf } from './solidshape';
import { dealt } from './solidseed';

/** The effects done to each element by itself, with its seed: those that rework one drawing with some chance in it. */
const PER_COPY = new Set(['noise', 'roughen', 'roundcorners', 'melt', 'spiderweb', 'crack', 'partition', 'damage', 'voronoi', 'halftone', 'dust', 'dithering', 'slices', 'blocks', 'streaks', 'objectfill', 'explosion']);
/** Those that make copies of the elements: they are others, no longer told apart by the seeds they had. */
const MULTIPLY = new Set(['clone', 'clone3d', 'echo', 'mirror', 'network']);

/** The seeds of `many` variants. */
export const variantSeeds = (many: number, seed: number): number[] => Array.from({ length: many }, (_, k) => 1 + Math.floor(rng(Math.floor(seed) * 104729 + k * 7919 + 3)() * 1e6));

/** A drawing whose elements each have the seed of one of the variants. */
export function seededCopies(geo: Geometry, variants: number, seed: number): Geometry {
  if (!geo.shapes.length || geo.shapes.some((s) => s.batch || s.packed)) return geo;
  const tagged = geo.shapes.some((s) => s.clone !== undefined), keyOf = (s: Shape, i: number) => (tagged ? s.clone ?? -1 : i);
  const keys = [...new Set(geo.shapes.map(keyOf))].filter((k) => k >= 0).sort((a, b) => a - b);
  const many = Math.max(1, Math.min(64, Math.round(variants))), deal = dealt(keys.length, many, seed), seeds = variantSeeds(many, seed);
  const own = new Map(keys.map((key, i) => [key, { copy: i, seed: seeds[deal[i]!]! }]));
  return { ...geo, shapes: geo.shapes.map((s, i) => { const reseed = own.get(keyOf(s, i)); return reseed ? withTags(s, { reseed }) : s; }) };
}

/** A shape without its outline, which is not made if nobody has read it. */
function dressOf(shape: Shape): Omit<Shape, 'subpaths'> {
  const rest: Record<string, unknown> = {};
  for (const key of Object.keys(shape)) if (key !== 'subpaths') rest[key] = (shape as unknown as Record<string, unknown>)[key];
  return rest as Omit<Shape, 'subpaths'>;
}

/** What each effect made of a variant, by the outline it started from: kept while neither changes (a Clone that moves). */
const known = new WeakMap<SubPath[], Map<string, Geometry>>();
const numbers = new WeakMap<object, number>();
let next = 0;
const numberOf = (o: object) => { let n = numbers.get(o); if (n === undefined) numbers.set(o, (n = next++)); return n; };

/** Paint that is laid where the drawing is, not on it: such a copy is worked on in its place. */
const laid = (s: Shape) => !!(s.image || s.imageFill || s.texture || s.marble || s.gradients?.length || s.wrap?.length || s.patternTransform);

/**
 * `run` on each element that has a seed of its own (after a Random Seed), or null when there are none or the effect
 * isn't one done element by element. `run` is the effect on a drawing, with that much added to its seeds, within a box.
 */
export function perSeededCopy(geo: Geometry, def: ModifierDef<any>, params: Record<string, unknown>, run: (geo: Geometry, reseed: number, box: Bounds) => Geometry): Geometry | null {
  if (!PER_COPY.has(def.type) || !geo.shapes.some((s) => s.reseed) || geo.shapes.some((s) => s.batch || s.packed || solidBatchOf(s))) return null;
  const groups = new Map<number, Shape[]>();
  for (const s of geo.shapes) { const key = s.reseed?.copy ?? -1, list = groups.get(key); if (list) list.push(s); else groups.set(key, [s]); }
  const parted = (shapes: readonly Shape[]) => new Set(shapes.map((s) => s.clone)).size > 1 || new Set(shapes.map((s) => s.part)).size > 1;
  // (Whole copies are thrown apart from one another; broken ones, each one's pieces.)
  if (def.type === 'explosion' && ![...groups.values()].some(parted)) return null;
  // Another object's place matters where each copy is: nothing to share between them.
  const looks = Object.entries(def.params as Record<string, ParamSpec>).some(([name, spec]) => (spec.type === 'node' || spec.type === 'nodes') && (Array.isArray(params[name]) ? (params[name] as unknown[]).length > 0 : !!params[name]));
  const deforms = def.kind === 'deformer', asked = JSON.stringify([def.type, params]);

  const said = new Map((geo.diagnostics ?? []).map((d) => [`${d.code}|${d.effectId}`, d]));
  let inner = geo.inner, broken = false;
  const made: { shapes: Shape[]; pieces: boolean }[] = [];
  for (const [copy, shapes] of groups) {
    const { reseed, clone } = shapes[0]!;
    if (copy < 0 || !reseed) { made.push({ shapes, pieces: false }); continue; }
    // A copy made of elements (a group's children) shows them as its elements, and has them as its parts after.
    const parts = shapes.every((s) => s.clone === clone) && shapes.some((s) => s.part !== undefined);
    const within = (s: Shape): { clone?: number } => (parts ? { clone: s.part ?? 0 } : {});
    const refs = looks || shapes.some(laid) ? [] : shapes.map(instanceOf);
    const matrix = refs[0]?.matrix, shared = !!matrix && refs.every((ref) => ref && ref.matrix.every((v, i) => Math.abs(v - matrix[i]!) < 1e-9));
    let out: Shape[] | null = null, elements = 0;
    const count = (list: readonly Shape[]) => new Set(list.map((s) => s.clone)).size;
    const tell = (g: Geometry) => { for (const d of g.diagnostics ?? []) said.set(`${d.code}|${d.effectId}`, d); if (g.inner) inner = { ...inner, ...g.inner }; };
    if (shared) {
      // (A deformer's outline is the same whatever the paint; what draws anew takes it from the copy.)
      const key = `${asked}|${reseed.seed}|${refs.map((ref) => numberOf(ref!.source)).join()}|${JSON.stringify(shapes.map((s) => [parts ? s.part : s.clone === clone, ...(deforms ? [] : [s.style, s.node])]))}`;
      let kept = known.get(refs[0]!.source), one = kept?.get(key);
      if (!one) {
        const source: Shape[] = shapes.map((s, i) => { const { instance: _i, materialTransform: _m, ...rest } = dressOf(s); return { ...rest, ...within(s), subpaths: refs[i]!.source }; });
        const drawn: Geometry = { viewBox: geo.viewBox, shapes: source };
        one = run(drawn, reseed.seed, bounds(drawn));
        if (!interaction.adjusting) {
          if (!kept) known.set(refs[0]!.source, (kept = new Map()));
          if (kept.size >= 256) kept.clear();
          kept.set(key, one);
        }
      }
      if (!one.shapes.some((s) => s.batch || s.packed || laid(s))) {
        const same = deforms && one.shapes.length === shapes.length, first = dressOf(shapes[0]!);
        elements = count(one.shapes);
        out = one.shapes.map((s, i): Shape => {
          const { instance: ref, ...drawn } = dressOf(s), at = ref && instanceOf(s) ? { source: ref.source, matrix: multiply(matrix, ref.matrix) as Mat } : { source: s.subpaths, matrix };
          const base = same ? { ...dressOf(shapes[i]!), clone: s.clone, part: undefined } : { ...drawn, reseed, gridRow: first.gridRow, gridColumn: first.gridColumn, gridSpan: first.gridSpan, cloneRing: first.cloneRing, gesture: first.gesture, materialTransform: first.materialTransform };
          return placedCopy({ ...base, instance: at }, at.source, at.matrix, true);
        });
        tell(one);
      }
    }
    if (!out) {
      const there: Geometry = { viewBox: geo.viewBox, shapes: shapes.map((s) => withTags(s, within(s))) }, one = run(there, reseed.seed, bounds(there));
      elements = count(one.shapes);
      out = one.shapes.map((s) => withTags(s, { reseed }));
      tell(one);
    }
    // Broken into more elements than it had: they are the elements from here on (as in an Each).
    const pieces = elements > (parts ? new Set(shapes.map((s) => s.part ?? 0)).size : count(shapes));
    broken ||= pieces;
    made.push({ pieces, shapes: pieces || !(parts || count(shapes) === 1) ? out : out.map((s) => withTags(s, parts ? { clone, part: s.clone } : { clone })) });
  }
  let shapes = made.flatMap((one) => one.shapes);
  if (broken) {
    // All numbered again, in order, the whole ones among them.
    const fresh = new Map<string, number>();
    shapes = made.flatMap((one, k) => one.shapes.map((s, i) => {
      if (!s.reseed) return s;
      const id = `${k}|${s.clone ?? (one.pieces ? `:${i}` : '')}`;
      let n = fresh.get(id);
      if (n === undefined) fresh.set(id, (n = fresh.size));
      return withTags(s, { clone: n, ...(one.pieces ? { part: undefined } : {}) });
    }));
  }
  return { viewBox: geo.viewBox, shapes, ...(geo.origin ? { origin: geo.origin } : {}), ...(inner ? { inner } : {}), ...(said.size ? { diagnostics: [...said.values()] } : {}) };
}

/** After an effect that copies the elements: without the seeds they had. */
export function unseeded(geo: Geometry, type: string): Geometry {
  return MULTIPLY.has(type) && geo.shapes.some((s) => s.reseed) ? { ...geo, shapes: geo.shapes.map((s) => (s.reseed ? withTags(s, { reseed: undefined }) : s)) } : geo;
}
