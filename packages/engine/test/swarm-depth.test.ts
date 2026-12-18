import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, flockAt, type SceneV1 } from '../src';

const settings = { speed: 200, turn: 0.08, twitch: 8, separation: 20, alignment: 0.4, cohesion: 0.2, range: 60, seed: 3 };
const homes = Array.from({ length: 80 }, (_, i) => [(i % 10) * 30, Math.floor(i / 10) * 30]).flat();

describe('Swarm › Depth', () => {
  it('flies nearer and further, never past the Depth, and is the same at the same time', () => {
    const fly = (id: string, depth: number) => { let f = flockAt(id, homes, { ...settings, depth, time: 0 }, [[150, 100]]); for (let t = 1; t <= 120; t++) f = flockAt(id, homes, { ...settings, depth, time: t / 30 }, [[150, 100]]); return f; };
    const deep = fly('deep', 90), again = fly('again', 90), flat = fly('flat', 0);
    expect(Math.max(...deep.z.map(Math.abs))).toBeLessThanOrEqual(90);
    expect(Math.max(...deep.z)).toBeGreaterThan(20);
    expect(Math.min(...deep.z)).toBeLessThan(-20);
    expect([...again.z]).toEqual([...deep.z]);
    expect(flat.z.every((z) => z === 0)).toBe(true);
  });

  const scene = (depth: number, camera?: Record<string, number>) => ({ version: 1, document: { width: 800, height: 600 }, objects: [
    ...(camera ? [{ kind: 'camera', id: 'cam', name: 'Camera', stack: [], transform: { x: 0, y: 0, scale: 1, rotation: 0, ...camera } }] : []),
    { kind: 'shape', id: 'a', name: 'A', shape: 'rectangle', params: { width: 20, height: 20 }, stack: [
      { id: 'c', type: 'clone', params: { mode: 'grid', columns: 6, rows: 5, spacing: [2, 2] } },
      { id: 's', type: 'swarm', params: { depth, orient: false, speed: 0 } },
    ] },
  ] }) as unknown as SceneV1;
  const widths = (s: SceneV1) => createEngine(builtins).evaluateDocument(s).geometry.shapes.map((shape) => bounds({ viewBox: [0, 0, 0, 0], shapes: [shape] }).width);

  it('draws the nearer ones larger and in front', () => {
    const seen = widths(scene(300));
    expect(seen).toHaveLength(30);
    expect(seen[0]).toBeLessThan(18);
    expect(seen.at(-1)).toBeGreaterThan(22);
    expect([...seen].sort((a, b) => a - b)).toEqual(seen);
    expect(widths(scene(0)).every((w) => Math.abs(w - 20) < 1e-6)).toBe(true);
  });

  it('stands in space for a 3D camera: seen from the side, they spread along their depth', () => {
    const b = bounds(createEngine(builtins).evaluateDocument(scene(300, { rotateY: 90 })).geometry);
    expect(b.width).toBeGreaterThan(200);
    expect(bounds(createEngine(builtins).evaluateDocument(scene(0, { rotateY: 90 })).geometry).width).toBeLessThan(20);
  });
});
