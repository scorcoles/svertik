// Looking at a layer in 3D from the front, from above or from a side while editing: only the canvas sees it so (the
// scene, Play and exports keep the camera's view), to place objects in depth.
import { invert, multiply, type Mat, type NodeInfo, type SceneNode, type SceneV1 } from '@svertik/engine';

export type LookFrom = 'camera' | 'front' | 'top' | 'left' | 'right';

/** How a camera is turned to look so. (A hair short of square: a flat drawing seen on edge still has a frame.) */
const SQUARE = 89.99;
const TURNS: Record<Exclude<LookFrom, 'camera'>, { rotateX: number; rotateY: number }> = {
  front: { rotateX: 0, rotateY: 0 }, top: { rotateX: -SQUARE, rotateY: 0 }, right: { rotateX: 0, rotateY: -SQUARE }, left: { rotateX: 0, rotateY: SQUARE },
};
/** From so far (times the document's longer side) that near and far things are seen at nearly the same size. */
const FAR = 100;

const in3d = (n: SceneNode) => n.kind === 'camera' && (n.transform?.rotateX !== undefined || n.transform?.rotateY !== undefined || n.transform?.perspective !== undefined);

/** Whether something shows in 3D, through a camera: only that may be looked at from another side. */
export function hasSpace(objects: readonly SceneNode[]): boolean {
  return objects.some((n) => n.visible !== false && (in3d(n) || (n.kind === 'group' && !!n.layer && hasSpace(n.children))));
}

/** The scene with its 3D cameras looking from that side, at the same place and as near; itself with `camera`. */
export function lookingFrom(scene: SceneV1, look: LookFrom): SceneV1 {
  if (look === 'camera') return scene;
  const turned = new Set<string>();
  const each = (n: SceneNode): SceneNode => {
    if (in3d(n)) {
      turned.add(n.id);
      const { x = 0, y = 0, scale = 1 } = n.transform!;
      return { ...n, transform: { x, y, scale, rotation: 0, ...TURNS[look], perspective: FAR } } as SceneNode;
    }
    return n.kind === 'group' && n.children.length ? { ...n, children: n.children.map(each) } as SceneNode : n;
  };
  const objects = scene.objects.map(each), held = new Set(['rotation', 'rotateX', 'rotateY', 'perspective', 'focus', 'aperture']);
  const animation = scene.animation && { ...scene.animation, tracks: scene.animation.tracks.filter((track) => !(track.on === 'node' && turned.has(track.node) && held.has(track.param))) };
  return { ...scene, objects, ...(animation ? { animation } : {}) };
}

/** What a move across the canvas (px of the document) is in the layer: x, y and z towards the viewer. */
export function moveFrom(look: LookFrom, dx: number, dy: number): [x: number, y: number, z: number] {
  return look === 'top' ? [dx, 0, dy] : look === 'right' ? [0, dy, -dx] : look === 'left' ? [0, dy, dx] : [dx, dy, 0];
}

/** How large the camera shows an object's surroundings, seen so. */
export function zoomOf(info: NodeInfo | undefined, look: LookFrom): number {
  const back = info?.placed && invert(info.placed.matrix), m: Mat | null = back ? multiply(info!.matrix, back) : null;
  return Math.abs(look === 'left' || look === 'right' ? m?.[3] ?? 1 : m?.[0] ?? 1) || 1;
}
