import { builtins, onlyFor, shapeRegistry, walkNodes, type ModifierInstance, type SceneNode, type SceneV1 } from '@svertik/engine';

const cloneParams = Object.fromEntries(builtins.filter((d) => d.type === 'clone' || d.type === 'clone3d').map((d) => [d.type, d.params as Record<string, unknown>]));

/** Keep referenced masters available while drawing only the detached preview object. */
export function presetScene(scene: SceneV1, node: SceneNode): SceneV1 {
  const scoped = onlyFor(scene, node.id);
  const detach = (nodes: SceneNode[]): SceneNode[] => nodes.filter(n => n.id !== node.id).map(n => ({
    ...n,
    ...(n.children ? { children: detach(n.children) } : {}),
  } as SceneNode));
  const dependencies = detach(scoped.objects).map(n => ({
    ...n, visible: n.kind === 'effector' ? n.visible : false,
    ...(n.kind === 'group' && n.layer ? { layer: false } : {}),
  } as SceneNode));
  const objects = [node, ...dependencies], most = copiesOf(objects);
  return { ...scoped, document: null, background: undefined, objects: objects.map((one) => lighter(one, most)) };
}

/** Copies a thumbnail draws of an object at most: the canvas's GPU draws tens of thousands, a page of SVG paths can't. */
export const THUMB_COPIES = 400;
/** …of a drawing that something reworks outline by outline (Crack, Voronoi, Boolean…), whose cost grows faster than the copies… */
export const THUMB_COPIES_REWORKED = 16;
/** …and of a solid, each copy hundreds of faces. */
export const THUMB_COPIES_SOLID = 27;

const SOLID_MAKERS = new Set(['extrude', 'revolve', 'polyhedron', 'inflate', 'mesh']);
/** Effects that only place, move, bend or colour what there is: they cost the same for each copy. */
const PLAIN = new Set([
  'clone', 'clone3d', 'transform', 'rotate3d', 'arrange', 'randomseed', 'opacity', 'color', 'tint', 'gradient', 'paint', 'texture', 'relief', 'imagefill', 'material',
  'noise', 'wave', 'ripple', 'twist', 'bend', 'spherize', 'taper', 'shear', 'cylinder', 'perspective', 'compress', 'fold',
  'each', 'step', 'range', 'field', 'stagger', 'oscillate', 'wiggle', 'pulse', 'shake',
]);

/** Whether any of these objects is a solid: a 3D shape, or a drawing an effect makes one of. */
export const hasSolid = (nodes: readonly SceneNode[]): boolean => [...walkNodes(nodes as SceneNode[])].some(({ node }) =>
  (node.kind === 'shape' && !!shapeRegistry.get(node.shape)?.solid) || (node.stack ?? []).some((m) => m.enabled !== false && SOLID_MAKERS.has(m.type)));

function copiesOf(nodes: readonly SceneNode[]): number {
  if (hasSolid(nodes)) return THUMB_COPIES_SOLID;
  const plain = (list: readonly ModifierInstance[] = []): boolean => list.every((m) => m.enabled === false || (PLAIN.has(m.type) && plain(m.children)));
  // (A Fractal makes thousands of each copy.)
  if ([...walkNodes(nodes as SceneNode[])].some(({ node }) => (node.stack ?? []).some((m) => m.type === 'fractal' && m.enabled !== false))) return 1;
  return [...walkNodes(nodes as SceneNode[])].every(({ node }) => plain(node.stack)) ? THUMB_COPIES : THUMB_COPIES_REWORKED;
}

/** The object with fewer copies in its Clones, flat or 3D (and in those of what it holds), in the same proportions. */
function lighter(node: SceneNode, copies: number): SceneNode {
  let left = copies;
  const most = (value: unknown, limit: number): unknown => {
    if (typeof value === 'number') return Math.min(value, limit);
    const formula = value as { $expr?: string; fallback?: number } | null | undefined;
    return typeof formula?.$expr === 'string' ? { ...formula, $expr: `min(${limit}, ${formula.$expr})`, fallback: Math.min(formula.fallback ?? limit, limit) } : value;
  };
  const defaults = (type: string, name: string): number => {
    const value = (cloneParams[type]?.[name] as { default?: unknown } | undefined)?.default;
    return typeof value === 'number' ? value : 1;
  };
  const stack = (node.stack ?? []).map((inst): ModifierInstance => {
    if ((inst.type !== 'clone' && inst.type !== 'clone3d') || inst.enabled === false) return inst;
    const p = (inst.params ?? {}) as Record<string, unknown>;
    const size = (name: string): number => { const value = p[name]; return typeof value === 'number' ? value : value === undefined ? defaults(inst.type, name) : Infinity; };
    const limit = left;
    if ((p.mode ?? 'grid') === 'grid') {
      const sides = inst.type === 'clone3d' ? ['columns', 'rows', 'layers'] : ['columns', 'rows'], sizes = sides.map(size), all = sizes.reduce((a, b) => a * b, 1);
      if (all <= limit) { left = Math.max(1, Math.floor(limit / Math.max(1, all))); return inst; }
      left = 1;
      // (All as much fewer; a side that is short, or a formula, keeps to its part.)
      const even = limit ** (1 / sides.length), part = Number.isFinite(all) ? (limit / all) ** (1 / sides.length) : 0;
      let room = limit;
      const fewer = Object.fromEntries(sides.map((name, i) => {
        // (1e-9: a cube root a hair under a whole number.)
        const n = Math.max(1, Math.floor(Math.min(room, part ? sizes[i]! * part : Math.min(sizes[i]!, even)) + 1e-9));
        room /= n;
        return [name, most(p[name] ?? sizes[i], n)];
      }));
      return { ...inst, params: { ...p, ...fewer } } as ModifierInstance;
    }
    const rings = Math.max(1, p.mode === 'radial' ? Math.min(size('rings'), limit) : 1), count = size('count');
    const each = Math.max(1, Math.floor(limit / rings));
    left = Math.max(1, Math.floor(limit / (Math.min(count, each) * rings)));
    return count <= each ? inst : { ...inst, params: { ...p, count: most(p.count ?? count, each) } } as ModifierInstance;
  });
  return { ...node, ...(node.stack ? { stack } : {}), ...(node.children ? { children: node.children.map((one) => lighter(one, copies)) } : {}) } as SceneNode;
}
