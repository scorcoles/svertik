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
});
