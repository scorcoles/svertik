import { bounds, flatten, mapDeformer, mapSubPaths, type Geometry, type Shape, type Vec2 } from '../geometry';
import { defineModifier, fromFraction, type ModifierContext } from '../modifier';

/**
 * Attractor: pulls the drawing's points towards other objects (Targets, each by the centre of its box as it is now:
 * they may be hidden or move), or towards Center when there are none. Strength is how hard, as a share of Reach;
 * Repel pushes them away instead. Towards Outline measures from the targets' outlines instead of their centres:
 * Repel clears the inside of the targets and keeps what is near them away from their edges (a word that pushes the
 * dust out of its letters), and the pull brings points onto the outline. Reach (px) is how far it is felt, fading smoothly to nothing there. A point is
 * never pulled past the target. Several targets pull one after another. Nothing is simulated: the same moment always
 * gives the same drawing. Nested in a Field with Contain › Points, it acts only where the field is; after Rigid
 * Pieces, it moves each copy or piece whole instead of bending it (copies thrown out of the way).
 */
export interface Attraction { x: number; y: number; reach: number; strength: number; grid?: DistanceGrid }

/**
 * The distance to some outlines over a grid around them (px, negative inside), as far as `reach` beyond them:
 * read with `distanceAt`; svertikGL takes it as a texture.
 */
export interface DistanceGrid { x: number; y: number; cell: number; columns: number; rows: number; reach: number; data: Float32Array }

/** Cells across a distance grid, on its longer side. */
const GRID_CELLS = 192;
const grids = new Map<string, DistanceGrid>();

/**
 * The distance grid of these drawings' outlines (the last ones made are kept, by `key`). Made at a reach rounded up
 * (steps of ~19 %), so dragging Reach seldom makes it again; beyond its own reach and more it says nothing nearer.
 * Fast: each segment marks the cells right around it with the nearest point on it, those nearest points spread over
 * the grid in two sweeps each way (dead reckoning), and inside is found row by row (even-odd).
 */
export function distanceGrid(drawings: readonly Geometry[], reach: number, key?: string): DistanceGrid | null {
  const R = Math.pow(2, Math.ceil(Math.log2(Math.max(1, reach)) * 4) / 4);
  const full = key !== undefined ? JSON.stringify([key, R]) : undefined;
  const hit = full !== undefined ? grids.get(full) : undefined;
  if (hit) return hit;
  const outlines = drawings.flatMap((geo) => geo.shapes.flatMap((s) => s.subpaths.map((sp) => ({ points: flatten(sp), closed: !!sp.closed })))).filter((o) => o.points.length > 1);
  if (!outlines.length) return null;
  const b = bounds({ viewBox: drawings[0]!.viewBox, shapes: drawings.flatMap((d) => d.shapes) });
  if (!Number.isFinite(b.x)) return null;
  const pad = R + 2, x = b.x - pad, y = b.y - pad, w = b.width + pad * 2, h = b.height + pad * 2;
  const cell = Math.max(0.5, Math.max(w, h) / GRID_CELLS), columns = Math.max(2, Math.ceil(w / cell) + 1), rows = Math.max(2, Math.ceil(h / cell) + 1);
  const n = columns * rows, nx = new Float32Array(n).fill(NaN), ny = new Float32Array(n), best = new Float32Array(n).fill(Infinity);
  // Seeds: the cells within a cell and a half of each segment, with their nearest point on it.
  const edges: [number, number, number, number][] = [];
  for (const o of outlines) {
    const pts = o.points, count = o.closed ? pts.length : pts.length - 1;
    for (let k = 0; k < count; k++) {
      const a = pts[k]!, c = pts[(k + 1) % pts.length]!;
      edges.push([a[0], a[1], c[0], c[1]]);
      const i0 = Math.max(0, Math.floor((Math.min(a[0], c[0]) - x) / cell - 1.5)), i1 = Math.min(columns - 1, Math.ceil((Math.max(a[0], c[0]) - x) / cell + 1.5));
      const j0 = Math.max(0, Math.floor((Math.min(a[1], c[1]) - y) / cell - 1.5)), j1 = Math.min(rows - 1, Math.ceil((Math.max(a[1], c[1]) - y) / cell + 1.5));
      const dx = c[0] - a[0], dy = c[1] - a[1], len2 = dx * dx + dy * dy;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const qx = x + i * cell, qy = y + j * cell;
        const t = len2 > 0 ? Math.max(0, Math.min(1, ((qx - a[0]) * dx + (qy - a[1]) * dy) / len2)) : 0;
        const px = a[0] + dx * t, py = a[1] + dy * t, d = (qx - px) ** 2 + (qy - py) ** 2, at = j * columns + i;
        if (d < best[at]!) { best[at] = d; nx[at] = px; ny[at] = py; }
      }
    }
  }
  // Spread: each cell takes a neighbour's nearest point when it is nearer to it than its own.
  const take = (at: number, from: number, qx: number, qy: number) => {
    const px = nx[from]!;
    if (px !== px) return;
    const py = ny[from]!, d = (qx - px) ** 2 + (qy - py) ** 2;
    if (d < best[at]!) { best[at] = d; nx[at] = px; ny[at] = py; }
  };
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < rows; j++) {
      const qy = y + j * cell;
      for (let i = 0; i < columns; i++) {
        const at = j * columns + i, qx = x + i * cell;
        if (i > 0) take(at, at - 1, qx, qy);
        if (j > 0) { take(at, at - columns, qx, qy); if (i > 0) take(at, at - columns - 1, qx, qy); if (i < columns - 1) take(at, at - columns + 1, qx, qy); }
      }
      for (let i = columns - 2; i >= 0; i--) take(j * columns + i, j * columns + i + 1, x + i * cell, qy);
    }
    for (let j = rows - 1; j >= 0; j--) {
      const qy = y + j * cell;
      for (let i = columns - 1; i >= 0; i--) {
        const at = j * columns + i, qx = x + i * cell;
        if (i < columns - 1) take(at, at + 1, qx, qy);
        if (j < rows - 1) { take(at, at + columns, qx, qy); if (i < columns - 1) take(at, at + columns + 1, qx, qy); if (i > 0) take(at, at + columns - 1, qx, qy); }
      }
      for (let i = 1; i < columns; i++) take(j * columns + i, j * columns + i - 1, x + i * cell, qy);
    }
  }
  // Inside, row by row: where the outlines cross the row, even-odd.
  const data = new Float32Array(n), far = R * 1.5, xs: number[] = [];
  for (let j = 0; j < rows; j++) {
    const qy = y + j * cell;
    xs.length = 0;
    for (const [ax, ay, cx, cy] of edges) if ((ay > qy) !== (cy > qy)) xs.push(ax + ((qy - ay) / (cy - ay)) * (cx - ax));
    xs.sort((p, q) => p - q);
    let k = 0, inside = false;
    for (let i = 0; i < columns; i++) {
      const qx = x + i * cell;
      while (k < xs.length && xs[k]! <= qx) { inside = !inside; k++; }
      const d = Math.sqrt(best[j * columns + i]!);
      data[j * columns + i] = inside ? -d : Math.min(d, far);
    }
  }
  const grid = { x, y, cell, columns, rows, reach: R, data };
  if (full !== undefined) { if (grids.size > 32) grids.clear(); grids.set(full, grid); }
  return grid;
}

