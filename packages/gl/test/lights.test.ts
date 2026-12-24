import { describe, expect, it } from 'vitest';
import { builtins, createEngine, solidBatchOf, validateScene, type SceneNode, type SceneV1, type SolidBatch } from '@svertik/engine';
import { glModifiers } from '../src/modifiers';

const shape = (id: string, kind: string, transform: object, params: object = {}): SceneNode => ({ kind: 'shape', id, name: id, shape: kind, params, stack: [], transform }) as SceneNode;
const layer = (id: string, children: SceneNode[]): SceneNode => ({ kind: 'group', id, name: id, layer: true, stack: [], children }) as SceneNode;
const scene = (objects: SceneNode[], extra: Partial<SceneV1> = {}): SceneV1 => ({ version: 1, document: { width: 800, height: 600 }, objects, ...extra });
const solidsOf = (s: SceneV1) => {
  const out = createEngine(glModifiers(builtins), { locals: true }).evaluateDocument(s);
  return new Map(out.geometry.shapes.flatMap((x): [string, SolidBatch][] => { const b = solidBatchOf(x); return b ? [[x.node!, b]] : []; }));
};

describe('Light objects', () => {
  it('light the solids of their layer, from their place and Z', () => {
    const got = solidsOf(scene([
      layer('a', [shape('lamp', 'light', { x: 40, y: -30, z: 90, scale: 2 }, { color: '#ff0000', intensity: 2, range: 100 }), shape('ball', 'sphere', { x: 0, y: 0 })]),
      layer('b', [shape('other', 'sphere', { x: 0, y: 0 })]),
    ]));
    expect(got.get('ball')!.lamps).toEqual([{ x: 40, y: -30, z: 90, range: 200, color: [2, 0, 0] }]);
    expect(got.get('other')!.lamps).toBeUndefined();
  });
  it('are at most eight, and off when hidden', () => {
    const many = Array.from({ length: 12 }, (_, i) => shape(`l${i}`, 'light', { x: i, y: 0 }));
    expect(solidsOf(scene([...many, shape('ball', 'sphere', {})])).get('ball')!.lamps).toHaveLength(8);
    expect(solidsOf(scene([{ ...many[0]!, visible: false }, shape('ball', 'sphere', {})])).get('ball')!.lamps).toBeUndefined();
  });
  it('draw nothing and are valid', () => {
    const s = scene([shape('lamp', 'light', { x: 10, y: 20, z: 5 })], { light: { intensity: 0.2 } });
    const out = createEngine(builtins).evaluateDocument(s);
    expect(out.geometry.shapes).toEqual([]);
    expect(out.nodes.get('lamp')!.box).toMatchObject({ x: -6, y: 4, width: 32, height: 32 });
    expect(validateScene(s)).toEqual({ errors: [], warnings: [] });
  });
});
