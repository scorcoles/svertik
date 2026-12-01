// Physics › Rest after: once nothing has pushed the world for that long, it is held as it is.
import { describe, expect, it } from 'vitest';
import { builtins, createEngine, sampleScene, type SceneV1 } from '../src';

const pile = (settle: number): SceneV1 => ({
  version: 1,
  document: { width: 400, height: 300 },
  physicsBounds: true,
  animation: { duration: 20, fps: 30, tracks: [] },
  objects: [{
    kind: 'group', id: 'g', name: 'World',
    stack: [{ id: 'ph', type: 'physics', params: { time: { $expr: 'scene.time', fallback: 0 }, acceleration: [0, 1500], bounce: 0.1, friction: 0.7, settle } }],
    children: Array.from({ length: 12 }, (_, i) => ({ kind: 'shape', id: `b${i}`, name: `b${i}`, shape: 'rectangle', params: { width: 30, height: 30, fill: true }, transform: { x: -100 + (i % 4) * 60, y: -120 + Math.floor(i / 4) * 50, rotation: i * 13 }, stack: [] })),
  }],
} as unknown as SceneV1);

/** Frame by frame from 0 to `seconds` with one engine (as the players do), the geometry at each asked time. */
const play = (scene: SceneV1, seconds: number, at: number[]) => {
  const engine = createEngine(builtins), out = new Map<number, string>();
  for (let f = 0; f <= seconds * 30; f++) {
    const doc = engine.evaluateDocument({ ...sampleScene(scene, f / 30), at: f / 30 } as SceneV1);
    if (at.includes(f / 30)) out.set(f / 30, JSON.stringify(doc.geometry.shapes.map((s) => s.subpaths)));
  }
  return out;
};

describe('Physics Rest after', () => {
  it('holds the world still once nothing has pushed it for that long, and replays the same after a seek', () => {
    const frames = play(pile(2), 4, [2.5, 4]);
    expect(frames.get(2.5)).toBe(frames.get(4));
    // A fresh engine straight at 4 s (a seek) lands on the same rest.
    const engine = createEngine(builtins);
    const sought = engine.evaluateDocument({ ...sampleScene(pile(2), 4), at: 4 } as SceneV1);
    expect(JSON.stringify(sought.geometry.shapes.map((s) => s.subpaths))).toBe(frames.get(4));
  });
  it('is off by default (0): the world keeps stepping', () => {
    const frames = play(pile(0), 1, [0.5, 1]);
    expect(frames.get(0.5)).not.toBe(frames.get(1));
  });
});
