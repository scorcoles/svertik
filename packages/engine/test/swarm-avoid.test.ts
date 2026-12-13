import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '../src';

// A grid of dots swarming around their place (no goals), and three posts among them (a Clone of small squares).
const scene = (avoid: string[]): SceneV1 => ({
  version: 1,
  objects: [
    { kind: 'shape', id: 'dots', name: 'Dots', shape: 'ellipse', params: { width: 2, height: 2, fill: true }, stack: [
      { id: 'grid', type: 'clone', params: { mode: 'grid', columns: 30, rows: 30, spacing: [5, 5] } },
      // (Its own id per case: a flock is kept between evaluations by it.)
      { id: `swarm-${avoid.length}`, type: 'swarm', params: { speed: 60, turn: 0.2, twitch: 20, avoid, clearance: 30, orient: false, time: 3 } },
    ] },
    { kind: 'shape', id: 'posts', name: 'Posts', shape: 'rectangle', params: { width: 4, height: 4, fill: true }, visible: false, stack: [
      { id: 'row', type: 'clone', params: { mode: 'linear', count: 3, offset: [20, 0] } },
    ] },
  ],
} as unknown as SceneV1);

const nearest = (s: SceneV1) => {
  const engine = createEngine(builtins), geo = engine.evaluateDocument(s).geometry;
  const posts = engine.evaluateDocument({ ...s, objects: [{ ...(s.objects[1] as object), visible: true }] } as SceneV1).geometry.shapes.map((shape) => {
    const xs = shape.subpaths.flatMap((sp) => [sp.start[0], ...sp.segs.map((g) => g.p[0])]), ys = shape.subpaths.flatMap((sp) => [sp.start[1], ...sp.segs.map((g) => g.p[1])]);
    return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  });
  let best = Infinity;
  for (const shape of geo.shapes.filter((x) => x.node === 'dots')) {
    const p = shape.subpaths[0]!.start;
    for (const [x, y] of posts) best = Math.min(best, Math.hypot(p[0] - x!, p[1] - y!));
  }
  return best;
};

describe('Swarm › Avoid', () => {
  it('keeps the elements away from every element of the objects to avoid (a clear space around each)', () => {
    expect(nearest(scene([]))).toBeLessThan(8);
    expect(nearest(scene(['posts']))).toBeGreaterThan(15);
  });
});
