// The cells of a grid (Clone and Clone 3D): which way it grows and how they are laid.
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
