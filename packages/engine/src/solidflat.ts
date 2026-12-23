// A flat drawing as a solid with no thickness: what a Clone 3D copies of it, so that its copies are placed, turned, lit,
// coloured and dropped as any solid's, whole on the GPU. Wherever its outlines matter it is cards again (`CardModel`).
import { parseColor } from './color';
import { insidePolygons, type Geometry, type Shape, type SubPath, type Vec2 } from './geometry';
import { drawCards, type CardModel } from './modifiers/clone3d';
import { outlineOf, type Face, type SolidModel, type Vec3 } from './modifiers/extrude';
import type { ResolvedLight } from './scene';
import { builtFaces, inCopy, plainPaint } from './solidshape';

const isPaint = (v: string | undefined): boolean => !!v && v !== 'none';
const areaOf = (ring: readonly Vec2[]): number => ring.reduce((sum, a, i) => { const b = ring[(i + 1) % ring.length]!; return sum + a[0] * b[1] - b[0] * a[1]; }, 0);

/** Whether its rings fill the same odd by odd (as a face is cut into triangles) as by the way they run round. */
function fillsAlike(rings: readonly Vec2[][]): boolean {
  if (rings.length < 2) return true;
  const ways = rings.map((ring) => (areaOf(ring) < 0 ? -1 : 1));
  return rings.every((ring, i) => {
    const round = rings.flatMap((other, j) => (j !== i && insidePolygons([other], ring[0]!) ? [j] : []));
    return (round.length % 2 === 0) === (round.reduce((sum, j) => sum + ways[j]!, ways[i]!) !== 0);
  });
}

/** Whether a shape can be faces: plain paints, or what is laid on its own surface, and nothing a simulation in the plane reads. */
function fits(shape: Shape): boolean {
  const { style } = shape, fill = style.fill ?? 'black', { stroke } = style;
  if (shape.wind?.length || shape.flow || shape.walls || shape.pins?.length || shape.softBody || shape.force || shape.gradients?.length) return false;
  if ((isPaint(fill) && !parseColor(fill)) || (isPaint(stroke) && !parseColor(stroke))) return false;
  if (isPaint(stroke) && ((style['stroke-dasharray'] && style['stroke-dasharray'] !== 'none') || style['paint-order'] || !Number.isFinite(Number(style['stroke-width'] ?? 1)))) return false;
  return plainPaint(shape, true);
}

/** A stroke as polygons: a side for each stretch, and what joins and ends them. */
export function strokePolygons(points: readonly Vec2[], closed: boolean, width: number, style: Shape['style']): Vec2[][] {
  const h = width / 2, at = points.filter((p, i) => { const q = points[i + 1] ?? (closed ? points[0]! : undefined); return !q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6; });
  const n = at.length, count = closed ? n : n - 1, out: Vec2[][] = [];
  if (n < 2 || !(h > 0)) return out;
  const way = Array.from({ length: count }, (_, i): Vec2 => { const a = at[i]!, b = at[(i + 1) % n]!, l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; });
  const disc = ([x, y]: Vec2): Vec2[] => { const k = Math.max(8, Math.min(32, Math.ceil(4 * Math.sqrt(h)))); return Array.from({ length: k }, (_, i): Vec2 => [x + h * Math.cos((2 * Math.PI * i) / k), y + h * Math.sin((2 * Math.PI * i) / k)]); };
  const square = !closed && style['stroke-linecap'] === 'square' ? h : 0;
  way.forEach((d, i) => {
    const a = at[i]!, b = at[(i + 1) % n]!, from = i === 0 ? square : 0, to = i === count - 1 ? square : 0, nx = -d[1] * h, ny = d[0] * h;
    const [ax, ay, bx, by] = [a[0] - d[0] * from, a[1] - d[1] * from, b[0] + d[0] * to, b[1] + d[1] * to];
    out.push([[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]]);
  });
  if (!closed && style['stroke-linecap'] === 'round') out.push(disc(at[0]!), disc(at[n - 1]!));
  const limit = Number(style['stroke-miterlimit'] ?? 4), join = style['stroke-linejoin'] ?? 'miter';
  for (let i = closed ? 0 : 1; i < (closed ? n : n - 1); i++) {
    const p = at[i]!, d = way[(i + count - 1) % count]!, e = way[i % count]!, turn = d[0] * e[1] - d[1] * e[0], along = d[0] * e[0] + d[1] * e[1];
    const angle = Math.abs(Math.atan2(turn, along));
    if (angle < 1e-3) continue;
    // (A curve cut into stretches turns little at each: always pointed, so it runs smooth.)
    if (join === 'round' && angle > 0.3) { out.push(disc(p)); continue; }
    const side = turn > 0 ? -h : h, a: Vec2 = [p[0] - d[1] * side, p[1] + d[0] * side], b: Vec2 = [p[0] - e[1] * side, p[1] + e[0] * side];
    const long = 1 / Math.max(1e-6, Math.cos(angle / 2));
    if (angle > 0.3 && (join === 'bevel' || long > limit)) { out.push([p, a, b]); continue; }
    const mx = a[0] + b[0] - 2 * p[0], my = a[1] + b[1] - 2 * p[1], l = Math.hypot(mx, my) || 1;
    out.push([p, a, [p[0] + (mx / l) * h * long, p[1] + (my / l) * h * long], b]);
  }
  return out;
}

