import { describe, expect, it } from 'vitest';
import { attractPoint, attractionsOf, bounds, builtins, createEngine, type SceneV1 } from '../src';

describe('Attractor', () => {
  it('pulls towards the target within its reach, never past it, and pushes away when negative', () => {
    const a = { x: 0, y: 0, reach: 100, strength: 1 };
    expect(attractPoint(a, 50, 0)[0]).toBeGreaterThanOrEqual(0);
    expect(attractPoint(a, 50, 0)[0]).toBeLessThan(50);
    expect(attractPoint(a, 150, 0)).toEqual([150, 0]);
    expect(attractPoint({ ...a, strength: -0.5 }, 50, 0)[0]).toBeGreaterThan(50);
  });
  it('Repel turns the pull into a push', () => {
    const [a] = attractionsOf({ targets: [], center: [0.5, 0.5], reach: 100, strength: 0.5, repel: true }, { bounds: { x: 0, y: 0, width: 100, height: 100 } });
    expect(a!.strength).toBe(-0.5);
  });
  it('draws a shape towards another object', () => {
    const scene = (strength: number) => ({
      version: 1,
      document: { width: 800, height: 400 },
      objects: [
        { kind: 'shape', id: 'bar', name: 'Bar', shape: 'rectangle', params: { width: 300, height: 40, fill: true }, stack: [{ id: 'a', type: 'attractor', params: { targets: ['magnet'], to: 'center', move: 'points', strength, reach: 400 } }] },
        { kind: 'shape', id: 'magnet', name: 'Magnet', visible: false, shape: 'ellipse', params: { width: 10, height: 10 }, transform: { x: 0, y: 200 }, stack: [] },
      ],
    } as unknown as SceneV1);
    const bottom = (strength: number) => { const g = createEngine(builtins).evaluateDocument(scene(strength)).geometry; const b = bounds({ viewBox: g.viewBox, shapes: g.shapes.filter((s) => s.node === 'bar') }); return b.y + b.height; };
    expect(bottom(0.5)).toBeGreaterThan(bottom(0) + 20);
  });
  it('Towards Outline with Repel clears the inside of the target', () => {
    const scene = {
      version: 1,
      document: { width: 800, height: 400 },
      objects: [
        { kind: 'shape', id: 'dots', name: 'Dots', shape: 'rectangle', params: { width: 4, height: 4, fill: true }, stack: [
          { id: 'c', type: 'clone', params: { mode: 'grid', columns: 31, rows: 11, spacing: [5, 5] } },
          { id: 'a', type: 'attractor', params: { targets: ['box'], to: 'outline', strength: 1, reach: 40, repel: true } },
        ] },
        { kind: 'shape', id: 'box', name: 'Box', visible: false, shape: 'rectangle', params: { width: 120, height: 60, fill: true }, stack: [] },
      ],
    } as unknown as SceneV1;
    const g = createEngine(builtins).evaluateDocument(scene).geometry;
    const centres = g.shapes.filter((s) => s.node === 'dots').map((s) => { const b = bounds({ viewBox: g.viewBox, shapes: [s] }); return [b.x + b.width / 2, b.y + b.height / 2]; });
    // Nothing left well inside the box (60 × 30 half sides).
    expect(centres.filter(([x, y]) => Math.abs(x!) < 50 && Math.abs(y!) < 20)).toHaveLength(0);
  });
});
