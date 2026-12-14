// Turning nodes into plain objects: a node's result baked into an SVG object, a primitive into outlines.

import { bounds, mapPoints, type Geometry, type Shape } from './geometry';
import { buildShape } from './shapes';
import { toSVG } from './render';
import { invert, type Mat } from './matrix';
import { walkNodes, type DocumentResult, type GroupNode, type ObjectNode, type SceneNode, type SceneV1, type ShapeNode } from './document';
import { importSVG } from './importer';
import { parseColor, toHex } from './color';
import type { PathContour, PathPoint } from './manual-path';
import type { SubPath, Vec2 } from './geometry';
import type { ModifierInstance } from './engine';

/** Where a node is: its list and position, and the group containing it. */
function locate(list: SceneNode[], id: string, parent: SceneNode | null = null): { list: SceneNode[]; index: number; parent: SceneNode | null } | null {
  for (let i = 0; i < list.length; i++) {
    const n = list[i]!;
    if (n.id === id) return { list, index: i, parent };
    if (n.children?.length) {
      const found = locate(n.children, id, n);
      if (found) return found;
    }
  }
  return null;
}

/** The ids of a node and everything under it (children and effects). */
function idsOf(node: SceneNode): Set<string> {
  const out = new Set<string>();
  const mods = (list: ModifierInstance[]) => list.forEach((m) => (out.add(m.id), mods(m.children ?? [])));
  for (const { node: n } of walkNodes([node])) {
    out.add(n.id);
    mods(n.stack);
  }
  return out;
}

