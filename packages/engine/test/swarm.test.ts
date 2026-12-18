import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, sampleScene, startStackProfile, stopStackProfile, type SceneV1 } from '../src';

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

  it('a single frame far ahead steps towards its goals, also when they come later in the scene', () => {
    const scene = {
      version: 1, document: { width: 800, height: 600 }, animation: { duration: 10, infinite: true, loop: false, fps: 30, tracks: [] },
      objects: [
        { kind: 'shape', id: 'dots', name: 'Dots', shape: 'ellipse', params: { width: 4, height: 4 }, stack: [
          { id: 'grid', type: 'clone', params: { mode: 'grid', columns: 10, rows: 10, spacing: [10, 10] } },
          { id: 'far-swarm', type: 'swarm', params: { goals: ['lure'], speed: 200, turn: 0.1, twitch: 2 } }] },
        { kind: 'shape', id: 'lure', name: 'Lure', shape: 'ellipse', params: { width: 4, height: 4 }, transform: { x: 150, y: 50 }, visible: false, stack: [] },
      ],
    } as unknown as SceneV1;
    const box = bounds(createEngine(builtins).evaluateDocument(sampleScene(scene, 8)).geometry);
    expect(box.width).toBeLessThan(200);
    expect(Math.abs(box.x + box.width / 2 - 150)).toBeLessThan(60);
  });

  it('Alignment makes neighbours head the same way', () => {
    // (A flock small enough for all to see each other: larger ones agree patch by patch. No goals: each would
    // circle its own place.)
    const scene = (alignment: number, id: string) => ({
      version: 1, document: { width: 800, height: 600 }, animation: { duration: 10, infinite: true, loop: false, fps: 30, tracks: [] },
      objects: [
        { kind: 'shape', id: 'darts', name: 'Darts', shape: 'rectangle', params: { width: 8, height: 2 }, stack: [
          { id: 'grid', type: 'clone', params: { mode: 'grid', columns: 4, rows: 4, spacing: [1.5, 5] } },
          { id, type: 'swarm', params: { speed: 100, turn: 0.1, twitch: 3, alignment, range: 200 } }] },
      ],
    }) as unknown as SceneV1;
    // How much the darts agree on where they head: the length of their mean direction (1: all the same way).
    const order = (s: SceneV1) => {
      const engine = createEngine(builtins);
      let geo = engine.evaluateDocument(sampleScene(s, 0)).geometry;
      for (let f = 1; f <= 90; f++) geo = engine.evaluateDocument(sampleScene(s, f / 30)).geometry;
      let x = 0, y = 0;
      for (const shape of geo.shapes.slice(0, 16)) { const [a, b] = [shape.subpaths[0]!.start, shape.subpaths[0]!.segs[0]!.p]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; x += (b[0] - a[0]) / l; y += (b[1] - a[1]) / l; }
      return Math.hypot(x, y) / 16;
    };
    expect(order(scene(0.8, 'aligned'))).toBeGreaterThan(order(scene(0, 'loose')) + 0.2);
  });

  it('Arrive gathers them around the goal instead of circling it', () => {
    const scene = (arrive: number, id: string) => ({
      version: 1, document: { width: 800, height: 600 }, animation: { duration: 10, infinite: true, loop: false, fps: 30, tracks: [] },
      objects: [
        { kind: 'shape', id: 'dots', name: 'Dots', shape: 'ellipse', params: { width: 4, height: 4 }, stack: [
          { id: 'grid', type: 'clone', params: { mode: 'grid', columns: 8, rows: 8, spacing: [10, 10] } },
          { id, type: 'swarm', params: { goals: ['lure'], speed: 300, turn: 0.05, twitch: 0, arrive } }] },
        { kind: 'shape', id: 'lure', name: 'Lure', shape: 'ellipse', params: { width: 4, height: 4 }, visible: false, stack: [] },
      ],
    }) as unknown as SceneV1;
    // How far from the goal they are, on average, after a while.
    const spread = (s: SceneV1) => {
      const engine = createEngine(builtins);
      let geo = engine.evaluateDocument(sampleScene(s, 0)).geometry;
      for (let f = 1; f <= 240; f++) geo = engine.evaluateDocument(sampleScene(s, f / 30)).geometry;
      let sum = 0;
      for (const shape of geo.shapes) { const b = bounds({ viewBox: [0, 0, 0, 0], shapes: [shape] }); sum += Math.hypot(b.x + b.width / 2, b.y + b.height / 2); }
      return sum / geo.shapes.length;
    };
    expect(spread(scene(300, 'arriving'))).toBeLessThan(spread(scene(0, 'circling')) * 0.6);
  });

  it('the stack profile says what each effect cost, by object and effect', () => {
    const scene = {
      version: 1, animation: { duration: 10, infinite: true, loop: false, fps: 30, tracks: [] }, objects: [{ kind: 'shape', id: 'dots', name: 'Dots', shape: 'ellipse', params: { width: 4, height: 4 }, stack: [
        { id: 'grid', type: 'clone', params: { mode: 'grid', columns: 10, rows: 10, spacing: [10, 10] } },
        { id: 'profiled-swarm', type: 'swarm', name: 'Flock', params: { speed: 200, separation: 10 } }] }],
    } as unknown as SceneV1;
    const engine = createEngine(builtins);
    startStackProfile();
    for (let f = 0; f <= 10; f++) engine.evaluateDocument(sampleScene(scene, f / 30));
    const costs = stopStackProfile(scene);
    expect(costs.map((c) => `${c.node} > ${c.effect}`).sort()).toEqual(['Dots > Flock', 'Dots > clone']);
    expect(costs.find((c) => c.type === 'swarm')!.calls).toBeGreaterThanOrEqual(11);
    expect(costs.every((c) => c.ms >= 0)).toBe(true);
    // (Stopped: nothing more is added.)
    engine.evaluateDocument(sampleScene(scene, 1));
    expect(stopStackProfile(scene)).toEqual([]);
  });
});

describe('swarm aim outline', () => {
  it('gives each element its own spot on the outline, on its side, spread evenly', async () => {
    const { swarmSpots } = await import('../src');
    const { buildShape } = await import('../src');
    const circle = buildShape('ellipse', { width: 200, height: 200, fill: true });
    const homes = [300, 0, -300, 0, 0, 300, 0, -300];
    const spots = swarmSpots(['ring'], () => circle, homes, 0)!;
    expect(spots).toHaveLength(12);
    for (let i = 0; i < 4; i++) {
      expect(Math.hypot(spots[i * 3]!, spots[i * 3 + 1]!)).toBeCloseTo(100, 0);
      // On its own side: the spot points the way its element starts from.
      expect(spots[i * 3]! * homes[i * 2]! + spots[i * 3 + 1]! * homes[i * 2 + 1]!).toBeGreaterThan(0);
    }
    expect(swarmSpots(['ring'], () => null, homes, 0)).toBeNull();
    expect(swarmSpots([], () => null, homes, 0)).toHaveLength(0);
  });
});
