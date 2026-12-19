import { describe, expect, it } from 'vitest';
import { builtins, createEngine, flockAt, flownOver, nearestWall, obstaclesIn, swarmGoals, swarmObstacles, swarmSpots, type Geometry, type ModifierDef, type SceneV1, type SwarmObstacles } from '../src';
import { gridInDepth, rasterizeInDepth } from '../src/modifiers/flow';
import { airAt } from '../src/modifiers/wind-field';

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
    expect(round.solids).toHaveLength(1);
    for (const [x, y, z] of [[230, 0, 0], [30, 0, 200], [30, -200, 0], [30 + 120, 120, -100]] as const) {
      const [ox, oy, oz, d, inside] = nearest(round, x, y, z), r = Math.hypot(x - 30, y, z);
      expect(d).toBeGreaterThan(r - 101); expect(d).toBeLessThan(r - 90); expect(inside).toBe(0);
      expect((ox! * (x - 30) + oy! * y + oz! * z) / (d! * r)).toBeGreaterThan(0.95);
    }
    expect(nearest(round, 60, 10, 40)[4]).toBe(1);
    const ring = swarmObstacles(['ball'], lookFrom([ball({}, 'torus', { radius: 100, tube: 30 })]), true)!;
    expect(nearest(ring, 0, 0, 0)[4]).toBe(0);
    // Turned, it is the same field in another place; the real surface on every side of it.
    const turned = swarmObstacles(['ball'], lookFrom([ball({}, 'torus', { radius: 100, tube: 30, rotateX: 40, rotateY: 70 })]), true)!;
    expect(turned.solids[0]!.field).toBe(ring.solids[0]!.field);
    expect(turned.solids[0]!.into).not.toEqual(ring.solids[0]!.into);
    // Away from the surface by what it says: what is left is on it.
    for (const [x, y, z] of [[60, 10, 20], [-90, 70, -30], [20, -130, 60], [300, 0, 40]] as const) {
      const [ox, oy, oz] = nearest(turned, x, y, z);
      expect(Math.abs(nearest(turned, x - ox!, y - oy!, z - oz!)[3]!)).toBeLessThan(4);
    }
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

  it('Aim Outline: each keeps its spot while the goals move', () => {
    const homes = Array.from({ length: 40 }, (_, i) => [(i % 8) * 20, Math.floor(i / 8) * 20]).flat(), stay = (time: number) => ({ id: 'kept', time });
    const first = swarmSpots(['ball'], lookFrom([card({}), ball({ x: 0 })]), homes, 0, 400, stay(0))!, after = swarmSpots(['ball'], lookFrom([ball({ x: 300, y: -200 })]), homes, 0, 400, stay(1))!;
    for (let i = 0; i < 40; i++) { expect(after[i * 3]! - first[i * 3]!).toBeCloseTo(300); expect(after[i * 3 + 1]! - first[i * 3 + 1]!).toBeCloseTo(-200); }
  });

  it('a Wind leans towards the viewer by Rise, and its eddies change and push in depth too', () => {
    const wind = { velocity: [100, 40] as [number, number], gust: 0.4, gustRate: 0.4, turbulence: 0.6, scale: 120, catch: 5, seed: 3 };
    for (const spec of [wind, { ...wind, from: [10, 20] as [number, number] }, { ...wind, steady: 0.3 }]) {
      const flat = airAt([spec], 70, -30, 2.4, [0, 0]), deep = airAt([spec], 70, -30, 2.4, [0, 0, 0], 0);
      // In the drawing's own plane it blows as ever (but where it travels in depth).
      expect(deep[0]).toBeCloseTo(flat[0], 6); expect(deep[1]).toBeCloseTo(flat[1], 6);
      expect(airAt([spec], 70, -30, 2.4, [0, 0, 0], 90)[0]).not.toBeCloseTo(flat[0], 2);
    }
    expect(Math.abs(airAt([wind], 70, -30, 2.4, [0, 0, 0], 60)[2])).toBeGreaterThan(0.1);
    const calm = { ...wind, gust: 0, turbulence: 0 };
    expect(airAt([{ ...calm, velocity: [0, 0], rise: 80 }], 5, 5, 1, [0, 0, 0], 10)).toEqual([0, 0, 80]);
    expect(airAt([{ ...calm, velocity: [0, 0], rise: 80 }], 5, 5, 1, [0, 0])).toEqual([0, 0]);
    // Out of a point: away from it in space.
    const out = airAt([{ ...calm, velocity: [100, 0], from: [0, 0] }], 30, 0, 1, [0, 0, 0], 40);
    expect(out[0]).toBeCloseTo(60); expect(out[2]).toBeCloseTo(80);
    const homes = Array.from({ length: 30 }, (_, i) => [i * 20, 0]).flat();
    const fly = (rise: number) => { let f; for (let t = 0; t <= 30; t++) f = flockAt(`rise${rise}`, homes, { speed: 0, turn: 0, twitch: 0, separation: 0, depth: 400, time: t / 30, seed: 1 }, [], undefined, undefined, [{ ...calm, velocity: [0, 0], rise }]); return f!.z.reduce((a, b) => a + b, 0) / 30; };
    expect(fly(150) - fly(-150)).toBeGreaterThan(150);
  });

  it('a Flow in depth covers it with cubic cells, and its obstacles take their own body', () => {
    const { across, layers, near } = gridInDepth(800, 192, 200);
    expect(across * across * layers).toBeLessThanOrEqual(2 ** 18);
    expect((layers * 800) / across).toBeGreaterThanOrEqual(400);
    expect(near).toBeCloseTo((-layers * 800) / across / 2);
    const cell = 800 / across, look = lookFrom([ball({ x: 100 }), card({ x: -200, z: 60 })]), box: [number, number, number, number] = [-400, -400, 800, 800];
    const solid = rasterizeInDepth(['ball', 'card'].map((id) => ({ drawing: look(id)!, space: look.space!(id) })), box, across, layers, near);
    const at = (x: number, y: number, z: number) => solid[Math.floor((z - near) / cell) * across * across + Math.floor((y + 400) / cell) * across + Math.floor((x + 400) / cell)];
    expect([at(100, 0, 0), at(100, 0, 80), at(100, 0, -80), at(40, 50, 30)]).toEqual([1, 1, 1, 1]);
    expect([at(100, 0, 130), at(100, 0, -130), at(230, 0, 0), at(180, 80, 60)]).toEqual([0, 0, 0, 0]);
    // A sphere's share of cells, as its volume.
    let count = 0;
    for (let k = 0; k < solid.length; k++) if (solid[k] && (k % across) * cell - 400 > -60) count++;
    expect((count * cell ** 3) / ((4 / 3) * Math.PI * 100 ** 3)).toBeGreaterThan(0.85); expect((count * cell ** 3) / ((4 / 3) * Math.PI * 100 ** 3)).toBeLessThan(1.1);
    // A flat drawing: the one layer it stands in.
    expect([at(-200, 0, 60), at(-200, 0, 60 - cell * 1.5), at(-200, 0, 60 + cell * 1.5)]).toEqual([1, 0, 0]);
  });
});
