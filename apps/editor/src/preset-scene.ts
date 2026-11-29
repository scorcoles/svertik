import { onlyFor, type SceneNode, type SceneV1 } from '@svertik/engine';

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
  return { ...scoped, document: null, background: undefined, objects: [node, ...dependencies] };
}
