// Random Seed on solids: their copies dealt among a few variants, each a solid whose `reseed` is added to the seeds of
// the effects after it, which are done to one copy of it (see perSolid in solidshape.ts).
import type { Geometry, Shape } from './geometry';
import type { Face, SolidModel } from './modifiers/extrude';
import { rng } from './random';
import type { ResolvedLight } from './scene';
import { solidsOf } from './solidpaint';
import { seededCopies, variantSeeds } from './copyseed';
import { showSolid, solidBatchOf } from './solidshape';

/** The variant each of `n` elements is: every run of as many as there are variants holds them all, shuffled, and more elements don't change the ones before. */
export function dealt(n: number, variants: number, seed: number): number[] {
  const out: number[] = [];
  for (let run = 0; out.length < n; run++) {
    const rand = rng(Math.floor(seed) * 7919 + run * 104729 + 1), deck = Array.from({ length: variants }, (_, i) => i);
    for (let i = variants - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [deck[i], deck[j]] = [deck[j]!, deck[i]!]; }
    out.push(...deck.slice(0, n - out.length));
  }
  return out;
}

/** Faces painted copy by copy, as some of the copies are: kept while they are the same ones. */
const picked = new WeakMap<readonly Face[], Map<string, Face[]>>();
function facesOf(faces: Face[], mine: readonly number[]): Face[] {
  const bases = [...new Set(faces.map((f) => f.base))];
  if (!bases.some((b) => b.perCopy)) return faces;
  let known = picked.get(faces);
  if (!known) picked.set(faces, (known = new Map()));
  const key = mine.join();
  let out = known.get(key);
  if (!out) {
    const now = new Map(bases.map((base): [Shape, Shape] => {
      const { fill, stroke } = base.perCopy ?? {}, of = (list: readonly string[]) => mine.map((i) => list[i % list.length]!);
      return [base, base.perCopy ? { ...base, style: { ...base.style, ...(fill ? { fill: of(fill)[0]! } : {}), ...(stroke ? { stroke: of(stroke)[0]! } : {}) }, perCopy: { ...(fill ? { fill: of(fill) } : {}), ...(stroke ? { stroke: of(stroke) } : {}) } } : base];
    }));
    out = faces.map((f) => ({ ...f, base: now.get(f.base)! }));
    if (known.size >= 128) known.clear();
    known.set(key, out);
  }
  return out;
}

export function reseeded(geo: Geometry, variants: number, seed: number, light: ResolvedLight | undefined): Geometry {
  const solids = solidsOf(geo);
  if (!solids) return seededCopies(geo, variants, seed);
  // (Copies the renderer lets fall are where it takes them: they can't be told apart any more.)
  if (solids.some((one) => one.flat || one.copies?.fall)) return geo;
  const many = Math.max(1, Math.min(64, Math.round(variants))), whole = geo.shapes.every((shape) => !!solidBatchOf(shape));
  const count = solids.reduce((n, { copies }) => n + (copies?.places.length ?? 1), 0), deal = dealt(count, many, seed);
  const seeds = variantSeeds(many, seed);
  const made: Geometry[] = [];
  let from = 0;
  for (const model of solids) {
    const { shapes: _s, copies, ...rest } = model, start = from;
    from += copies?.places.length ?? 1;
    if (!copies) { made.push(showSolid(geo.viewBox, { ...rest, reseed: seeds[deal[start]!]! }, light, whole)); continue; }
    const lists = new Map<number, number[]>();
    copies.places.forEach((_, i) => { const k = deal[start + i]!, list = lists.get(k); if (list) list.push(i); else lists.set(k, [i]); });
    for (const [k, mine] of [...lists].sort((a, b) => a[0] - b[0])) {
      made.push(showSolid(geo.viewBox, {
        ...rest, faces: facesOf(model.faces, mine), body: model.body ?? model.faces, uvs: model.uvs ?? model.body ?? model.faces, reseed: seeds[k]!,
        copies: { ...copies, at: mine.flatMap((i) => copies.at.slice(i * 12, i * 12 + 12)), places: mine.map((i) => ({ ...copies.places[i]!, id: copies.places[i]!.id ?? start + i })) },
      }, light, whole));
    }
  }
  if (made.length === 1) return { ...geo, ...made[0]!, solids3d: undefined };
  return { ...geo, shapes: made.flatMap((one) => one.shapes), solid3d: undefined, solids3d: made.map((one): SolidModel => one.solid3d!) };
}
