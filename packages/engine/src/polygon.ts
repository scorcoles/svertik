// Boolean operations on polygons (union, intersection, difference, xor), for every effect that cuts surfaces.
//
// With the kernels loaded (kernels.ts) they are the Rust one's: several times faster, and it doesn't fail on nearly
// coincident edges. Without, polygon-clipping's, the same in the browser (ES module) and in Node (CommonJS, all
// inside `default`). The surfaces are the same either way; their rings are not, point for point (they start
// elsewhere, come in another order, and points along a straight edge may be missing), so what depends on the
// order of the pieces (which shard flies where) differs between an engine with the kernels and one without.
import * as pc from 'polygon-clipping';
import type { Geom, MultiPolygon, Pair, Polygon, Ring } from 'polygon-clipping';
import { kernels } from './kernels';

type PC = typeof import('polygon-clipping');
const api: PC = (pc as unknown as { union?: unknown }).union ? (pc as unknown as PC) : (pc as unknown as { default: PC }).default;

/** Coordinates rounded to a grid of 1/q px (any nesting of rings and polygons). */
function snap<T>(geom: T, q: number): T {
  if (!Array.isArray(geom)) return geom;
  if (typeof geom[0] === 'number') return [Math.round(geom[0] * q) / q, Math.round((geom[1] as number) * q) / q] as T;
  return geom.map((item) => snap(item, q)) as T;
}

/**
 * polygon-clipping can recurse without end (a RangeError) or throw on nearly coincident edges, e.g. letters
 * squeezed by Perspective. Then it is retried with the coordinates snapped to coarser grids: 1/10000 px is
 * usually enough and never visible.
 */
const GRIDS = [1e4, 1e3, 1e2];
function robust<F extends (...geoms: never[]) => unknown>(op: F): F {
  return ((...geoms: Parameters<F>) => {
    try {
      return op(...geoms);
    } catch (error) {
      for (const q of GRIDS) {
        try {
          return op(...(geoms.map((g) => snap(g, q)) as Parameters<F>));
        } catch { /* next, coarser grid */ }
      }
      throw error;
    }
  }) as F;
}

/** Twice a ring's area, with its sign: positive when it turns counterclockwise (y up; clockwise as SVG draws it). */
function turn(ring: Ring, n: number): number {
  let sum = 0;
  for (let i = 0, j = n - 1; i < n; j = i, i++) sum += ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
  return sum;
}

/**
 * Rings for the kernel: their points one after another, and how many each has. `oriented`: outlines turned
 * counterclockwise and holes clockwise, as its nonzero fill reads them (a polygon is its outline minus its holes,
 * whichever way they were drawn; an outline that crosses itself is all it goes around, as polygon-clipping takes it).
 */
class Rings {
  points: number[] = [];
  counts: number[] = [];
  add(geom: Geom, oriented: boolean) {
    if (!geom.length) return;
    const polygons = (typeof (geom as MultiPolygon)[0]![0]![0] === 'number' ? [geom] : geom) as MultiPolygon;
    for (const polygon of polygons) {
      for (let r = 0; r < polygon.length; r++) {
        const ring = polygon[r]!;
        let n = ring.length;
        // (Without the closing point, when it has one.)
        if (n > 1 && ring[0]![0] === ring[n - 1]![0] && ring[0]![1] === ring[n - 1]![1]) n--;
        if (n < 3) continue;
        const forwards = !oriented || turn(ring, n) > 0 === (r === 0);
        const points = this.points;
        if (forwards) for (let i = 0; i < n; i++) points.push(ring[i]![0], ring[i]![1]);
        else for (let i = n - 1; i >= 0; i--) points.push(ring[i]![0], ring[i]![1]);
        this.counts.push(n);
      }
    }
  }
}

const UNION = 0, INTERSECTION = 1, DIFFERENCE = 2, XOR = 3, NONZERO = 0, EVEN_ODD = 1;

/** The kernel's shapes as polygon-clipping gives them: every ring closed (its first point again at the end). */
function closed(shapes: [number, number][][][]): MultiPolygon {
  for (const shape of shapes) for (const ring of shape) if (ring.length) ring.push([ring[0]![0], ring[0]![1]]);
  return shapes;
}

/** `rule` between `subject` and `clip` with the kernel, or null when there is none (or it failed). */
function overlay(rule: number, fill: number, subject: Geom[], clip: Geom[]): MultiPolygon | null {
  const run = kernels()?.boolean;
  if (!run) return null;
  const rings = new Rings();
  for (const g of subject) rings.add(g, fill === NONZERO);
  const subjects = rings.counts.length;
  for (const g of clip) rings.add(g, fill === NONZERO);
  if (!rings.counts.length) return [];
  try {
    return closed(run(rule, fill, Float64Array.from(rings.points), Int32Array.from(rings.counts), subjects));
  } catch {
    return null;
  }
}

const slow = { union: robust(api.union), intersection: robust(api.intersection), difference: robust(api.difference), xor: robust(api.xor) };

/** Everything the geometries cover. */
export function union(geom: Geom, ...geoms: Geom[]): MultiPolygon {
  return overlay(UNION, NONZERO, [geom, ...geoms], []) ?? slow.union(geom, ...geoms);
}

/** What all the geometries cover at once. */
export function intersection(geom: Geom, ...geoms: Geom[]): MultiPolygon {
  let out: MultiPolygon | null = geoms.length ? null : overlay(UNION, NONZERO, [geom], []);
  for (let i = 0; i < geoms.length; i++) {
    out = overlay(INTERSECTION, NONZERO, [i ? out! : geom], [geoms[i]!]);
    if (!out) break;
  }
  return out ?? slow.intersection(geom, ...geoms);
}

/** What the first covers and none of the others does. */
export function difference(subject: Geom, ...clips: Geom[]): MultiPolygon {
  return overlay(clips.length ? DIFFERENCE : UNION, NONZERO, [subject], clips) ?? slow.difference(subject, ...clips);
}

/** What an odd number of the geometries cover (two: one or the other, not both). */
export function xor(geom: Geom, ...geoms: Geom[]): MultiPolygon {
  const fast = geoms.length === 1 ? overlay(XOR, NONZERO, [geom], geoms) : geoms.length ? overlay(UNION, EVEN_ODD, [geom, ...geoms], []) : overlay(UNION, NONZERO, [geom], []);
  return fast ?? slow.xor(geom, ...geoms);
}

export type { Geom, MultiPolygon, Pair, Polygon, Ring };
