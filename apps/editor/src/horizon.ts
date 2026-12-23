import { apply, type Mat, type Vec2 } from '@svertik/engine';

export type HorizonMark = { line: [Vec2, Vec2] } | { edge: Vec2; angle: number };

/**
 * Where a camera's horizon (a point of it and its direction, in the document) crosses the stage, in the stage's px; when
 * it doesn't, the place on the stage's edge it lies beyond, and which way (degrees, 0 to the right). `inset`: px kept
 * clear along the edges.
 */
export function horizonMark(horizon: { at: Vec2; along: Vec2 }, toStage: Mat, [width, height]: readonly [number, number], inset = 28): HorizonMark | null {
  const a = apply(toStage, horizon.at), b = apply(toStage, [horizon.at[0] + horizon.along[0], horizon.at[1] + horizon.along[1]]);
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!(l > 0) || !(width > 2 * inset) || !(height > 2 * inset)) return null;
  const [ux, uy] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  // How far along the line each pair of edges is crossed.
  let from = -Infinity, to = Infinity;
  for (const [p, u, size] of [[a[0], ux, width], [a[1], uy, height]] as const) {
    if (Math.abs(u) < 1e-9) { if (p < 0 || p > size) from = Infinity; continue; }
    const t = [-p / u, (size - p) / u].sort((m, n) => m - n) as [number, number];
    from = Math.max(from, t[0]); to = Math.min(to, t[1]);
  }
  if (from < to) return { line: [[a[0] + ux * from, a[1] + uy * from], [a[0] + ux * to, a[1] + uy * to]] };
  // Beyond the edge: straight from the middle of the stage towards the line.
  const mx = width / 2, my = height / 2, off = (a[0] - mx) * -uy + (a[1] - my) * ux, dx = -uy * Math.sign(off), dy = ux * Math.sign(off);
  const reach = Math.min(Math.abs(dx) > 1e-9 ? (mx - inset) / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-9 ? (my - inset) / Math.abs(dy) : Infinity);
  return { edge: [mx + dx * reach, my + dy * reach], angle: (Math.atan2(dy, dx) * 180) / Math.PI };
}

/** Lines of the document as one path in the stage's px, without those that don't come near it. */
export function linesPath(lines: readonly (readonly [Vec2, Vec2])[], toStage: Mat, [width, height]: readonly [number, number]): string {
  let d = '';
  for (const [p, q] of lines) {
    const [ax, ay] = apply(toStage, p), [bx, by] = apply(toStage, q);
    if (Math.max(ax, bx) < 0 || Math.min(ax, bx) > width || Math.max(ay, by) < 0 || Math.min(ay, by) > height) continue;
    d += `M${ax.toFixed(1)} ${ay.toFixed(1)}L${bx.toFixed(1)} ${by.toFixed(1)}`;
  }
  return d;
}
