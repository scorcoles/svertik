import earcut from 'earcut';
import { regionOf, inside } from '../clip';
import { line, type Shape, type SubPath, type Vec2 } from '../geometry';
import { intersection, type MultiPolygon } from '../polygon';
import { bindAll, type Binding, type ClothGrid } from './cloth-mesh';

// Shade (Cloth): the folds lit from the top left. The sheet is cut once, at rest, into pieces: each inner cell
// whole, each cell on the edge clipped to the drawing's fill. Every frame the mesh carries the pieces like the
// drawing, the light is worked out at each piece corner (from the nodes' normals), and each piece's triangles
// are cut along the light's level lines into bands: translucent black away from the light, white towards it,
// a few shapes by how much. The bands follow the folds, not the grid. Triangles, not whole cells: across a
// quad the light isn't linear, and where two opposite corners are dark and the others light (a saddle) a band
// cut from the quad bridged them with a dark wedge.

/** A piece: its outline at rest (rings) and where each of its points sits in the mesh. */
export interface ShadePiece { rings: Vec2[][]; binding?: Binding; triangles?: number[] }

const cache = new Map<string, ShadePiece[]>();

export function shadePieces(grid: ClothGrid, shapes: Shape[]): ShadePiece[] {
  const key = JSON.stringify([grid.x0, grid.y0, grid.cw, grid.ch, grid.cols, grid.rows, shapes.map((s) => s.subpaths.map((sp) => [sp.closed, sp.start, sp.segs.length, sp.segs.at(-1)?.p]))]);
  const known = cache.get(key);
  if (known) return known;
  const region: MultiPolygon = regionOf(shapes, Math.max(grid.cell / 6, 0.25));
  const pieces: ShadePiece[] = [];
  if (region.length) {
    const { x0, y0, cw, ch, cols, rows, node, carrier } = grid;
    // Cells a contour passes through are clipped; the rest are inside (or out) as a whole.
    const edge = new Uint8Array(cols * rows);
    for (const polygon of region) for (const ringPts of polygon) for (let k = 0; k < ringPts.length; k++) {
      const [ax, ay] = ringPts[k]!, [bx, by] = ringPts[(k + 1) % ringPts.length]!;
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (Math.min(cw, ch) / 2)));
      for (let s = 0; s <= steps; s++) {
        const x = ax + (bx - ax) * s / steps, y = ay + (by - ay) * s / steps;
        const i = Math.floor((x - x0) / cw), j = Math.floor((y - y0) / ch);
        if (i >= 0 && j >= 0 && i < cols && j < rows) edge[j * cols + i] = 1;
      }
    }
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      if (carrier[j * cols + i] !== j * cols + i) continue;
      const left = x0 + i * cw, top = y0 + j * ch;
      if (edge[j * cols + i]) {
        const cut = intersection(region, [[[[left, top], [left + cw, top], [left + cw, top + ch], [left, top + ch], [left, top]]]]);
        for (const polygon of cut) pieces.push({ rings: polygon.map((r) => r.slice(0, -1).map(([x, y]): Vec2 => [x, y])) });
      } else if (inside([left + cw / 2, top + ch / 2], region)) {
        pieces.push({ rings: [[[left, top], [left + cw, top], [left + cw, top + ch], [left, top + ch]]] });
      }
    }
  }
  // Each ring point's place in the mesh, and the piece's triangles (indices into its points), once.
  for (const piece of pieces) {
    const flat = piece.rings.flat();
    piece.binding = bindAll(grid, flat);
    if (piece.rings.length === 1 && flat.length === 4) piece.triangles = [0, 1, 2, 0, 2, 3];
    else {
      const holes: number[] = [];
      let at = 0;
      piece.rings.forEach((ring, k) => { if (k) holes.push(at); at += ring.length; });
      piece.triangles = earcut(flat.flatMap(([x, y]) => [x, y]), holes);
    }
  }
  cache.set(key, pieces);
  if (cache.size > 32) cache.delete(cache.keys().next().value!);
  return pieces;
}

/** The light, from the top left and in front. */
const LIGHT = (() => { const x = -0.45, y = -0.6, z = 1, l = Math.hypot(x, y, z); return [x / l, y / l, z / l] as const; })();
const LEVELS = 24;

