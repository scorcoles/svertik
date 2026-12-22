import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { builtins, createEngine, sampleScene, type SceneV1 } from '@svertik/engine';
import { eachBatchOf } from '../src/each';
import { stepFall } from '../src/fall';
import { glModifiers } from '../src/modifiers';
import { createPainter } from '../src/painter';
import { tuning } from '../src/tuning';

const stack = [{ id: 'grid', type: 'clone', params: { mode: 'grid', columns: 12, rows: 10, spacing: [1.4, 1.4] } }, { id: 'drop', type: 'gravity', params: { collisions: true } }];
const shape = (id: string, kind: string, params: Record<string, unknown>, more: Record<string, unknown> = {}) => ({ kind: 'shape', id, name: id, shape: kind, params: { fill: true, ...params }, stack: [], ...more });
const scene = (objects: unknown[]): SceneV1 => ({ version: 1, document: { width: 800, height: 600 }, physicsBounds: true, animation: { duration: 10, infinite: true, loop: false, fps: 30, tracks: [] }, objects } as unknown as SceneV1);
const group = (children: unknown[]) => scene([{ kind: 'group', id: 'pair', name: 'Pair', stack, children }]);
const random = () => scene([
  { kind: 'instance', id: 'mix', name: 'Mix', of: '', random: { targets: ['a', 'b'], seed: 3 }, stack },
  shape('a', 'rectangle', { width: 30, height: 20, fillColor: '#ff8800' }, { visible: false }),
  shape('b', 'rectangle', { width: 16, height: 16, fillColor: '#0088ff' }, { visible: false }),
]);
const at = (engine: ReturnType<typeof createEngine>, s: SceneV1, t: number) => engine.evaluateDocument({ ...sampleScene(s, t), at: t } as SceneV1).geometry;

describe('Gravity on copies of several drawings on the GPU', () => {
  let was: boolean;
  beforeEach(() => { was = tuning.compute; tuning.compute = true; });
  afterEach(() => { tuning.compute = was; });

  it("drops a group's copies whole: a draw for each of its drawings, one body for each copy", () => {
    const engine = createEngine(glModifiers(builtins), { locals: true });
    const s = group([shape('dot', 'rectangle', { width: 8, height: 8, fillColor: '#ff0000' }), shape('box', 'rectangle', { width: 30, height: 30, fillColor: '#0000ff' })]);
    const first = at(engine, s, 0.1).shapes, shapes = at(engine, s, 0.5).shapes, falls = shapes.map((one) => eachBatchOf(one)!.flock!);
    expect(falls).toHaveLength(2);
    expect(falls[0]!.fall!.world).toBe(falls[1]!.fall!.world);
    expect(eachBatchOf(first[0])!.flock!.fall!.world).toBe(falls[0]!.fall!.world);
    expect(falls[0]!.fall!.world.kindOf).toHaveLength(120);
    expect(falls[1]!.home).toBe(falls[0]!.home);
    // (As wide as the box, though the dot is the first: half its diagonal at most.)
    expect(falls[0]!.fall!.world.kinds[0]!.half[0]).toBeGreaterThan(15);
    const painter = createPainter();
    painter.update({ viewBox: [0, 0, 800, 600], shapes }, 1);
    expect(painter.falls).toHaveLength(1);
    expect(painter.falls[0]!.steps).toBeGreaterThan(0);
    expect(painter.falls[0]!.placings).toHaveLength(2);
    painter.update({ viewBox: [0, 0, 800, 600], shapes }, 1);
    expect(painter.falls[0]!.placings).toHaveLength(2);
    painter.dispose();
  });

  it("drops a Random Instance's copies in one world, each drawing its own bodies there, of any colours", () => {
    const engine = createEngine(glModifiers(builtins), { locals: true }), shapes = at(engine, random(), 0.5).shapes, falls = shapes.map((one) => eachBatchOf(one)!.flock!);
    expect(falls).toHaveLength(2);
    const { world } = falls[0]!.fall!;
    expect(falls[1]!.fall!.world).toBe(world);
    expect(falls[0]!.count + falls[1]!.count).toBe(120);
    expect(falls.map((one) => one.fall!.from)).toEqual([0, falls[0]!.count]);
    // Each drawing's bodies start where its copies are.
    falls.forEach((one, k) => {
      expect(world.kinds[k]!.count).toBe(one.count);
      for (const i of [0, one.count - 1]) expect(world.starts[(one.fall!.from! + i) * 12 + 9]! * world.unit).toBeCloseTo(one.home[i * 2]!, 2);
    });
    expect(new Set(shapes.map((one) => eachBatchOf(one)!.binding.fills[0])).size).toBe(2);
  });

  it('draws what falls between its last two steps, so it moves as evenly as the frames come', () => {
    const engine = createEngine(glModifiers(builtins), { locals: true }), painter = createPainter(), seen: [number, number][] = [];
    // (As a 120 Hz screen: a step every other frame, half a step gone in the one between.)
    for (let k = 1; k <= 6; k++) {
      painter.update({ viewBox: [0, 0, 800, 600], shapes: at(engine, random(), k / 120).shapes }, 1);
      const fall = painter.falls[0]!;
      seen.push([fall.steps, fall.uniforms.along.value]);
      stepFall(fall, () => {});
    }
    expect(seen.map(([steps]) => steps)).toEqual([1, 0, 1, 0, 1, 0]);
    seen.forEach(([, along], k) => expect(along).toBeCloseTo(k % 2 ? 1 : 0.5, 6));
    painter.dispose();
  });

  it('leaves the order of a Random Instance of several colours alone when nothing drops it', () => {
    const s = random();
    (s.objects[0] as unknown as { stack: unknown[] }).stack = [stack[0]];
    expect(at(createEngine(glModifiers(builtins), { locals: true }), s, 0.5).shapes).toHaveLength(120);
  });

  it('leaves a group with an open line to the engine', () => {
    const s = group([shape('rule', 'line', { length: 30, stroke: true, strokeColor: '#000000', fill: false }), shape('box', 'rectangle', { width: 30, height: 30 })]);
    expect(at(createEngine(glModifiers(builtins), { locals: true }), s, 0.5).shapes.every((one) => !eachBatchOf(one)?.flock)).toBe(true);
  });
});
