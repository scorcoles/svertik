// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '@svertik/engine';
import { eachBatchOf } from '../src/each';
import { glModifiers } from '../src/modifiers';
import { tuning } from '../src/tuning';

describe('svertikGL Swarm › Avoid', () => {
  it('takes the copies of a Swarm simulated on the GPU as obstacles, in its own coordinates', () => {
    const was = tuning.compute;
    tuning.compute = true;
    try {
      // Posts: a GPU Swarm of 64 copies, its object moved 500 px right; dots avoiding them, unmoved.
      const scene = { version: 1, objects: [
        { kind: 'shape', id: 'dots', name: 'Dots', shape: 'ellipse', params: { width: 2, height: 2, fill: true }, stack: [
          { id: 'grid', type: 'clone', params: { mode: 'grid', columns: 10, rows: 10 } },
          { id: 'flock', type: 'swarm', params: { avoid: ['posts'], clearance: 30, time: 0 } },
        ] },
        { kind: 'shape', id: 'posts', name: 'Posts', shape: 'rectangle', params: { width: 10, height: 10, fill: true }, transform: { x: 500, y: 0 }, stack: [
          { id: 'row', type: 'clone', params: { mode: 'grid', columns: 8, rows: 8 } },
          { id: 'roam', type: 'swarm', params: { time: 0 } },
        ] },
      ] } as unknown as SceneV1;
      const geo = createEngine(glModifiers(builtins), { locals: true }).evaluateDocument(scene).geometry;
      const flock = eachBatchOf(geo.shapes.find((s) => s.node === 'dots')!)!.flock!;
      const posts = eachBatchOf(geo.shapes.find((s) => s.node === 'posts')!)!.flock!;
      expect(posts.anchors).toBeDefined();
      const got = Array.from(flock.obstacles!.points).filter((_, i) => i % 3 < 2);
      expect(got).toHaveLength(128);
      // Where the posts start, 500 px to the right (the dots' coordinates).
      for (let i = 0; i < 64; i++) {
        expect(got[i * 2]!).toBeCloseTo(posts.home[i * 2]! + 500, 3);
        expect(got[i * 2 + 1]!).toBeCloseTo(posts.home[i * 2 + 1]!, 3);
      }
    } finally {
      tuning.compute = was;
    }
  });
});
