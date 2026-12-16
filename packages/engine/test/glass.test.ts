import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '../src';
import { glass } from '../src/modifiers/filters';

const scene = (params: Record<string, unknown>): SceneV1 => ({ version: 1, objects: [{ kind: 'shape', id: 'r', name: 'R', shape: 'rectangle', params: { width: 200, height: 100, fill: true, fillColor: '#ffffff' }, stack: [{ id: 'g', type: 'glass', params }] }] });

describe('Glass', () => {
  it('refracts through a displacement map of ribs in SVG', () => {
    const svg = createEngine(builtins).toSVG(scene({ width: 20, refraction: 1 }));
    expect(svg).toContain('<feDisplacementMap');
    // A pattern of ribs 20 px wide, as the map.
    expect(decodeURIComponent(svg)).toContain('patternUnits="userSpaceOnUse" width="20"');
  });
  it('reaches as far as Bulge magnifies the drawing about its Center', () => {
    const region = (params: Record<string, unknown>) => Object.values(createEngine(builtins).evaluateDocument(scene(params)).geometry.filters ?? {})[0]!.region;
    const flat = region({ width: 20, refraction: 0 }), bulged = region({ width: 20, refraction: 0, bulge: 0.5 });
    // Half the longest side (200 px) times Bulge, on every side.
    expect(bulged[3] - flat[3]).toBeCloseTo(2 * 0.5 * 200 * 0.5, 5);
  });
  it('draws straight ribs in SVG for Rings (GPU only) and hides Angle there', () => {
    const svg = decodeURIComponent(createEngine(builtins).toSVG(scene({ layout: 'rings', width: 20 })));
    expect(svg).toContain('<feDisplacementMap');
    expect((glass.params.angle as { showIf?: unknown }).showIf).toEqual({ layout: ['straight', 'spokes', 'blocks'] });
    expect((glass.params.spokes as { showIf?: unknown }).showIf).toEqual({ layout: ['spokes'] });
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

  it('bends the lines themselves on a drawing of lines alone, and within the drawing when anything is filled', () => {
    const bare = (stack: unknown[], fill = true) => {
      const base = scene({}), shape = base.objects[0] as unknown as { params: Record<string, unknown>; stack: unknown[] };
      shape.params = { ...shape.params, fill, stroke: true };
      shape.stack = [...stack, ...shape.stack];
      return Object.values(createEngine(builtins, { locals: true }).evaluateDocument(base).geometry.filters ?? {})[0]!.steps![0]!.bare;
    };
    expect(bare([])).toBeUndefined();
    expect(bare([], false)).toBe(true);
    expect(bare([{ id: 's', type: 'stringart', params: {} }, { id: 'r', type: 'rope', params: {} }])).toBe(true);
  });
});
