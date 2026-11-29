import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, createMouseInstances, sampleScene, validateScene, type SceneV1, type InstanceNode } from '../src';

const scene = (): SceneV1 => ({ version: 1, objects: [
  { kind: 'instance', id: 'mix', name: 'Mix', of: '', random: { targets: ['red', 'blue'], seed: 7 }, stack: [{ id: 'grid', type: 'clone', params: { columns: 8, rows: 4 } }] },
  { kind: 'shape', id: 'red', name: 'Red', shape: 'rectangle', visible: false, params: { width: 20, height: 20, fill: true, fillColor: '#ff0000' }, stack: [] },
  { kind: 'shape', id: 'blue', name: 'Blue', shape: 'ellipse', visible: false, params: { width: 20, height: 20, fill: true, fillColor: '#0000ff' }, stack: [] },
] });
const mix = (s: SceneV1) => s.objects[0] as InstanceNode;
const colors = (s: SceneV1) => createEngine(builtins).evaluateDocument(s).geometry.shapes.map(s => s.style.fill);

describe('Random Instance', () => {
  it('validates and chooses reproducible, independent sources per grid cell, stable across time', () => {
    const s = scene();
    expect(validateScene(s).errors).toEqual([]);
    expect(validateScene(s).warnings).toEqual([]);
    const a = colors(s);
    expect(a).toHaveLength(32);
    expect(new Set(a)).toEqual(new Set(['#ff0000', '#0000ff']));
    expect(colors(sampleScene(s, 5))).toEqual(a);
    mix(s).random!.seed = 8;
    expect(colors(s)).not.toEqual(a);
  });
  it('updates every target through the same engine cache, including style-only changes', () => {
    const s = scene(), e = createEngine(builtins);
    e.evaluateDocument(s);
    const blue = s.objects[2]!;
    if (blue.kind === 'shape') blue.params.fillColor = '#00ff00';
    const fills = e.evaluateDocument(s).geometry.shapes.map(s => s.style.fill);
    expect(fills).toContain('#00ff00');
    expect(fills).not.toContain('#0000ff');
  });
  it('applies effects before and after Grid to every chosen source', () => {
    const s = scene();
    mix(s).stack.unshift({ id: 'before', type: 'transform', params: { scale: 2 } });
    mix(s).stack.push({ id: 'after', type: 'transform', params: { scale: 0.5 } });
    const shapes = createEngine(builtins).evaluateDocument(s).geometry.shapes;
    expect(shapes).toHaveLength(32);
    for (const shape of shapes) expect(bounds({ viewBox: [0, 0, 0, 0], shapes: [shape] }).width).toBeCloseTo(20);
  });
  it('ignores missing targets and draws nothing for empty or cyclic sources', () => {
    const s = scene();
    mix(s).random!.targets = ['absent', 'red'];
    expect(new Set(colors(s))).toEqual(new Set(['#ff0000']));
    expect(validateScene(s).warnings.join(' ')).toContain('absent');
    mix(s).random!.targets = [];
    expect(colors(s)).toEqual([]);
    mix(s).random!.targets = ['mix'];
    expect(colors(s)).toEqual([]);
  });
  it('selects a stable source independently for Mouse Instance births', () => {
    const s = scene();
    mix(s).visible = false;
    mix(s).stack = [];
    s.objects.unshift({ kind: 'instance', id: 'mouse', name: 'Mouse', of: 'mix', mouse: { event: 'click', lifetime: 0 }, stack: [] });
    const mouse = createMouseInstances(s);
    for (let i = 0; i < 12; i++) mouse.event('click', [i * 30, 0], i);
    const a = colors(mouse.apply(s, 12));
    expect(a).toHaveLength(12);
    expect(new Set(a)).toEqual(new Set(['#ff0000', '#0000ff']));
    expect(colors(mouse.apply(s, 13))).toEqual(a);
  });
  it('supports seed expressions and isolated composition references', () => {
    const s = scene();
    mix(s).random!.seed = { $expr: 'scene.custom.seed', fallback: 1 };
    s.custom = { seed: 7 };
    const plain = colors(s);
    const nested: SceneV1 = { version: 1, objects: [{ kind: 'group', id: 'comp', name: 'Composition', children: [], stack: [], composition: { scene: s } }] };
    expect(colors(nested)).toEqual(plain);
  });
});
