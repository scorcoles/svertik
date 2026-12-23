// The cells of a grid (Clone and Clone 3D): which way it grows and how they are laid.
import { rng } from '../random';

export const GRID_DIRECTIONS = ['nw', 'n', 'ne', 'w', 'center', 'e', 'sw', 's', 'se'] as const;
export const LATTICES = ['square', 'brick', 'hexagon', 'triangle'] as const;

/** The cell the drawing is in, across and down: the middle one, or the one at the side the grid grows from (`c`, `r`; null: the middle). */
export function ownCell(columns: number, rows: number, direction: string) {
  const towards = direction === 'center' ? '' : direction;
  const c = towards.includes('e') ? 0 : towards.includes('w') ? columns - 1 : null, r = towards.includes('s') ? 0 : towards.includes('n') ? rows - 1 : null;
  return { c, r, across: c ?? (columns - 1) / 2, down: r ?? (rows - 1) / 2 };
}

/** Each cell, row by row: how far from the drawing's own, in cells across and down, and whether its copy is turned half a turn. */
export function latticeCells(columns: number, rows: number, direction: string, lattice: string): { x: number; y: number; turned: boolean; row: number; column: number }[] {
  const own = ownCell(columns, rows, direction), cells = [];
  // Pitches across and down, and every other row moved along (brick, hexagon); triangles every other turned.
  const across = lattice === 'triangle' ? 0.5 : 1, down = lattice === 'hexagon' ? 0.75 : 1, shifted = lattice === 'brick' || lattice === 'hexagon';
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    // (Its own cell is where the drawing is, and upright.)
    const along = shifted ? ((row % 2) - (own.c === null ? 0.5 : (own.r ?? 0) % 2)) * 0.5 : 0;
    cells.push({ x: (column - own.across) * across + along, y: (row - own.down) * down, turned: lattice === 'triangle' && (row + column + (own.r ?? 0) + (own.c ?? 0)) % 2 === 1, row, column });
  }
  return cells;
}

/** How much a drawing of `box` is scaled, across and down, to go in a cell of `width` × `height`. */
export function fitInCell(box: { width: number; height: number }, width: number, height: number, fit: string): [number, number] {
  if (fit === 'none') return [1, 1];
  const sx = box.width > 1e-9 ? width / box.width : 1, sy = box.height > 1e-9 ? height / box.height : 1;
  if (fit === 'stretch') return [box.width > 1e-9 ? sx : sy, box.height > 1e-9 ? sy : sx];
  const k = fit === 'cover' ? Math.max(sx, sy) : Math.min(sx, sy);
  return [k, k];
}

/**
 * The cells of a grid with a share of copies (`largeRatio`) two cells wide and tall, spread at random: each one's
 * top-left cell and how many cells it spans.
 */
export function packedCells(columns: number, rows: number, largeRatio: number, seed: number): { column: number; row: number; span: 1 | 2 }[] {
  // Shuffle candidate cells so large tiles are spread through the grid, then reserve their 2×2 footprint before
  // placing another copy. Unreserved cells become normal tiles.
  const rand = rng(seed), cells = Array.from({ length: columns * rows }, (_, i) => [i % columns, Math.floor(i / columns)] as const);
  for (let i = cells.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [cells[i], cells[j]] = [cells[j]!, cells[i]!]; }
  const taken = new Uint8Array(columns * rows), free = (c: number, r: number) => c < columns && r < rows && !taken[r * columns + c];
  const wanted = Math.round((columns * rows * largeRatio) / (1 + 3 * largeRatio)), out: { column: number; row: number; span: 1 | 2 }[] = [];
  let large = 0;
  for (const [column, row] of cells) {
    if (!free(column, row)) continue;
    const span = large < wanted && free(column + 1, row) && free(column, row + 1) && free(column + 1, row + 1) ? 2 : 1;
    if (span === 2) large++;
    for (let r = 0; r < span; r++) for (let c = 0; c < span; c++) taken[(row + r) * columns + column + c] = 1;
    out.push({ column, row, span });
  }
  return out;
}

/**
 * Keeps a share (`fill`, by area: a 2×2 copy counts as four cells) of a grid's copies. Each copy gets a key: how
 * far it lies towards `angle` (screen degrees, clockwise; 90 is down, so the grid fills from the bottom),
 * weighted by `direction`, plus a seeded random part. At direction 0 the holes are random; towards 1 the grid
 * grows from that side with a ragged edge (some randomness always stays, so the edge is never a straight cut).
 * Copies keep their order, so per-element effects still number them consistently.
 */
export function fillGrid<T>(copies: T[], where: (copy: T) => { x: number; y: number; area: number }, fill: number, direction: number, angle: number, seed: number): T[] {
  if (!copies.length) return copies;
  const rand = rng(seed);
  const a = (angle * Math.PI) / 180;
  const at = copies.map(where), proj = at.map(({ x, y }) => x * Math.cos(a) + y * Math.sin(a));
  const lo = proj.reduce((m, v) => Math.min(m, v), Infinity), span = proj.reduce((m, v) => Math.max(m, v), -Infinity) - lo || 1;
  const d = Math.max(0, Math.min(1, direction));
  const keyed = at.map(({ area }, i) => ({ i, key: d * ((proj[i]! - lo) / span) + (1 - d * 0.75) * rand(), area }));
  const total = keyed.reduce((sum, k) => sum + k.area, 0);
  const want = Math.max(0, Math.min(1, fill)) * total;
  const keep = new Set<number>();
  let area = 0;
  for (const k of [...keyed].sort((x, y) => y.key - x.key)) {
    if (area >= want - 1e-9) break;
    keep.add(k.i);
    area += k.area;
  }
  return copies.filter((_, i) => keep.has(i));
}
