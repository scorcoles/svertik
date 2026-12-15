import { expect, it } from 'vitest';
import { bounds, builtins, createEngine, type SceneV1 } from '../src';

it('a Wind before a Swarm carries its elements, and Speed pulls them back to their place', () => {
  // How far the grid has gone to the right after `time` seconds (a steady wind of 40 px/s that way).
  const gone = (id: string, speed: number, time: number, blown: boolean) => {
    const geo = createEngine(builtins).evaluateDocument({ version: 1, objects: [{ kind: 'shape', id: 'o', name: 'o', shape: 'ellipse', params: { width: 4, height: 4, fill: true }, stack: [
      { id: 'grid', type: 'clone', params: { mode: 'grid', columns: 6, rows: 5, spacing: [3, 3] } },
      ...(blown ? [{ id: 'wind', type: 'wind', params: { speed: 40, gust: 0, turbulence: 0, catch: 10 } }] : []),
      { id, type: 'swarm', params: { speed, turn: 1, twitch: 0, arrive: 60, orient: false, time } },
    ] }] } as unknown as SceneV1).geometry;
    const b = bounds(geo);
    return b.x + b.width / 2;
  };
  expect(gone('still', 0, 2, false)).toBeCloseTo(0, 3);
  // Carried freely: 40 px/s, less the moment it takes to catch the air's speed (1/10 s).
  expect(gone('free', 0, 2, true)).toBeCloseTo(40 * 1.9, 0);
  // Held by its place: it stays where its pull (80 px/s at 60 px, less nearer) equals the wind, 30 px away.
  expect(gone('held', 80, 4, true)).toBeCloseTo(30, 0);
});
