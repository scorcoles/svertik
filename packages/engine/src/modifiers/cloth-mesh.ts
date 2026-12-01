import { flatten, type Shape, type Vec2 } from '../geometry';
import { insideFill } from './halftone';

// The mesh of a Cloth element: a grid of nearly square cells that fits its box exactly (its edges are the
// drawing's), keeping the cells its drawing covers
// (their centre inside a closed contour, or a stretch of its outline through them). Its nodes are the
// cloth's particles; every point of the drawing is carried by the four nodes of its cell (bilinearly).

export interface ClothGrid {
  /** Cells of `cw` × `ch`; `cell`, the larger. */
  x0: number; y0: number; cw: number; ch: number; cell: number; cols: number; rows: number;
  /** Per grid node ((cols + 1) × (rows + 1), row by row): its index among the mesh's nodes, or -1. */
  node: Int32Array;
  /** Per cell (cols × rows): the kept cell a point there is carried by (itself if kept; the nearest one if not). */
  carrier: Int32Array;
  /** The mesh's nodes, at rest. */
  nodes: Vec2[];
}

export function clothGrid(shapes: Shape[], cells: number): ClothGrid | null {
  const polys: Vec2[][] = [], outline: Vec2[] = [];
  let evenodd = false, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const shape of shapes) for (const sp of shape.subpaths) {
    if (!sp.segs.length) continue;
    const pts = flatten(sp, 12);
    for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); outline.push([x, y]); }
    if (sp.closed) { polys.push(pts); evenodd ||= shape.style['fill-rule'] === 'evenodd'; }
  }
  if (!outline.length) return null;
  const width = Math.max(x1 - x0, 1e-6), height = Math.max(y1 - y0, 1e-6);
  const size = Math.max(width, height) / Math.max(1, cells);
  const cols = Math.max(1, Math.round(width / size)), rows = Math.max(1, Math.round(height / size));
  const cw = width / cols, ch = height / rows, cell = Math.max(cw, ch), gx = x0, gy = y0;
  const kept = new Uint8Array(cols * rows);
  if (!polys.length) kept.fill(1);
  else {
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) if (insideFill(polys, [gx + (i + 0.5) * cw, gy + (j + 0.5) * ch], evenodd)) kept[j * cols + i] = 1;
    for (const [x, y] of outline) {
      const i = Math.min(cols - 1, Math.max(0, Math.floor((x - gx) / cw))), j = Math.min(rows - 1, Math.max(0, Math.floor((y - gy) / ch)));
      kept[j * cols + i] = 1;
    }
  }
  const node = new Int32Array((cols + 1) * (rows + 1)).fill(-1), nodes: Vec2[] = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    if (!kept[j * cols + i]) continue;
    for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      const k = (j + b) * (cols + 1) + i + a;
      if (node[k]! < 0) { node[k] = nodes.length; nodes.push([gx + (i + a) * cw, gy + (j + b) * ch]); }
    }
  }
  // Each cell's carrier: itself, or the nearest kept cell.
  const carrier = new Int32Array(cols * rows).fill(-1);
  const keptCells: number[] = [];
  for (let c = 0; c < kept.length; c++) if (kept[c]) keptCells.push(c);
  for (let c = 0; c < kept.length; c++) {
    if (kept[c]) { carrier[c] = c; continue; }
    const ci = c % cols, cj = Math.floor(c / cols);
    let best = -1, distance = Infinity;
    for (const k of keptCells) { const d = (k % cols - ci) ** 2 + (Math.floor(k / cols) - cj) ** 2; if (d < distance) { distance = d; best = k; } }
    carrier[c] = best;
  }
  return { x0: gx, y0: gy, cw, ch, cell, cols, rows, node, carrier, nodes };
}

/**
 * Where a point at rest sits in the mesh, worked out once: the four mesh nodes of its cell (or of the kept cell
 * that carries it) and their bilinear weights (beyond 0–1 for a point outside that cell), written at `at`.
 */
export function bind(grid: ClothGrid, x: number, y: number, ids: Int32Array, weights: Float64Array, at: number) {
  const { x0, y0, cw, ch, cols, rows, node, carrier } = grid;
  const ci = Math.min(cols - 1, Math.max(0, Math.floor((x - x0) / cw))), cj = Math.min(rows - 1, Math.max(0, Math.floor((y - y0) / ch)));
  const c = carrier[cj * cols + ci]!;
  if (c < 0) { ids.fill(-1, at * 4, at * 4 + 4); return; }
  const i = c % cols, j = Math.floor(c / cols);
  const u = (x - (x0 + i * cw)) / cw, v = (y - (y0 + j * ch)) / ch;
  ids[at * 4] = node[j * (cols + 1) + i]!; ids[at * 4 + 1] = node[j * (cols + 1) + i + 1]!;
  ids[at * 4 + 2] = node[(j + 1) * (cols + 1) + i]!; ids[at * 4 + 3] = node[(j + 1) * (cols + 1) + i + 1]!;
  weights[at * 4] = (1 - u) * (1 - v); weights[at * 4 + 1] = u * (1 - v); weights[at * 4 + 2] = (1 - u) * v; weights[at * 4 + 3] = u * v;
}

/** Points bound to a mesh: four node ids and weights each. */
export interface Binding { ids: Int32Array; weights: Float64Array }

export function bindAll(grid: ClothGrid, points: readonly (readonly [number, number])[]): Binding {
  const ids = new Int32Array(points.length * 4), weights = new Float64Array(points.length * 4);
  points.forEach(([x, y], k) => bind(grid, x, y, ids, weights, k));
  return { ids, weights };
}

/**
 * The sheet's outline as loops of mesh nodes (clockwise on screen): the edges of kept cells that no other
 * kept cell shares. Other bodies collide with it.
 */
export function clothOutline(grid: ClothGrid): number[][] {
  const { cols, rows, node, carrier } = grid;
  const kept = (i: number, j: number) => i >= 0 && j >= 0 && i < cols && j < rows && carrier[j * cols + i] === j * cols + i;
  const at = (i: number, j: number) => node[j * (cols + 1) + i]!;
  const next = new Map<number, number[]>();
  const add = (a: number, b: number) => next.set(a, [...(next.get(a) ?? []), b]);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    if (!kept(i, j)) continue;
    if (!kept(i, j - 1)) add(at(i, j), at(i + 1, j));
    if (!kept(i + 1, j)) add(at(i + 1, j), at(i + 1, j + 1));
    if (!kept(i, j + 1)) add(at(i + 1, j + 1), at(i, j + 1));
    if (!kept(i - 1, j)) add(at(i, j + 1), at(i, j));
  }
  const loops: number[][] = [];
  for (const start of [...next.keys()]) {
    while (next.get(start)?.length) {
      const loop = [start];
      let here = start;
      for (let guard = 0; guard < 100000; guard++) {
        const ends = next.get(here);
        if (!ends?.length) break;
        const to = ends.shift()!;
        if (to === start) break;
        loop.push(to); here = to;
      }
      if (loop.length > 2) loops.push(loop);
    }
  }
  return loops;
}
