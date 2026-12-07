// Which effect takes the time: while it is on, the engine adds up what each effect's own work costs (by its id).
// For the editor's performance profile; off, it costs one check per effect.
import type { ModifierInstance } from './engine';
import type { SceneNode, SceneV1 } from './scene';

interface Cost { type: string; ms: number; calls: number }
const costs = new Map<string, Cost>();
export const stackProfile = {
  on: false,
  /** Adds the time one run of an effect took. */
  add(id: string, type: string, ms: number): void {
    const cost = costs.get(id);
    if (cost) { cost.ms += ms; cost.calls++; } else costs.set(id, { type, ms, calls: 1 });
  },
};

export function startStackProfile(): void {
  costs.clear();
  stackProfile.on = true;
}

/** An effect's share of a profile: whose it is, its total time (ms) and how many times it ran. */
export interface StackCost { node: string; effect: string; type: string; ms: number; calls: number }

/**
 * Stops measuring and says what each effect cost, the most expensive first: named by its object and its own name
 * (or type). Effects nested in an effector count in the effector; one reused from the frame before costs nothing.
 */
export function stopStackProfile(scene: SceneV1): StackCost[] {
  stackProfile.on = false;
  const owners = new Map<string, { node: string; effect: string }>();
  const visit = (list: SceneNode[]) => {
    for (const node of list) {
      for (const inst of (node.stack ?? []) as ModifierInstance[]) owners.set(inst.id, { node: node.name || node.id, effect: (inst as { name?: string }).name || inst.type });
      if (node.children?.length) visit(node.children);
      if (node.kind === 'group' && node.composition) visit(node.composition.scene.objects);
    }
  };
  visit(scene.objects);
  const out: StackCost[] = [];
  for (const [id, cost] of costs) {
    const owner = owners.get(id);
    out.push({ node: owner?.node ?? '', effect: owner?.effect ?? cost.type, type: cost.type, ms: cost.ms, calls: cost.calls });
  }
  costs.clear();
  return out.sort((a, b) => b.ms - a.ms);
}
