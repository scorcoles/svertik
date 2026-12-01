import { intersection, type MultiPolygon, type Pair, type Polygon } from '../polygon';
import { regionOf, toSubPath } from '../clip';
import type { Geometry, Shape } from '../geometry';
import { defineModifier } from '../modifier';
import { rng } from '../random';

/**
 * Partition: cuts each filled shape into pieces with straight, slightly tilted cuts, one at a time. Each cut
 * splits the largest piece across its longer side, somewhere near the middle (Balance: how far from it), turned
 * up to Tilt degrees; the two sides step back half a Gap each, so neighbours are Gap px apart and the outer edge
 * stays where it was. Each piece is an element (for Each, Color, Step…). Deterministic by Seed.
 */
export const partition = defineModifier({
  type: 'partition',
  label: 'Partition',
  kind: 'generator',
  params: {
    pieces: { type: 'number', default: 9, min: 2, max: 64, step: 1, ramp: false, label: 'Pieces' },
    tilt: { type: 'angle', default: 14, label: 'Tilt' },
    gap: { type: 'number', default: 16, min: 0, max: 200, step: 0.5, unit: 'px', label: 'Gap' },
    balance: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Balance' },
    seed: { type: 'seed', default: 1, label: 'Seed' },
  },
  apply(geo, p, ctx) {
    const target = Math.max(2, Math.min(64, Math.round(p.pieces)));
    const rand = rng(p.seed * 7919 + 17);
    const step = Math.max(ctx.resolution, 1e-3);
    const out: Shape[] = [];
    const untouched: Shape[] = [];
    for (const s of geo.shapes) {
      if ((s.style.fill ?? 'black') === 'none') { untouched.push(s); continue; }
      let pieces: Polygon[] = regionOf([s], step).filter((poly) => area(poly) > 1e-6);
      if (!pieces.length) continue;
      // Pieces too small or too thin to cut again are set aside, so the count stops short instead of looping.
      const done: Polygon[] = [];
      for (let tries = 0; pieces.length + done.length < target && pieces.length && tries < target * 8; tries++) {
        pieces.sort((a, b) => area(b) - area(a));
        const piece = pieces.shift()!;
        const halves = split(piece, rand, p.tilt, p.gap, p.balance);
        if (halves) pieces.push(...halves);
        else done.push(piece);
      }
      pieces = [...pieces, ...done];
      // Reading order (top to bottom, then left to right), so Step and Range go through them predictably.
      const centre = (poly: Polygon) => { const r = poly[0]!; return [r.reduce((sum, q) => sum + q[0], 0) / r.length, r.reduce((sum, q) => sum + q[1], 0) / r.length] as const; };
      pieces.sort((a, b) => { const [ax, ay] = centre(a), [bx, by] = centre(b); return Math.abs(ay - by) > 1 ? ay - by : ax - bx; });
      for (const poly of pieces) {
        const subpaths = poly.map(toSubPath).filter((sp) => sp !== null);
        if (subpaths.length) out.push({ ...s, subpaths });
      }
    }
    return { viewBox: geo.viewBox, shapes: [...out, ...untouched].map((shape, index) => ({ ...shape, clone: index })) } satisfies Geometry;
  },
});

/** Area of a polygon (its outer ring minus its holes). */
function area(poly: Polygon): number {
  return poly.reduce((sum, ring, i) => sum + (i === 0 ? 1 : -1) * Math.abs(ringArea(ring)), 0);
}
function ringArea(ring: Pair[]): number {
  let a = 0;
  for (let i = 0; i < ring.length - 1; i++) a += ring[i]![0] * ring[i + 1]![1] - ring[i + 1]![0] * ring[i]![1];
  return a / 2;
}

/** One cut across the piece's longer side; null if it can't be cut (both sides must keep some area). */
function split(piece: Polygon, rand: () => number, tilt: number, gap: number, balance: number): Polygon[] | null {
  const ring = piece[0]!;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of ring) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const w = x1 - x0, h = y1 - y0;
  if (Math.min(w, h) < gap * 2 + 2) return null;
  // Where: near the middle of the longer side (balance 0: exactly; 1: anywhere from 20% to 80%).
  const t = 0.5 + (rand() - 0.5) * 0.6 * Math.max(0, Math.min(1, balance));
  const across = w >= h;
  const point: Pair = across ? [x0 + w * t, y0 + h / 2] : [x0 + w / 2, y0 + h * t];
  // The cut's direction: across the longer side, turned up to `tilt` degrees either way.
  const turn = ((rand() * 2 - 1) * tilt * Math.PI) / 180;
  const base = across ? Math.PI / 2 : 0;
  const d: Pair = [Math.cos(base + turn), Math.sin(base + turn)];
  const n: Pair = [-d[1], d[0]];
  const far = (w + h) * 4;
  const side = (sign: 1 | -1): MultiPolygon => {
    const o = (gap / 2) * sign, f = far * sign;
    const at = (s: number, k: number): Pair => [point[0] + n[0] * k + d[0] * s, point[1] + n[1] * k + d[1] * s];
    const quad = [at(-far, o), at(far, o), at(far, o + f), at(-far, o + f), at(-far, o)];
    // Keep the ring counter-clockwise whichever side it is on.
    return [[sign > 0 ? quad : quad.slice().reverse()]];
  };
  let a: MultiPolygon, b: MultiPolygon;
  try {
    a = intersection([piece], side(1));
    b = intersection([piece], side(-1));
  } catch {
    return null;
  }
  const keep = (m: MultiPolygon) => m.filter((poly) => area(poly) > Math.max(1, gap * gap));
  const ka = keep(a), kb = keep(b);
  if (!ka.length || !kb.length) return null;
  return [...ka, ...kb];
}
