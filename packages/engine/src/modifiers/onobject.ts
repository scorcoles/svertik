// Copies placed on another object (Clone and Clone 3D's Object mode): along its outline, on its vertices or inside it.
import { bounds, flatten, insidePolygons, type Geometry, type GestureSample, type Vec2 } from '../geometry';
import { pointAt, polylines } from '../paths';
import { rng } from '../random';

export interface OnObject { count: number; place: string; align: boolean; seed: number; perPiece: boolean; anchor: string; orient: string; fit: boolean; margin: number; share: number }
/** Where a copy goes: its middle (inside) or the point it stands on, its turn and its size; along a drawn stroke, how it was drawn there. */
export interface Placed { at: Vec2; rot: number; scale: number; gesture?: GestureSample }

/** `sourceOf`: what the copy of that number is a copy of (to fit it). */
export function placesOn(target: Geometry, p: OnObject, sourceOf: (index: number) => Geometry): Placed[] {
  const n = Math.max(1, Math.round(p.count)), out: Placed[] = [];
  if (p.place === 'vertices') {
    for (const s of target.shapes) for (const sp of s.subpaths) {
      out.push({ at: sp.start, rot: 0, scale: 1 });
      // In closed paths the last vertex repeats the first.
      sp.segs.forEach((g, i) => { if (!sp.closed || i < sp.segs.length - 1) out.push({ at: g.p, rot: 0, scale: 1 }); });
    }
    return out;
  }
  if (p.place === 'inside') {
    // The copy's outline (its points around its box's centre), to fit it: the source of the next copy.
    const outline = () => outlineOf(sourceOf(out.length));
    if (p.perPiece) {
      // One copy per piece, at its centre or resting on one of its sides; Share leaves some empty. Three
      // numbers per piece in a fixed order, so changing Share or Anchor doesn't reshuffle the rest.
      const rand = rng(p.seed * 7919 + 5);
      for (const piece of piecesOf(target)) {
        const keep = rand(), pick = rand(), turn = rand();
        if (keep >= p.share) continue;
        const placed = p.anchor === 'edge' ? onEdge(piece, outline(), pick, p.margin, p.fit) : atCentre(piece, outline(), p.margin, p.fit, orientOf(piece, p.orient, pick, turn));
        if (placed) out.push(placed);
      }
      return out;
    }
    const polys = target.shapes.flatMap((s) => s.subpaths.filter((sp) => sp.closed).map((sp) => flatten(sp, 8)));
    const whole: Piece = { rings: polys, outer: polys[0] ?? [] };
    const tb = bounds(target), rand = rng(p.seed);
    for (let tries = 0; out.length < n && tries < n * 200; tries++) {
      const q: Vec2 = [tb.x + rand() * tb.width, tb.y + rand() * tb.height];
      if (!insidePolygons(polys, q)) continue;
      // Fit: as large as it fits there (with Margin to every edge); a point with no room is skipped.
      const rot = orientOf(whole, p.orient, rand(), rand());
      const scale = p.fit ? fitScale(whole, outline(), () => q, rot, p.margin) : 1;
      if (scale > 1e-3) out.push({ at: q, rot, scale });
    }
    return out;
  }
  // Outline: spread at equal distances along all its paths, as if they were one.
  const lines = polylines(target);
  if (!lines.length) return out;
  const total = lines.reduce((sum, l) => sum + l.length, 0), open = lines.length === 1 && !lines[0]!.closed;
  const gap = total / Math.max(1, open ? n - 1 : n);
  for (let i = 0; i < n; i++) {
    let d = i * gap;
    const l = lines.find((x) => (d <= x.length ? true : ((d -= x.length), false))) ?? lines[lines.length - 1]!;
    const { p: q, t, g } = pointAt(l, Math.min(d, l.length));
    // (Along a drawn stroke: how it was drawn there: element.speed, pressure, time.)
    out.push({ at: q, rot: p.align ? Math.atan2(t[1], t[0]) : 0, scale: 1, ...(g ? { gesture: g } : {}) });
  }
  return out;
}

