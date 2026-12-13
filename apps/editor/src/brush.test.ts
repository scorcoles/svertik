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

it('with the default (basic) brush, paints a stroke with a Width Profile, as one step', () => {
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

it('a brush of stamps puts a copy of the stamp along each new stroke, both in one group, the stroke hidden like its sample', () => {
  const editor = new Editor();
  editor.scene = { version: 1, objects: [
    { kind: 'shape', id: 'star', name: 'Star', shape: 'star', params: { radius: 10 }, stack: [
      { id: 'star-c', type: 'clone', params: { mode: 'object', target: 'sample', place: 'contour', count: 5 } },
    ] },
    { kind: 'shape', id: 'sample', name: 'Sample', shape: 'path', visible: false, params: { contours: [stroke], fill: false, stroke: true }, stack: [] },
  ] } as SceneV1;
  editor.useAsBrush('star');
  const id = paint(editor);
  const group = editor.scene!.objects[0]!;
  expect(group.kind).toBe('group');
  expect(group.name).toBe('Star 2');
  expect(editor.selected).toBe(group.id);
  const [copy, own] = group.kind === 'group' ? group.children : [];
  expect(copy!.name).toBe('Star');
  expect(copy!.stack[0]!.params?.target).toBe(id);
  expect(own!.id).toBe(id);
  expect(own!.visible).toBe(false);
  expect(validateScene(editor.scene!).errors).toEqual([]);
  // The copy draws its five stamps along the new stroke.
  const doc = createEngine(builtins).evaluateDocument(editor.scene!);
  expect(doc.geometry.shapes.length).toBe(10);
});

import { mount, unmount, flushSync } from 'svelte';
import BrushStrip from './BrushStrip.svelte';
import { BASIC_BRUSHES } from './basic-brushes';

it('keeps the objects used as brushes in the scene, and the strip shows one square each after the default', async () => {
  const editor = new Editor();
  editor.scene = { version: 1, objects: [
    { kind: 'shape', id: 'ink', name: 'Ink', shape: 'path', params: { contours: [stroke], fill: false, stroke: true }, stack: [{ id: 'ink-w', type: 'widthprofile', params: { width: 30 } }] },
    { kind: 'shape', id: 'dot', name: 'Dot', shape: 'ellipse', params: { width: 10, height: 10 }, stack: [] },
  ] } as SceneV1;
  editor.useAsBrush('ink');
  editor.useAsBrush('dot');
  editor.useAsBrush('ink');
  expect(editor.scene!.brushes).toEqual(['ink', 'dot']);
  expect(validateScene(editor.scene!).errors).toEqual([]);
  const target = document.createElement('div');
  document.body.append(target);
  const strip = mount(BrushStrip, { target, props: { editor } });
  flushSync();
  try {
    const squares = [...target.querySelectorAll<HTMLButtonElement>('button.brush')];
    const basics = BASIC_BRUSHES.length;
    expect(squares.length).toBe(basics + 2);
    // Each paints its sample stroke; only the scene's own can be taken out.
    expect(squares.every((b) => b.querySelector('svg')!.childElementCount > 0)).toBe(true);
    expect(target.querySelectorAll('button.remove').length).toBe(2);
    expect(squares[basics]!.getAttribute('aria-pressed')).toBe('true');
    squares[0]!.click();
    flushSync();
    expect(editor.brushNode.id).toBe(BASIC_BRUSHES[0]!.id);
    editor.removeBrush('dot');
    flushSync();
    expect(editor.scene!.brushes).toEqual(['ink']);
    expect(target.querySelectorAll('button.brush').length).toBe(basics + 1);
  } finally { await unmount(strip); target.remove(); }
});

it('every basic brush paints the sample stroke as a valid scene', () => {
  for (const brush of BASIC_BRUSHES) {
    const editor = new Editor();
    editor.scene = { version: 1, objects: [] } as SceneV1;
    editor.brush = brush.id;
    paint(editor);
    expect(validateScene(editor.scene!).errors).toEqual([]);
    const shapes = createEngine(builtins).evaluateDocument(editor.scene!).geometry.shapes;
    expect(shapes.length).toBeGreaterThan(0);
  }
});

it('a brush held down shows large until released; hovered, it zooms in', async () => {
  const { vi } = await import('vitest');
  vi.useFakeTimers();
  const editor = new Editor();
  editor.scene = { version: 1, objects: [] } as SceneV1;
  const target = document.createElement('div');
  document.body.append(target);
  const strip = mount(BrushStrip, { target, props: { editor } });
  flushSync();
  try {
    const square = target.querySelector<HTMLButtonElement>('button.brush')!;
    const whole = square.querySelector('svg')!.getAttribute('viewBox')!.split(' ').map(Number);
    square.dispatchEvent(new PointerEvent('pointerenter'));
    const close = square.querySelector('svg')!.getAttribute('viewBox')!.split(' ').map(Number);
    expect(close[2]!).toBeCloseTo(whole[2]! / 2.5);
    square.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }));
    vi.advanceTimersByTime(350);
    flushSync();
    expect(target.querySelector('.big svg')!.childElementCount).toBeGreaterThan(0);
    // Moved over another square while held: that one shows large.
    const other = target.querySelectorAll<HTMLButtonElement>('button.brush')[3]!;
    const before = document.elementFromPoint;
    document.elementFromPoint = () => other;
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 10, clientY: 10 }));
    document.elementFromPoint = before;
    flushSync();
    expect(target.querySelector('.big-name')!.textContent).toBe(BASIC_BRUSHES[3]!.name);
    window.dispatchEvent(new PointerEvent('pointerup'));
    flushSync();
    expect(target.querySelector('.big')).toBe(null);
  } finally { vi.useRealTimers(); await unmount(strip); target.remove(); }
});

