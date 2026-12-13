/**
 * Delaunay triangulation of points (Bowyer–Watson): the triangles whose circumcircles hold no other point. Plain
 * and quadratic at worst, for the hundreds to few thousands of elements an effect links; points that coincide are
 * taken once. Returns the triangles as triples of point indices.
 */
export function delaunay(xs: ArrayLike<number>, ys: ArrayLike<number>): [number, number, number][] {
  const n = xs.length;
  if (n < 3) return [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) { x0 = Math.min(x0, xs[i]!); y0 = Math.min(y0, ys[i]!); x1 = Math.max(x1, xs[i]!); y1 = Math.max(y1, ys[i]!); }
  const span = Math.max(x1 - x0, y1 - y0, 1e-9), mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  // A triangle around them all (its corners are points n, n+1, n+2), taken away at the end.
  const px = Float64Array.from({ length: n + 3 }, (_, i) => (i < n ? xs[i]! : 0));
  const py = Float64Array.from({ length: n + 3 }, (_, i) => (i < n ? ys[i]! : 0));
  px[n] = mx - 20 * span; py[n] = my - span;
  px[n + 1] = mx; py[n + 1] = my + 20 * span;
  px[n + 2] = mx + 20 * span; py[n + 2] = my - span;
  interface Tri { a: number; b: number; c: number; x: number; y: number; r2: number }
  const make = (a: number, b: number, c: number): Tri | null => {
    const ax = px[a]!, ay = py[a]!, bx = px[b]!, by = py[b]!, cx = px[c]!, cy = py[c]!;
    const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    if (Math.abs(d) < 1e-12) return null;
    const a2 = ax * ax + ay * ay, b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
    const x = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d, y = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
    return { a, b, c, x, y, r2: (ax - x) ** 2 + (ay - y) ** 2 };
  };
  let tris: Tri[] = [make(n, n + 1, n + 2)!];
  // (In order across the plane: each point's cavity is then found among the triangles made last, mostly.)
  const order = Array.from({ length: n }, (_, i) => i).sort((i, j) => px[i]! - px[j]! || py[i]! - py[j]!);
  let last = -1;
  for (const i of order) {
    if (last >= 0 && px[i] === px[last] && py[i] === py[last]) continue;
    last = i;
    const x = px[i]!, y = py[i]!;
    const kept: Tri[] = [], rim = new Map<string, [number, number]>();
    for (const t of tris) {
      if ((x - t.x) ** 2 + (y - t.y) ** 2 <= t.r2 * (1 + 1e-12)) {
        // Its sides: those that two bad triangles share go; the rest are the cavity's rim.
        for (const [u, v] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]] as [number, number][]) {
          const key = u < v ? `${u}:${v}` : `${v}:${u}`;
          if (rim.has(key)) rim.delete(key); else rim.set(key, [u, v]);
        }
      } else kept.push(t);
    }
    for (const [u, v] of rim.values()) { const t = make(u, v, i); if (t) kept.push(t); }
    tris = kept;
  }
  return tris.filter((t) => t.a < n && t.b < n && t.c < n).map((t) => [t.a, t.b, t.c]);
}
