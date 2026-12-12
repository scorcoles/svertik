import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, sampleScene, validateScene, type SceneV1 } from '../src';
import { airAt } from '../src/modifiers/wind-field';

const line = '<svg viewBox="-80 -80 160 160"><path d="M-80 0H80" fill="none" stroke="#111111" stroke-width="2"/></svg>';
const square = '<svg viewBox="-40 -40 80 80"><rect x="-40" y="-40" width="80" height="80" fill="#09fdd1"/></svg>';
const steady = { speed: 300, gust: 0, turbulence: 0, catch: 3 };

describe('Wind', () => {
  it('only adds metadata: the air as a velocity', () => {
    const engine = createEngine(builtins);
    const original = engine.evaluateStack({ source: square, stack: [] });
    const blown = engine.evaluateStack({ source: square, stack: [{ id: 'w', type: 'wind', params: { direction: 90, speed: 200 } }] });
    expect(blown.shapes[0]!.subpaths).toEqual(original.shapes[0]!.subpaths);
    const [vx, vy] = blown.shapes[0]!.wind![0]!.velocity;
    expect(vx).toBeCloseTo(0, 6);
    expect(vy).toBeCloseTo(200, 6);
  });

  it('gusts change the speed over time, never backwards; eddies bend it from place to place', () => {
    const spec = { velocity: [100, 0] as [number, number], gust: 1, gustRate: 1, turbulence: 0, scale: 100, catch: 3, seed: 3 };
    const speeds = Array.from({ length: 40 }, (_, i) => airAt([spec], 0, 0, i * 0.25, [0, 0])[0]);
    expect(Math.min(...speeds)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...speeds) - Math.min(...speeds)).toBeGreaterThan(50);
    const eddies = { ...spec, gust: 0, turbulence: 1 };
    const ys = Array.from({ length: 20 }, (_, i) => airAt([eddies], i * 37, i * 53, 0, [0, 0])[1]);
    expect(Math.max(...ys.map(Math.abs))).toBeGreaterThan(5);
    // Deterministic.
    expect(airAt([eddies], 12, 34, 1.5, [0, 0])).toEqual(airAt([eddies], 12, 34, 1.5, [0, 0]));
  });

  it('Steady 0: the air only stirs, with no mean push', () => {
    const spec = { velocity: [200, 0] as [number, number], steady: 0, gust: 0.5, gustRate: 1, turbulence: 1, scale: 80, catch: 3, seed: 5 };
    // No eddies: no air at all.
    expect(airAt([{ ...spec, turbulence: 0 }], 10, 20, 1, [0, 0])).toEqual([0, 0]);
    let sx = 0, sy = 0, most = 0;
    const n = 4000;
    for (let i = 0; i < n; i++) {
      const [x, y] = airAt([spec], (i % 63) * 29.7, Math.floor(i / 63) * 31.3, 2, [0, 0]);
      sx += x; sy += y; most = Math.max(most, Math.hypot(x, y));
    }
    expect(most).toBeGreaterThan(60);
    expect(Math.abs(sx / n)).toBeLessThan(12);
    expect(Math.abs(sy / n)).toBeLessThan(12);
    // At the start, the same eddies as with the mean wind, less that mean.
    const full = airAt([{ ...spec, steady: 1, gust: 0 }], 40, 70, 0, [0, 0]), none = airAt([{ ...spec, gust: 0 }], 40, 70, 0, [0, 0]);
    expect(full[0] - none[0]).toBeCloseTo(200, 6);
    expect(full[1]).toBeCloseTo(none[1], 6);
  });

  it('its eddies travel with as much of the wind as pushes: with Steady 0 they stay where they are', () => {
    const base = { velocity: [200, 0] as [number, number], gust: 0, gustRate: 0, turbulence: 1, scale: 80, catch: 3, seed: 5 };
    // How far the eddies at (x, t) look like those 0.2 s later, at the same place or 40 px downwind.
    const gap = (steady: number, shift: number) => {
      let d = 0;
      for (let i = 0; i < 400; i++) {
        const x = (i % 20) * 37.1, y = Math.floor(i / 20) * 41.3;
        const a = airAt([{ ...base, steady }], x, y, 1, [0, 0]), b = airAt([{ ...base, steady }], x + shift, y, 1.2, [0, 0]);
        d += Math.hypot(a[0] - b[0], a[1] - b[1]);
      }
      return d / 400;
    };
    // Steady 1: carried 40 px downwind in 0.2 s.
    expect(gap(1, 40)).toBeLessThan(gap(1, 0) * 0.3);
    // Steady 0: still there, only changing slowly.
    expect(gap(0, 0)).toBeLessThan(gap(0, 40) * 0.5);
  });

  it('blows out of a point with Aim: Outward, Direction measured from the line out of it', () => {
    const spec = { velocity: [200, 0] as [number, number], from: [100, 100] as [number, number], gust: 0, gustRate: 0, turbulence: 0, scale: 80, catch: 3, seed: 5 };
    const right = airAt([spec], 300, 100, 1, [0, 0]), below = airAt([spec], 100, 400, 1, [0, 0]), centre = airAt([spec], 100, 100, 1, [0, 0]);
    expect(right[0]).toBeCloseTo(200); expect(right[1]).toBeCloseTo(0);
    expect(below[0]).toBeCloseTo(0); expect(below[1]).toBeCloseTo(200);
    expect(Math.hypot(...centre)).toBe(0);
    // Direction 90: around the point.
    const around = airAt([{ ...spec, velocity: [0, 200] }], 300, 100, 1, [0, 0]);
    expect(around[0]).toBeCloseTo(0); expect(around[1]).toBeCloseTo(200);
  });

  it('carries a rigid body under Gravity towards the air speed', () => {
    const geo = createEngine(builtins).evaluateStack({ source: square, stack: [
      { id: 'w', type: 'wind', params: steady },
      { id: 'g', type: 'gravity', params: { time: 1, gravity: 0, floor: [0.5, 50] } },
    ] });
    // v = 300 (1 − e^(−3t)): about 205 px in a second.
    expect(bounds(geo).x + 40).toBeGreaterThan(180);
    expect(bounds(geo).x + 40).toBeLessThan(230);
  });

  it('blows a fibre pinned at one end out to the side', () => {
    const run = (speed: number) => createEngine(builtins).evaluateStack({ source: line, stack: [
      { id: 's', type: 'softbody', params: { stiffness: 0.9, bending: 0.05 } },
      { id: 'p', type: 'pin', params: { points: [], ends: 'start' } },
      ...(speed ? [{ id: 'w', type: 'wind', params: { ...steady, speed, direction: 0 } }] : []),
      { id: 'g', type: 'gravity', params: { time: 2, gravity: 1, floor: [0.5, 20] } },
    ] }).shapes[0]!.subpaths[0]!.segs.at(-1)!.p;
    const calm = run(0), blown = run(800);
    expect(calm[1]).toBeGreaterThan(100);
    // It streams out with the wind instead of hanging straight down.
    expect(blown[0]).toBeGreaterThan(calm[0] + 60);
    expect(blown[1]).toBeLessThan(calm[1] - 30);
  });

  it('blows the bodies of a Physics group when it is on the group, before Physics', () => {
    const scene: SceneV1 = { version: 1, objects: [{ kind: 'group', id: 'world', name: 'World', stack: [
      { id: 'w', type: 'wind', params: steady },
      { id: 'physics', type: 'physics', params: { time: 1 } },
    ], children: [{ kind: 'object', id: 'box', name: 'Box', source: square, stack: [] }] }] };
    expect(validateScene(scene).warnings).toEqual([]);
    const box = bounds(createEngine(builtins).evaluateDocument(scene).geometry);
    expect(box.x + 40).toBeGreaterThan(180);
  });

  it('keeps gusts on the clock of a live Physics world', () => {
    const scene: SceneV1 = { version: 1, animation: { duration: 2, tracks: [] }, objects: [{ kind: 'group', id: 'world', name: 'World', stack: [
      { id: 'w', type: 'wind', params: { speed: 300, gust: 1, gustRate: 2, turbulence: 0, catch: 3 } },
      { id: 'physics', type: 'physics', params: { time: { $expr: 'scene.time', fallback: 0 } } },
    ], children: [{ kind: 'object', id: 'box', name: 'Box', source: square, stack: [] }] }] };
    const stepwise = createEngine(builtins), once = createEngine(builtins);
    let x = 0;
    for (let f = 0; f <= 30; f++) x = bounds(stepwise.evaluateDocument({ ...sampleScene(scene, f / 30), at: f / 30 }).geometry).x;
    // Frame by frame and straight to 1 s give the same world.
    expect(x).toBeCloseTo(bounds(once.evaluateDocument({ ...sampleScene(scene, 1), at: 1 }).geometry).x, 3);
  });

  it('blows a Rope sideways', () => {
    const sp = createEngine(builtins).evaluateStack({ source: line, stack: [
      { id: 'w', type: 'wind', params: { ...steady, direction: 0, speed: 600 } },
      { id: 'r', type: 'rope', params: { time: 3 } },
    ] }).shapes[0]!.subpaths[0]!;
    // Calm, it hangs symmetric (its middle at x = 0); the wind pushes the middle downwind.
    expect(sp.segs[Math.floor(sp.segs.length / 2)]!.p[0]).toBeGreaterThan(5);
  });

  it('warns when it is after the last simulation', () => {
    const scene: SceneV1 = { version: 1, objects: [{ kind: 'object', id: 'o', name: 'O', source: square, stack: [{ id: 'g', type: 'gravity', params: {} }, { id: 'w', type: 'wind', params: {} }] }] };
    expect(validateScene(scene).warnings.some((w) => w.includes('Wind is after'))).toBe(true);
  });
});