/** A drawing's outline as points around its box's centre, and the box's size (to fit and to rest copies). */
interface Outline { pts: Vec2[]; w: number; h: number }
// One outline per source drawing (a Clone with Fit asks for it once per copy).
const outlines = new WeakMap<Geometry, Outline>();
function outlineOf(g: Geometry): Outline {
  let cached = outlines.get(g);
  if (!cached) outlines.set(g, cached = measureOutline(g));
  return cached;
}
function measureOutline(g: Geometry): Outline {
  const b = bounds(g), ox = b.x + b.width / 2, oy = b.y + b.height / 2;
  const all = g.shapes.flatMap((s) => s.subpaths.flatMap((sp) => flatten(sp, 6))).map(([x, y]): Vec2 => [x - ox, y - oy]);
  // Its convex hull is enough to fit it (exact in convex pieces, a little cautious in others) and far fewer points.
  return { pts: hull(all), w: b.width, h: b.height };
}
/** Convex hull (monotone chain). */
function hull(points: Vec2[]): Vec2[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o: Vec2, a: Vec2, b: Vec2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Vec2[] = [], upper: Vec2[] = [];
  for (const q of pts) { while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, q) <= 0) lower.pop(); lower.push(q); }
  for (let i = pts.length - 1; i >= 0; i--) { const q = pts[i]!; while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, q) <= 0) upper.pop(); upper.push(q); }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/**
 * A piece of the target: its closed outlines (even-odd) and the largest of them. `planes`, when the piece is one
 * convex outline: each side as an inward normal `n` and `c` (inside: n·q ≥ c), so a fit is solved exactly.
 */
interface Piece { rings: Vec2[][]; outer: Vec2[]; planes?: { n: Vec2; c: number }[] }
/** The target's pieces: by copy number when it has them (Partition, Voronoi, Clone…), else one per shape. */
function piecesOf(target: Geometry): Piece[] {
  const tagged = target.shapes.some((s) => s.clone !== undefined);
  const groups = new Map<number, Vec2[][]>();
  target.shapes.forEach((s, i) => {
    const key = tagged ? (s.clone ?? -1 - i) : i;
    const rings = s.subpaths.filter((sp) => sp.closed).map((sp) => flatten(sp, 8));
    if (rings.length) groups.set(key, [...(groups.get(key) ?? []), ...rings]);
  });
  return [...groups.values()].map((rings) => {
    const outer = rings.reduce((a, b) => (Math.abs(areaOf(b)) > Math.abs(areaOf(a)) ? b : a));
    return { rings, outer, ...(rings.length === 1 ? { planes: planesOf(outer) } : {}) };
  });
}
/** The sides of a convex outline as half-planes (inward normals); undefined when it isn't convex. */
function planesOf(ring: Vec2[]): { n: Vec2; c: number }[] | undefined {
  const pts: Vec2[] = [];
  for (const q of ring) { const last = pts[pts.length - 1]; if (!last || Math.hypot(q[0] - last[0], q[1] - last[1]) > 1e-6) pts.push(q); }
  if (pts.length > 1 && Math.hypot(pts[0]![0] - pts[pts.length - 1]![0], pts[0]![1] - pts[pts.length - 1]![1]) <= 1e-6) pts.pop();
  if (pts.length < 3) return undefined;
  const sign = Math.sign(areaOf(pts));
  const planes: { n: Vec2; c: number }[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!, b = pts[(i + 1) % pts.length]!, after = pts[(i + 2) % pts.length]!;
    // A turn the other way: not convex.
    const turn = (b[0] - a[0]) * (after[1] - b[1]) - (b[1] - a[1]) * (after[0] - b[0]);
    if (turn * sign < -1e-6 * Math.hypot(b[0] - a[0], b[1] - a[1])) return undefined;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-9) continue;
    // Inward normal: left of the direction for a counter-clockwise outline (positive area), right otherwise.
    const n: Vec2 = sign > 0 ? [-(b[1] - a[1]) / len, (b[0] - a[0]) / len] : [(b[1] - a[1]) / len, -(b[0] - a[0]) / len];
    planes.push({ n, c: n[0] * a[0] + n[1] * a[1] });
  }
  return planes;
}
/**
 * In a convex piece, the largest scale s and a centre q for the copy turned by `rot`: every side asks
 * n·q + s·reach ≥ c + margin (reach: how close the copy's outline gets to that side, per unit of scale). A small
 * linear programme in (q, s), solved at its corners; when several centres give the same scale (a piece longer than
 * the copy), the one nearest the piece's centre. Both change smoothly as the piece moves, so animated pieces
 * carry their copies without jumps.
 */
