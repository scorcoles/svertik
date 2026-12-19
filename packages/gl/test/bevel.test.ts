import { describe, expect, it } from 'vitest';
import { builtins, createEngine, solidBatchOf, type Face, type SceneV1 } from '@svertik/engine';
import { glModifiers } from '../src/modifiers';
import { createPainter } from '../src/painter';
import { solidMesh } from '../src/solids';

const drawn = (shape: string, params: object, stack: object[]) => createEngine(glModifiers(builtins), { locals: true }).evaluateDocument({
  version: 1, document: { width: 800, height: 600 }, objects: [{ kind: 'shape', id: 'o', name: 'O', shape, params: { fill: true, ...params }, stack }],
} as unknown as SceneV1).geometry;
const bevel = (size = 12, profile = 'round') => ({ id: 'b', type: 'bevel', params: { size, profile } });
const extrude = (depth = 50) => ({ id: 'x', type: 'extrude', params: { depth } });
const batch = (shape: string, params: object, stack: object[]) => solidBatchOf(drawn(shape, params, stack).shapes[0]!)!;
const volume = (b: { faces: Face[]; body: object; uvs: object }) => {
  const { position: p, side, count } = solidMesh(b);
  let v = 0, wrong = 0;
  for (let i = 0; i < count; i += 3) {
    const [a, q, r] = [0, 1, 2].map((k) => [p.getX(i + k), p.getY(i + k), p.getZ(i + k)]) as [number[], number[], number[]];
    const x = (q[1]! - a[1]!) * (r[2]! - a[2]!) - (q[2]! - a[2]!) * (r[1]! - a[1]!), y = (q[2]! - a[2]!) * (r[0]! - a[0]!) - (q[0]! - a[0]!) * (r[2]! - a[2]!), z = (q[0]! - a[0]!) * (r[1]! - a[1]!) - (q[1]! - a[1]!) * (r[0]! - a[0]!);
    const way = Math.sign(x * side.getX(i) + y * side.getY(i) + z * side.getZ(i));
    v += (way * (a[0]! * x + a[1]! * y + a[2]! * z)) / 6;
    if (![x, y, z].every(Number.isFinite)) wrong++;
  }
  expect(wrong).toBe(0);
  return v;
};

describe('Bevel', () => {
  it('rounds a cube as a ball rolled inside it would', () => {
    const s = 100, r = 12, inner = s - 2 * r, exact = inner ** 3 + 6 * inner ** 2 * r + 3 * Math.PI * r * r * inner + (4 / 3) * Math.PI * r ** 3;
    expect(volume(batch('cube', { size: s }, [bevel(r)])) / exact).toBeCloseTo(1, 2);
    expect(volume(batch('cube', { size: s }, [bevel(r, 'flat')]))).toBeLessThan(exact);
  });
  it('closes every solid: no gap between sides, strips and corners', () => {
    const cases: [string, object, object[]][] = [['cube', {}, []], ['cylinder3d', {}, []], ['cone', {}, []], ['prism', {}, []], ['platonic', { solid: 'icosahedron' }, []], ['platonic', { solid: 'tetrahedron' }, []], ['star', {}, [extrude()]], ['donut', {}, [extrude()]], ['rectangle', { width: 190, height: 130, radius: 20 }, [extrude()]]];
    for (const [shape, params, before] of cases) for (const profile of ['round', 'flat']) {
      // A closed surface holds the same volume wherever it is measured from: its faces' areas, with what way they look, add up to nothing.
      const b = batch(shape, params, [...before, bevel(14, profile)]), { position: p, side, count } = solidMesh(b), sum = [0, 0, 0];
      let all = 0;
      for (let i = 0; i < count; i += 3) {
        const e = [p.getX(i + 1) - p.getX(i), p.getY(i + 1) - p.getY(i), p.getZ(i + 1) - p.getZ(i)], g = [p.getX(i + 2) - p.getX(i), p.getY(i + 2) - p.getY(i), p.getZ(i + 2) - p.getZ(i)];
        const area = Math.hypot(e[1]! * g[2]! - e[2]! * g[1]!, e[2]! * g[0]! - e[0]! * g[2]!, e[0]! * g[1]! - e[1]! * g[0]!) / 2;
        all += area; sum[0]! += area * side.getX(i); sum[1]! += area * side.getY(i); sum[2]! += area * side.getZ(i);
      }
      expect(Math.hypot(...(sum as [number, number, number])) / all, `${shape} ${profile}`).toBeLessThan(2e-3);
      expect(volume(b), shape).toBeLessThan(Math.abs(volume(batch(shape, params, before))) + 1);
    }
  });
  it('is as wide as fits, never past the middle', () => {
    const b = batch('cube', { size: 100 }, [bevel(400)]);
    for (const f of b.faces) for (const q of f.points) for (const x of q) expect(Math.abs(x)).toBeLessThan(51);
    const v = volume(b);
    expect(v).toBeGreaterThan(100 ** 3 * 0.5); expect(v).toBeLessThan(100 ** 3 * 0.75);
  });
  it('leaves the solid whole and what has no edges as it was', () => {
    for (const after of [[], [{ id: 'm', type: 'material', params: {} }], [{ id: 'c', type: 'clone3d', params: {} }], [{ id: 't', type: 'texture', params: {} }]]) {
      const g = drawn('cube', {}, [bevel(), ...after]);
      expect(g.shapes).toHaveLength(1);
      const painter = createPainter();
      expect(() => painter.update(g, 1)).not.toThrow();
    }
    for (const shape of ['sphere', 'torus']) expect(batch(shape, {}, [bevel()]).faces).toHaveLength(batch(shape, {}, []).faces.length);
    expect(batch('star', {}, [{ id: 'i', type: 'inflate', params: {} }, bevel()]).faces.every((f) => f.corners)).toBe(true);
  });
  it('is worked out once while the solid only turns', () => {
    const engine = createEngine(glModifiers(builtins), { locals: true });
    const at = (rotateY: number) => solidBatchOf(engine.evaluateDocument({ version: 1, document: { width: 800, height: 600 }, objects: [{ kind: 'shape', id: 'o', name: 'O', shape: 'cube', params: { fill: true, rotateY }, stack: [bevel()] }] } as unknown as SceneV1).geometry.shapes[0]!)!;
    expect(at(10).body).toBe(at(50).body);
    // (It takes up the room of the solid it was cut from.)
    expect(at(50).outline).toEqual(solidBatchOf(drawn('cube', { rotateY: 50 }, []).shapes[0]!)!.outline);
  });
});
