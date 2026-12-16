import { describe, expect, it } from 'vitest';
import { builtins, createEngine, menuOf, type SceneV1 } from '../src';

const draw = (type: string, params: Record<string, unknown>) => createEngine(builtins).toSVG({ version: 1, objects: [{ kind: 'shape', id: 'o', name: 'O', shape: 'rectangle', params: { width: 100, height: 100 }, stack: [{ id: 'f', type, params }] }] } as unknown as SceneV1);

describe('Edges and Glow from light', () => {
  it('Edges is a GL effect; SVG keeps the drawing', () => {
    expect(menuOf({ type: 'edges' })).toBe('GL');
    const svg = draw('edges', { width: 4 });
    expect(svg).toContain('feOffset');
    expect(svg).not.toMatch(/NaN|undefined/);
  });
  it('Glow: one colour behind the shape, or the light of what is bright, screened over it', () => {
    expect(draw('glow', { color: '#ff0000' })).toContain('flood-color="#ff0000"');
    for (const threshold of [0, 0.5, 1]) {
      const svg = draw('glow', { from: 'light', threshold, color: '#ff0000' });
      expect(svg).toContain('mode="screen"');
      expect(svg).not.toContain('#ff0000');
      expect(svg).not.toMatch(/NaN|Infinity|undefined/);
    }
  });
  it('Neon is a GL effect; SVG keeps the drawing, and its lens knows the box as the object is turned', () => {
    expect(menuOf({ type: 'neon' })).toBe('GL');
    expect(draw('neon', {})).toContain('feOffset');
    const scene = { version: 1, objects: [{ kind: 'shape', id: 'o', name: 'O', shape: 'rectangle', params: { width: 200, height: 100 }, transform: { x: 30, y: 10, scale: 1, rotation: 90 }, stack: [{ id: 'f', type: 'neon', params: {} }] }] } as unknown as SceneV1;
    const step = Object.values(createEngine(builtins).evaluateDocument(scene).geometry.filters ?? {})[0]!.steps![0]!;
    const { at, across, down } = step.sheet!;
    expect(at[0] + (across[0] + down[0]) / 2).toBeCloseTo(30);
    expect(at[1] + (across[1] + down[1]) / 2).toBeCloseTo(10);
    expect(across[0]).toBeCloseTo(0);
    expect(across[1]).toBeCloseTo(200);
  });
});
