// A compound path (one Path with several contours) taken apart: a Path per figure.

import { flatten, outlineBox, type Vec2 } from './geometry';
import { isPathContours, manualPathParts, parsePathPointParam, type PathContour } from './manual-path';
import { objectToPaths } from './pack';
import { walkNodes, type GroupNode, type ObjectNode, type SceneNode, type SceneV1, type ShapeNode } from './document';
import type { Mat } from './matrix';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** How many times a closed outline goes around a point, with its sign. */
function winding(poly: Vec2[], [x, y]: Vec2): number {
  let w = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j]!, [bx, by] = poly[i]!;
    if (ay > y === by > y || x >= ((bx - ax) * (y - ay)) / (by - ay) + ax) continue;
    w += by > ay ? 1 : -1;
  }
  return w;
}
function signedArea(poly: Vec2[]): number {
  let s = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) s += poly[j]![0] * poly[i]![1] - poly[i]![0] * poly[j]![1];
  return s / 2;
}

/**
 * The figures of a compound path: its contours in lists, each an outline with the holes cut in it (by the nonzero
 * rule, the one a Path is filled with). What lies inside a hole is a figure of its own, and so is an open contour.
 */
export function figuresOf(contours: PathContour[]): PathContour[][] {
  const rings = contours.filter((c) => c.points.length >= 2).map((contour) => {
    const poly = contour.closed ? flatten(manualPathParts([contour])[0]!, 8) : [];
    return { contour, poly, area: signedArea(poly) };
  });
  const figures = new Map<number, PathContour[]>();
  const holes: [hole: number, owner: number][] = [];
  rings.forEach((ring, i) => {
    if (ring.area) {
      // Seen from a few points of it (it may touch or cross another): is it painted around it, and not within?
      const n = ring.poly.length, at = [0, 1, 2, 3, 4].map((k) => ring.poly[Math.floor((k * n) / 5)]!);
      const cuts = at.filter((q) => {
        const around = rings.reduce((w, r, j) => (j === i || !r.area ? w : w + winding(r.poly, q)), 0);
        return around !== 0 && around + Math.sign(ring.area) === 0;
      });
      if (cuts.length > at.length / 2) {
        // Its figure: the smallest outline around it that turns the other way.
        let owner = -1;
        rings.forEach((r, j) => {
          if (j === i || Math.sign(r.area) !== -Math.sign(ring.area) || !winding(r.poly, cuts[0]!)) return;
          if (owner < 0 || Math.abs(r.area) < Math.abs(rings[owner]!.area)) owner = j;
        });
        if (owner >= 0) return void holes.push([i, owner]);
      }
    }
    figures.set(i, [ring.contour]);
  });
  for (const [i, owner] of holes) {
    const figure = figures.get(owner);
    if (figure) figure.push(rings[i]!.contour);
    else figures.set(i, [rings[i]!.contour]);
  }
  return [...figures.values()];
}

type Box = readonly [number, number, number, number];
const boxOf = (contours: PathContour[]): Box => outlineBox(manualPathParts(contours));

/** A paint of the whole as one of its figures takes it: a gradient goes on across them all as it did. */
function paintOn(value: unknown, whole: Box, own: Box, c: Vec2): unknown {
  if (!value || typeof value !== 'object' || !('stops' in value)) return clone(value);
  const g = clone(value) as Record<string, unknown>;
  const text = typeof g.gradientTransform === 'string' ? ` ${g.gradientTransform}` : '';
  // In the drawing's own units: they move as the figure does (it is drawn about its centre).
  if (g.gradientUnits === 'userSpaceOnUse') return { ...g, gradientTransform: `translate(${-c[0]} ${-c[1]})${text}` };
  const w = whole[2] - whole[0], h = whole[3] - whole[1], ow = own[2] - own[0], oh = own[3] - own[1];
  if (!(w > 0 && h > 0 && ow > 0 && oh > 0)) return g;
  // From fractions of the whole's box to fractions of the figure's.
  const sx = w / ow, sy = h / oh, tx = (whole[0] - own[0]) / ow, ty = (whole[1] - own[1]) / oh;
  if (g.kind === 'linear' && !text && !g.matrix) {
    // Still a plain linear gradient there: the line whose even steps fall where they fell.
    const n = (k: string, d: number) => (typeof g[k] === 'number' ? (g[k] as number) : d);
    const x1 = n('x1', 0), y1 = n('y1', 0), dx = n('x2', 1) - x1, dy = n('y2', 0) - y1, len = dx * dx + dy * dy;
    if (!len) return g;
    const gx = dx / len / sx, gy = dy / len / sy, k = gx * gx + gy * gy;
    const ax = sx * x1 + tx, ay = sy * y1 + ty;
    return { ...g, x1: ax, y1: ay, x2: ax + gx / k, y2: ay + gy / k };
  }
  const m: Mat = [sx, 0, 0, sy, tx, ty];
  return { ...g, matrix: m, gradientTransform: `matrix(${m.join(' ')})${text}` };
}

