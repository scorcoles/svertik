import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { builtins, createEngine, sampleScene, type SceneV1, type SubPath } from '@svertik/engine';
import { discsOf } from '@svertik/engine';
import { moveOf } from '../src/flatfall';
import { eachBatchOf } from '../src/each';
import { glModifiers } from '../src/modifiers';
import { createPainter } from '../src/painter';
import { tuning } from '../src/tuning';

const line = (p: [number, number]) => ({ c1: p, c2: p, p });
const square: SubPath[] = [{ start: [0, 0], closed: true, segs: ([[40, 0], [40, 40], [0, 40], [0, 0]] as [number, number][]).map(line) } as SubPath];
const scene = (gravity: Record<string, unknown> = {}, clone: Record<string, unknown> = {}): SceneV1 => ({
  version: 1, document: { width: 800, height: 600 }, physicsBounds: true, animation: { duration: 10, infinite: true, loop: false, fps: 30, tracks: [] },
  objects: [
    { kind: 'shape', id: 'box', name: 'Box', shape: 'rectangle', params: { width: 30, height: 30, fill: true, fillColor: '#ff8800' }, stack: [
      { id: 'grid', type: 'clone', params: { mode: 'grid', columns: 5, rows: 4, spacing: [1.5, 1.5], ...clone } },
      { id: 'flat-drop', type: 'gravity', params: { collisions: true, ...gravity } },
    ] },
    { kind: 'shape', id: 'post', name: 'Post', shape: 'rectangle', visible: false, params: { width: 20, height: 20 }, stack: [] },
  ],
} as unknown as SceneV1);

describe('Gravity on flat copies on the GPU', () => {
  let was: boolean;
  beforeEach(() => { was = tuning.compute; tuning.compute = true; });
  afterEach(() => { tuning.compute = was; });
  const at = (engine: ReturnType<typeof createEngine>, s: SceneV1, t: number) => engine.evaluateDocument({ ...sampleScene(s, t), at: t } as SceneV1).geometry;

  it('covers a square with discs that stay inside it, one in each corner, about its middle', () => {
    const { centre, discs } = discsOf(square)!;
    expect(centre[0]).toBeCloseTo(20, 5);
    expect(discs.length / 4).toBeLessThanOrEqual(32);
    for (let i = 0; i < discs.length; i += 4) for (const v of [discs[i]!, discs[i + 1]!]) expect(Math.abs(v) + discs[i + 3]!).toBeLessThan(20.3);
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) expect(Array.from({ length: discs.length / 4 }, (_, i) => Math.hypot(discs[i * 4]! - x! * 20, discs[i * 4 + 1]! - y! * 20)).some((d) => d < 9)).toBe(true);
    expect(discsOf([{ ...square[0]!, closed: false }])).toBeNull();
  });

  it('leaves the fall to the GPU: one draw, the same world from frame to frame, its floor and walls facing in', () => {
    const engine = createEngine(glModifiers(builtins), { locals: true });
    const first = eachBatchOf(at(engine, scene(), 0.1).shapes[0])!.flock!, shapes = at(engine, scene(), 0.5).shapes, flock = eachBatchOf(shapes[0])!.flock!;
    expect(shapes).toHaveLength(1);
    expect(flock.count).toBe(20);
    expect(flock.fall!.world).toBe(first.fall!.world);
    expect(flock.fall!.pull![1]).toBeGreaterThan(0);
    const { planes, unit } = flock.fall!.world;
    expect(planes).toHaveLength(5);
    for (const [x, y, , w] of planes!) for (let i = 0; i < 20; i++) expect((flock.home[i * 2]! * x + flock.home[i * 2 + 1]! * y) / unit).toBeGreaterThan(w);
    const painter = createPainter();
    painter.update({ viewBox: [0, 0, 800, 600], shapes }, 1);
    expect(painter.flocks).toHaveLength(1);
    expect(painter.flocks[0]!.steps).toBeGreaterThan(0);
    painter.dispose();
  });

  it('weighs each copy by its area, all alike when they are as large', () => {
    const worldOf = (clone: Record<string, unknown>) => eachBatchOf(at(createEngine(glModifiers(builtins), { locals: true }), scene({}, clone), 0.5).shapes[0])!.flock!.fall!.world;
    expect(worldOf({}).masses).toBeUndefined();
    const { masses, linear } = worldOf({ scaleMin: 0.4, scaleMax: 1.6 }), grown = (i: number) => Math.abs(linear![i * 4]! * linear![i * 4 + 3]! - linear![i * 4 + 1]! * linear![i * 4 + 2]!);
    expect(masses).toHaveLength(20);
    expect(Math.max(...masses!) / Math.min(...masses!)).toBeGreaterThan(2);
    masses!.forEach((m, i) => expect(m / masses![0]!).toBeCloseTo(grown(i) / grown(0), 3));
  });

  it('leaves to the engine what only its Physics does: a Wind, copies that change while they fall', () => {
    const solid = createEngine(glModifiers(builtins), { locals: true });
    const windy = scene();
    (windy.objects[0] as { stack: unknown[] }).stack.splice(1, 0, { id: 'air', type: 'wind', params: { speed: 50 } });
    expect(at(solid, windy, 0.2).shapes).toHaveLength(20);
    const moving = createEngine(glModifiers(builtins), { locals: true });
    const s = scene({}, { spacing: [{ $expr: '1.5 + scene.time', fallback: 1.5 }, 1.5] });
    let shapes = 0;
    for (let f = 1; f <= 8; f++) shapes = at(moving, s, f / 30).shapes.length;
    expect(shapes).toBe(20);
  });

  it('takes its Solids along: the same stretches as they move and turn, the same world', () => {
    const engine = createEngine(glModifiers(builtins), { locals: true }), s = scene({ solids: ['post'] });
    (s.objects[1] as unknown as { transform: unknown }).transform = { x: { $expr: 'scene.time * 100', fallback: 0 }, y: 200, rotation: { $expr: 'scene.time * 90', fallback: 0 } };
    const fallAt = (t: number) => eachBatchOf(at(engine, s, t).shapes[0])!.flock!.fall!;
    const a = fallAt(0.1), b = fallAt(0.2), unit = a.world.unit;
    expect(b.world).toBe(a.world);
    expect(a.walls).toHaveLength(16);
    expect(b.walls).toHaveLength(16);
    const middle = (w: Float32Array) => [0, 1].map((c) => [0, 4, 8, 12].reduce((sum, i) => sum + w[i + c]!, 0) / 4 * unit);
    expect(middle(b.walls!)[0]! - middle(a.walls!)[0]!).toBeCloseTo(10, 1);
    // (Each stretch turned a little, not another one in its place.)
    for (let i = 0; i < 16; i += 2) expect(Math.hypot(b.walls![i]! - a.walls![i]!, b.walls![i + 1]! - a.walls![i + 1]!) * unit).toBeLessThan(14);
    expect(moveOf([0, 0, 1, 0, 0, 1], [0, 0, 1, 0, 5, 1])).not.toBeNull();
    expect(moveOf([0, 0, 1, 0, 1, 1, 0, 1], [0, 0, 1, 0, 3, 3, 0, 1])).toBeNull();
  });
});
