import { describe, expect, it } from 'vitest';
import { shapeRegistry, type SceneNode } from '@svertik/engine';
import { canNest, Editor } from './editor.svelte';
import { shapeValueParams, shapeValueStart } from './shape-values';

describe('Shape inside a Field', () => {
  it('is offered with a Field selected and goes inside it', () => {
    const editor = new Editor();
    editor.scene = { version: 1, document: { width: 400, height: 400 }, objects: [{ kind: 'shape', id: 'x', name: 'Cross', shape: 'cross', params: {}, stack: [{ id: 'c', type: 'clone', params: {} }, { id: 'f', type: 'field', params: {}, children: [] }] } as unknown as SceneNode] };
    editor.selected = 'c';
    expect(editor.takesShape).toBe(false);
    editor.selected = 'f';
    expect(editor.takesShape).toBe(true);
    editor.add('shapevalues', { width: 4 });
    const field = editor.scene!.objects[0]!.stack.find((m) => m.id === 'f')!;
    expect(field.children?.map((c) => [c.type, c.params?.width])).toEqual([['shapevalues', 4]]);
  });
  it('goes in Each, Field, Range and Stagger only', () => {
    expect(['each', 'field', 'range', 'stagger', 'step', 'overlap', 'wiggle'].filter((p) => canNest(p, 'shapevalues'))).toEqual(['each', 'field', 'range', 'stagger']);
  });
  it('offers the numeric parameters, starting at what the object has', () => {
    const schema = shapeRegistry.get('cross')!.params;
    expect(shapeValueParams(schema).map((p) => p.value)).toEqual(expect.arrayContaining(['size', 'width']));
    expect(shapeValueParams(schema).some((p) => p.value === 'fillColor')).toBe(false);
    expect(shapeValueStart(schema.width, 7)).toBe(7);
    expect(shapeValueStart(schema.width, { $expr: '2 * 3', fallback: 6 })).toBe(6);
    expect(shapeValueStart(schema.width, undefined)).toBe(schema.width!.default);
  });
  it('a Field set to Object starts close to it, and one you have set stays', () => {
    const editor = new Editor();
    editor.scene = { version: 1, document: { width: 400, height: 400 }, objects: [{ kind: 'shape', id: 'x', name: 'Cross', shape: 'cross', params: {}, stack: [{ id: 'f', type: 'field', params: { shape: 'circle', distance: 0.35 }, children: [] }] } as unknown as SceneNode] };
    editor.selected = 'f';
    const distance = () => editor.scene!.objects[0]!.stack[0]!.params!.distance;
    editor.setParam('shape', 'object');
    expect(distance()).toBe(0.02);
    editor.setParam('shape', 'linear');
    expect(distance()).toBe(0.35);
    editor.setParam('distance', 0.5);
    editor.setParam('shape', 'object');
    expect(distance()).toBe(0.5);
  });
});
