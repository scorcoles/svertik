import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, sampleScene, type SceneV1 } from '../src';

const box = (stack: SceneV1['objects'][number]['stack'], crossStack: SceneV1['objects'][number]['stack'] = []): SceneV1 => ({
  version: 1,
  document: { width: 800, height: 800 },
  animation: { duration: 10, fps: 30, tracks: [] },
  objects: [
    { kind: 'shape', id: 'box', name: 'Box', shape: 'rectangle', params: { width: 400, height: 300, fill: true, fillColor: '#222222' }, stack },
    { kind: 'shape', id: 'dot', name: 'Dot', shape: 'ellipse', visible: false, params: { width: 60, height: 60, fill: true, fillColor: '#4488ff' }, stack: crossStack },
  ],
});

describe('Object Fill', () => {
  it('makes each copy again with its own seeds: a Color › Random in the object gives each copy its colour', () => {
    const scene = box([{ id: 'of', type: 'objectfill', params: { objects: ['dot'], fill: 0.5, seed: 1 } }], [{ id: 'rc', type: 'color', params: { mode: 'random', target: 'fill' } }]);
    const shapes = createEngine(builtins).evaluateDocument(scene).geometry.shapes.filter((s) => s.clone !== undefined);
    expect(shapes.length).toBeGreaterThan(5);
    expect(new Set(shapes.map((s) => s.style.fill)).size).toBeGreaterThan(shapes.length / 2);
  });

  it('follows a change of colour in the object it copies', () => {
    const e = createEngine(builtins);
    const scene = box([{ id: 'of', type: 'objectfill', params: { objects: ['dot'], fill: 0.5, seed: 1 } }]);
    e.evaluateDocument(scene);
    (scene.objects[1] as { params: Record<string, unknown> }).params.fillColor = '#ff0000';
    const shapes = e.evaluateDocument(scene).geometry.shapes.filter((s) => s.clone !== undefined);
    expect(shapes.every((s) => s.style.fill === '#ff0000')).toBe(true);
  });

  it('keeps what it packed while its container turns and grows: the copies go with it', () => {
    const e = createEngine(builtins), scene = box([{ id: 'of', type: 'objectfill', params: { objects: ['dot'], fill: 0.5, seed: 1 } }]);
    const centres = (transform: Record<string, number>) => {
      Object.assign(scene.objects[0]!, { transform });
      const g = e.evaluateDocument(scene).geometry;
      return g.shapes.filter((s) => s.clone !== undefined).map((s) => { const b = bounds({ ...g, shapes: [s] }); return [b.x + b.width / 2, b.y + b.height / 2] as const; });
    };
    const still = centres({}), turned = centres({ rotation: 90, scale: 1.5 });
    expect(turned).toHaveLength(still.length);
    turned.forEach(([x, y], i) => { expect(x).toBeCloseTo(-still[i]![1] * 1.5, 0); expect(y).toBeCloseTo(still[i]![0] * 1.5, 0); });
  });
});

describe('Release', () => {
  it('lets the elements out one after another, from above, and a Gravity after it drops each from there', () => {
    const scene = box([
      { id: 'cl', type: 'clone', params: { mode: 'grid', columns: 4, rows: 1, spacing: [80, 80] } },
      { id: 'rl', type: 'release', params: { rate: 2, from: 'above', height: 100 } },
      { id: 'gr', type: 'gravity', params: { time: { $expr: 'scene.time', fallback: 0 } } },
    ]);
    const e = createEngine(builtins);
    const at = (t: number) => e.evaluateDocument(sampleScene(scene, t)).geometry.shapes.filter((s) => s.node === 'box');
    const count: number[] = [];
    let newest = Infinity;
    for (let f = 0; f <= 45; f++) {
      const shapes = at(f / 30);
      count.push(shapes.length);
      // The one let out at 1 s starts up there, not where the others have fallen to.
      if (f === 30) newest = Math.min(...shapes.filter((s) => s.clone === 2).map((s) => { const b = bounds({ viewBox: [0, 0, 0, 0], shapes: [s] }); return b.y + b.height / 2; }));
    }
    expect(count[0]).toBe(1);
    expect(count[15]).toBe(2);
    expect(count[45]).toBe(4);
    // (Its centre 100 px over the box's top, -150, and a frame of fall at most.)
    expect(newest).toBeLessThan(-240);
    expect(newest).toBeGreaterThan(-260);
  });
});