/** The faces of a flat drawing, seen from both sides, each shape in front of the one before it; null when it can't be faces. */
export function flatFaces(geo: Geometry): Face[] | null {
  if (!geo.shapes.length || !geo.shapes.every(fits)) return null;
  const faces = builtFaces('flat', geo, {}, {}, () => {
    const made: Face[] = [], up = (ring: readonly Vec2[]) => ring.map(([x, y]): Vec3 => [x, y, 0]);
    let layer = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const shape of geo.shapes) for (const sp of shape.subpaths) for (const p of [sp.start, ...sp.segs.map((s) => s.p)]) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
    const size = Math.max(x1 - x0, y1 - y0), pointsOf = (sp: SubPath) => outlineOf(sp, size);
    for (const base of geo.shapes) {
      const { style } = base;
      if (isPaint(style.fill ?? 'black')) {
        const rings = base.subpaths.map((sp) => pointsOf({ ...sp, closed: true })).filter((ring) => ring.length > 2);
        if (style['fill-rule'] !== 'evenodd' && !fillsAlike(rings)) return [];
        if (rings.length) made.push({ points: up(rings[0]!), ...(rings.length > 1 ? { holes: rings.slice(1).map(up) } : {}), base, paint: 'fill', cap: true, twoSided: true, uv: rings[0]!, layer: layer++ });
      }
      if (isPaint(style.stroke)) {
        for (const sp of base.subpaths) for (const ring of strokePolygons(pointsOf(sp), sp.closed, Number(style['stroke-width'] ?? 1), style)) made.push({ points: up(ring), base, paint: 'stroke', twoSided: true, uv: ring, layer });
        layer++;
      }
    }
    return made;
  });
  return faces.length ? faces : null;
}

/** Flat solids as the cards they stand for: each copy its drawing, with its own curves and strokes. */
export function cardsOf(models: readonly SolidModel[]): Omit<CardModel, 'shapes'> {
  const first = models[0]!, [px, py] = first.view.pivot, one = { at: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], places: [{}] };
  const cards = models.flatMap((model) => {
    const { at, places }: NonNullable<SolidModel['copies']> = model.copies ?? one, bases = [...new Set(model.faces.map((f) => f.base))];
    return places.flatMap(({ id, ...place }, k) => {
      const o = k * 12, m = [0, 1, 2].flatMap((r) => [at[o + r * 4]!, at[o + r * 4 + 1]!, at[o + r * 4 + 2]!]);
      const t = [0, 1, 2].map((r) => at[o + r * 4 + 3]! + m[r * 3]! * px + m[r * 3 + 1]! * py - (r === 0 ? px : r === 1 ? py : 0)) as Vec3;
      return bases.map((base) => ({ shape: inCopy(base, k), m, t, copy: id ?? k, ...place }));
    });
  });
  return { cards, mid: [px, py], view: first.view, seen: first.seen ?? first.view, size: first.size, shade: first.shade };
}

/** A drawing of flat solids (all of them) drawn as cards; any other as it is. */
export function asCards(geo: Geometry, light: ResolvedLight | undefined): Geometry {
  const models = flatModels(geo);
  if (!models) return geo;
  const cards = cardsOf(models), shapes = drawCards(cards.cards, cards.mid, cards.seen, light, cards.shade, geo.viewBox);
  return { ...geo, shapes, solid3d: undefined, solids3d: undefined, cards3d: { ...cards, shapes } };
}
/** The flat solids a drawing is made of; null when it is anything else. */
export function flatModels(geo: Geometry): readonly SolidModel[] | null {
  if (geo.solid3d?.flat && geo.solid3d.shapes === geo.shapes) return [geo.solid3d];
  const all = geo.solids3d;
  return all?.length && all.every((one) => one.flat) && all.flatMap((one) => one.shapes).every((shape, i) => shape === geo.shapes[i]) ? all : null;
}

/** An effect as it is about to work on a drawing. */
export interface Asking { type: string; params?: object; children?: readonly { type: string; enabled?: boolean }[]; baked?: unknown; inWorld?: boolean; inSpace?: boolean }
const HOLDS_COLOURS = new Set(['each', 'step', 'range', 'field', 'stagger']);
/** Whether an effect works on the copies of a flat drawing as on a solid's; any other is given cards. */
export function keepsFlat(inst: Asking, following: readonly string[], several = false): boolean {
  if (inst.type === 'color') return true;
  if (inst.type === 'opacity' || inst.type === 'clone3d' || inst.type === 'rotate3d') return !several;
  if (HOLDS_COLOURS.has(inst.type)) { const inside = (inst.children ?? []).filter((c) => c.enabled !== false); return (inside.length > 0 || inst.type !== 'field') && inside.every((c) => c.type === 'color'); }
  if (inst.type !== 'gravity' || inst.baked || inst.inWorld || following.includes('event')) return false;
  // (Solids and a leaning floor are the plane's own.)
  const p = (inst.params ?? {}) as { solids?: unknown[]; rotation?: unknown };
  return !p.solids?.length && !p.rotation;
}

const TAKES_SPACE = new Set(['gravity', 'clone3d', 'rotate3d']), WAITS = new Set(['color', 'opacity', ...HOLDS_COLOURS]);
/**
 * Whether a Clone 3D is, for what comes after it, a Clone: Flat, holding no effects, and with nothing next that needs
 * its copies in space (a Gravity, a Transform 3D, another Clone 3D, with only colours before it).
 */
export function isCloneLike(inst: Asking, following: readonly string[]): boolean {
  const p = (inst.params ?? {}) as { flat?: unknown; mode?: unknown };
  if (inst.type !== 'clone3d' || !p.flat || inst.inSpace || p.mode === 'sphere' || inst.children?.some((c) => c.enabled !== false)) return false;
  const next = following.find((type) => !WAITS.has(type));
  return !next || !TAKES_SPACE.has(next);
}
