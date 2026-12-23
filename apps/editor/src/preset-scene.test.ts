import { expect, it } from 'vitest';
import { builtins, createEngine, validateScene, walkNodes, type SceneNode, type SceneV1 } from '@svertik/engine';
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

it('draws a thumbnail of tens of thousands of copies with a few hundred', () => {
  const drawn = (params: Record<string, unknown>, more: object[] = []) => {
    const node = { kind: 'shape' as const, id: 'dot', name: 'Dot', shape: 'ellipse', params: { width: 2, height: 2, fill: true }, stack: [{ id: 'clone', type: 'clone', params }, ...more] } as unknown as SceneNode;
    const preview = presetScene({ version: 1, objects: [node] }, structuredClone(node));
    expect(validateScene(preview).errors).toEqual([]);
    return createEngine(builtins).evaluateDocument(preview).geometry.shapes.length;
  };
  expect(drawn({ mode: 'grid', columns: 270, rows: 270 })).toBe(400);
  expect(drawn({ mode: 'grid', columns: 1000, rows: 1 })).toBeLessThanOrEqual(400);
  expect(drawn({ mode: 'grid', columns: { $expr: '100 + 100', fallback: 200 }, rows: 200 })).toBe(400);
  expect(drawn({ mode: 'linear', count: 5000 })).toBe(400);
  expect(drawn({ mode: 'grid', columns: 20, rows: 10 }, [{ id: 'again', type: 'clone', params: { mode: 'grid', columns: 30, rows: 30 } }])).toBeLessThanOrEqual(400);
  // (Few copies: as they are.)
  expect(drawn({ mode: 'grid', columns: 8, rows: 3 })).toBe(24);
});

it('keeps the copies of solids, and of drawings reworked outline by outline, to a few', () => {
  const made = (shape: string, stack: object[]) => {
    const node = { kind: 'shape' as const, id: 'one', name: 'One', shape, params: { fill: true }, stack } as unknown as SceneNode;
    return presetScene({ version: 1, objects: [node] }, structuredClone(node)).objects[0]!.stack.map((m) => m.params as Record<string, unknown>);
  };
  const grid3 = (n: number) => ({ id: 'c', type: 'clone3d', params: { mode: 'grid', columns: n, rows: n, layers: n } });
  expect(made('platonic', [grid3(20)])[0]).toMatchObject({ columns: 3, rows: 3, layers: 3 });
  expect(made('platonic', [{ id: 'c', type: 'clone3d', params: { mode: 'spiral', count: 270 } }])[0]).toMatchObject({ count: 27 });
  expect(made('ellipse', [{ id: 'e', type: 'extrude', params: {} }, { id: 'c', type: 'clone', params: { columns: 20, rows: 20 } }])[1]).toMatchObject({ columns: 5, rows: 5 });
  expect(made('ellipse', [{ id: 'c', type: 'clone', params: { columns: 60, rows: 60 } }, { id: 'k', type: 'crack', params: {} }])[0]).toMatchObject({ columns: 4, rows: 4 });
  expect(made('ellipse', [{ id: 'c', type: 'clone', params: { columns: 60, rows: 60 } }, { id: 'k', type: 'twist', params: {} }])[0]).toMatchObject({ columns: 20, rows: 20 });
});
