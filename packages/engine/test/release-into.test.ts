// Release › Into: pieces poured into other drawings, whose walls the Gravity after it keeps them in.
import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, sampleScene, type SceneV1, type Shape } from '../src';

const scene = (into: string[], release: Record<string, unknown> = {}, gravity = true, count = 40): SceneV1 => ({
  version: 1, document: { width: 1000, height: 800 }, animation: { duration: 20, fps: 30, tracks: [] },
  objects: [
    { kind: 'shape', id: 'p', name: 'P', shape: 'ellipse', params: { width: 34, height: 34, fill: true }, stack: [
      { id: 'c', type: 'clone', params: { mode: 'grid', columns: count / 4, rows: 4 } },
      { id: 'r', type: 'release', params: { from: 'into', into, rate: 100, ...release } },
      ...(gravity ? [{ id: 'g', type: 'gravity', params: { collisions: true, bounce: 0.1 } }] : []),
    ] },
    { kind: 'shape', id: 'wide', name: 'Wide', shape: 'rectangle', visible: false, params: { width: 240, height: 240, fill: true }, transform: { x: -300 }, stack: [] },
    { kind: 'shape', id: 'thin', name: 'Thin', shape: 'rectangle', visible: false, params: { width: 120, height: 240, fill: true }, transform: { x: 300 }, stack: [] },
    { kind: 'shape', id: 'ring', name: 'Ring', shape: 'donut', visible: false, params: { radius: 200, innerRadius: 110, fill: true }, stack: [] },
  ],
} as unknown as SceneV1);
const centre = (s: Shape) => { const b = bounds({ viewBox: [0, 0, 0, 0], shapes: [s] }); return [b.x + b.width / 2, b.y + b.height / 2] as const; };
const play = (s: SceneV1, seconds: number) => {
  const e = createEngine(builtins); let shapes: Shape[] = [];
  for (let f = 0; f <= seconds * 30; f++) shapes = e.evaluateDocument(sampleScene(s, f / 30)).geometry.shapes;
  return shapes.map(centre);
};

describe('Release › Into', () => {
  it('shares the pieces out by how large each drawing is, all inside', () => {
    const at = play(scene(['wide', 'thin'], {}, false), 1);
    const wide = at.filter(([x]) => x < 0), thin = at.filter(([x]) => x > 0);
    expect(at.length).toBe(40);
    expect(wide.length / thin.length).toBeGreaterThan(1.6);
    expect(wide.length / thin.length).toBeLessThan(2.5);
    for (const [x, y] of wide) { expect(Math.abs(x + 300)).toBeLessThan(120 - 16); expect(Math.abs(y)).toBeLessThan(120 - 16); }
  });
  it('lets no more out than fit, and Fill says how full', () => {
    const full = play(scene(['thin'], {}, false, 80), 1).length, half = play(scene(['thin'], { fill: 0.5 }, false, 80), 1).length;
    expect(full).toBeLessThan(40);
    expect(half / full).toBeGreaterThan(0.4);
    expect(half / full).toBeLessThan(0.6);
  });
  it('keeps them in with a Gravity after it, out of the hole too, with no Solids', () => {
    for (const [x, y] of play(scene(['ring'], { rate: 10 }), 6)) {
      expect(Math.hypot(x, y)).toBeLessThan(200 - 12);
      expect(Math.hypot(x, y)).toBeGreaterThan(110 + 12);
    }
  }, 20000); // six seconds of falling bodies: slow when every package's tests run at once
  it('lets them out in their places while there is nothing to pour into', () => {
    expect(play(scene([], {}, false), 1)).toHaveLength(40);
    expect(play(scene(['gone'], {}, false), 1)).toHaveLength(40);
  });
});

describe('Piles', () => {
  it('a tall, narrow vessel full of circles holds them apart, as round as they are drawn', () => {
    const s = scene(['thin'], { rate: 30 }, true, 200);
    (s.objects[2] as unknown as { params: object }).params = { width: 150, height: 600, fill: true };
    const at = play(s, 8);
    expect(at.length).toBeGreaterThan(40);
    const deep = at.flatMap(([x, y], i) => at.slice(i + 1).map(([u, v]) => 34 - Math.hypot(u - x, v - y))).filter((d) => d > 0);
    expect(Math.max(0, ...deep)).toBeLessThan(5);
    expect(deep.filter((d) => d > 2).length).toBeLessThan(at.length * 0.05);
  }, 60000);
  it('blocks falling in a tall column end in a pile with none inside another', () => {
    const s = { version: 1, document: { width: 1000, height: 1000 }, animation: { duration: 10, fps: 30, tracks: [] }, objects: [
      { kind: 'shape', id: 'p', name: 'P', shape: 'rectangle', params: { width: 42, height: 42, fill: true }, stack: [
        { id: 'c', type: 'clone', params: { mode: 'grid', columns: 1, rows: 12, spacing: [1.15, 1.15] } },
        { id: 'g', type: 'gravity', params: { collisions: true, bounce: 0.1 } }] }] } as unknown as SceneV1;
    const at = play(s, 5);
    // (Two blocks of 42 px side by side or stacked have their centres 42 px apart or more, however they lie.)
    at.forEach(([x, y], i) => at.slice(i + 1).forEach(([u, v]) => expect(Math.hypot(u - x, v - y)).toBeGreaterThan(40)));
  });
});
