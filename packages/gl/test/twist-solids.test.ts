import { describe, expect, it } from 'vitest';
import { bendsMove, builtins, createEngine, solidBatchOf, type SceneV1 } from '@svertik/engine';
import { glModifiers } from '../src/modifiers';

const drawn = (shape: string, stack: object[], gl = true) => createEngine(gl ? glModifiers(builtins) : builtins, gl ? { locals: true } : undefined).evaluateDocument({
  version: 1, document: { width: 800, height: 600 }, objects: [{ kind: 'shape', id: 'o', name: 'O', shape, params: { fill: true }, stack }],
} as unknown as SceneV1).geometry;
const twist = (params: object = {}) => ({ id: 't', type: 'twist', params });
const batch = (...stack: object[]) => solidBatchOf(drawn('cube', stack).shapes[0]!)!;

describe('Twist on a solid', () => {
  it('turns each end half the angle, opposite ways, about its axis, and leaves the middle still', () => {
    for (const [k, axis] of (['x', 'y', 'z'] as const).entries()) {
      const bends = batch(twist({ angle: 180, axis })).bends!, [mx, my, mz, rate] = bends[0]!.values as [number, number, number, number], mid = [mx, my, mz], half = Math.PI / 2 / rate;
      const move = bendsMove(bends), from = (along: number) => { const p = [...mid]; p[k]! += along; p[(k + 1) % 3]! += 10; return move(p[0]!, p[1]!, p[2]!).map((v, i) => v - mid[i]!); };
      const near = (got: number[], want: number[]) => want.forEach((v, i) => expect(got[i]).toBeCloseTo(v, 6));
      const at = (along: number, a: number, b: number) => { const p = [0, 0, 0]; p[k] = along; p[(k + 1) % 3] = a; p[(k + 2) % 3] = b; return p; };
      near(from(0), at(0, 10, 0)); near(from(half), at(half, 0, 10)); near(from(-half), at(-half, 0, -10));
    }
  });
  it('keeps one mesh whatever the angle, and goes with Noise and Chisel', () => {
    expect(batch(twist({ angle: 0 })).body).toBe(batch(twist({ angle: 700 })).body);
    expect(batch({ id: 'n', type: 'noise', params: { amount: 0.1 } }, twist(), { id: 'k', type: 'chisel', params: {} }).bends!.map((b) => b.type)).toEqual(['noise', 'twist', 'chisel']);
  });
  it('is still a whirl on a flat drawing, and works as SVG', () => {
    expect(solidBatchOf(drawn('rectangle', [twist()]).shapes[0]!)).toBeNull();
    expect(drawn('cube', [twist()], false).shapes.length).toBeGreaterThan(100);
  }, 20000);
});
