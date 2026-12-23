/// <reference path="./earcut.d.ts" />
// What another object is in depth, for the simulations that fly nearer and further (Swarm › Depth): how near it
// stands (its Z), and, when it is a solid or the copies of a Clone 3D, its faces as triangles or its copies' centres.
import { settled } from './solidmesh';
import { allFaces, placedAt, rowsOf } from './solidshape';
import { cardsOf } from './solidflat';
import earcut from 'earcut';
import { bounds, type Geometry } from './geometry';
import { apply, type Mat } from './matrix';
import type { CardModel } from './modifiers/clone3d';
import { turned, type Face, type SolidModel, type Vec3 } from './modifiers/extrude';

/** Another object in the depth of whoever asks: everything in the asker's own coordinates, z towards the viewer. */
export interface TargetSpace {
  z: number;
  /** A solid's faces as triangles (nine numbers each), `most` at most: a finer one is made coarser. */
  triangles?(most: number): Float64Array;
  /** A solid's faces as built, the object that stays while their places do, and where each of its copies stands: 3 × 4 rows from its own space to the asker's. */
  solid?: { faces: Face[]; body: object; places: number[][]; scale: number };
  /** The centres of a Clone 3D's copies (x, y, z each). */
  points?(): number[];
}

const kept = new WeakMap<Face[], Map<number, Float64Array>>();

/** A solid's faces cut into triangles, in its own space; past `most`, near corners are joined until they fit. */
export function solidTriangles(faces: Face[], most: number): Float64Array {
  let held = kept.get(faces);
  if (!held) kept.set(faces, (held = new Map()));
  const known = held.get(most);
  if (known) return known;
  const all: number[] = [];
  for (const face of faces) {
    const rings = [face.points, ...(face.holes ?? [])], corners = rings.flat();
    if (corners.length < 3) continue;
    if (corners.length === 3) { for (const q of corners) all.push(...q); continue; }
    // Laid flat along the axis it faces most.
    const n: Vec3 = [0, 0, 0], ring = face.points;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
      n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const size = n.map(Math.abs), axis = size[0]! > size[1]! && size[0]! > size[2]! ? 0 : size[1]! > size[2]! ? 1 : 2;
    const u = (axis + 1) % 3, v = (axis + 2) % 3, starts: number[] = [];
    let count = ring.length;
    for (const hole of face.holes ?? []) { starts.push(count); count += hole.length; }
    const cut = earcut(corners.flatMap((q) => [q[u]!, q[v]!]), starts, 2);
    for (let i = 0; i + 2 < cut.length; i += 3) {
      const a = corners[cut[i]!]!, b = corners[cut[i + 1]!]!, c = corners[cut[i + 2]!]!;
      // (All the same way round as their face, so the inside is told from the outside.)
      const turn = ((b[u]! - a[u]!) * (c[v]! - a[v]!) - (b[v]! - a[v]!) * (c[u]! - a[u]!)) * n[axis]!;
      all.push(...a, ...(turn < 0 ? c : b), ...(turn < 0 ? b : c));
    }
  }
  let out = all;
  if (out.length > most * 9) {
    let lo = Infinity, hi = -Infinity;
    for (const x of all) { if (x < lo) lo = x; if (x > hi) hi = x; }
    for (let cells = Math.ceil(Math.sqrt(most)); out.length > most * 9 && cells > 1; cells = Math.floor(cells * 0.85)) {
      const size = (hi - lo) / cells || 1, groups = new Map<string, [number, number, number, number]>();
      const of = (i: number) => {
        const key = `${Math.floor((all[i]! - lo) / size)}|${Math.floor((all[i + 1]! - lo) / size)}|${Math.floor((all[i + 2]! - lo) / size)}`;
        let g = groups.get(key);
        if (!g) groups.set(key, (g = [0, 0, 0, 0]));
        return g;
      };
      const mine = Array.from({ length: all.length / 3 }, (_, k) => { const g = of(k * 3); g[0] += all[k * 3]!; g[1] += all[k * 3 + 1]!; g[2] += all[k * 3 + 2]!; g[3]++; return g; });
      out = [];
      for (let k = 0; k + 2 < mine.length; k += 3) {
        const [a, b, c] = [mine[k]!, mine[k + 1]!, mine[k + 2]!];
        if (a !== b && b !== c && c !== a) for (const g of [a, b, c]) out.push(g[0] / g[3], g[1] / g[3], g[2] / g[3]);
      }
    }
    if (out.length > most * 9) out = out.slice(0, most * 9);
  }
  const made = Float64Array.from(out);
  held.set(most, made);
  return made;
}

/** A solid's faces with its copies', the same ones while it is the same solid. */
const facesHeld = new WeakMap<SolidModel, Face[]>();
const facesOf = (solid: SolidModel): Face[] => { let faces = facesHeld.get(solid); if (!faces) facesHeld.set(solid, (faces = allFaces(solid))); return faces; };

/** `geo`, as its stack left it, in the depth of an asker: `to` takes its coordinates to the asker's, `z` is how much nearer it stands. */
export function targetSpace(geo: Geometry | undefined, to: Mat, z: number): TargetSpace {
  const own: SolidModel | undefined = geo?.solid3d?.shapes === geo?.shapes ? geo?.solid3d : undefined, solid = own?.flat ? undefined : own;
  const cards: Omit<CardModel, 'shapes'> | undefined = own?.flat ? cardsOf([own]) : geo?.cards3d?.shapes === geo?.shapes ? geo?.cards3d : undefined;
  const model = solid ?? cards;
  if (!model) return { z };
  const view = model.seen ?? model.view, scale = Math.sqrt(Math.abs(to[0] * to[3] - to[1] * to[2])) || 1;
  const place = (q: Vec3): Vec3 => {
    const [x, y, near] = turned(view, q), [u, v] = apply(to, [x + view.pivot[0], y + view.pivot[1]]);
    return [u, v, near * scale + z];
  };
  if (solid) return { z, get solid() {
    const { faces, body, copies } = settled(solid);
    const places = copies ? copies.places.map((_, i) => rowsOf((q) => place(placedAt(copies.at, i * 12, q)))) : [rowsOf(place)];
    return { faces, body: body ?? faces, places, scale };
  }, triangles: (most) => {
    const own = solidTriangles(facesOf(solid), most), out = new Float64Array(own.length);
    for (let i = 0; i < own.length; i += 3) out.set(place([own[i]!, own[i + 1]!, own[i + 2]!]), i);
    return out;
  } };
  return { z, points: () => {
    const { cards: list, mid } = cards!, centres = new Map<object, [number, number]>(), seen = new Set<number>(), out: number[] = [];
    for (const { shape, m, t, copy } of list) {
      if (seen.has(copy)) continue;
      seen.add(copy);
      let c = centres.get(shape);
      if (!c) { const b = bounds({ viewBox: [0, 0, 0, 0], shapes: [shape] }); centres.set(shape, (c = [b.x + b.width / 2 - mid[0], b.y + b.height / 2 - mid[1]])); }
      out.push(...place([mid[0] + m[0]! * c[0] + m[1]! * c[1] + t[0], mid[1] + m[3]! * c[0] + m[4]! * c[1] + t[1], m[6]! * c[0] + m[7]! * c[1] + t[2]]));
    }
    return out;
  } };
}
