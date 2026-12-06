import { intersection, type MultiPolygon, type Pair, type Polygon } from '../polygon';
import { regionOf, toSubPath } from '../clip';
import type { Geometry, Shape } from '../geometry';
import { defineModifier } from '../modifier';
import { noise2D, rng } from '../random';

/**
 * Partition: cuts each filled shape into pieces with straight, slightly tilted cuts, one at a time. Each cut
 * splits the largest piece across its longer side, somewhere near the middle (Balance: how far from it), turned
 * up to Tilt degrees; the two sides step back half a Gap each, so neighbours are Gap px apart and the outer edge
 * stays where it was. Each piece is an element (for Each, Color, Step…). Deterministic by Seed.
 *
 * Drift moves the cuts without changing which cut splits which piece: the cuts are laid out once (as a tree, each
 * relative to the piece it splits) and then each one slides and turns a little with smooth noise over Time, so the
 * pieces breathe instead of jumping. A piece keeps its element number while it moves.
 */
export const partition = defineModifier({
  type: 'partition',
  label: 'Partition',
  kind: 'generator',
  params: {
    pieces: { type: 'number', default: 9, min: 2, max: 64, step: 1, ramp: false, label: 'Pieces' },
    tilt: { type: 'angle', default: 14, label: 'Tilt' },
    gap: { type: 'number', default: 16, min: 0, max: 200, step: 0.5, unit: 'px', label: 'Gap' },
    balance: { type: 'number', display: 'percent', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Balance' },
    seed: { type: 'seed', default: 1, label: 'Seed' },
    drift: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, group: 'Motion', label: 'Drift' },
    speed: { type: 'number', default: 0.3, min: 0, max: 3, step: 0.01, group: 'Motion', label: 'Speed' },
    time: { type: 'number', default: 0, defaultExpr: 'scene.time', idleWhen: { drift: 0 }, min: 0, step: 0.01, unit: 's', group: 'Motion', label: 'Time', random: false },
  },
  apply(geo, p, ctx) {
    const target = Math.max(2, Math.min(64, Math.round(p.pieces)));
    const step = Math.max(ctx.resolution, 1e-3);
    const out: Shape[] = [];
    const untouched: Shape[] = [];
    // Drift: per cut, an offset along the side (up to 30% of it) and a turn (up to 20°), from smooth noise.
    const wander = p.drift > 0 ? noise2D(p.seed * 7919 + 104729) : null;
    const phase = p.time * p.speed;
    const drifted = (cut: Cut): Cut => {
      if (!wander) return cut;
      const along = wander(phase, cut.id * 3.7 + 0.5), turn = wander(phase + 17.3, cut.id * 3.7 + 1.9);
      return { ...cut, t: cut.t + along * 0.3 * p.drift, turn: cut.turn + (turn * 20 * p.drift * Math.PI) / 180 };
    };
    for (const s of geo.shapes) {
      if ((s.style.fill ?? 'black') === 'none') { untouched.push(s); continue; }
      const roots = regionOf([s], step).filter((poly) => area(poly) > 1e-6);
      if (!roots.length) continue;
      const tree = layout(roots, target, rng(p.seed * 7919 + 17), p.tilt, p.gap, p.balance);
      // The pieces at rest fix the order (reading order: top to bottom, then left to right), so Step and Range go
      // through them predictably and a moving piece keeps its number.
      const rest = tree.flatMap(leaves);
      const order = rest.map((_, i) => i).sort((a, b) => {
        const [ax, ay] = centre(rest[a]!), [bx, by] = centre(rest[b]!);
        return Math.abs(ay - by) > 1 ? ay - by : ax - bx;
      });
      const now = wander ? tree.flatMap((node) => realize(node, node.poly, drifted, p.gap)) : rest;
      for (const i of order) {
        const poly = now[i] ?? rest[i]!;
        const subpaths = poly.map(toSubPath).filter((sp) => sp !== null);
        if (subpaths.length) out.push({ ...s, subpaths });
      }
    }
    return { viewBox: geo.viewBox, shapes: [...out, ...untouched].map((shape, index) => ({ ...shape, clone: index })) } satisfies Geometry;
  },
});