function convexBest(planes: { n: Vec2; c: number }[], src: Outline, rot: number, margin: number, centre: Vec2): { at: Vec2; scale: number } | null {
  const c = Math.cos(rot), s = Math.sin(rot);
  const reach = planes.map(({ n }) => src.pts.reduce((m, [x, y]) => Math.min(m, n[0] * (x * c - y * s) + n[1] * (x * s + y * c)), 0));
  const rows = planes.map(({ n, c: k }, i) => [n[0], n[1], reach[i]!, k + margin] as const);
  const feasible = (qx: number, qy: number, sc: number) => rows.every(([a, b, r, k]) => a * qx + b * qy + r * sc >= k - 1e-6 * (1 + Math.abs(k)));
  let best = -Infinity;
  for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) for (let k = j + 1; k < rows.length; k++) {
    const [a1, b1, r1, k1] = rows[i]!, [a2, b2, r2, k2] = rows[j]!, [a3, b3, r3, k3] = rows[k]!;
    const det = a1 * (b2 * r3 - r2 * b3) - b1 * (a2 * r3 - r2 * a3) + r1 * (a2 * b3 - b2 * a3);
    if (Math.abs(det) < 1e-12) continue;
    const sc = (a1 * (b2 * k3 - k2 * b3) - b1 * (a2 * k3 - k2 * a3) + k1 * (a2 * b3 - b2 * a3)) / det;
    if (sc <= best) continue;
    const qx = (k1 * (b2 * r3 - r2 * b3) - b1 * (k2 * r3 - r2 * k3) + r1 * (k2 * b3 - b2 * k3)) / det;
    const qy = (a1 * (k2 * r3 - r2 * k3) - k1 * (a2 * r3 - r2 * a3) + r1 * (a2 * k3 - k2 * a3)) / det;
    if (feasible(qx, qy, sc)) best = sc;
  }
  if (!(best > 0) || !Number.isFinite(best)) return null;
  // Every centre where that scale fits (a hair smaller, so it has some room): the piece's sides moved in. Take the
  // point of it nearest the piece's centre.
  const scale = best * (1 - 1e-4);
  let poly: Vec2[] = [[centre[0] - 1e6, centre[1] - 1e6], [centre[0] + 1e6, centre[1] - 1e6], [centre[0] + 1e6, centre[1] + 1e6], [centre[0] - 1e6, centre[1] + 1e6]];
  for (const [a, b, r, k] of rows) {
    const limit = k - r * scale, side = (q: Vec2) => a * q[0] + b * q[1] - limit;
    const next: Vec2[] = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i]!, q = poly[(i + 1) % poly.length]!, sp = side(p), sq = side(q);
      if (sp >= 0) next.push(p);
      if ((sp >= 0) !== (sq >= 0)) { const t = sp / (sp - sq); next.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    }
    poly = next;
    if (!poly.length) break;
  }
  if (!poly.length) return null;
  if (insidePolygons([poly], centre)) return { at: centre, scale };
  let at = poly[0]!, d = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!, q = poly[(i + 1) % poly.length]!, dx = q[0] - p[0], dy = q[1] - p[1], len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((centre[0] - p[0]) * dx + (centre[1] - p[1]) * dy) / len)) : 0;
    const x = p[0] + dx * t, y = p[1] + dy * t, e = Math.hypot(centre[0] - x, centre[1] - y);
    if (e < d) { d = e; at = [x, y]; }
  }
  return { at, scale };
}

/**
 * In a convex piece, the largest scale s at which every point base + s·v (one v per outline point) keeps `margin`
 * from every side: each side and point give s ≤ (n·base − c − margin) / −(n·v) when n·v < 0. 0 if base itself
 * is too close.
 */
function convexScale(planes: { n: Vec2; c: number }[], base: Vec2, vs: Vec2[], margin: number): number {
  let best = Infinity;
  for (const { n, c } of planes) {
    const room = n[0] * base[0] + n[1] * base[1] - c - margin;
    if (room < -1e-6) return 0;
    for (const v of vs) {
      const toward = n[0] * v[0] + n[1] * v[1];
      // Points that slide along a side (the base of a copy resting on it) don't approach it: rounding aside.
      if (toward < -1e-9) best = Math.min(best, Math.max(0, room) / -toward);
    }
  }
  return Number.isFinite(best) ? best : 0;
}
function areaOf(ring: Vec2[]): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
  return a / 2;
}
/** Distance from q to the piece's nearest edge. */
function edgeDistance(piece: Piece, [x, y]: Vec2): number {
  let best = Infinity;
  for (const ring of piece.rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j]!, [bx, by] = ring[i]!;
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
  }
  return best;
}
/**
 * The largest scale at which the outline, turned by `rot` and centred where `at(scale)` says, lies inside the
 * piece with `margin` to every edge (a bisection; 0 when it doesn't fit at all).
 */
