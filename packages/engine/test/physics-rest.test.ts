// Physics › Rest after: once nothing has pushed the world for that long, it is held as it is.
import { describe, expect, it } from 'vitest';
import { builtins, createEngine, sampleScene, type SceneV1, type Shape } from '../src';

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
  it('holds the world still once it has been calm for that long, and replays the same after a seek', () => {
    const frames = play(pile(2), 8, [7, 8]);
    expect(frames.get(7)).toBe(frames.get(8));
    // A fresh engine straight at 8 s (a seek) lands on the same rest.
    const engine = createEngine(builtins);
    const sought = engine.evaluateDocument({ ...sampleScene(pile(2), 8), at: 8 } as SceneV1);
    expect(JSON.stringify(sought.geometry.shapes.map((s) => s.subpaths))).toBe(frames.get(8));
  });
  it('is off by default (0): the world keeps stepping', () => {
    const frames = play(pile(0), 1, [0.5, 1]);
    expect(frames.get(0.5)).not.toBe(frames.get(1));
  });
});

describe('Gravity Rest after', () => {
  const heap = (settle: number, bounce: number): SceneV1 => ({
    version: 1, document: { width: 600, height: 500 }, animation: { duration: 20, fps: 30, tracks: [] },
    objects: [{ kind: 'shape', id: 'r', name: 'r', shape: 'rectangle', params: { width: 27, height: 16, fill: true }, stack: [
      { id: 'c', type: 'clone', params: { mode: 'grid', columns: 8, rows: 6, spacing: [1.1, 1.9] } },
      { id: 'g', type: 'gravity', params: { time: { $expr: 'scene.time', fallback: 0 }, collisions: true, bounce, settle } },
    ] }],
  } as unknown as SceneV1);
  it('does not hold them on their way down, however short it is', () => {
    const held = play(heap(0.5, 0.1), 1, [0.5, 1]), free = play(heap(0, 0.1), 1, [0.5, 1]);
    expect(held.get(0.5)).toBe(free.get(0.5));
    expect(held.get(1)).toBe(free.get(1));
  });
  it('holds a pile that trembles but goes nowhere, bouncy too', () => {
    const frames = play(heap(1, 0.54), 12, [11, 12]);
    expect(frames.get(11)).toBe(frames.get(12));
  }, 20000);
});

describe('Physics Rest after with a burst', () => {
  it('does not hold pieces thrown by an explosion in mid-air: only a calm world rests', () => {
    const scene = {
      version: 1, document: { width: 800, height: 600 }, physicsBounds: true, animation: { duration: 10, fps: 30, tracks: [] },
      objects: [{ kind: 'shape', id: 't', name: 't', shape: 'polygon', params: { radius: 150, sides: 3, fill: true }, stack: [
        { id: 'c', type: 'crack', params: { mode: 'shatter', pattern: 'polygons', sides: 6, size: 40, grading: 1, separation: 4 } },
        { id: 'x', type: 'explosion', params: { motion: 'impulse', amount: 1, force: 1.5 } },
        { id: 'g', type: 'gravity', params: { time: { $expr: 'scene.time', fallback: 0 }, settle: 0.5, friction: 0.6, bounce: 0.2 } },
      ] }],
    } as unknown as SceneV1;
    const frames = play(scene, 1.2, [0.6, 1.2]);
    // With the old count (no push for 0.5 s) the burst froze at 0.5 s; now the pieces are still flying.
    expect(frames.get(0.6)).not.toBe(frames.get(1.2));
  });
});

describe('Arrange after Physics', () => {
  it('turns pieces a simulation turned back, so they land exactly on their counterparts', () => {
    const crack = { type: 'crack', params: { mode: 'shatter', pattern: 'polygons', sides: 6, size: 50, grading: 1, separation: 3, seed: 2 } };
    const scene = (amount: number) => ({
      version: 1, document: { width: 800, height: 600 }, physicsBounds: true, animation: { duration: 4, fps: 30, tracks: [] },
      objects: [
        { kind: 'shape', id: 't', name: 't', shape: 'polygon', params: { radius: 150, sides: 3, fill: true }, stack: [
          { id: 'c', ...crack },
          { id: 'x', type: 'explosion', params: { motion: 'impulse', amount: 1, force: 1, spin: 400 } },
          { id: 'g', type: 'gravity', params: { time: { $expr: 'scene.time', fallback: 0 } } },
          { id: 'a', type: 'arrange', params: { target: 'home', amount } },
        ] },
        { kind: 'shape', id: 'home', name: 'home', shape: 'polygon', params: { radius: 150, sides: 3, fill: true }, stack: [{ id: 'hc', ...crack }] },
      ],
    } as unknown as SceneV1);
    const engine = createEngine(builtins);
    let doc;
    for (let f = 0; f <= 45; f++) doc = engine.evaluateDocument({ ...sampleScene(scene(1), f / 30), at: f / 30 } as SceneV1);
    const box = (s: Shape) => { const ps = [s.subpaths[0]!.start, ...s.subpaths[0]!.segs.map((g) => g.p)]; return [Math.min(...ps.map((p) => p[0]!)), Math.min(...ps.map((p) => p[1]!)), Math.max(...ps.map((p) => p[0]!)), Math.max(...ps.map((p) => p[1]!))]; };
    const pieces = doc!.geometry.shapes.filter((s) => s.node === 't').map(box);
    const homes = doc!.geometry.shapes.filter((s) => s.node === 'home').map(box);
    expect(pieces.length).toBe(homes.length);
    pieces.forEach((b, i) => b.forEach((v, k) => expect(v).toBeCloseTo(homes[i]![k]!, 3)));
  });
});
