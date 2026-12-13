import { expect, it } from 'vitest';
import { createEngine, builtins, validateScene, type SceneV1 } from '@svertik/engine';
import { Editor, locateNode } from './editor.svelte';

const stroke = { closed: false, points: [{ point: [-100, 0], in: [0, 0], out: [0, 0], mode: 'corner' }, { point: [100, 0], in: [0, 0], out: [0, 0], mode: 'corner' }] };

/** What the Brush tool does on release: a Path placed without a step of its own, then made like the brush. */
function paint(editor: Editor) {
  editor.addShape('path', { contours: [structuredClone(stroke)], fill: false, stroke: true }, { x: 0, y: 0 }, { keepTool: true, record: false });
  const id = editor.selected!;
  editor.paintWithBrush(id);
  return id;
}

it('without a brush, paints a stroke with a Width Profile, as one step', () => {
  const editor = new Editor();
  editor.scene = { version: 1, objects: [] } as SceneV1;
  editor.record(true);
  const id = paint(editor);
  const node = locateNode(editor.scene!.objects, id)!.node;
  expect(node.stack.map((m) => m.type)).toEqual(['widthprofile']);
  editor.undo();
  expect(editor.scene!.objects.length).toBe(0);
});

it('a brush of effects gives each stroke its effects and its stroke', () => {
  const editor = new Editor();
  editor.scene = { version: 1, objects: [
    { kind: 'shape', id: 'ink', name: 'Ink', shape: 'path', params: { contours: [stroke], fill: false, stroke: true, strokeColor: '#ff0000', strokeWidth: 5 }, stack: [{ id: 'ink-w', type: 'widthprofile', params: { width: 30, by: 'pressure' } }] },
  ] } as SceneV1;
  editor.useAsBrush('ink');
  const id = paint(editor);
  const node = locateNode(editor.scene!.objects, id)!.node;
  expect(node.kind === 'shape' && node.params.strokeColor).toBe('#ff0000');
  expect(node.stack[0]!.type).toBe('widthprofile');
  expect(node.stack[0]!.id).not.toBe('ink-w');
  expect(node.stack[0]!.params?.width).toBe(30);
  expect(validateScene(editor.scene!).errors).toEqual([]);
});

it('a brush of stamps puts a copy of the stamp along each new stroke, the stroke hidden like its sample', () => {
  const editor = new Editor();
  editor.scene = { version: 1, objects: [
    { kind: 'shape', id: 'star', name: 'Star', shape: 'star', params: { radius: 10 }, stack: [
      { id: 'star-c', type: 'clone', params: { mode: 'object', target: 'sample', place: 'contour', count: 5 } },
    ] },
    { kind: 'shape', id: 'sample', name: 'Sample', shape: 'path', visible: false, params: { contours: [stroke], fill: false, stroke: true }, stack: [] },
  ] } as SceneV1;
  editor.useAsBrush('star');
  const id = paint(editor);
  const objects = editor.scene!.objects;
  const at = objects.findIndex((n) => n.id === id);
  const copy = objects[at - 1]!;
  expect(copy.name).toBe('Star 2');
  expect(copy.stack[0]!.params?.target).toBe(id);
  expect(objects[at]!.visible).toBe(false);
  expect(validateScene(editor.scene!).errors).toEqual([]);
  // The copy draws its five stamps along the new stroke.
  const doc = createEngine(builtins).evaluateDocument(editor.scene!);
  expect(doc.geometry.shapes.length).toBe(10);
});
