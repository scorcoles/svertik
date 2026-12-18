import { describe, expect, it } from 'vitest';
import { builtins, createEngine, flockAt, flownOver, nearestWall, obstaclesIn, SWARM_FACES, swarmGoals, swarmObstacles, swarmSpots, type Geometry, type ModifierDef, type SceneV1, type SwarmObstacles } from '../src';

type Target = NonNullable<Parameters<typeof swarmGoals>[1]>;
/** What an effect of an object at (x, z) sees of the others. */
function lookFrom(others: unknown[], transform: Record<string, number> = {}): Target {
  let look: Target | undefined;
  const spy: ModifierDef = { type: 'spy', label: 'Spy', kind: 'deformer', params: {}, apply(geo: Geometry, _p: unknown, ctx: { target?: Target }) { if (ctx.target?.('ball') || ctx.target?.('card')) look = ctx.target; return geo; } } as never;
  createEngine([...builtins, spy]).evaluateDocument({ version: 1, document: { width: 800, height: 600 }, objects: [
    { kind: 'shape', id: 'me', name: 'Me', shape: 'rectangle', params: { width: 10, height: 10 }, transform, stack: [{ id: 's', type: 'spy', params: {} }] }, ...others,
  ] } as unknown as SceneV1);
  return look!;
}
const ball = (transform = {}, shape = 'sphere', params: Record<string, unknown> = { radius: 100 }) => ({ kind: 'shape', id: 'ball', name: 'Ball', shape, params, transform, stack: [] });
const card = (transform = {}) => ({ kind: 'shape', id: 'card', name: 'Card', shape: 'rectangle', params: { width: 200, height: 200, fill: true }, transform, stack: [] });
const nearest = (o: SwarmObstacles, x: number, y: number, z: number, clear = 400) => { const out = new Float64Array(5); nearestWall(o, x, y, z, 400, clear, out); return [...out]; };

describe('Swarm › Depth: other objects in space', () => {
  it('goals are as near as their Z says, in the Swarm\'s own coordinates, where they can be reached', () => {
    expect(swarmGoals(['ball'], lookFrom([ball({ x: 50, z: 120 })]), 400)![0]![2]).toBeCloseTo(120);
    expect(swarmGoals(['ball'], lookFrom([ball({ x: 50, z: 120 })], { z: 20, scale: 2 }), 400)![0]![2]).toBeCloseTo(50);
    expect(swarmGoals(['ball'], lookFrom([ball({ z: 5000 })]), 400)![0]![2]).toBeCloseTo(300);
    expect(swarmGoals(['ball'], lookFrom([ball({ z: 120 })]))![0]![2]).toBe(0);
  });

  it('flies to a goal nearer than the drawing', () => {
    const homes = Array.from({ length: 20 }, (_, i) => [i * 20, 0]).flat();
    let f = flockAt('near', homes, { speed: 200, turn: 0.2, twitch: 0, separation: 0, depth: 300, time: 0, seed: 1 }, [[200, 0, 200]]);
    const run = (z: number) => { let sum = 0; for (let t = 1; t <= 240; t++) { f = flockAt(`near${z}`, homes, { speed: 200, turn: 0.2, twitch: 0, separation: 0, depth: 300, time: t / 30, seed: 1 }, [[200, 0, z]]); if (t > 120) sum += f.z.reduce((a, b) => a + b, 0) / f.z.length / 120; } return sum; };
    expect(run(200)).toBeGreaterThan(120);
    expect(run(-200)).toBeLessThan(-120);
  });

  it('a solid is its real surface, on every side, inside and through its hole', () => {
    const round = swarmObstacles(['ball'], lookFrom([ball({ x: 30 })]), true)!;
    expect(round.faces.length / 9).toBeLessThanOrEqual(SWARM_FACES);
    expect(round.faces.length / 9).toBeGreaterThan(200);
    for (const [x, y, z] of [[230, 0, 0], [30, 0, 200], [30, -200, 0], [30 + 120, 120, -100]] as const) {
      const [ox, oy, oz, d, inside] = nearest(round, x, y, z), r = Math.hypot(x - 30, y, z);
      expect(d).toBeGreaterThan(r - 101); expect(d).toBeLessThan(r - 90); expect(inside).toBe(0);
      expect((ox! * (x - 30) + oy! * y + oz! * z) / (d! * r)).toBeGreaterThan(0.95);
    }
    expect(nearest(round, 60, 10, 40)[4]).toBe(1);
    const ring = swarmObstacles(['ball'], lookFrom([ball({}, 'torus', { radius: 100, tube: 30 })]), true)!;
    expect(nearest(ring, 0, 0, 0)[4]).toBe(0);
    expect(nearest(ring, 100, 0, 0)[4]! + nearest(ring, 0, 100, 0)[4]! + nearest(ring, 0, 0, 100)[4]!).toBeGreaterThan(0);
  });

  it('a flat drawing is a sheet at its Z, flown over or under while the Depth gives room for it', () => {
    const sheet = swarmObstacles(['card'], lookFrom([card({ z: 50 })]), true)!;
    expect(nearest(sheet, 0, 0, 80, 20)).toEqual([0, 0, 30, 30, 0]);
    expect(nearest(sheet, 10, 10, 20, 20)[2]).toBeCloseTo(-30);
    expect(nearest(sheet, 140, 0, 80, 20)[3]).toBeCloseTo(50);
    expect(flownOver(0, 100, 20)).toBe(true); expect(flownOver(0, 15, 20)).toBe(false); expect(flownOver(0, 0, 0)).toBe(false);
    // No room: all the way through, as without Depth.
    expect(nearest(sheet, 90, 0, 80, 1000).slice(2)).toEqual([0, expect.closeTo(10), 1]);
    expect(obstaclesIn([])).toMatchObject({ sheets: [] });
  });

  it('keeps a flock out of a solid in its way', () => {
    const round = swarmObstacles(['ball'], lookFrom([ball()]), true)!, homes = Array.from({ length: 60 }, (_, i) => [-300, (i - 30) * 4]).flat();
    let deepest = Infinity;
    for (let t = 0; t <= 200; t++) {
      const f = flockAt('round', homes, { speed: 250, turn: 0.2, twitch: 4, separation: 10, clearance: 20, depth: 200, time: t / 30, seed: 2 }, [[300, 0, 0]], undefined, round);
      for (let i = 0; i < 60; i++) deepest = Math.min(deepest, Math.hypot(f.at[i * 2]!, f.at[i * 2 + 1]!, f.z[i]!));
    }
    expect(deepest).toBeGreaterThan(95);
  });

  it('Aim Outline covers a solid all over', () => {
    const homes = Array.from({ length: 300 }, (_, i) => [(i % 20) * 20 - 190, Math.floor(i / 20) * 20 - 140]).flat();
    const spots = swarmSpots(['ball'], lookFrom([ball()]), homes, 0, 400)!;
    expect(spots).toHaveLength(900);
    let front = 0;
    for (let i = 0; i < 300; i++) { const r = Math.hypot(spots[i * 3]!, spots[i * 3 + 1]!, spots[i * 3 + 2]!); expect(r).toBeGreaterThan(90); expect(r).toBeLessThan(101); if (spots[i * 3 + 2]! > 0) front++; }
    expect(front).toBeGreaterThan(110); expect(front).toBeLessThan(190);
  });
});
