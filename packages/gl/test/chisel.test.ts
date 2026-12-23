import { describe, expect, it } from 'vitest';
import { builtins, createEngine, settled, solidBatchOf, type SceneV1 } from '@svertik/engine';
import { glModifiers } from '../src/modifiers';

const drawn = (shape: string, params: object, stack: object[], gl = true) => createEngine(gl ? glModifiers(builtins) : builtins, gl ? { locals: true } : undefined).evaluateDocument({
  version: 1, document: { width: 800, height: 600 }, objects: [{ kind: 'shape', id: 'o', name: 'O', shape, params: { fill: true, ...params }, stack }],
} as unknown as SceneV1).geometry;
const chisel = (params: object = {}) => ({ id: 'k', type: 'chisel', params: { count: 10, depth: 0.1, ...params } });
const batch = (...stack: object[]) => solidBatchOf(drawn('sphere', { radius: 100 }, stack).shapes[0]!)!;
/** How far out it reaches along a way. */
const reach = (b: ReturnType<typeof batch>, way: number[]) => settled(b).faces.flatMap((f) => f.points).reduce((most, p) => Math.max(most, p[0] * way[0]! + p[1] * way[1]! + p[2] * way[2]!), -Infinity);

describe('Chisel', () => {
  it('leaves nothing out of its planes, and one solid', () => {
    const b = batch(chisel()), planes = b.bends![0]!.planes!;
    for (let i = 0; i < 10; i++) {
      const w = planes.slice(i * 4, i * 4 + 3), deep = Math.hypot(...w);
      // (A cut after another may push a little past it.)
      expect(reach(b, w.map((v) => v / deep))).toBeLessThan(100 - 20 * deep + 3);
    }
  });
  it('cuts little by little with a fraction of a cut, on the same mesh and planes', () => {
    const [none, half, whole] = [4, 4.5, 5].map((count) => batch(chisel({ count })));
    const w = none!.bends![0]!.planes!.slice(16, 19), l = Math.hypot(...w), way = w.map((v) => v / l);
    expect(half!.body).toBe(whole!.body);
    expect(half!.bends![0]!.planes).toBe(whole!.bends![0]!.planes);
    expect(reach(none!, way)).toBeGreaterThan(reach(half!, way) + 2);
    expect(reach(half!, way)).toBeGreaterThan(reach(whole!, way) + 2);
  });
  it('goes before and after a Noise that moves, its planes staying where they are', () => {
    const noise = (evolution: number) => ({ id: 'n', type: 'noise', params: { amount: 0.1, scale: 2, evolution } });
    expect(batch(noise(0), chisel()).bends!.map((b) => b.type)).toEqual(['noise', 'chisel']);
    expect(batch(noise(0.7), chisel()).bends![1]!.planes).toEqual(batch(noise(0), chisel()).bends![1]!.planes);
    expect(batch(chisel(), noise(0)).bends!.map((b) => b.type)).toEqual(['chisel', 'noise']);
  }, 20000);
  it('does nothing on a flat drawing, is ready before its first cut, and works as SVG', () => {
    expect(drawn('rectangle', {}, [chisel()]).shapes).toHaveLength(1);
    expect(batch(chisel({ count: 0 })).body).toBe(batch(chisel({ count: 3 })).body);
    expect(reach(batch(chisel({ count: 0 })), [1, 0, 0])).toBeGreaterThan(99);
    expect(drawn('sphere', {}, [chisel()], false).shapes.length).toBeGreaterThan(100);
  });
});
