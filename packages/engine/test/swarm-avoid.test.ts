import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, type SceneV1 } from '../src';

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
  // A ring 200 px across with a hole of 100: one shape, whose centre is in the hole.
  const ringed = (id: string, clearance: number, fill = true): SceneV1 => ({
    version: 1,
    objects: [
      { kind: 'shape', id: 'dots', name: 'Dots', shape: 'ellipse', params: { width: 2, height: 2, fill: true }, stack: [
        { id: 'grid', type: 'clone', params: { mode: 'grid', columns: 30, rows: 30, spacing: [5, 5] } },
        { id, type: 'swarm', params: { speed: 60, turn: 0.2, twitch: 10, avoid: ['ring'], clearance, orient: false, time: 4 } },
      ] },
      { kind: 'shape', id: 'ring', name: 'Ring', shape: 'donut', params: { radius: 100, innerRadius: 50, fill, stroke: !fill }, visible: false, stack: [] },
    ],
  } as unknown as SceneV1);
  const radii = (s: SceneV1) => createEngine(builtins).evaluateDocument(s).geometry.shapes.filter((x) => x.node === 'dots').map((shape) => {
    const b = bounds({ viewBox: [0, 0, 0, 0], shapes: [shape] });
    return Math.hypot(b.x + b.width / 2, b.y + b.height / 2);
  });
  it('follows the outline of a drawing, its hole included, even with no Clearance', () => {
    const all = radii(ringed('ring-0', 0));
    expect(all.filter((r) => r > 52 && r < 98)).toHaveLength(0);
    // (Those in the hole stay there.)
    expect(all.filter((r) => r < 45).length).toBeGreaterThan(20);
  });
  it('keeps Clearance from the outline', () => {
    const all = radii(ringed('ring-20', 20));
    expect(all.filter((r) => r > 42 && r < 108)).toHaveLength(0);
    expect(all.filter((r) => r < 35).length).toBeGreaterThan(5);
  });
});
