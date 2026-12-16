/** How far from a line an end may be and lie on it, as a fraction of the drawing's size. */
const NEAR = 2.5e-3;
const CELLS = 160;

/**
 * Where the ends of a web's threads (Spider Web) hold on to other threads: an end that lies on another one, not at
 * that one's own ends, rides on it. Ropes one after another, `nodes` points each (x, y). Four numbers per end, the
 * start of each rope and then its far end: the node before the place it lies on (−1: it lies on none, it is held
 * where it was drawn), how far on to the next, and the end from that place (x, y). Null: none is tied.
 */
export function tiesOf(home: ArrayLike<number>, nodes: number): Float32Array | null {
  const points = home.length / 2, count = Math.floor(points / nodes);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < points; i++) { const x = home[i * 2]!, y = home[i * 2 + 1]!; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const size = Math.max(x1 - x0, y1 - y0);
  if (!(size > 0) || count < 2) return null;
  const cell = size / CELLS, near = size * NEAR, columns = Math.floor((x1 - x0) / cell) + 1, rows = Math.floor((y1 - y0) / cell) + 1;
  const column = (x: number) => Math.max(0, Math.min(columns - 1, Math.floor((x - x0) / cell))), row = (y: number) => Math.max(0, Math.min(rows - 1, Math.floor((y - y0) / cell)));
  // The links that reach each cell of a grid.
  const first = new Uint32Array(columns * rows + 1);
  const each = (visit: (cell: number, node: number) => void) => {
    for (let r = 0; r < count; r++) for (let n = r * nodes; n < (r + 1) * nodes - 1; n++) {
      const ax = home[n * 2]!, ay = home[n * 2 + 1]!, bx = home[n * 2 + 2]!, by = home[n * 2 + 3]!;
      for (let y = row(Math.min(ay, by) - near), yy = row(Math.max(ay, by) + near); y <= yy; y++) for (let x = column(Math.min(ax, bx) - near), xx = column(Math.max(ax, bx) + near); x <= xx; x++) visit(y * columns + x, n);
    }
  };
  each((c) => { first[c + 1]!++; });
  for (let c = 0; c < columns * rows; c++) first[c + 1]! += first[c]!;
  const links = new Uint32Array(first[columns * rows]!), filled = first.slice();
  each((c, n) => { links[filled[c]!++] = n; });

  const out = new Float32Array(count * 8);
  let any = false;
  for (let e = 0; e < count * 2; e++) {
    const rope = e >> 1, at = (rope * nodes + (e & 1 ? nodes - 1 : 0)) * 2, x = home[at]!, y = home[at + 1]!, c = row(y) * columns + column(x);
    const away = (node: number) => Math.hypot(home[node * 2]! - x, home[node * 2 + 1]! - y);
    let best = near;
    out[e * 4] = -1;
    for (let k = first[c]!; k < first[c + 1]!; k++) {
      const n = links[k]!, other = Math.floor(n / nodes);
      if (other === rope) continue;
      const ax = home[n * 2]!, ay = home[n * 2 + 1]!, dx = home[n * 2 + 2]! - ax, dy = home[n * 2 + 3]! - ay, own = dx * dx + dy * dy;
      const t = own > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / own)) : 0, ox = x - ax - dx * t, oy = y - ay - dy * t, d = Math.hypot(ox, oy);
      if (d >= best || away(other * nodes) < near * 1.5 || away((other + 1) * nodes - 1) < near * 1.5) continue;
      best = d; any = true;
      out[e * 4] = n; out[e * 4 + 1] = t; out[e * 4 + 2] = ox; out[e * 4 + 3] = oy;
    }
  }
  return any ? out : null;
}
