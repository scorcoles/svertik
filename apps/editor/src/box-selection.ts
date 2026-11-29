import type { Bounds, SceneNode } from '@svertik/engine';

/** Whole visible objects inside a marquee; groups are selected as one object. */
export function boxSelection(objects: SceneNode[], box: Bounds, boundsOf: (id: string) => Bounds | undefined, locked: (id: string) => boolean): string[] {
  return objects.filter(node => {
    if (node.visible === false || node.kind === 'effector' || locked(node.id)) return false;
    const b = boundsOf(node.id);
    return b && b.width + b.height > 0 && b.x >= box.x && b.y >= box.y
      && b.x + b.width <= box.x + box.width && b.y + b.height <= box.y + box.height;
  }).map(node => node.id);
}