function fitScale(piece: Piece, src: Outline, at: (scale: number) => Vec2, rot: number, margin: number, from = 0): number {
  const c = Math.cos(rot), s = Math.sin(rot);
  if (piece.planes) {
    // Exact, with no search: `at` is linear in the scale (a fixed centre, or one that moves out with the size).
    const base = at(0), one = at(1), slope: Vec2 = [one[0] - base[0], one[1] - base[1]];
    const scale = convexScale(piece.planes, base, src.pts.map(([x, y]): Vec2 => [x * c - y * s + slope[0], x * s + y * c + slope[1]]), margin);
    return scale > from ? scale : from > 0 ? 0 : scale;
  }
  const fits = (k: number) => {
    const [ox, oy] = at(k);
    return src.pts.every(([x, y]) => {
      const q: Vec2 = [ox + (x * c - y * s) * k, oy + (x * s + y * c) * k];
      return insidePolygons(piece.rings, q) && edgeDistance(piece, q) >= margin - 1e-3 - margin * 1e-3;
    });
  };
  let lo = 0, hi = 1;
  // The piece's size over the copy's: no scale above it can fit.
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of piece.outer) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  hi = Math.max(x1 - x0, y1 - y0) / Math.max(1e-6, Math.min(src.w || Infinity, src.h || Infinity) || 1);
  if (!Number.isFinite(hi) || hi <= 0) return 0;
  // `from`: a scale to beat (the best spot so far); a spot where even that doesn't fit is given up at once.
  if (from > 0) { if (from >= hi || !fits(from)) return 0; lo = from; }
  for (let i = 0; i < 18; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
  return lo;
}

/**
 * The turn of a copy (Orient): 0 upright, any angle at random, or parallel to one of the piece's sides (picked
 * by `pick`, longer ones likelier), its bottom facing that side, as Anchor Edge turns it.
 */
function orientOf(piece: Piece, orient: string, pick: number, turn: number): number {
  if (orient === 'random') return turn * Math.PI * 2;
  if (orient !== 'side') return 0;
  const side = pickSide(piece, pick, 0);
  return side ? Math.atan2(side.n[0], -side.n[1]) : 0;
}

/**
 * Anchor Center: the copy turned by `rot` at the piece's centre; with Fit, at the point of the piece where it
 * fits largest (a coarse grid over the piece, then a finer one around the best spot), as large as fits there.
 */
function atCentre(piece: Piece, src: Outline, margin: number, fit: boolean, rot: number): { at: Vec2; rot: number; scale: number } | null {
  const ring = piece.outer;
  let a = 0, x = 0, y = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const f = ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
    a += f; x += (ring[j]![0] + ring[i]![0]) * f; y += (ring[j]![1] + ring[i]![1]) * f;
  }
  if (Math.abs(a) < 1e-9) return null;
  const centre: Vec2 = [x / (3 * a), y / (3 * a)];
  if (!fit) return { at: centre, rot, scale: 1 };
  // A convex piece: solved exactly (the largest scale and where), so it changes smoothly when the piece moves.
  if (piece.planes) {
    const exact = convexBest(piece.planes, src, rot, margin, centre);
    return exact && exact.scale > 1e-3 ? { at: exact.at, rot, scale: exact.scale } : null;
  }
  const scaleAt = (q: Vec2, from: number) => fitScale(piece, src, () => q, rot, margin, from);
  let best = { at: centre, scale: insidePolygons(piece.rings, centre) ? scaleAt(centre, 0) : 0 };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [px, py] of ring) { x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px); y1 = Math.max(y1, py); }
  let half: Vec2 = [(x1 - x0) / 2, (y1 - y0) / 2], around: Vec2 = [(x0 + x1) / 2, (y0 + y1) / 2];
  for (const steps of [7, 5, 5]) {
    for (let i = 0; i < steps; i++) for (let j = 0; j < steps; j++) {
      const q: Vec2 = [around[0] + half[0] * ((2 * i) / (steps - 1) - 1), around[1] + half[1] * ((2 * j) / (steps - 1) - 1)];
      if (!insidePolygons(piece.rings, q)) continue;
      const scale = scaleAt(q, best.scale);
      if (scale > best.scale) best = { at: q, scale };
    }
    around = best.at;
    half = [half[0] / (steps - 1), half[1] / (steps - 1)];
  }
  return best.scale > 1e-3 ? { at: best.at, rot, scale: best.scale } : null;
}

