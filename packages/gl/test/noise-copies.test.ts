// @vitest-environment happy-dom
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, type SceneV1 } from '@svertik/engine';
import { eachBatchOf, warpAll, warpRigid } from '../src/each';
import { glModifiers } from '../src/modifiers';
import { tuning } from '../src/tuning';

const grid = { id: 'grid', type: 'clone', params: { mode: 'grid', columns: 12, rows: 10, spacing: [3, 3] } };
const noise = { id: 'noise', type: 'noise', params: { amount: 0.06, scale: 5, evolution: 0.7, seed: 4 } };
const scene = (stack: unknown[]): SceneV1 => ({ version: 1, objects: [{ kind: 'shape', id: 'o', name: 'o', shape: 'ellipse', params: { width: 4, height: 4, fill: true }, stack }] } as unknown as SceneV1);
const evaluate = (defs: typeof builtins, stack: unknown[]) => createEngine(defs, { locals: true }).evaluateDocument(scene(stack)).geometry;
const centre = (b: ReturnType<typeof bounds>): [number, number] => [b.x + b.width / 2, b.y + b.height / 2];

describe('svertikGL Noise on copies', () => {
  const compute = tuning.compute;
  beforeAll(() => { tuning.compute = true; });
  afterAll(() => { tuning.compute = compute; });

  it('stays one draw and takes each copy where the engine does', () => {
    const geo = evaluate(glModifiers(builtins) as typeof builtins, [grid, noise]);
    expect(geo.shapes).toHaveLength(1);
    const warps = eachBatchOf(geo.shapes[0])!.warps!;
    expect(warps.map((w) => w.type)).toEqual(['noise']);
    const still = createEngine(builtins).evaluateDocument(scene([grid])).geometry.shapes, moved = createEngine(builtins).evaluateDocument(scene([grid, noise])).geometry.shapes;
    still.forEach((shape, i) => {
      const from = shape.subpaths[0]!.start, to = moved[i]!.subpaths[0]!.start, [x, y] = warpAll(warps, from[0], from[1]);
      expect(x).toBeCloseTo(to[0], 3); expect(y).toBeCloseTo(to[1], 3);
    });
  });
  it('takes its Layers along, and is as the engine then too', () => {
    const layered = { ...noise, params: { ...noise.params, layers: 4 } };
    const warps = eachBatchOf(evaluate(glModifiers(builtins) as typeof builtins, [grid, layered]).shapes[0])!.warps!;
    const still = createEngine(builtins).evaluateDocument(scene([grid])).geometry.shapes, moved = createEngine(builtins).evaluateDocument(scene([grid, layered])).geometry.shapes;
    still.forEach((shape, i) => {
      const from = shape.subpaths[0]!.start, to = moved[i]!.subpaths[0]!.start, [x, y] = warpAll(warps, from[0], from[1]);
      expect(x).toBeCloseTo(to[0], 3); expect(y).toBeCloseTo(to[1], 3);
    });
  });
  it('moves whole copies after Rigid Pieces, a Swarm between them', () => {
    const batch = eachBatchOf(evaluate(glModifiers(builtins) as typeof builtins, [grid, { id: 'rigid', type: 'rigidpieces', params: {} }, { id: 'flock', type: 'swarm', params: { time: 0 } }, noise]).shapes[0])!;
    expect(batch.rigid).toBe(true); expect(batch.flock).toBeDefined(); expect(batch.warps!.map((w) => w.type)).toEqual(['noise']);
    const still = createEngine(builtins).evaluateDocument(scene([grid])).geometry;
    const at = centre(bounds({ viewBox: still.viewBox, shapes: [still.shapes[17]!] }));
    expect(warpRigid(batch.warps!, at, 0.01, at[0], at[1])).toEqual(warpAll(batch.warps!, at[0], at[1]));
  });
});