/**
 * The shading shapes of a sheet: `light[k]` is how much more (positive) or less (negative) mesh node k faces
 * the light than the flat sheet; `place` puts a point at rest, bound (its index in a binding), on the screen.
 */
export function shadeShapes(pieces: ShadePiece[], amount: number, light: Float64Array, place: (x: number, y: number, binding: Binding, point: number) => [number, number], node: string | undefined): Shape[] {
  const levels = new Map<number, SubPath[]>();
  const scale = LEVELS * 1.4;
  for (const piece of pieces) {
    const { binding } = piece;
    // Each point: where it is now and its light (in levels).
    const pts: [number, number][] = [], values: number[] = [];
    let at = 0;
    for (const ring of piece.rings) for (const q of ring) {
      pts.push(place(q[0], q[1], binding!, at));
      let value = 0;
      for (let j = at * 4; j < at * 4 + 4; j++) { const id = binding!.ids[j]!; if (id >= 0) value += light[id]! * binding!.weights[j]!; }
      values.push(Math.max(-LEVELS, Math.min(LEVELS, value * scale)));
      at++;
    }
    const tri = piece.triangles!;
    for (let k = 0; k < tri.length; k += 3) {
      const a = tri[k]!, b = tri[k + 1]!, c = tri[k + 2]!;
      const corners: [number, number][] = [pts[a]!, pts[b]!, pts[c]!], v = [values[a]!, values[b]!, values[c]!];
      const low = Math.min(v[0]!, v[1]!, v[2]!), high = Math.max(v[0]!, v[1]!, v[2]!);
      // The bands it spans (level k: from k − ½ to k + ½; 0, the flat sheet's light, is left alone).
      for (let level = Math.round(low); level <= Math.round(high); level++) {
        if (!level) continue;
        const band = clipBand(corners, v, level - 0.5, level + 0.5);
        // Slivers (under a hundredth of a px²) are invisible, and written with rounded coordinates they can
        // collapse to a point: left out.
        if (band.length < 3 || Math.abs(area(band)) < 0.01) continue;
        let list = levels.get(level);
        if (!list) levels.set(level, list = []);
        list.push({ closed: true, start: band[0]!, segs: band.map((q, n) => line(q, band[(n + 1) % band.length]!)) });
      }
    }
  }
  return [...levels.entries()].sort((p, q) => p[0] - q[0]).map(([level, subpaths]): Shape => ({
    subpaths,
    style: { fill: level < 0 ? '#000000' : '#ffffff', stroke: 'none', opacity: String(Math.round(amount * (level < 0 ? 0.6 : 0.35) * Math.abs(level) / LEVELS * 1000) / 1000) },
    ...(node !== undefined ? { node } : {}),
  }));
}

const area = (pts: [number, number][]) => pts.reduce((sum, [x, y], k) => { const [nx, ny] = pts[(k + 1) % pts.length]!; return sum + x * ny - nx * y; }, 0) / 2;

/** The part of a polygon whose value (linear along its edges) is in [lo, hi): clipped by each bound in turn. */
function clipBand(pts: [number, number][], values: number[], lo: number, hi: number): [number, number][] {
  const clip = (p: [number, number][], v: number[], keep: (x: number) => boolean, edge: number): [[number, number][], number[]] => {
    const outP: [number, number][] = [], outV: number[] = [];
    for (let k = 0; k < p.length; k++) {
      const a = p[k]!, b = p[(k + 1) % p.length]!, va = v[k]!, vb = v[(k + 1) % p.length]!;
      const ina = keep(va), inb = keep(vb);
      if (ina) { outP.push(a); outV.push(va); }
      if (ina !== inb) {
        const t = (edge - va) / (vb - va);
        outP.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); outV.push(edge);
      }
    }
    return [outP, outV];
  };
  const [p1, v1] = clip(pts, values, (x) => x >= lo, lo);
  if (p1.length < 3) return [];
  return clip(p1, v1, (x) => x < hi, hi)[0];
}

/** How much more (positive) or less a normal faces the light than the flat sheet's. */
export const lit = (nx: number, ny: number, nz: number) => nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2] - LIGHT[2];