/** A Path's figures as Paths, in the order they are drawn, each about its own centre where it was; null if it is one. */
function pathFigures(node: SceneNode, newId: () => string): { node: ShapeNode; centre: Vec2; ids: Set<string> }[] | null {
  if (node.kind !== 'shape' || node.shape !== 'path' || !isPathContours(node.params?.contours)) return null;
  const { contours, ...look } = node.params as { contours: PathContour[] } & Record<string, unknown>;
  const figures = figuresOf(contours);
  if (figures.length < 2) return null;
  const whole = boxOf(contours);
  return figures.map((own, i) => {
    const box = boxOf(own), c: Vec2 = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
    const params: Record<string, unknown> = {
      contours: own.map((k) => ({ ...clone(k), points: clone(k.points).map((p) => ({ ...p, point: [p.point[0] - c[0], p.point[1] - c[1]] as Vec2 })) })),
    };
    for (const [key, value] of Object.entries(look)) params[key] = paintOn(value, whole, box, c);
    return {
      node: { kind: 'shape', id: newId(), name: `${node.name} ${i + 1}`, shape: 'path', params, stack: [], transform: { x: c[0], y: c[1] } } as ShapeNode,
      centre: c,
      ids: new Set(own.flatMap((k) => k.points.flatMap((p) => (p.id ? [p.id] : [])))),
    };
  });
}

/**
 * Takes a compound path apart: node `id`, a Path with several contours (or an imported SVG, converted to Paths
 * first), becomes a group with the same id, place, effects and animation, holding a Path per figure (an outline with
 * its holes), each with the whole's look and about its own centre. It draws the same; what acts on each object of a
 * group (Gravity, Physics…) or on each element now has them apart. The animation of its points and of its look goes
 * on in the figures. Returns how many figures there are (1: nothing to take apart, the scene as it was), or why an SVG can't be; null for
 * any other node.
 */
export function separateShapes(scene: SceneV1, id: string, newId: () => string): { figures: number } | { reason: string } | null {
  let list: SceneNode[] | null = scene.objects.some((n) => n.id === id) ? scene.objects : null;
  if (!list) for (const { node } of walkNodes(scene.objects)) if (node.children?.some((n) => n.id === id)) { list = node.children; break; }
  if (!list) return null;
  const index = list.findIndex((n) => n.id === id);
  let node = list[index]!;
  if (node.kind === 'object') {
    // (Apart from the scene: it stays as it was if there is nothing to separate.)
    const alone = { version: 1, objects: [clone(node) as ObjectNode] } as SceneV1;
    const r = objectToPaths(alone, id, newId);
    if (!r || 'reason' in r) return r;
    node = alone.objects[0]!;
  }
  const { kind: _k, shape: _s, params: _p, children: _c, ...rest } = node as ShapeNode & { children?: SceneNode[] };
  if (node.kind === 'group') {
    // An SVG of several shapes: each taken apart in its place among the others.
    const children = node.children.flatMap((child) => pathFigures(child, newId)?.map((f) => f.node).reverse() ?? [child]);
    list[index] = { ...rest, kind: 'group', children } as GroupNode;
    return { figures: children.length };
  }
  if (node.kind !== 'shape' || node.shape !== 'path') return null;
  const figures = pathFigures(node, newId);
  if (!figures) return { figures: 1 };
  // A Path turns and scales about its origin, a group about the middle of its box: the pivot that keeps it so.
  const [x0, y0, x1, y1] = boxOf((node.params as { contours: PathContour[] }).contours);
  const pivot: [number, number] = [x1 > x0 ? -x0 / (x1 - x0) : 0.5, y1 > y0 ? -y0 / (y1 - y0) : 0.5];
  if (!rest.transform?.pivot && (Math.abs(pivot[0] - 0.5) > 1e-6 || Math.abs(pivot[1] - 0.5) > 1e-6)) rest.transform = { ...rest.transform, pivot };
  // The first child in a group is the one in front: the last contour drawn goes first.
  list[index] = { ...rest, kind: 'group', children: figures.map((f) => f.node).reverse() } as GroupNode;
  const anim = scene.animation;
  if (anim) anim.tracks = anim.tracks.flatMap((track) => {
    if (track.node !== id || track.on !== 'shape') return [track];
    const point = parsePathPointParam(track.param);
    if (!point) return figures.map((f, i) => ({ ...clone(track), id: i ? newId() : track.id, node: f.node.id }));
    // A point's: in the figure that has it, from that figure's centre.
    const owner = figures.find((f) => f.ids.has(point.id));
    if (!owner) return [];
    const keys = point.field !== 'point' ? track.keys : track.keys.map((k) => (Array.isArray(k.value) ? { ...k, value: [Number(k.value[0]) - owner.centre[0], Number(k.value[1]) - owner.centre[1]] as Vec2 } : k));
    return [{ ...track, node: owner.node.id, keys }];
  });
  if (scene.interactions) scene.interactions = scene.interactions.flatMap((x) => (x.target.node !== id || x.target.on !== 'shape' ? [x]
    : figures.map((f, i) => ({ ...clone(x), ...(i && 'id' in x ? { id: newId() } : {}), target: { ...clone(x.target), node: f.node.id } }))));
  return { figures: figures.length };
}
