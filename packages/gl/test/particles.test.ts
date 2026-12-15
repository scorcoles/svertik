import { describe, expect, it } from 'vitest';
import { builtins, createEngine, sampleScene, type Geometry, type SceneV1 } from '@svertik/engine';
import { glModifiers } from '../src/modifiers';
import { createPainter } from '../src/painter';
import { editedStill, particleBatchOf } from '../src/particles';
import { tuning } from '../src/tuning';

const scene = (stack: unknown[], more: Record<string, unknown> = {}): SceneV1 => ({
  version: 1,
  document: { width: 1000, height: 1000 },
  objects: [{ kind: 'shape', id: 'dot', name: 'Dot', shape: 'rectangle', params: { width: 400, height: 200, fill: true, fillColor: '#ff8000' }, stack, ...more }],
} as unknown as SceneV1);
const smoke = { id: 'smoke', type: 'particles', params: { emission: 'stream', count: 20000, lifetime: 4, emitter: 'box', area: [0.5, 0.5], speed: 0.1, direction: -90, spread: 90, size: 0.01, gravity: 0.5 } };
const gpu = () => createEngine(glModifiers(builtins), { locals: true });
const at = (s: SceneV1, t: number): Geometry => gpu().evaluateDocument({ ...sampleScene(s, t), at: t } as SceneV1).geometry;

describe('svertikGL Particles', () => {
  it('without compute shaders: the engine\'s shapes, 512 at most', () => {
    const made = at(scene([smoke]), 1);
    expect(made.shapes.some((shape) => particleBatchOf(shape))).toBe(false);
    expect(made.shapes.length).toBeGreaterThan(50);
    expect(made.shapes.length).toBeLessThanOrEqual(512);
  });

  it('with them: one shape that stands for them all, and what the simulation needs', () => {
    tuning.compute = true;
    try {
      const made = at(scene([{ id: 'air', type: 'wind', params: { speed: 200, steady: 0, turbulence: 1 } }, smoke]), 1);
      expect(made.shapes).toHaveLength(1);
      const { spec, fill, stroke } = particleBatchOf(made.shapes[0])!;
      expect([fill, stroke]).toEqual([true, false]);
      expect(spec.count).toBe(20000);
      expect(spec.stream).toBe(true);
      expect(spec.interval).toBeCloseTo(4 / 20000, 9);
      // Lengths in the drawing's units: fractions of the larger side of its box (400).
      expect(spec.speed).toBeCloseTo(40, 6);
      expect(spec.gravity).toBeCloseTo(200, 6);
      expect(spec.area).toEqual([200, 100]);
      expect(spec.size).toBeCloseTo(0.01, 9);
      expect(spec.emitter).toBe(2);
      expect(spec.direction).toBeCloseTo(-Math.PI / 2, 9);
      // The Wind before it: the air that carries them.
      expect(spec.wind?.steady).toBe(0);
      expect(Math.hypot(...spec.wind!.velocity)).toBeCloseTo(200, 6);
      // The painter takes them, and owes the simulation its steps.
      const painter = createPainter();
      painter.update(made, 1);
      expect(painter.particles).toHaveLength(1);
      expect(painter.particles[0]!.steps).toBeGreaterThan(0);
      expect(painter.particles[0]!.place).toBe(true);
      painter.dispose();
      // What the shader doesn't do stays the engine's: an effect after it, Keep source, a burst handed to a simulation.
      expect(at(scene([smoke, { id: 'tw', type: 'twist', params: { angle: 30 } }]), 1).shapes.some((shape) => particleBatchOf(shape))).toBe(false);
      expect(at(scene([{ ...smoke, params: { ...smoke.params, keepSource: true } }]), 1).shapes.some((shape) => particleBatchOf(shape))).toBe(false);
      expect(at(scene([{ ...smoke, params: { ...smoke.params, emission: 'burst', motion: 'impulse' } }]), 1).shapes.some((shape) => particleBatchOf(shape))).toBe(false);
      // A burst: every slot born at once, gone after its lifetime.
      const burst = particleBatchOf(at(scene([{ ...smoke, params: { ...smoke.params, emission: 'burst' } }]), 1).shapes[0])!.spec;
      expect([burst.stream, burst.interval]).toEqual([false, 0]);
      expect(at(scene([{ ...smoke, params: { ...smoke.params, emission: 'burst' } }]), 5).shapes).toHaveLength(0);
    } finally { tuning.compute = false; }
  });

  it('edited while paused: run again when what moves them changes, not for how they look nor while playing', () => {
    tuning.compute = true;
    try {
      const rain = (params: Record<string, unknown>, t = 1) => particleBatchOf(at(scene([{ id: 'wind', type: 'wind', params: { speed: 100 } }, { ...smoke, params: { ...smoke.params, time: t, ...params } }]), 1).shapes[0])!.spec;
      const was = rain({});
      expect(editedStill(null, was)).toBe(false);
      expect(editedStill(was, rain({}))).toBe(false);
      expect(editedStill(was, rain({ direction: 30 }))).toBe(true);
      expect(editedStill(was, rain({ area: [1, 0.5] }))).toBe(true);
      expect(editedStill(was, rain({ size: 0.02, fade: 0.2 }))).toBe(false);
      expect(editedStill(was, rain({ direction: 30 }, 1.1))).toBe(false);
    } finally { tuning.compute = false; }
  });
});
