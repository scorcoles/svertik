// An outline asked about by many points (Overlap's lens, a Field's object): whether each is inside, and how far from it.
import type { Bounds, Vec2 } from '../geometry';

/** `near`: the distance to the outline, Infinity from `reach` on. `inside`: even-odd, by the closed contours. */
export interface Area { box: Bounds; inside(q: Vec2): boolean; near(q: Vec2): number }

const ROWS = 64, CELLS = 32;

export function areaWithin(outlines: readonly { points: readonly Vec2[]; closed: boolean }[], box: Bounds, reach: number): Area {
  // Five numbers per edge: where it starts, its vector and 1 / its length squared.
  const edges: number[] = [], rows: number[][] = Array.from({ length: ROWS + 1 }, () => []);
  const rowOf = (y: number) => Math.max(0, Math.min(ROWS, Math.floor(((y - box.y) / box.height) * ROWS)));
  for (const { points, closed } of outlines) for (let i = closed ? 0 : 1, j = closed ? points.length - 1 : 0; i < points.length; j = i++) {
    const a = points[j]!, b = points[i]!, dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy, e = edges.length;
    edges.push(a[0], a[1], dx, dy, len > 0 ? 1 / len : 0);
    // (By rows, for the even-odd test: a point looks at the edges that cross its own.)
    if (closed && box.height > 0) for (let k = rowOf(Math.min(a[1], b[1]) - 1e-9 * box.height); k <= rowOf(Math.max(a[1], b[1]) + 1e-9 * box.height); k++) rows[k]!.push(e);
  }
  const toEdge = (e: number, x: number, y: number) => {
    const px = x - edges[e]!, py = y - edges[e + 1]!, dx = edges[e + 2]!, dy = edges[e + 3]!, t = Math.max(0, Math.min(1, (px * dx + py * dy) * edges[e + 4]!));
    const ex = dx * t - px, ey = dy * t - py;
    return ex * ex + ey * ey;
  };
  // In cells, each with the edges that may be the nearest to a point of it: one looks at a few, not at all of them.
  const cell = Math.max(Math.max(box.width, box.height) / CELLS, 1e-6), half = cell * Math.SQRT1_2, cells = new Map<number, number[]>();
  const listOf = (i: number, j: number): number[] => {
    const key = i * 0x4000000 + j, had = cells.get(key);
    if (had) return had;
    const cx = (i + 0.5) * cell, cy = (j + 0.5) * cell, far: number[] = [], list: number[] = [];
    let least = Infinity;
    for (let e = 0; e < edges.length; e += 5) { const d = Math.sqrt(toEdge(e, cx, cy)); far.push(d); if (d < least) least = d; }
    const most = Math.min(least + 2 * half, reach + half) * (1 + 1e-9);
    far.forEach((d, n) => { if (d <= most) list.push(n * 5); });
    cells.set(key, list);
    return list;
  };
  return {
    box,
    inside(q) {
      const row = rows[Math.floor(((q[1] - box.y) / box.height) * ROWS)];
      let is = false;
      if (row && q[0] >= box.x && q[0] <= box.x + box.width) for (const e of row) {
        const ay = edges[e + 1]!, by = ay + edges[e + 3]!;
        if (ay > q[1] !== by > q[1] && q[0] < edges[e]! + (edges[e + 2]! * (q[1] - ay)) / edges[e + 3]!) is = !is;
      }
      return is;
    },
    near(q) {
      // (Beyond reach of its box: no need to look.)
      const ox = Math.max(box.x - q[0], 0, q[0] - box.x - box.width), oy = Math.max(box.y - q[1], 0, q[1] - box.y - box.height);
      if (ox * ox + oy * oy >= reach * reach) return Infinity;
      let least = Infinity;
      for (const e of listOf(Math.floor(q[0] / cell), Math.floor(q[1] / cell))) { const d = toEdge(e, q[0], q[1]); if (d < least) least = d; }
      const d = Math.sqrt(least);
      return d < reach ? d : Infinity;
    },
  };
}
