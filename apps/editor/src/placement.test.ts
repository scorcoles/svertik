import { describe, expect, it } from 'vitest';
import { builtins, createEngine, sceneHasExpressions, type SceneV1 } from '@svertik/engine';
import { Editor, locateNode } from './editor.svelte';
import { placementOf } from './placement';

const f = ($expr: string, fallback: number) => ({ $expr, fallback });
const scene = (transform: object) => ({ version: 1, document: { width: 400, height: 400 }, objects: [{ kind: 'shape', id: 'o', name: 'o', shape: 'rectangle', params: { width: 40, height: 40, fill: true }, stack: [], transform }] }) as unknown as SceneV1;
const open = (transform: object) => { const e = new Editor(); e.scene = scene(transform); const at = () => locateNode(e.scene!.objects, 'o')!.node.transform as Record<string, any>; return { e, at }; };

describe('formulas in the placement', () => {
  it('reads each formula as its fallback', () => {
    expect(placementOf(scene({ x: f('scene.time', 3), stretch: [f('2', 2), 1], pivot: [0.2, f('1', 1)] }).objects[0]!)).toMatchObject({ x: 3, y: 0, scale: 1, stretch: [2, 1], pivot: [0.2, 1] });
  });
  it('makes one axis of Stretch or Pivot a formula, and a number again', () => {
    const { e, at } = open({ x: 0, y: 0 });
    e.setNodeAxis('o', 'stretch', 1, f('1 + scene.time', 1));
    expect(at().stretch).toEqual([1, f('1 + scene.time', 1)]);
    e.setNode('o', 'stretch', [3, 5]);
    expect(at().stretch).toEqual([3, f('1 + scene.time', 1)]);
    e.setNodeAxis('o', 'stretch', 1, 2);
    expect(at().stretch).toEqual([3, 2]);
    e.setNodeAxis('o', 'pivot', 0, f('0.5', 0.5));
    expect(at().pivot).toEqual([f('0.5', 0.5), 0.5]);
  });
  it('moves the axis that is a number and leaves the formula', () => {
    const { e, at } = open({ x: f('scene.time * 10', 0), y: 5 });
    e.moveNodes([{ id: 'o', dx: 7, dy: 7 }]);
    expect(at()).toMatchObject({ x: f('scene.time * 10', 0), y: 12 });
  });
  it('the engine works them out, also when they are the only formulas', () => {
    const s = scene({ stretch: [f('1 + scene.time', 1), 1] });
    expect(sceneHasExpressions(s)).toBe(true);
    expect(createEngine(builtins).evaluateDocument({ ...s, at: 2 }).nodes.get('o')!.box.width).toBeCloseTo(120, 3);
  });
});
