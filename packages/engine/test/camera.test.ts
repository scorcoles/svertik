// Cameras: what a layer shows is seen through its camera; the scene's own coordinates don't move.
import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, sampleScene, validateScene, type SceneV1 } from '../src';
import { cameraView } from '../src/document';

const box = (id: string, x: number) => ({ kind: 'shape', id, name: id, shape: 'rectangle', params: { width: 100, height: 100, fill: true, fillColor: '#ffffff' }, stack: [], transform: { x, y: 0 } });
const cam = (id: string, transform: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ kind: 'camera', id, name: id, stack: [], transform, ...extra });
const scene = (art: Record<string, unknown>, back?: Record<string, unknown>): SceneV1 => ({
  version: 1,
  document: { width: 800, height: 600 },
  objects: [
    { kind: 'group', id: 'titles', name: 'Titles', layer: true, children: [box('title', 0)], stack: [] },
    { kind: 'group', id: 'art', name: 'Art', layer: true, children: [cam('camera', art), box('thing', 200)], stack: [] },
    { kind: 'group', id: 'back', name: 'Back', layer: true, children: [...(back ? [cam('far', {}, back)] : []), box('hill', 200)], stack: [] },
  ],
} as unknown as SceneV1);
const engine = createEngine(builtins);
const boxOf = (s: SceneV1, id: string) => bounds({ viewBox: [0, 0, 0, 0], shapes: engine.evaluateDocument(s).geometry.shapes.filter((shape) => shape.node === id) });
const mid = (b: { x: number; width: number }) => b.x + b.width / 2;

describe('camera', () => {
  it('its layer is seen through it: where it looks goes to the centre, its scale the size of its frame', () => {
    const b = boxOf(scene({ x: 200, scale: 0.5 }), 'thing');
    expect(mid(b)).toBeCloseTo(0, 3);
    expect(b.width).toBeCloseTo(200, 3);
    expect(validateScene(scene({ x: 200 })).warnings).toEqual([]);
  });
  it('a layer without a camera stays put; one that follows moves by its depth', () => {
    const s = scene({ x: 200 }, { follow: 'camera', depth: 0.5 });
    expect(boxOf(s, 'title').width).toBeCloseTo(100, 3);
    expect(mid(boxOf(s, 'hill'))).toBeCloseTo(100, 3);
    expect(mid(boxOf(scene({ x: 200 }), 'hill'))).toBeCloseTo(200, 3);
  });
  it('turns the scene the other way, and animates as any object', () => {
    const turned = boxOf(scene({ rotation: 90 }), 'thing');
    expect(turned.y + turned.height / 2).toBeCloseTo(-200, 3);
    const s = { ...scene({}), animation: { duration: 2, tracks: [{ id: 'z', node: 'camera', on: 'node', param: 'scale', keys: [{ t: 0, value: 1 }, { t: 2, value: 0.25 }] }] } } as unknown as SceneV1;
    expect(boxOf(sampleScene(s, 2), 'thing').width).toBeCloseTo(400, 3);
  });
  it('takes formulas', () => {
    const s = { ...scene({ x: { $expr: 'scene.time * 100', fallback: 0 } }), at: 2 } as SceneV1;
    expect(mid(boxOf(s, 'thing'))).toBeCloseTo(0, 3);
  });
  it('warns of effects on it and of a follow that is not a camera', () => {
    const s = scene({}, { follow: 'thing' });
    (s.objects[1] as { children: { stack: unknown[] }[] }).children[0]!.stack = [{ id: 'tw', type: 'twist', params: {} }];
    const w = validateScene(s).warnings.join('\n');
    expect(w).toMatch(/camera.*effects/i);
    expect(w).toMatch(/follow/i);
  });
  it('a flipped camera sees its layer mirrored around the document centre', () => {
    const view = cameraView({ document: { width: 200, height: 100 } }, { x: 0, y: 0, scale: 1, rotation: 0, flipX: true })!;
    expect(view).not.toBeNull();
    const [x, y] = [view[0] * 150 + view[2] * 20 + view[4], view[1] * 150 + view[3] * 20 + view[5]];
    expect(x).toBeCloseTo(-150, 6);
    expect(y).toBeCloseTo(20, 6);
  });
});
