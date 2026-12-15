import { describe, expect, it } from 'vitest';
import { builtins, createEngine, pathPoint, type SceneV1 } from '@svertik/engine';
import { glModifiers } from '../src/modifiers';

describe('Intersection and Overlap in svertikGL', () => {
  it('moves the points itself, whichever deformer it holds: none is left to the shader', () => {
    const line = (id: string, a: [number, number], b: [number, number], stack: unknown[]) => ({ kind: 'shape', id, name: id, shape: 'path', stack, params: { contours: [{ closed: false, points: [pathPoint(...a), pathPoint(...b)] }], fill: false, stroke: true } });
    for (const child of [{ id: 'n', type: 'noise', params: { amount: 0.2 } }, { id: 'n', type: 'twist', params: { angle: 90 } }]) for (const radius of [0, 20]) {
      const scene = { version: 1, objects: [
        line('a', [-100, 10], [100, 10], [{ id: 'x', type: 'intersection', params: { with: 'below', moves: 'both', radius }, children: [child] }]),
        line('b', [30, -80], [30, 80], []),
      ] } as unknown as SceneV1;
      const paths = (defs: typeof builtins) => createEngine(defs, { locals: true }).evaluateDocument(scene).geometry.shapes.map((s) => s.subpaths);
      const cpu = paths(builtins);
      expect(paths(glModifiers(builtins) as typeof builtins)).toEqual(cpu);
      expect(cpu[0]![0]!.segs.length).toBeGreaterThan(1);
    }
  });
  it('Overlap too', () => {
    const scene = { version: 1, objects: [
      { kind: 'shape', id: 'lens', name: 'l', shape: 'ellipse', params: { width: 80, height: 80 }, stack: [{ id: 'o', type: 'overlap', params: {}, children: [{ id: 'n', type: 'noise', params: { amount: 0.2 } }] }] },
      { kind: 'shape', id: 'r', name: 'r', shape: 'rectangle', params: { width: 200, height: 30 }, stack: [] },
    ] } as unknown as SceneV1;
    const paths = (defs: typeof builtins) => createEngine(defs, { locals: true }).evaluateDocument(scene).geometry.shapes.map((s) => s.subpaths);
    expect(paths(glModifiers(builtins) as typeof builtins)).toEqual(paths(builtins));
  });
});
