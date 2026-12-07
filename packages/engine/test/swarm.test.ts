import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, type SceneV1 } from '../src';

const scene = (t: number, extra: Record<string, unknown> = {}, goalX = 400): SceneV1 => ({
  version: 1, at: t, document: { width: 1200, height: 800 },
  objects: [
    { kind: 'shape', id: 'fish', name: 'Fish', shape: 'rectangle', params: { width: 20, height: 6 }, stack: [
      { id: 'grid', type: 'clone', params: { mode: 'grid', columns: 5, rows: 4, spacing: [1.5, 4] } },
      { id: 'swarm', type: 'swarm', params: { goals: ['goal'], speed: 240, turn: 0.2, twitch: 0, time: t, ...extra } },
    ] },
    { kind: 'shape', id: 'goal', name: 'Goal', shape: 'ellipse', params: { width: 10, height: 10 }, transform: { x: goalX, y: 0 }, visible: false, stack: [] },
  ],
} as unknown as SceneV1);

const centres = (engine: ReturnType<typeof createEngine>, s: SceneV1) =>
  engine.evaluateDocument(s).geometry.shapes.filter((shape) => shape.node === 'fish').map((shape) => { const b = bounds({ viewBox: [0, 0, 0, 0], shapes: [shape] }); return [b.x + b.width / 2, b.y + b.height / 2] as const; });
const mean = (pts: (readonly [number, number])[]) => [pts.reduce((sum, q) => sum + q[0], 0) / pts.length, pts.reduce((sum, q) => sum + q[1], 0) / pts.length] as const;

describe('Swarm', () => {
  it('the elements travel towards the goal, frame after frame', () => {
    const engine = createEngine(builtins);
    const start = centres(engine, scene(0));
    expect(start).toHaveLength(20);
    let now = start;
    for (let f = 1; f <= 90; f++) now = centres(engine, scene(f / 30));
    const far = (pts: (readonly [number, number])[]) => Math.hypot(mean(pts)[0] - 400, mean(pts)[1]);
    expect(far(now)).toBeLessThan(far(start) / 3);
    // The same frame again: nobody moves.
    expect(centres(engine, scene(3))).toEqual(now);
  });

  it('is the same whatever the frames it was asked: one jump or many steps', () => {
    const a = createEngine(builtins), b = createEngine(builtins);
    for (let f = 0; f <= 30; f++) centres(a, scene(f / 30));
    const stepped = centres(a, scene(1));
    // (Each engine's Swarm has its own id here only by being asked apart: start again from 0.)
    centres(b, scene(0));
    expect(centres(b, scene(1))).toEqual(stepped);
  });

  it('with Separation they keep apart around the goal', () => {
    const nearest = (pts: (readonly [number, number])[]) => Math.min(...pts.flatMap((p, i) => pts.slice(i + 1).map((q) => Math.hypot(p[0] - q[0], p[1] - q[1]))));
    const run = (extra: Record<string, unknown>) => { const engine = createEngine(builtins); let now = centres(engine, scene(0, extra, 0)); for (let f = 1; f <= 150; f++) now = centres(engine, scene(f / 30, extra, 0)); return now; };
    const spread = (pts: (readonly [number, number])[]) => { const m = mean(pts); return pts.reduce((sum, q) => sum + Math.hypot(q[0] - m[0], q[1] - m[1]), 0) / pts.length; };
    const apart = run({ separation: 40, speed: 60 }), together = run({ speed: 60 });
    // Without it they pile up on the goal; with it they make a cloud around it.
    expect(nearest(together)).toBeLessThan(1);
    expect(nearest(apart)).toBeGreaterThan(5);
    expect(spread(apart)).toBeGreaterThan(spread(together) * 5);
  });
});