/** A cut: where across the piece's longer side (t, 0–1), its turn (radians), and whether it cuts across x. */
interface Cut { id: number; t: number; turn: number; across: boolean }
/** A piece at rest, and how it was cut (its pieces in the order the cut gives them). */
interface Node { poly: Polygon; cut?: Cut; kids?: Node[] }

/** The cuts at rest: always the largest piece, until there are `target` pieces or none can be cut again. */
function layout(roots: Polygon[], target: number, rand: () => number, tilt: number, gap: number, balance: number): Node[] {
  const tree: Node[] = roots.map((poly) => ({ poly }));
  let open: Node[] = [...tree];
  let count = open.length, id = 0;
  for (let tries = 0; count < target && open.length && tries < target * 8; tries++) {
    open.sort((a, b) => area(b.poly) - area(a.poly));
    const node = open.shift()!;
    // Two numbers per try, always: where and how much it turns.
    const t = 0.5 + (rand() - 0.5) * 0.6 * Math.max(0, Math.min(1, balance));
    const turn = ((rand() * 2 - 1) * tilt * Math.PI) / 180;
    const [w, h] = sizeOf(node.poly);
    const cut: Cut = { id: id++, t, turn, across: w >= h };
    const halves = cutWith(node.poly, cut, gap);
    if (!halves) continue;
    node.cut = cut;
    node.kids = halves.map((poly) => ({ poly }));
    open.push(...node.kids);
    count += node.kids.length - 1;
  }
  return tree;
}

/** The pieces of a node at rest, in tree order. */
function leaves(node: Node): Polygon[] {
  return node.kids ? node.kids.flatMap(leaves) : [node.poly];
}

/** The pieces now: each cut moved by `move`, applied to the piece as it is now; a cut that no longer gives the same
 *  pieces (one would vanish) keeps its place at rest. */
function realize(node: Node, poly: Polygon, move: (cut: Cut) => Cut, gap: number): Polygon[] {
  if (!node.cut || !node.kids) return [poly];
  let halves = cutWith(poly, move(node.cut), gap);
  if (!halves || halves.length !== node.kids.length) halves = cutWith(poly, node.cut, gap);
  if (!halves || halves.length !== node.kids.length) return node.kids.flatMap(leaves);
  return node.kids.flatMap((kid, i) => realize(kid, halves![i]!, move, gap));
}

/** Area of a polygon (its outer ring minus its holes). */
function area(poly: Polygon): number {
  return poly.reduce((sum, ring, i) => sum + (i === 0 ? 1 : -1) * Math.abs(ringArea(ring)), 0);
}
function ringArea(ring: Pair[]): number {
  let a = 0;
  for (let i = 0; i < ring.length - 1; i++) a += ring[i]![0] * ring[i + 1]![1] - ring[i + 1]![0] * ring[i]![1];
  return a / 2;
}
function centre(poly: Polygon): [number, number] {
  const r = poly[0]!;
  return [r.reduce((sum, q) => sum + q[0], 0) / r.length, r.reduce((sum, q) => sum + q[1], 0) / r.length];
}
function boxOf(poly: Polygon): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of poly[0]!) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return [x0, y0, x1, y1];
}
function sizeOf(poly: Polygon): [number, number] {
  const [x0, y0, x1, y1] = boxOf(poly);
  return [x1 - x0, y1 - y0];
}

/** One cut of a piece; null if it can't be cut (both sides must keep some area). */
function cutWith(piece: Polygon, cut: Cut, gap: number): Polygon[] | null {
  const [x0, y0, x1, y1] = boxOf(piece);
  const w = x1 - x0, h = y1 - y0;
  if (Math.min(w, h) < gap * 2 + 2) return null;
  const t = Math.max(0.05, Math.min(0.95, cut.t));
  const point: Pair = cut.across ? [x0 + w * t, y0 + h / 2] : [x0 + w / 2, y0 + h * t];
  // The cut's direction: across the longer side (at rest), turned by `turn`.
  const base = cut.across ? Math.PI / 2 : 0;
  const d: Pair = [Math.cos(base + cut.turn), Math.sin(base + cut.turn)];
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
