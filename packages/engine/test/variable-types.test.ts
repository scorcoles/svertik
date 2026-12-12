import { describe, expect, it } from 'vitest';
import { customNumber, evaluateSceneExpressions, validateScene, variableType, variableUses, type SceneV1 } from '../src';

const text = (content: string, props?: SceneV1['custom']): SceneV1['objects'][number] => ({
  kind: 'shape', id: 'label', name: 'Label', shape: 'text', params: { text: content }, stack: [], ...(props ? { props } : {}),
});

describe('variable types', () => {
  it('reads an integer rounded and a switch as 1 or 0', () => {
    expect(customNumber({ value: 2.6, type: 'integer' })).toBe(3);
    expect(customNumber({ value: 7.4, type: 'integer', max: 5 })).toBe(5);
    expect(customNumber({ value: 1, type: 'switch' })).toBe(1);
    expect(customNumber({ value: 0, type: 'switch' })).toBe(0);
    expect(customNumber({ type: 'text', value: 'hola' })).toBeNull();
    expect(variableType({ type: 'text', value: '' })).toBe('text');
    expect(variableType(4)).toBe('number');
  });

  it('gives formulas the integer and the switch as they read', () => {
    const scene: SceneV1 = {
      version: 1,
      custom: { count: { value: 2.6, type: 'integer' }, on: { value: 1, type: 'switch' } },
      objects: [{ kind: 'shape', id: 'r', name: 'R', shape: 'rectangle', params: { width: { $expr: '$count * 10 + $on', fallback: 0 } }, stack: [] }],
    };
    const out = evaluateSceneExpressions(scene);
    expect((out.objects[0] as unknown as { params: { width: number } }).params.width).toBe(31);
  });

  it('shows a text variable in a Text, and char()/word() take it', () => {
    const scene: SceneV1 = {
      version: 1,
      custom: { title: { type: 'text', value: 'Hola', description: 'The heading' }, names: { type: 'text', value: 'uno|dos|tres' } },
      objects: [text('{{$title}} {{scene.custom.title}} {{word($names, 1)}} {{char($title, 1)}}')],
    };
    const out = evaluateSceneExpressions(scene);
    expect((out.objects[0] as unknown as { params: { text: string } }).params.text).toBe('Hola Hola dos o');
    expect(validateScene(scene).warnings).toEqual([]);
  });

  it('passes a text prop down to its children', () => {
    const scene: SceneV1 = {
      version: 1,
      objects: [{ kind: 'group', id: 'g', name: 'G', stack: [], props: { name: { type: 'text', value: 'Ana' } }, children: [text('Hi {{props.name}}')] }],
    };
    const out = evaluateSceneExpressions(scene);
    const child = (out.objects[0] as unknown as { children: { params: { text: string } }[] }).children[0]!;
    expect(child.params.text).toBe('Hi Ana');
  });
});

describe('variableUses', () => {
  it('lists the objects, effects and variables that read a document variable', () => {
    const scene: SceneV1 = {
      version: 1,
      custom: { size: 40, double: { $expr: '$size * 2', fallback: 80 }, other: 3 },
      objects: [
        { kind: 'shape', id: 'r', name: 'Box', shape: 'rectangle', params: { width: { $expr: 'scene.custom.size', fallback: 40 } },
          transform: { x: { $expr: '$sizes', fallback: 0 } as unknown as number },
          stack: [{ id: 'blur-1', type: 'blur', params: { area: 'points', points: [[0.5, 0.5, { $expr: '$size', fallback: 1 }]] } }] },
        text('{{$size}} px'),
      ],
    };
    const uses = variableUses(scene, 'size');
    expect(uses).toEqual([
      { variable: 'double', param: 'double' },
      { node: 'r', nodeName: 'Box', param: 'width' },
      { node: 'r', nodeName: 'Box', effect: 'blur-1', effectType: 'blur', param: 'points' },
      { node: 'label', nodeName: 'Label', param: 'text' },
    ]);
  });

  it('lists who reads a prop: its object and its descendants only', () => {
    const scene: SceneV1 = {
      version: 1,
      objects: [
        { kind: 'group', id: 'g', name: 'G', stack: [], props: { seed: 4, twice: { $expr: 'props.seed * 2', fallback: 8 } },
          transform: { rotation: { $expr: 'props.seed', fallback: 0 } as unknown as number }, children: [text('{{props.seed}}')] },
        { kind: 'shape', id: 'o', name: 'Other', shape: 'rectangle', params: { width: { $expr: 'props.seed', fallback: 1 } }, stack: [] },
      ],
    };
    expect(variableUses(scene, 'seed', 'g')).toEqual([
      { node: 'g', nodeName: 'G', param: 'rotation' },
      { node: 'g', nodeName: 'G', variable: 'twice', param: 'props.twice' },
      { node: 'label', nodeName: 'Label', param: 'text' },
    ]);
  });
});
