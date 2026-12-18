// @vitest-environment happy-dom
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '@svertik/engine';
import { eachBatchOf } from '../src/each';
import { glModifiers } from '../src/modifiers';
import { particleBatchOf } from '../src/particles';
import { tuning } from '../src/tuning';

describe('svertikGL Swarm carried by the air', () => {
  const compute = tuning.compute;
  beforeAll(() => { tuning.compute = true; });
  afterAll(() => { tuning.compute = compute; });
  const grid = { id: 'grid', type: 'clone', params: { mode: 'grid', columns: 12, rows: 10, spacing: [3, 3] } }, swarm = { id: 'swarm', type: 'swarm', params: {} };
  const each = { id: 'each', type: 'each', params: {}, children: [{ id: 'op', type: 'opacity', params: { opacity: { $expr: 'element.random', fallback: 1 } } }] };
  const wind = { id: 'wind', type: 'wind', params: { speed: 80 } }, flow = { id: 'flow', type: 'flow', params: { speed: 50, resolution: 64, obstacles: ['box'] } };
  const flockOf = (stack: unknown[]) => {
    const { shapes } = createEngine(glModifiers(builtins), { locals: true }).evaluateDocument({ version: 1, objects: [
      { kind: 'shape', id: 'o', name: 'o', shape: 'ellipse', params: { width: 4, height: 4, fill: true }, stack },
      { kind: 'shape', id: 'box', name: 'box', shape: 'rectangle', params: { width: 40, height: 40, fill: true }, visible: false, stack: [] },
    ] } as unknown as SceneV1).geometry;
    expect(shapes).toHaveLength(1);
    return eachBatchOf(shapes[0])!.flock!;
  };
  it('with Depth it is still one draw on the GPU', () => {
    expect(flockOf([grid, { ...swarm, params: { depth: 300, perspective: 3 } }])).toMatchObject({ depth: 300, perspective: 3 });
    expect(flockOf([grid, swarm]).depth).toBe(0);
  });
  it('with Depth it is one draw for a 3D camera too, aslant or with Depth of field, among the faces of the solids', () => {
    const seen = (stack: unknown[], camera: Record<string, number>) => createEngine(glModifiers(builtins), { locals: true }).evaluateDocument({ version: 1, document: { width: 800, height: 600 }, objects: [
      { kind: 'camera', id: 'cam', name: 'Camera', stack: [], transform: { x: 0, y: 0, scale: 1, rotation: 0, ...camera } },
      { kind: 'shape', id: 'o', name: 'o', shape: 'ellipse', params: { width: 4, height: 4, fill: true }, stack },
      { kind: 'shape', id: 'ball', name: 'ball', shape: 'sphere', params: { radius: 50 }, stack: [] },
    ] } as unknown as SceneV1).geometry;
    const deep = [grid, { ...swarm, params: { depth: 300 } }];
    for (const camera of [{ rotateY: 60 }, { perspective: 2, aperture: 3 }] as Record<string, number>[]) {
      const { shapes } = seen(deep, camera), own = shapes.filter((s) => s.node === 'o');
      expect(own).toHaveLength(1);
      expect(eachBatchOf(own[0])!.flock!.depth).toBe(300);
      // The solids' faces stand in the same space: cut against the copies pixel by pixel.
      expect(shapes.find((s) => s.node === 'ball')!.depths!.space).toBe(own[0]!.space!.key);
    }
    // A flat drawing in the middle of their Depth: one draw on each side of it, the second with the same copies.
    const { shapes } = createEngine(glModifiers(builtins), { locals: true }).evaluateDocument({ version: 1, document: { width: 800, height: 600 }, objects: [
      { kind: 'camera', id: 'cam', name: 'Camera', stack: [], transform: { x: 0, y: 0, scale: 1, rotation: 0, rotateY: 30 } },
      { kind: 'shape', id: 'o', name: 'o', shape: 'ellipse', params: { width: 4, height: 4, fill: true }, stack: deep },
      { kind: 'shape', id: 'card', name: 'card', shape: 'rectangle', params: { width: 90, height: 90, fill: true }, transform: { x: 0, y: 0, z: 40 }, stack: [] },
    ] } as unknown as SceneV1).geometry;
    expect(shapes.map((s) => s.node)).toEqual(['o', 'card', 'o']);
    expect(shapes.filter((s) => s.node === 'o').map((s) => [s.space!.between, !!s.space!.again])).toEqual([[[-Infinity, 40], false], [[40, Infinity], true]]);
    // From the side, what is nearer the viewer is seen aside.
    const { view } = seen(deep, { rotateY: 90 }).shapes.find((s) => s.node === 'o')!.space!;
    expect(Math.abs(view[2]!)).toBeCloseTo(1); expect(Math.abs(view[0]!)).toBeCloseTo(0);
    // Flat, or with something after it that needs each place: worked out by the engine, as ever.
    for (const stack of [[grid, swarm], [...deep, { id: 'w', type: 'wave', params: {} }]]) expect(seen(stack, { rotateY: 60 }).shapes.filter((s) => s.node === 'o').some((s) => s.space)).toBe(false);
  });
  it('takes the Wind or the Flow wherever it is before it, still one draw', () => {
    for (const stack of [[grid, wind, swarm], [wind, grid, swarm], [grid, wind, each, swarm]]) expect(flockOf(stack).wind?.velocity[0]).toBeCloseTo(80);
    for (const stack of [[grid, flow, swarm], [flow, grid, swarm], [grid, flow, each, swarm]]) {
      const { flow: fluid } = flockOf(stack);
      expect(fluid?.velocity[1]).toBeCloseTo(50);
      expect(fluid!.solid!.some((v) => v === 1)).toBe(true);
    }
    // With Depth, a fluid in space: as many layers as it flies, and its stream leant by Rise.
    const { flow: space } = flockOf([grid, { ...flow, params: { ...flow.params, rise: 90 } }, { ...swarm, params: { depth: 200 } }]);
    expect(space!.layers!).toBeGreaterThan(5);
    expect(space!.solid).toHaveLength(space!.cols * space!.rows * space!.layers!);
    expect(space!.solid!.some((v) => v === 1)).toBe(true);
    expect(space!.rise).toBeCloseTo(50); expect(space!.velocity[1]).toBeCloseTo(0);
    const alone = flockOf([grid, swarm]);
    expect(alone.wind).toBeNull(); expect(alone.flow).toBeNull();
  });

  it('carries a Swarm or a Particles from after it too, and says so when it can carry nothing', () => {
    for (const stack of [[grid, swarm, flow], [grid, swarm, wind]]) { const f = flockOf(stack); expect(stack[2] === flow ? f.flow?.velocity[1] : f.wind?.velocity[0]).toBeCloseTo(stack[2] === flow ? 50 : 80); }
    const run = (stack: unknown[]) => createEngine(glModifiers(builtins), { locals: true }).evaluateDocument({ version: 1, objects: [{ kind: 'shape', id: 'o', name: 'o', shape: 'ellipse', params: { width: 40, height: 40, fill: true }, stack }] } as unknown as SceneV1);
    const dust = (params = {}) => ({ id: 'dust', type: 'particles', params: { emission: 'stream', time: 1, ...params } });
    const blur = { id: 'blur', type: 'blur', params: {} };
    for (const stack of [[flow, dust()], [dust(), flow], [dust(), blur, flow]]) {
      const doc = run(stack);
      expect(particleBatchOf(doc.geometry.shapes[0])!.spec.flow?.velocity[1]).toBeCloseTo(50);
      expect(doc.diagnostics ?? []).toEqual([]);
    }
    expect(particleBatchOf(run([dust(), wind]).geometry.shapes[0])!.spec.wind?.velocity[0]).toBeCloseTo(80);
    // A Wind between them and a Cloth is the Cloth's.
    expect(particleBatchOf(run([dust(), wind, { id: 'c', type: 'cloth', params: {} }]).geometry.shapes[0])!.spec.wind).toBeNull();
    for (const stack of [[flow, dust({ keepSource: true })], [dust({ keepSource: true }), flow]]) expect(run(stack).diagnostics?.map((d) => d.effectId)).toEqual(['dust']);
    expect(run([flow]).diagnostics?.map((d) => d.effectId)).toEqual(['flow']);
  });
});