const apply = (geo: Geometry, m: Mat): Geometry => mapPoints(geo, ([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/**
 * Bakes node `id` into an object that only draws the result `doc` gives (the evaluation of this same scene): the
 * SVG of its shapes, in the same place, with its id. Its effects, what is inside it and what animated it or made it
 * react are gone (its filters too: they are not shapes). Returns the new node, or null.
 */
export function bakeNode(scene: SceneV1, id: string, doc: DocumentResult): ObjectNode | null {
  const at = locate(scene.objects, id);
  const world = doc.geometryOf(id);
  if (!at || !world) return null;
  const node = at.list[at.index]!;
  // In the parent's coordinates (inside a group, the group's).
  const parentWorld = at.parent ? doc.nodes.get(at.parent.id)?.matrix : null;
  const local = parentWorld ? apply(world, invert(parentWorld)) : world;
  const geometry: Geometry = clone({ viewBox: local.viewBox, shapes: local.shapes.map(({ node: _n, wrap: _w, ...s }) => s) });
  if (!geometry.shapes.length) return null;
  const b = bounds(geometry);
  const ids = idsOf(node);
  const anim = scene.animation;
  if (anim) anim.tracks = anim.tracks.filter((t) => !ids.has(t.node));
  if (scene.interactions) scene.interactions = scene.interactions.filter((x) => !ids.has(x.node) && !ids.has(x.target.node));
  const baked: ObjectNode = {
    kind: 'object',
    id: node.id,
    name: node.name,
    source: toSVG({ ...geometry, viewBox: [b.x, b.y, b.width || 1, b.height || 1] }, { precision: 3 }),
    stack: [],
    // An object puts the centre of its source at (x, y): so it stays exactly where it was.
    transform: { x: b.x + b.width / 2, y: b.y + b.height / 2 },
    ...(node.opacity !== undefined ? { opacity: node.opacity } : {}),
    ...(node.blend ? { blend: node.blend } : {}),
    ...(node.visible === false ? { visible: false } : {}),
  };
  at.list[at.index] = baked;
  return baked;
}

/**
 * Turns a primitive (a text, a star…) into an object made of paths: the SVG of its shape, in the same
 * place, with its id, its effect stack, its placement and its look. Each piece (each letter) is a separate path.
 * What animated the shape's parameters (the size, the text itself…) has nothing left to apply to and is removed.
 * Returns how many tracks or interactions were removed, or null if the node is not a primitive.
 */
export function outlineNode(scene: SceneV1, id: string): { removed: number } | null {
  const at = locate(scene.objects, id);
  const node = at?.list[at.index];
  if (!at || !node || node.kind !== 'shape') return null;
  const geo = buildShape(node.shape, node.params);
  if (!geo.shapes.length) return null;
  const b = bounds(geo);
  const source = toSVG({ viewBox: [b.x, b.y, b.width || 1, b.height || 1], shapes: geo.shapes.map(({ clone: _c, word: _w, line: _l, ...s }) => s as Shape) });
  const { shape: _s, params: _p, kind: _k, ...rest } = node;
  at.list[at.index] = { ...rest, kind: 'object', source } as ObjectNode;
  let removed = 0;
  const anim = scene.animation;
  if (anim) {
    const keep = anim.tracks.filter((t) => !(t.node === id && t.on === 'shape'));
    removed += anim.tracks.length - keep.length;
    anim.tracks = keep;
  }
  if (scene.interactions) {
    const keep = scene.interactions.filter((x) => !(x.target.node === id && x.target.on === 'shape'));
    removed += scene.interactions.length - keep.length;
    scene.interactions = keep;
  }
  return { removed };
}

/** Why a shape of an SVG can't be a Path: a picture, a pattern, or holes by the even-odd rule. */
function unconvertible(shape: Shape): string | null {
  if (shape.image || shape.imageFill) return 'picture';
  const fill = shape.style.fill ?? '';
  if (/^url\(/.test(fill) && !shape.gradients?.some((g) => fill.includes(`#${g.id})`))) return 'pattern';
  if (shape.style['fill-rule'] === 'evenodd' && fill !== 'none' && shape.subpaths.filter((sp) => sp.closed).length > 1) return 'even-odd';
  return null;
}

/** A subpath as a Path's contour, about `c`: each point with the handles of the curves on either side. */
function contourOf(sp: SubPath, c: Vec2): PathContour {
  const at = (p: Vec2): Vec2 => [p[0] - c[0], p[1] - c[1]];
  const rel = (h: Vec2, p: Vec2): Vec2 => [h[0] - p[0], h[1] - p[1]];
  const points: PathPoint[] = [{ point: at(sp.start), in: [0, 0], out: [0, 0], mode: 'free' }];
  let last = sp.start;
  sp.segs.forEach((seg, i) => {
    points[points.length - 1]!.out = rel(seg.c1, last);
    const end = i === sp.segs.length - 1 && sp.closed && Math.hypot(seg.p[0] - sp.start[0], seg.p[1] - sp.start[1]) < 1e-6;
    // (A closed path's last curve back to its start: its handle goes on the first point.)
    if (end) points[0]!.in = rel(seg.c2, sp.start);
    else points.push({ point: at(seg.p), in: rel(seg.c2, seg.p), out: [0, 0], mode: 'free' });
    last = seg.p;
  });
  for (const p of points) if (!p.in[0] && !p.in[1] && !p.out[0] && !p.out[1]) p.mode = 'corner';
  return { closed: sp.closed, points };
}

const num = (v: string | undefined, d: number) => { const n = Number.parseFloat(v ?? ''); return Number.isFinite(n) ? n : d; };

/** A shape's paint as a Path's style values (opacity in the colour's alpha). */
function styleOf(shape: Shape): Record<string, unknown> {
  const st = shape.style, opacity = num(st.opacity, 1);
  const paint = (value: string | undefined, alpha: number): unknown => {
    const ref = /^url\(#([^)]+)\)$/.exec((value ?? '').trim());
    if (ref) {
      const g = shape.gradients?.find((x) => x.id === ref[1]);
      if (g) { const { id: _id, ...rest } = g; return { ...rest, stops: g.stops.map((s) => ({ ...s, opacity: (s.opacity ?? 1) * alpha })) }; }
    }
    const c = parseColor(value ?? '#000000');
    return c ? toHex([c[0], c[1], c[2], c[3] * alpha]) : '#000000';
  };
  const out: Record<string, unknown> = {};
  const fill = st.fill ?? '#000000';
  out.fill = fill !== 'none' && fill !== 'transparent';
  if (out.fill) out.fillColor = paint(fill, num(st['fill-opacity'], 1) * opacity);
  const stroke = st.stroke;
  out.stroke = !!stroke && stroke !== 'none' && stroke !== 'transparent';
  if (out.stroke) {
    out.strokeColor = paint(stroke, num(st['stroke-opacity'], 1) * opacity);
    out.strokeWidth = num(st['stroke-width'], 1);
    out.strokeJoin = ['miter', 'round', 'bevel'].includes(st['stroke-linejoin'] ?? '') ? st['stroke-linejoin'] : 'miter';
    out.strokeCap = ['butt', 'round', 'square'].includes(st['stroke-linecap'] ?? '') ? st['stroke-linecap'] : 'butt';
    const dashes = (st['stroke-dasharray'] ?? '').split(/[\s,]+/).map(Number).filter((v) => Number.isFinite(v) && v > 0);
    if (dashes.length) { out.dash = dashes[0]; out.gap = dashes[1] ?? dashes[0]; out.dashOffset = num(st['stroke-dashoffset'], 0); }
    if (st['paint-order']?.startsWith('stroke')) out.behind = true;
  }
  return out;
}

/**
 * An imported SVG (an object) as svertik Paths: one Path per shape, with its outline, fill, stroke (width, join,
 * cap, dashes), gradients and opacity as the Path's own values, where the object was; several in a group that
 * keeps the object's place, effects and animation. Null when it can't be: an empty SVG, or a shape that is a
 * picture, a pattern or has holes by the even-odd rule (`reason` says which).
 */
export function objectToPaths(scene: SceneV1, id: string, newId: () => string): { converted: number } | { reason: string } | null {
  const at = locate(scene.objects, id);
  const node = at?.list[at.index];
  if (!at || !node || node.kind !== 'object') return null;
  let geo: Geometry;
  try { geo = importSVG(node.source); } catch { return null; }
  if (!geo.shapes.length) return null;
  for (const shape of geo.shapes) { const why = unconvertible(shape); if (why) return { reason: why }; }
  // The object puts its source's centre at its position: the Paths are drawn about that centre.
  const b = bounds(geo), c: Vec2 = [b.x + b.width / 2, b.y + b.height / 2];
  const pathOf = (shape: Shape): Record<string, unknown> => ({ contours: shape.subpaths.filter((sp) => sp.segs.length).map((sp) => contourOf(sp, c)), ...styleOf(shape) });
  const { source: _source, href: _href, kind: _kind, ...rest } = node as ObjectNode & { href?: string };
  if (geo.shapes.length === 1) {
    at.list[at.index] = { ...rest, kind: 'shape', shape: 'path', params: pathOf(geo.shapes[0]!) } as ShapeNode;
    return { converted: 1 };
  }
  const base = node.name.replace(/\.svg$/i, '');
  // The first child in a group is the one in front: the SVG's last shape (on top) goes first.
  const children = geo.shapes.map((shape, i): ShapeNode => ({ kind: 'shape', id: newId(), name: `${base} ${i + 1}`, shape: 'path', params: pathOf(shape), stack: [] } as ShapeNode)).reverse();
  at.list[at.index] = { ...rest, kind: 'group', children } as GroupNode;
  return { converted: children.length };
}
