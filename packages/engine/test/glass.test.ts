import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '../src';

const scene = (params: Record<string, unknown>): SceneV1 => ({ version: 1, objects: [{ kind: 'shape', id: 'r', name: 'R', shape: 'rectangle', params: { width: 200, height: 100, fill: true, fillColor: '#ffffff' }, stack: [{ id: 'g', type: 'glass', params }] }] });

describe('Glass', () => {
  it('refracts through a displacement map of ribs in SVG', () => {
    const svg = createEngine(builtins).toSVG(scene({ width: 20, refraction: 1 }));
    expect(svg).toContain('<feDisplacementMap');
    // A pattern of ribs 20 px wide, as the map.
    expect(decodeURIComponent(svg)).toContain('patternUnits="userSpaceOnUse" width="20"');
  });
  it('tilts the ribs with its angle', () => {
    const svg = decodeURIComponent(createEngine(builtins).toSVG(scene({ angle: 15 })));
    expect(svg).toContain('rotate(15)');
  });

  it('gives the browser the same map while the glass slides or the object moves a little', () => {
    // A map that changed every frame was a new picture each time, kept by the browser until the page died.
    const engine = createEngine(builtins);
    const scene = (offset: number, x: number): SceneV1 => ({ version: 1, objects: [{ kind: 'shape', id: 'r', name: 'R', shape: 'rectangle', transform: { x, y: 0, scale: 1, rotation: 0 }, params: { width: 200, height: 100, fill: true }, stack: [{ id: 'g', type: 'glass', params: { angle: 15, offset } }] }] });
    const map = (svg: string) => /feImage href="([^"]+)"/.exec(svg)![1];
    expect(map(engine.toSVG(scene(33, 0)))).toBe(map(engine.toSVG(scene(0, 0))));
    expect(map(engine.toSVG(scene(0, 7)))).toBe(map(engine.toSVG(scene(0, 0))));
  });
});
