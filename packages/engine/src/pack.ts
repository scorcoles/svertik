// Turning nodes into plain objects: a node's result baked into an SVG object, a primitive into outlines.

import { bounds, mapPoints, type Geometry, type Shape } from './geometry';
import { buildShape } from './shapes';
import { toSVG } from './render';
import { invert, type Mat } from './matrix';
import { walkNodes, type DocumentResult, type ObjectNode, type SceneNode, type SceneV1 } from './document';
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