it('a click on the bar picks the brush, and the bar holds the Size slider', () => {
  const editor = new Editor();
  editor.scene = { version: 1, objects: [] } as SceneV1;
  const target = document.createElement('div');
  document.body.append(target);
  const strip = mount(BrushStrip, { target, props: { editor } });
  flushSync();
  try {
    const squares = target.querySelectorAll<HTMLButtonElement>('button.brush');
    // Presses bubble (the Size slider listens on the document); the canvas skips those on the bar.
    expect(squares[2]!.closest('.brushes')).not.toBe(null);
    expect(target.querySelector('.brushes [role="slider"]')).not.toBe(null);
    squares[2]!.click();
    flushSync();
    expect(editor.brushNode.id).toBe(BASIC_BRUSHES[2]!.id);
    expect(squares[2]!.getAttribute('aria-pressed')).toBe('true');
    expect(squares[0]!.getAttribute('aria-pressed')).toBe('false');
  } finally { unmount(strip); target.remove(); }
});

it('Size scales what the brush paints: its widths, or the drawing it places along the stroke', () => {
  const editor = new Editor();
  editor.scene = { version: 1, objects: [] } as SceneV1;
  editor.brush = 'basic-brush';
  editor.brushSize = 2;
  const id = paint(editor);
  const node = locateNode(editor.scene!.objects, id)!.node;
  expect(node.stack[0]!.params?.width).toBe(28);
  editor.brush = 'basic-splatter';
  const stroke = paint(editor);
  const group = editor.scene!.objects[0]!;
  const [drops, guide] = group.kind === 'group' ? group.children : [];
  expect(drops!.kind === 'shape' && drops!.params.width).toBe(20);
  expect(drops!.stack[0]!.params?.target).toBe(stroke);
  // A basic brush's stroke stays as its guide: visible, unpainted, its points editable.
  expect(guide!.id).toBe(stroke);
  expect(guide!.visible).not.toBe(false);
  expect(guide!.kind === 'shape' && guide!.params.stroke).toBe(false);
  editor.brushSize = 1;
});

it('brushWidth: what a brush paints across at size 1', async () => {
  const { brushWidth } = await import('./editor.svelte');
  expect(brushWidth(BASIC_BRUSHES.find((b) => b.id === 'basic-brush')!)).toBe(14);
  expect(brushWidth(BASIC_BRUSHES.find((b) => b.id === 'basic-dots')!)).toBe(8);
  expect(brushWidth(BASIC_BRUSHES.find((b) => b.id === 'basic-splatter')!)).toBeCloseTo(10, 0);
});
