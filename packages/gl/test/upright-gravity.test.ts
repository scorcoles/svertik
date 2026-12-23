import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, gravityRoomInSpace, solidBatchOf, type SceneV1 } from '@svertik/engine';
import { glModifiers } from '../src/modifiers';

const placed = (t: object) => ({ x: 0, y: 0, scale: 1, rotation: 0, ...t });
const scene = (time: number, camera: object | null, more: object = {}, params: object = {}) => ({ version: 1, document: { width: 1400, height: 900 }, ...more, objects: [
  ...(camera ? [{ kind: 'camera', id: 'cam', name: 'cam', stack: [], transform: placed(camera) }] : []),
  { kind: 'shape', id: 'p', name: 'p', shape: 'prism', transform: placed({ x: 40, y: -190 }), params: { radius: 50, height: 90, fill: true, rotateX: 38, rotateY: 20 }, stack: [
    { id: 'c', type: 'clone3d', params: { mode: 'sphere', count: 9, radius: 1.5, rotateX: -25 } }, { id: 'g', type: 'gravity', params: { time, gravity: 2, collisions: true, bounce: 0, ...params } }] },
] }) as unknown as SceneV1;
const engine = (gl = true) => createEngine(gl ? glModifiers(builtins) : builtins, { locals: gl });

describe('Gravity in a layer with a 3D camera', () => {
  it('starts from the same picture', () => {
    const at = (time: number) => bounds(engine().evaluateDocument(scene(time, { rotateY: 15 })).geometry), a = at(0), b = at(1e-6);
    for (const k of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(a[k] - b[k])).toBeLessThan(0.5);
  });
  it('has its floor level at the bottom of the document, however the solid is turned', () => {
    engine().evaluateDocument(scene(1, { rotateY: 0 }, { physicsBounds: true }));
    const room = gravityRoomInSpace('g')!, floor = room.lines[0]!;
    expect(room.floor).toBeCloseTo(450, 3);
    for (const [, y] of floor) expect(y).toBeCloseTo(450, 3);
    expect(Math.min(...floor.map(([x]) => x))).toBeCloseTo(-700, 3); expect(Math.max(...floor.map(([x]) => x))).toBeCloseTo(700, 3);
  });
  it('lets them rest on it, those behind as those in front', () => {
    const doc = createEngine(builtins.map((d) => d)).evaluateDocument(scene(4, { rotateY: 0, perspective: 40 }));
    // (Seen from very far off, the height on the page is the height in space.)
    const low = bounds(doc.geometry); expect(low.y + low.height).toBeGreaterThan(430); expect(low.y + low.height).toBeLessThan(462);
  });
  it('is as it was without a 3D camera', () => {
    engine().evaluateDocument(scene(1, null));
    expect(gravityRoomInSpace('g')).toBeUndefined();
  });
  it('still falls on the GPU, with a view that looks straight on', () => {
    const batch = solidBatchOf(engine().evaluateDocument(scene(1, { rotateY: 20 })).geometry.shapes[0]!)!;
    expect(batch.copies!.fall).toBeTruthy();
    expect(batch.copies!.places).toHaveLength(9);
  });
  it('has its ceiling over all that falls, so none is thrown down by it', () => {
    const high = scene(1, { rotateY: 0 }, { physicsBounds: true });
    (high.objects[1] as { transform: { y: number } }).transform.y = -430;
    const fall = solidBatchOf(engine().evaluateDocument(high).geometry.shapes[0]!)!.copies!.fall!, { room, starts } = fall.world;
    let top = Infinity;
    for (let i = 10; i < starts.length; i += 12) top = Math.min(top, starts[i]!);
    expect(room!.ceiling).toBeLessThan(top);
  });
});
