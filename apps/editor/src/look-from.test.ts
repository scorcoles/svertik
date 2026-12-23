import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '@svertik/engine';
import { align } from './arrange';
import { hasSpace, lookingFrom, moveFrom, zoomOf, type LookFrom } from './look-from';

const at = (t: object) => ({ x: 0, y: 0, scale: 1, rotation: 0, ...t });
const scene = (ball: object, camera: object = { rotateX: 20, rotateY: 35, perspective: 3 }) => ({ version: 1, document: { width: 1000, height: 600 }, objects: [
  { kind: 'camera', id: 'cam', name: 'cam', stack: [], transform: at(camera) },
  { kind: 'group', id: 'g', name: 'g', stack: [], transform: at({ scale: 2 }), children: [
    { kind: 'shape', id: 'ball', name: 'ball', shape: 'sphere', params: { radius: 20, fill: true }, stack: [], transform: at(ball) },
    // (Around it, so the group keeps the centre it grows from.)
    { kind: 'shape', id: 'field', name: 'field', shape: 'rectangle', params: { width: 800, height: 800, fill: true }, stack: [], transform: at({}) }] },
] }) as unknown as SceneV1;
const engine = createEngine(builtins);
const seen = (s: SceneV1, look: LookFrom) => engine.evaluateDocument(lookingFrom(s, look)).nodes.get('ball')!;
const middle = (s: SceneV1, look: LookFrom) => { const b = seen(s, look).box; return [b.x + b.width / 2, b.y + b.height / 2]; };

describe('Looking from a side', () => {
  it('shows where things are in depth: from above and from both sides', () => {
    const s = scene({ x: 50, y: -40, z: 120 });
    for (const [look, x, y] of [['front', 100, -80], ['top', 100, 120], ['right', -120, -80], ['left', 120, -80]] as const) {
      const [mx, my] = middle(s, look);
      expect(Math.abs(mx! - x), look).toBeLessThan(2); expect(Math.abs(my! - y), look).toBeLessThan(2);
    }
  });
  it('moves what is dragged as far as the pointer, a zoomed camera and a group included', () => {
    for (const look of ['front', 'top', 'right', 'left'] as const) {
      const camera = { rotateX: 20, scale: 0.5 }, was = seen(scene({ z: 10 }, camera), look), from = middle(scene({ z: 10 }, camera), look);
      const zoom = zoomOf(was, look), [x, y, z] = moveFrom(look, 60 / zoom, 30 / zoom);
      const to = middle(scene({ x: x / 2, y: y / 2, z: 10 + z }, camera), look);
      expect(zoom).toBeCloseTo(2, 1);
      expect(Math.abs(to[0]! - from[0]! - 60), look).toBeLessThan(1); expect(Math.abs(to[1]! - from[1]! - 30), look).toBeLessThan(1);
    }
  });
  it('aligns in depth: from above, the middles end where they were asked to', () => {
    const s = scene({ x: -60, z: 90 }), nodes = engine.evaluateDocument(lookingFrom(s, 'top')).nodes;
    const [ball] = align(['ball', 'field'].map((id) => ({ id, box: nodes.get(id)!.box })), 'vcenter');
    const zoom = zoomOf(nodes.get('ball'), 'top'), z = 90 + moveFrom('top', ball!.dx / zoom, ball!.dy / zoom)[2];
    const there = engine.evaluateDocument(lookingFrom(scene({ x: -60, z }), 'top')).nodes.get('ball')!.box;
    expect(Math.abs(there.y + there.height / 2 - (nodes.get('ball')!.box.y + nodes.get('ball')!.box.height / 2 + ball!.dy))).toBeLessThan(0.5);
  });
  it('leaves the scene as it is, and only asks for what is in 3D', () => {
    const s = scene({}), text = JSON.stringify(s);
    lookingFrom(s, 'top');
    expect(JSON.stringify(s)).toBe(text);
    expect(lookingFrom(s, 'camera')).toBe(s);
    expect(hasSpace(s.objects)).toBe(true);
    expect(hasSpace(scene({}, {}).objects)).toBe(false);
  });
  it("does not let the camera's own animation turn it", () => {
    const s = { ...scene({}), animation: { duration: 2, loop: true, fps: 30, tracks: [{ on: 'node', node: 'cam', param: 'rotateY', keys: [] }, { on: 'node', node: 'ball', param: 'z', keys: [] }] } } as unknown as SceneV1;
    expect(lookingFrom(s, 'top').animation!.tracks.map((t) => t.param)).toEqual(['z']);
  });
});
