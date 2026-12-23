import { describe, expect, it } from 'vitest';
import { builtins, createEngine, settled, solidBatchOf, type Face, type SceneV1 } from '@svertik/engine';
import { glModifiers } from '../src/modifiers';

const drawn = (shape: string, params: object, stack: object[], gl = true) => createEngine(gl ? glModifiers(builtins) : builtins, gl ? { locals: true } : undefined).evaluateDocument({
  version: 1, document: { width: 800, height: 600 }, objects: [{ kind: 'shape', id: 'o', name: 'O', shape, params: { fill: true, ...params }, stack }],
} as unknown as SceneV1).geometry;
const noise = (params: object = {}) => ({ id: 'n', type: 'noise', params: { amount: 0.1, scale: 2, ...params } });
const batch = (shape: string, params: object, stack: object[]) => solidBatchOf(drawn(shape, params, stack).shapes[0]!)!;
/** Every side of a closed surface belongs to two triangles that go along it opposite ways. */
const open = (faces: readonly Face[]) => {
  const sides = new Map<string, number>(), name = (p: readonly number[]) => p.map((x) => x.toFixed(6)).join();
  for (const { points } of faces) points.forEach((p, i) => { const a = name(p), b = name(points[(i + 1) % points.length]!), on = a < b, key = on ? `${a}|${b}` : `${b}|${a}`; sides.set(key, (sides.get(key) ?? 0) + (on ? 1 : -1)); });
  return [...sides.values()].filter(Boolean).length;
};

describe('Noise on a solid', () => {
  it('moves its surface and leaves it one closed solid', () => {
    const cases: [string, object, object[]][] = [['sphere', {}, []], ['cube', {}, []], ['torus', {}, []], ['cylinder3d', {}, []], ['platonic', { solid: 'icosahedron' }, []], ['star', {}, [{ id: 'x', type: 'extrude', params: { depth: 40 } }]], ['donut', {}, [{ id: 'x', type: 'extrude', params: { depth: 40 } }]], ['cube', {}, [{ id: 'b', type: 'bevel', params: { size: 10 } }]]];
    for (const [shape, params, before] of cases) {
      const geo = drawn(shape, params, [...before, noise({ layers: 2 })]), still = solidBatchOf(geo.shapes[0]!)!, made = settled(still);
      expect(geo.shapes.length, shape).toBe(1);
      expect(made.faces.length, shape).toBeGreaterThan(200);
      expect(made.faces.length, shape).toBeLessThanOrEqual(60000);
      expect(open(made.faces), shape).toBe(0);
      expect(made.faces[7]!.points, shape).not.toEqual(still.faces[7]!.points);
      expect(made.faces.every((f) => f.points.flat().every(Number.isFinite) && f.normals!.flat().every(Number.isFinite)), shape).toBe(true);
    }
  }, 20000);
  it('is a solid for what comes after it, on the GPU and as SVG', () => {
    for (const type of ['texture', 'material', 'clone3d', 'bevel', 'opacity']) expect(drawn('cube', {}, [noise(), { id: 'a', type, params: {} }]).shapes.length, type).toBe(1);
    expect(drawn('cube', {}, [noise()], false).shapes.length).toBeGreaterThan(50);
  });
  it('faces out of a closed surface all round, so that only its near side is seen', () => {
    for (const shape of ['sphere', 'torus', 'cone', 'cube']) {
      const { faces } = settled(batch(shape, {}, [noise({ amount: 0.02 })]));
      let volume = 0;
      for (const { points: [a, b, c] } of faces as { points: number[][] }[]) volume += a![0]! * (b![1]! * c![2]! - b![2]! * c![1]!) + a![1]! * (b![2]! * c![0]! - b![0]! * c![2]!) + a![2]! * (b![0]! * c![1]! - b![1]! * c![0]!);
      expect(volume, shape).toBeGreaterThan(0);
      expect(faces.some((f) => f.twoSided), shape).toBe(false);
    }
  });
  it('falls with a Gravity as the same body whatever its Evolution', () => {
    const fall = (evolution: number) => drawn('cube', { size: 60 }, [noise({ evolution }), { id: 'c', type: 'clone3d', params: {} }, { id: 'g', type: 'gravity', params: { time: 1, collisions: true } }]);
    expect(fall(0).shapes).toHaveLength(1);
    expect(solidBatchOf(fall(0.5).shapes[0]!)!.copies!.fall!.world.like).toBe(solidBatchOf(fall(0).shapes[0]!)!.copies!.fall!.world.like);
  });
  it('stays the same mesh while its view, Amount or Evolution change: the GPU moves it', () => {
    const one = batch('cube', {}, [noise()]), turned = batch('cube', { rotateY: 70 }, [noise()]), later = batch('cube', {}, [noise({ evolution: 0.4 })]);
    expect(turned.body).toBe(one.body);
    expect(later.body).toBe(one.body);
    expect(later.bends).not.toEqual(one.bends);
    expect(batch('cube', { rotateY: 70 }, [noise(), noise({ scale: 1 })].map((n, i) => ({ ...n, id: `n${i}` }))).bends).toHaveLength(2);
  });
});
