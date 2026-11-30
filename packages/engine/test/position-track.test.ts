import { describe, expect, it } from 'vitest';
import { alongCubic, builtins, createEngine, orientAngles, positionTangents, positionValueAt, sampleScene, setKey, validateScene, type SceneV1 } from '../src';

const near = (a: unknown, b: [number, number]) => {
  const p = a as [number, number];
  expect(p[0]).toBeCloseTo(b[0], 3);
  expect(p[1]).toBeCloseTo(b[1], 3);
};

describe('position track', () => {
  it('goes straight between two keys, at constant speed when linear', () => {
    const keys = [{ t: 0, value: [0, 0], ease: 'linear' as const }, { t: 1, value: [100, 0] }];
    near(positionValueAt(keys, 0.25), [25, 0]);
    near(positionValueAt(keys, 0.5), [50, 0]);
  });
  it('curves through an inner key with automatic tangents', () => {
    const keys = [{ t: 0, value: [0, 0], ease: 'linear' as const }, { t: 1, value: [100, -100], ease: 'linear' as const }, { t: 2, value: [200, 0] }];
    const tan = positionTangents(keys);
    near(tan[1]!.out, [47.14, 0]);
    near(positionValueAt(keys, 1), [100, -100]);
    // The middle key is the top of a smooth arc: just before and after it, the curve is lower and symmetric.
    const a = positionValueAt(keys, 0.9) as [number, number], b = positionValueAt(keys, 1.1) as [number, number];
    expect(a[1]).toBeCloseTo(b[1], 3);
    expect(a[1]).toBeGreaterThan(-100);
  });
  it('uses explicit tangents, and [0, 0] makes a corner', () => {
    const keys = [{ t: 0, value: [0, 0], ease: 'linear' as const, out: [0, 0] as [number, number] }, { t: 1, value: [100, 0], in: [0, 0] as [number, number] }];
    near(positionValueAt(keys, 0.5), [50, 0]);
    const bent = [{ t: 0, value: [0, 0], ease: 'linear' as const, out: [0, -60] as [number, number] }, { t: 1, value: [100, 0], in: [0, -60] as [number, number] }];
    expect((positionValueAt(bent, 0.5) as [number, number])[1]).toBeLessThan(-30);
  });
  it('goes on straight past the ends when the easing overshoots', () => {
    near(alongCubic([0, 0], [10, 0], [20, 0], [30, 0], 1.5), [45, 0]);
    near(alongCubic([0, 0], [10, 0], [20, 0], [30, 0], -0.5), [-15, 0]);
  });
  it('writes x and y in the scene, after x/y tracks, and keeps tangents on setKey', () => {
    const scene: SceneV1 = {
      version: 1,
      objects: [{ kind: 'shape', id: 'a', name: 'A', shape: 'ellipse', params: {}, stack: [] }],
      animation: { duration: 1, tracks: [
        { id: 'p', node: 'a', on: 'node', param: 'position', keys: [{ t: 0, value: [0, 0], ease: 'linear' }, { t: 1, value: [10, 20] }] },
        { id: 'x', node: 'a', on: 'node', param: 'x', keys: [{ t: 0, value: 999 }] },
      ] },
    };
    const s = sampleScene(scene, 0.5);
    near([s.objects[0]!.transform!.x as number, s.objects[0]!.transform!.y as number], [5, 10]);
    expect(validateScene(scene).errors).toEqual([]);
    const keys = setKey([{ t: 0, value: [0, 0], in: [1, 1], out: [2, 2] }], 0, [5, 5]);
    expect(keys[0]).toMatchObject({ value: [5, 5], in: [1, 1], out: [2, 2] });
  });
  it('orients the object along its path', () => {
    const scene = (at: number, orient = true): SceneV1 => ({
      version: 1,
      at,
      objects: [{ kind: 'shape', id: 'a', name: 'A', shape: 'rectangle', params: { width: 40, height: 10 }, transform: { rotation: 10 }, stack: [] }],
      animation: { duration: 2, tracks: [{ id: 'p', node: 'a', on: 'node', param: 'position', orient, keys: [
        { t: 0, value: [0, 0], ease: 'linear', out: [0, 0] }, { t: 1, value: [100, 0], ease: 'linear', in: [0, 0], out: [0, 0] }, { t: 2, value: [100, 100], in: [0, 0] },
      ] }] },
    });
    expect(orientAngles(scene(0.5)).get('a')).toBeCloseTo(0, 3);
    expect(orientAngles(scene(1.5)).get('a')).toBeCloseTo(90, 3);
    // Before the first key and after the last, the direction it leaves and arrives with.
    expect(orientAngles(scene(0)).get('a')).toBeCloseTo(0, 3);
    expect(orientAngles(scene(2)).get('a')).toBeCloseTo(90, 3);
    expect(orientAngles(scene(1.5, false)).size).toBe(0);
    // The node turns: 10° of its own plus 90°. A 40 × 10 rectangle on its side is 10 wide and 40 tall.
    const engine = createEngine(builtins);
    const box = engine.evaluateDocument(sampleScene(scene(1.5), 1.5)).nodes.get('a')!.box;
    expect(box.height).toBeGreaterThan(box.width);
    expect(validateScene(scene(0)).warnings).toEqual([]);
  });
});
