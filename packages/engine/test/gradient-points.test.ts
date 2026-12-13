import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '../src';

const scene = (params: Record<string, unknown>): SceneV1 => ({
  version: 1,
  objects: [{ kind: 'shape', id: 'box', name: 'Box', shape: 'rectangle', params: { width: 200, height: 100 }, stack: [{ id: 'g', type: 'gradient', params: { kind: 'points', ...params } }] }],
});
const gradientOf = (params: Record<string, unknown>) => createEngine(builtins).evaluateDocument(scene(params)).geometry.shapes[0]!.gradients![0]!;

describe('Gradient › Points', () => {
  it('keeps each point with its colour (cycling the colours), at most 16, and a power from Sharpness', () => {
    const g = gradientOf({ points: [[0, 0], [1, 0], [0.5, 1]], colors: ['#ff0000', '#00ff00'], sharpness: 0 });
    expect(g.points).toEqual([
      { x: 0, y: 0, color: '#ff0000', opacity: 1 },
      { x: 1, y: 0, color: '#00ff00', opacity: 1 },
      { x: 0.5, y: 1, color: '#ff0000', opacity: 1 },
    ]);
    expect(g.power).toBe(1.5);
    expect(gradientOf({ sharpness: 1 }).power).toBe(10);
    expect(gradientOf({ points: Array.from({ length: 20 }, (_, i) => [i / 20, 0.5]) }).points).toHaveLength(16);
  });
  it('is a radial gradient through them for SVG, each colour as far out as its point', () => {
    const g = gradientOf({ points: [[0.5, 0.5], [1, 0.5], [0, 0.5]], colors: ['#ffffff', '#ff0000', '#0000ff'] });
    expect(g.kind).toBe('radial');
    expect([g.cx, g.cy]).toEqual([0.5, 0.5]);
    expect(g.stops.map((s) => [s.offset, s.color])).toEqual([[0, '#ffffff'], [1, '#ff0000'], [1, '#0000ff']]);
    expect(createEngine(builtins).toSVG(scene({}))).toContain('<radialGradient');
  });
});
