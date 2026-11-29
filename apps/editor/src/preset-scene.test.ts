import { expect, it } from 'vitest';
import { builtins, createEngine, validateScene, walkNodes, type SceneV1 } from '@svertik/engine';
import { presetScene } from './preset-scene';

it('renders Random Instance presets with hidden sources inside groups and refreshes their geometry', () => {
  const source: SceneV1 = { version: 1, objects: [
    { kind: 'instance', id: 'mix', name: 'Mix', of: '', random: { targets: ['a', 'b'], seed: 7 }, stack: [{ id: 'clone', type: 'clone', params: { columns: 8, rows: 1 } }] },
    { kind: 'group', id: 'masters', name: 'Masters', visible: false, stack: [], children: [
      { kind: 'shape', id: 'a', name: 'A', shape: 'rectangle', params: { width: 20, height: 20, fill: true, fillColor: '#ff0000' }, stack: [] },
      { kind: 'shape', id: 'b', name: 'B', shape: 'ellipse', params: { width: 20, height: 20, fill: true, fillColor: '#0000ff' }, stack: [] },
    ] },
  ] };
  const engine = createEngine(builtins);
  const preview = () => presetScene(structuredClone(source), structuredClone(source.objects[0]!));
  expect(validateScene(preview()).errors).toEqual([]);
  const shapes = engine.evaluateDocument(preview()).geometry.shapes;
  expect(shapes).toHaveLength(8);
  expect(new Set(shapes.map(s => s.style.fill))).toEqual(new Set(['#ff0000', '#0000ff']));
  const target = [...walkNodes(source.objects)].find(({ node }) => node.id === 'b')!.node;
  if (target.kind === 'shape') target.params.fillColor = '#00ff00';
  expect(engine.evaluateDocument(preview()).geometry.shapes.map(s => s.style.fill)).toContain('#00ff00');
});

it('detaches a nested ordinary instance without duplicate IDs or visible masters', () => {
  const node = { kind: 'instance' as const, id: 'copy', name: 'Copy', of: 'master', stack: [] };
  const source: SceneV1 = { version: 1, objects: [{ kind: 'group', id: 'folder', name: 'Folder', stack: [], children: [node,
    { kind: 'shape', id: 'master', name: 'Master', shape: 'rectangle', params: { width: 20, height: 20 }, stack: [] },
  ] }] };
  const preview = presetScene(source, structuredClone(node));
  expect(validateScene(preview).errors).toEqual([]);
  expect(createEngine(builtins).evaluateDocument(preview).geometry.shapes).toHaveLength(1);
  expect(source.objects[0]!.visible).toBeUndefined();
});
