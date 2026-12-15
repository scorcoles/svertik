import { onlyFor, type ModifierInstance, type SceneNode, type SceneV1 } from '@svertik/engine';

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
  return { ...scoped, document: null, background: undefined, objects: [node, ...dependencies].map(lighter) };
}

/** Copies a thumbnail draws of an object at most: the canvas's GPU draws tens of thousands, a page of SVG paths can't. */
export const THUMB_COPIES = 400;

/** The object with fewer copies in its Clones (and in those of what it holds), in the same proportions. */
function lighter(node: SceneNode): SceneNode {
  let left = THUMB_COPIES;
  const most = (value: unknown, limit: number): unknown => {
    if (typeof value === 'number') return Math.min(value, limit);
    const formula = value as { $expr?: string; fallback?: number } | null | undefined;
    return typeof formula?.$expr === 'string' ? { ...formula, $expr: `min(${limit}, ${formula.$expr})`, fallback: Math.min(formula.fallback ?? limit, limit) } : value;
  };
  const size = (value: unknown, other: number): number => typeof value === 'number' ? value : value === undefined ? other : Infinity;
  const stack = (node.stack ?? []).map((inst): ModifierInstance => {
    if (inst.type !== 'clone' || inst.enabled === false) return inst;
    const p = (inst.params ?? {}) as Record<string, unknown>;
    const limit = left;
    if ((p.mode ?? 'grid') === 'grid') {
      const columns = size(p.columns, 1), rows = size(p.rows, 1);
      if (columns * rows <= limit) { left = Math.max(1, Math.floor(limit / Math.max(1, columns * rows))); return inst; }
      left = 1;
      // (Both as much fewer; a side that is short, or a formula, keeps to its part.)
      const even = Math.sqrt(limit), wide = Number.isFinite(columns * rows) ? Math.sqrt(limit / (columns * rows)) : 0;
      const c = Math.max(1, Math.floor(Math.min(limit, wide ? columns * wide : Math.min(columns, even)))), r = Math.max(1, Math.floor(Math.min(limit / c, wide ? rows * wide : Math.min(rows, even))));
      return { ...inst, params: { ...p, columns: most(p.columns, c), rows: most(p.rows, r) } } as ModifierInstance;
    }
    const rings = Math.max(1, p.mode === 'radial' ? Math.min(size(p.rings, 1), limit) : 1), count = size(p.count, 1);
    const each = Math.max(1, Math.floor(limit / rings));
    left = Math.max(1, Math.floor(limit / (Math.min(count, each) * rings)));
    return count <= each ? inst : { ...inst, params: { ...p, count: most(p.count, each) } } as ModifierInstance;
  });
  return { ...node, ...(node.stack ? { stack } : {}), ...(node.children ? { children: node.children.map(lighter) } : {}) } as SceneNode;
}
