import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '@svertik/engine';
import { glModifiers } from '../src/modifiers';
import { createPainter } from '../src/painter';

describe('svertikGL painting order', () => {
  it('every pass is in the same render list, so renderOrder alone sets the order', () => {
    const engine = createEngine(builtins, { locals: true });
    const geo = engine.evaluateDocument({ version: 1, document: { width: 400, height: 400 }, objects: [
      { kind: 'shape', id: 'a', name: 'A', shape: 'rectangle', params: { width: 100, height: 100, fill: true }, stack: [] },
      { kind: 'shape', id: 'b', name: 'B', shape: 'ellipse', params: { width: 10, height: 10, fill: true }, stack: [{ id: 'c', type: 'clone', params: { mode: 'grid', rows: 4, columns: 4, spacing: [3, 3] } }] },
    ] } as unknown as SceneV1).geometry;
    const painter = createPainter();
    painter.update(geo, 1);
    const meshes = painter.group.children as unknown as { material: { transparent: boolean }; renderOrder: number }[];
    expect(meshes.every((m) => m.material.transparent)).toBe(true);
    painter.dispose();
  });

  it('a Clone in one draw is nearer than the shapes behind it that wait on a sheet', () => {
    const engine = createEngine(glModifiers(builtins), { locals: true });
    const square = { kind: 'shape', shape: 'rectangle', params: { width: 40, height: 40, fill: true } };
    const grid = (id: string) => ({ id, type: 'clone', params: { mode: 'grid', rows: 6, columns: 6, spacing: [1, 1] } });
    const geo = engine.evaluateDocument({ version: 1, document: { width: 400, height: 400 }, objects: [
      { ...square, id: 'front', name: 'Front', stack: [grid('a')] },
      { ...square, id: 'back', name: 'Back', stack: [grid('b'), { id: 'r', type: 'roundcorners', params: { radius: 20 } }] },
    ] } as unknown as SceneV1).geometry;
    const painter = createPainter();
    painter.update(geo, 1);
    // (The sheet of 36 shapes first, two steps of depth each; the Clone after them all.)
    const depths = painter.group.children.map((mesh) => mesh.userData.depth as number);
    expect(depths).toHaveLength(2);
    expect(depths[1]).toBeGreaterThanOrEqual(depths[0]! + 72);
    painter.dispose();
  });
});