/**
 * A side of the piece, picked by `pick` as a direction (0–1 of a turn): the side that faces it most. A moving
 * piece keeps facing that way with the same side, so an animated piece doesn't swap sides from frame to frame.
 * With its unit direction and inward normal.
 */
function pickSide(piece: Piece, pick: number, margin: number): { a: Vec2; b: Vec2; length: number; u: Vec2; n: Vec2 } | null {
  const sides = sidesOf(piece.outer).filter((e) => e.length > margin * 2 + 1).map((side) => {
    const [ax, ay] = side.a, [bx, by] = side.b;
    const u: Vec2 = [(bx - ax) / side.length, (by - ay) / side.length];
    const mid: Vec2 = [(ax + bx) / 2, (ay + by) / 2];
    // Inward: the side of the edge the piece is on.
    let n: Vec2 = [-u[1], u[0]];
    const probe = Math.max(0.5, Math.min(side.length * 0.01, 2));
    if (!insidePolygons(piece.rings, [mid[0] + n[0] * probe, mid[1] + n[1] * probe])) n = [-n[0], -n[1]];
    return { ...side, u, n };
  });
  if (!sides.length) return null;
  // Outward towards the picked direction: the largest dot product of the outward normal with it.
  const want: Vec2 = [Math.cos(pick * Math.PI * 2), Math.sin(pick * Math.PI * 2)];
  return sides.reduce((best, e) => (-(e.n[0] * want[0] + e.n[1] * want[1]) > -(best.n[0] * want[0] + best.n[1] * want[1]) ? e : best));
}

/**
 * Anchor Edge: the copy resting on one of the piece's sides (picked by `pick`, longer sides likelier), turned so
 * its top points into the piece and the bottom of its box sits `margin` px from that side, centred on it.
 */
function onEdge(piece: Piece, src: Outline, pick: number, margin: number, fit: boolean): { at: Vec2; rot: number; scale: number } | null {
  const side = pickSide(piece, pick, margin);
  if (!side) return null;
  const mid: Vec2 = [(side.a[0] + side.b[0]) / 2, (side.a[1] + side.b[1]) / 2];
  const [nx, ny] = side.n;
  // The copy's down (+y) points out of the piece.
  const rot = Math.atan2(nx, -ny);
  const at = (scale: number): Vec2 => [mid[0] + nx * (margin + (scale * src.h) / 2), mid[1] + ny * (margin + (scale * src.h) / 2)];
  const scale = fit ? fitScale(piece, src, at, rot, margin) : 1;
  return scale > 1e-3 ? { at: at(scale), rot, scale } : null;
}
/** The straight sides of an outline: runs of nearly collinear segments joined (under 3° of turn). */
function sidesOf(ring: Vec2[]): { a: Vec2; b: Vec2; length: number }[] {
  const pts = ring.length > 1 && ring[0]![0] === ring[ring.length - 1]![0] && ring[0]![1] === ring[ring.length - 1]![1] ? ring.slice(0, -1) : ring;
  if (pts.length < 3) return [];
  const corner = (i: number) => {
    const p = pts[(i - 1 + pts.length) % pts.length]!, q = pts[i]!, r = pts[(i + 1) % pts.length]!;
    const a1 = Math.atan2(q[1] - p[1], q[0] - p[0]), a2 = Math.atan2(r[1] - q[1], r[0] - q[0]);
    let d = Math.abs(a2 - a1); if (d > Math.PI) d = 2 * Math.PI - d;
    return d > (3 * Math.PI) / 180;
  };
  const corners = pts.map((_, i) => i).filter(corner);
  if (corners.length < 2) return [];
  return corners.map((c, i) => {
    const a = pts[c]!, b = pts[corners[(i + 1) % corners.length]!]!;
    return { a, b, length: Math.hypot(b[0] - a[0], b[1] - a[1]) };
  });
}
