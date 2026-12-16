// What an Intersection or an Overlap acts with, written out before the scene is evaluated: the objects above or below
// its own become a plain list of ids (so what depends on what is known as for any reference), and what acts on those
// objects (Intersection › Moves: Others or Both, Overlap always) goes as its other half to the stack of each.
import type { ModifierInstance } from './engine';
import type { SceneNode, SceneV1 } from './scene';

/** Whether one of its effects hides it, so only what it does to others is seen (Hide self). */
export const hidesSelf = (node: SceneNode): boolean => !!node.stack?.some((inst) => isOn(inst) && !inst.linked?.half && inst.params?.hide === true && reaches(inst));
const draws = (node: SceneNode) => node.visible !== false && !hidesSelf(node) && node.kind !== 'effector' && node.kind !== 'camera';
/** The objects there are to cross among these nodes, front first: a layer stands for what it holds. */
const crossable = (nodes: readonly SceneNode[]): string[] =>
  nodes.filter(draws).flatMap((node) => (node.kind === 'group' && node.layer ? crossable(node.children ?? []) : [node.id]));
const isOn = (inst: ModifierInstance) => inst.enabled !== false && (inst.type === 'intersection' || inst.type === 'overlap');
/** Whether it acts on the other objects. */
const reaches = (inst: ModifierInstance) => inst.type === 'overlap' || inst.params?.moves === 'others' || inst.params?.moves === 'both';

/** The id of the other half of one of these effects, on the object it is linked to. */
export const linkId = (owner: string, effect: string): string => `link:${owner}:${effect}`;

function reachingOf(stack: readonly ModifierInstance[] | undefined): ModifierInstance[] {
  return (stack ?? []).filter((inst) => isOn(inst) && !inst.linked);
}

/** The scene with every Intersection's and Overlap's objects written out; the same scene when there is none. */
export function withNeighbours(scene: SceneV1): SceneV1 {
  const listed = new Map<string, string[]>(), links = new Map<string, ModifierInstance[]>();
  // `above` and `below`: what is drawn in front of and behind these nodes.
  const visit = (nodes: readonly SceneNode[], above: string[], below: string[]) => {
    nodes.forEach((node, i) => {
      const inner = node.kind === 'group' && node.children?.length;
      const own = reachingOf(node.stack);
      if (!inner && !own.length) return;
      const over = [...above, ...crossable(nodes.slice(0, i))], under = [...crossable(nodes.slice(i + 1)), ...below];
      for (const inst of own) {
        const how = inst.params?.with ?? (inst.type === 'overlap' ? 'below' : 'any');
        const ids = how === 'above' ? over : how === 'below' ? under : how === 'any' ? [...over, ...under] : how === 'objects' && Array.isArray(inst.params?.objects) ? (inst.params.objects as string[]).filter((id) => id !== node.id) : [];
        listed.set(`${node.id}/${inst.id}`, ids);
        if (reaches(inst)) for (const id of ids) {
          const half = { ...inst, id: linkId(node.id, inst.id), params: { ...inst.params, ...(inst.type === 'intersection' ? { moves: 'this' } : {}), objects: [] }, linked: { owner: node.id, effect: inst.id, half: true } } as ModifierInstance;
          links.set(id, [...(links.get(id) ?? []), half]);
        }
      }
      // (A composition is a scene of its own: nothing outside it is above or below what it holds.)
      if (inner) visit(node.children!, node.composition ? [] : over, node.composition ? [] : under);
    });
  };
  visit(scene.objects, [], []);
  if (!listed.size) return scene;
  const write = (nodes: readonly SceneNode[]): SceneNode[] => nodes.map((node) => {
    const children = node.children?.length ? write(node.children) : node.children;
    const more = links.get(node.id);
    const changed = reachingOf(node.stack).some((inst) => listed.has(`${node.id}/${inst.id}`));
    if (!more && !changed && (!children || children.every((c, i) => c === node.children![i]))) return node;
    const stack = changed ? node.stack.map((inst) => { const ids = isOn(inst) ? listed.get(`${node.id}/${inst.id}`) : undefined; return ids ? { ...inst, params: { ...inst.params, objects: ids }, linked: { owner: node.id, effect: inst.id } } : inst; }) : node.stack;
    return { ...node, ...(children ? { children } : {}), stack: more ? [...(stack ?? []), ...more] : stack } as SceneNode;
  });
  return { ...scene, objects: write(scene.objects) };
}
