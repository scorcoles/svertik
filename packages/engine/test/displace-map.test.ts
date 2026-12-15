import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, validateScene, type SceneV1 } from '../src';

const scene = (params: Record<string, unknown>): SceneV1 => ({
  version: 1,
  document: { width: 400, height: 300 },
  objects: [
    { kind: 'shape', id: 'logo', name: 'Logo', shape: 'rectangle', params: { width: 200, height: 100, fill: true, fillColor: '#ff0000' }, stack: [{ id: 'd', type: 'displace', params }] },
    { kind: 'shape', id: 'stripes', name: 'Stripes', shape: 'rectangle', visible: false, params: { width: 100, height: 300, fill: true, fillColor: '#ffffff' }, stack: [{ id: 'blur', type: 'blur', params: { amount: 4 } }], transform: { x: 50, y: 0 } },
  ],
} as unknown as SceneV1);

describe('Displace › Map › Object', () => {
  it('carries the other object, placed and under its own filters, and puts it in the SVG as a picture', () => {
    const s = scene({ from: 'object', source: 'stripes', amount: 40 });
    expect(validateScene(s).errors).toEqual([]);
    const { geometry } = createEngine(builtins).evaluateDocument(s);
    const def = geometry.filters!.logo!;
    const step = def.steps!.find((x) => x.type === 'displace')!;
    expect(step.map).toHaveLength(1);
    // In the document, where the hidden object is (x 0…100), with its Blur.
    const b = bounds({ viewBox: [0, 0, 0, 0], shapes: step.map! });
    expect(b.x).toBeCloseTo(0, 3);
    expect(b.width).toBeCloseTo(100, 3);
    expect(step.map![0]!.wrap).toContain('stripes');
    expect(geometry.filters!.stripes).toBeDefined();
    expect(def.markup).toContain('data:image/svg+xml');
    expect(def.markup).not.toContain('svertik-map:');
    expect(def.markup).toContain('feColorMatrix');
  });

  it('reads red and green straight, and without a map stays as the noise', () => {
    const rg = createEngine(builtins).evaluateDocument(scene({ from: 'object', source: 'stripes', read: 'red-green' })).geometry.filters!.logo!;
    expect(rg.markup).not.toContain('feColorMatrix');
    const noise = createEngine(builtins).evaluateDocument(scene({})).geometry.filters!.logo!;
    expect(noise.markup).toContain('feTurbulence');
    expect(noise.steps!.find((x) => x.type === 'displace')!.map).toBeUndefined();
  });
});

describe('Displace › periodic maps', () => {
  const render = (params: Record<string, unknown>) => {
    const s = scene(params);
    expect(validateScene(s).errors).toEqual([]);
    return createEngine(builtins).evaluateDocument(s).geometry.filters!.logo!;
  };

  it.each(['stripes', 'waves', 'grid'])('builds %s without another object, even after switching from a channel map', (from) => {
    const def = render({ from, scale: 56, patternAngle: 30, direction: 90, amount: 80, read: 'red-green' });
    const markup = decodeURIComponent(def.markup);
    expect(markup).toContain('width="56" height="56" patternTransform="rotate(30)"');
    expect(markup).toContain('feColorMatrix');
    expect(markup).toContain('scale="-80"');
    expect(markup).not.toContain('feTurbulence');
    expect(markup).toContain(from === 'waves' ? '<linearGradient' : from === 'grid' ? '<path fill="white"' : '<rect width="28" height="56"');
    expect(def.steps![0]!.map).toBeUndefined();
  });

  it('slides by a quarter repeat along the pattern axis, reusing the map across phases and directions', () => {
    const draw = (phase: number, direction: number) => render({ from: 'waves', scale: 80, patternAngle: 90, direction, phase }).markup;
    const href = (markup: string) => /feImage href="([^"]+)"/.exec(markup)![1];
    expect(href(draw(0, 0))).toEqual(href(draw(90, 45)));
    expect(draw(90, 0)).toContain('dx="0" dy="20"');
    expect(draw(-90, 0)).toContain('dx="0" dy="-20"');
    expect(draw(360, 0)).toEqual(draw(0, 0));
  });
});

describe('Reaction › Zones', () => {
  it('carries its zone objects together as one map, for svertikGL to paint', () => {
    const s = {
      version: 1, document: { width: 400, height: 300 },
      objects: [
        { kind: 'shape', id: 'bg', name: 'Bg', shape: 'rectangle', params: { width: 400, height: 300, fill: true, fillColor: '#333333' }, stack: [{ id: 'r', type: 'reaction', params: { zones: ['a', 'b'], density: -1 } }] },
        { kind: 'shape', id: 'a', name: 'A', shape: 'ellipse', visible: false, params: { width: 40, height: 40, fill: true, fillColor: '#ffffff' }, stack: [], transform: { x: -100, y: 0 } },
        { kind: 'shape', id: 'b', name: 'B', shape: 'ellipse', visible: false, params: { width: 40, height: 40, fill: true, fillColor: '#ffffff' }, stack: [], transform: { x: 100, y: 0 } },
      ],
    } as unknown as SceneV1;
    expect(validateScene(s).errors).toEqual([]);
    const step = createEngine(builtins).evaluateDocument(s).geometry.filters!.bg!.steps!.find((x) => x.type === 'reaction')!;
    expect(step.map).toHaveLength(2);
    const b = bounds({ viewBox: [0, 0, 0, 0], shapes: step.map! });
    expect(b.width).toBeCloseTo(240, 0);
  });
});