/** The distance at a point, bilinear between the grid's cells; far beyond it, its reach and more. */
export function distanceAt(g: DistanceGrid, x: number, y: number): number {
  const u = (x - g.x) / g.cell, v = (y - g.y) / g.cell;
  if (!(u >= 0 && v >= 0 && u <= g.columns - 1 && v <= g.rows - 1)) return g.reach * 1.5;
  const i = Math.min(g.columns - 2, Math.floor(u)), j = Math.min(g.rows - 2, Math.floor(v)), fu = u - i, fv = v - j, at = (a: number, b: number) => g.data[b * g.columns + a]!;
  return (at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fv) + (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fv;
}

/** Where the attractions are, in this drawing's coordinates. */
export function attractionsOf(p: { targets: string[]; center: Vec2; reach: number; strength: number; repel?: boolean; to?: string }, ctx: Pick<ModifierContext, 'bounds' | 'target'>): Attraction[] {
  const reach = Math.max(1e-6, p.reach), strength = p.repel ? -Math.abs(p.strength) : p.strength;
  const ids = Array.isArray(p.targets) ? p.targets.filter(Boolean) : [];
  if (!ids.length) {
    const [x, y] = fromFraction(ctx.bounds, p.center);
    return [{ x, y, reach, strength }];
  }
  if (p.to === 'outline') {
    // All the targets' outlines as one: a grid of how far each place is from them.
    const drawings = ids.map((id) => ctx.target?.(id)).filter((g): g is Geometry => !!g?.shapes.length);
    const seen = ids.map((id) => ctx.target?.fingerprint?.(id));
    const key = seen.every((f) => f !== undefined) ? JSON.stringify([ids, seen]) : undefined;
    const grid = drawings.length ? distanceGrid(drawings, reach, key) : null;
    return grid ? [{ x: 0, y: 0, reach, strength, grid }] : [];
  }
  const out: Attraction[] = [];
  for (const id of ids) {
    const other = ctx.target?.(id);
    if (!other?.shapes.length) continue;
    const b = bounds(other);
    if (!Number.isFinite(b.x)) continue;
    out.push({ x: b.x + b.width / 2, y: b.y + b.height / 2, reach, strength });
  }
  return out;
}

/** Where one attraction takes a point (the GPU's `attract` warp does the same). */
export function attractPoint(a: Attraction, x: number, y: number): Vec2 {
  if (a.grid) return outlinePoint(a, a.grid, x, y);
  const dx = a.x - x, dy = a.y - y, d = Math.hypot(dx, dy);
  if (!(d > 1e-9)) return [x, y];
  const t = Math.max(0, Math.min(1, 1 - d / a.reach)), fall = t * t * (3 - 2 * t);
  let m = a.strength * a.reach * fall;
  if (m > d) m = d;
  return [x + (dx / d) * m, y + (dy / d) * m];
}

/**
 * By an outline: away from it along the way the distance grows (out of the drawing, from inside), or onto it, by
 * how near it is (svertikGL's `attractfield` does the same).
 */
function outlinePoint(a: Attraction, g: DistanceGrid, x: number, y: number): Vec2 {
  const d = distanceAt(g, x, y), e = g.cell;
  // (Measured a hair aside: on a shape's middle line, where both sides are as far, it still says which way.)
  const ox = x + e * 0.13, oy = y + e * 0.29;
  const nx = distanceAt(g, ox + e, oy) - distanceAt(g, ox - e, oy), ny = distanceAt(g, ox, oy + e) - distanceAt(g, ox, oy - e), len = Math.hypot(nx, ny);
  if (!(len > 1e-9)) return [x, y];
  const fallOf = (t: number) => { const k = Math.max(0, Math.min(1, 1 - t / a.reach)); return k * k * (3 - 2 * k); };
  // Repel: outwards, from inside out of it and on; attract: towards the outline, never past it.
  // (From inside, by Strength of its depth and the reach together: at 100 % nothing stays in.)
  const m = a.strength < 0 ? a.strength * (a.reach * fallOf(Math.max(0, d)) - Math.min(0, d)) : Math.sign(d) * Math.min(a.strength * a.reach * fallOf(Math.abs(d)), Math.abs(d));
  return [x - (nx / len) * m, y - (ny / len) * m];
}

/** The key of the element a shape belongs to: a piece moved whole, a body, a Clone copy, or itself. */
const elementOf = (shape: Shape, index: number): string => shape.rigidGroup !== undefined ? `rigid:${shape.rigidGroup}`
  : shape.bodyGroup !== undefined ? `body:${shape.bodyGroup}`
    : shape.clone !== undefined ? `clone:${shape.clone}` : `shape:${index}`;

/** Move each element whole, by where its centre would go (svertikGL's `whole` bracket does the same). */
export function moveElements(geo: Geometry, to: (x: number, y: number) => Vec2): Geometry {
  const groups = new Map<string, Shape[]>();
  geo.shapes.forEach((shape, i) => { const k = elementOf(shape, i); const g = groups.get(k); if (g) g.push(shape); else groups.set(k, [shape]); });
  const shift = new Map<Shape, Vec2>();
  for (const shapes of groups.values()) {
    const b = bounds({ viewBox: geo.viewBox, shapes });
    if (!Number.isFinite(b.x)) continue;
    const cx = b.x + b.width / 2, cy = b.y + b.height / 2, [qx, qy] = to(cx, cy), d: Vec2 = [qx - cx, qy - cy];
    if (d[0] || d[1]) for (const s of shapes) shift.set(s, d);
  }
  if (!shift.size) return geo;
  return mapSubPaths(geo, (sp, shape) => {
    const d = shift.get(shape);
    if (!d) return sp;
    const m = (q: Vec2): Vec2 => [q[0] + d[0], q[1] + d[1]];
    return { ...sp, start: m(sp.start), segs: sp.segs.map((g) => ({ c1: m(g.c1), c2: m(g.c2), p: m(g.p) })) };
  });
}

export const attractor = defineModifier({
  type: 'attractor',
  label: 'Attractor',
  kind: 'deformer',
  params: {
    targets: { type: 'nodes', default: [], label: 'Targets', animatable: false, random: false },
    to: { type: 'enum', default: 'outline', options: ['center', 'outline'] as const, label: 'Towards', animatable: false },
    move: { type: 'enum', default: 'elements', options: ['elements', 'points'] as const, label: 'Move', animatable: false },
    center: { type: 'point', default: [0.5, 0.5], unit: 'fraction', label: 'Center' },
    strength: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Strength' },
    repel: { type: 'boolean', default: false, label: 'Repel', animatable: false },
    reach: { type: 'number', default: 300, min: 1, max: 4000, step: 1, unit: 'px', label: 'Reach' },
  },
  apply(geo, p, ctx) {
    if (!p.strength) return geo;
    const pulls = attractionsOf(p, ctx);
    if (!pulls.length) return geo;
    const pull = (x: number, y: number): Vec2 => {
      let q: Vec2 = [x, y];
      for (const a of pulls) q = attractPoint(a, q[0], q[1]);
      return q;
    };
    if (p.move === 'points') return mapDeformer(geo, ([x, y]) => pull(x, y), ctx.resolution);
    return moveElements(geo, pull);
  },
});
