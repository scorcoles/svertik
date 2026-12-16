import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '../src';

const scene = (stack: SceneV1['objects'][number]['stack']): SceneV1 => ({
  version: 1,
  objects: [{ kind: 'shape', id: 'ball', name: 'Ball', shape: 'ellipse', params: { width: 80, height: 80, fill: true, fillColor: '#cccccc' }, stack }],
});

describe('Relief › Inflate', () => {
  const engine = createEngine(builtins);
  it('rounds a plain fill: the colour becomes a flat texture under the relief', () => {
    const shape = engine.evaluateDocument(scene([{ id: 'r', type: 'relief', params: { inflate: 1, occlusion: 0.4 } }])).geometry.shapes[0]!;
    expect(shape.relief?.inflate).toBe(1);
    expect(shape.relief?.occlusion).toBe(0.4);
    expect(shape.texture?.colors).toEqual(['#cccccc', '#cccccc']);
  });
  it('leaves a plain fill alone without Inflate or Occlusion', () => {
    const shape = engine.evaluateDocument(scene([{ id: 'r', type: 'relief', params: {} }])).geometry.shapes[0]!;
    expect(shape.relief).toBeUndefined();
    expect(shape.texture).toBeUndefined();
  });
});

describe('Relief › Mirrors', () => {
  const lit = (params: Record<string, unknown>) => createEngine(builtins).evaluateDocument(scene([{ id: 'r', type: 'relief', params }])).geometry.shapes[0]!;
  it('cuts a plain fill into tiles, with no need of Inflate', () => {
    const shape = lit({ tile: 12, gap: 2, tilt: 0.3, spots: 40 });
    expect(shape.relief).toMatchObject({ tile: 12, gap: 2, tilt: 0.3, spots: 40 });
    expect(shape.texture?.colors).toEqual(['#cccccc', '#cccccc']);
  });
  it('is smooth, with no lights hung, unless asked for', () => {
    const { relief } = lit({ inflate: 1 });
    expect(relief?.tile).toBeUndefined();
    expect(relief?.spots).toBeUndefined();
  });
});

describe('Relief › Lights', () => {
  it('hands svertikGL its three lights only when asked for', () => {
    const relief = (params: Record<string, unknown>) => createEngine(builtins).evaluateDocument({ version: 1, objects: [
      { kind: 'shape', id: 's', name: 'S', shape: 'rectangle', params: { width: 100, height: 60, fillColor: '#ffffff' }, stack: [{ id: 'r', type: 'relief', params: { inflate: 1, ...params } }] },
    ] } as unknown as SceneV1).geometry.shapes[0]!.relief!;
    expect(relief({}).lights).toBeUndefined();
    expect(relief({ lights: 'rgb' }).lights).toBe('rgb');
  });
});

describe('Relief › Height › Object', () => {
  const engine = createEngine(builtins);
  const lit = (params: Record<string, unknown>, stack: unknown[] = []) => engine.evaluateDocument({ version: 1, document: { width: 400, height: 300 }, objects: [
    { kind: 'shape', id: 'slab', name: 'Slab', shape: 'rectangle', params: { width: 200, height: 100, fill: true, fillColor: '#cccccc' }, transform: { x: 30, y: 0, rotation: 20 }, stack: [...stack, { id: 'r', type: 'relief', params: { height: 'object', source: 'map', ...params } }] },
    { kind: 'shape', id: 'map', name: 'Map', shape: 'ellipse', visible: false, params: { width: 60, height: 60, fill: true, fillColor: '#ffffff' }, transform: { x: -50, y: 0 }, stack: [{ id: 'b', type: 'blur', params: { amount: 5 } }] },
  ] } as unknown as SceneV1).geometry;

  it('gives the map placed in the document, with its filters, and lays it on the drawing', () => {
    const g = lit({}), slab = g.shapes.find((s) => s.node === 'slab')!;
    expect(slab.relief?.map).toEqual({ key: 'map:local', mapping: 'local', frame: [-100, -50, 200, 100] });
    expect(slab.texture?.colors).toEqual(['#cccccc', '#cccccc']);
    const map = g.heights!['map:local']!;
    map.box.forEach((v, i) => expect(v).toBeCloseTo([-80, -30, 60, 60][i]!, 3));
    expect(map.shapes[0]!.wrap).toContain('map');
    expect(g.filters?.map).toBeDefined();
    // (The map itself stays hidden.)
    expect(g.shapes.some((s) => s.node === 'map')).toBe(false);
  });
  it('in World, its box takes in what its Blur spreads', () => {
    const g = lit({ mapping: 'world' });
    expect(g.shapes.find((s) => s.node === 'slab')!.relief?.map).toEqual({ key: 'map:world', mapping: 'world' });
    expect(g.heights!['map:world']!.box[2]).toBeGreaterThan(64);
  });
  it('does nothing over a plain fill with no object chosen', () => {
    const g = lit({ source: '' });
    expect(g.heights).toBeUndefined();
    expect(g.shapes[0]!.relief).toBeUndefined();
  });
});
