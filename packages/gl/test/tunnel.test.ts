// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { builtins, createEngine, tunnelPoint, type SceneV1 } from '@svertik/engine';
import { eachBatchOf, warpPoint } from '../src/each';
import { glModifiers } from '../src/modifiers';
import { createPainter } from '../src/painter';

const scene: SceneV1 = {
  version: 1,
  document: { width: 800, height: 600 },
  objects: [{ kind: 'shape', id: 't', name: 'Tile', shape: 'rectangle', params: { width: 90, height: 90, fillColor: '#e8642a' }, stack: [
    { id: 'g', type: 'clone', params: { mode: 'grid', columns: 12, rows: 10, cell: 'fixed', cellSize: [100, 100], cellFit: 'none' } },
    { id: 'e', type: 'each', params: {}, children: [{ id: 'c', type: 'color', params: { mode: 'shift', hue: { $expr: 'element.row * 30', fallback: 0 } } }] },
    { id: 'w', type: 'tunnel', params: { radius: 400, shift: 30, turn: 20 } },
  ] }],
} as unknown as SceneV1;

describe('Tunnel on the GPU', () => {
  it('stays a warp of the Clone\'s batch (one draw), which the painter builds, and moves points as the engine does', () => {
    const geo = createEngine(glModifiers(builtins), { locals: true }).evaluateDocument(scene).geometry;
    const batch = eachBatchOf(geo.shapes[0]!)!;
    expect(batch.warps!.map((warp) => warp.type)).toEqual(['tunnel']);
    const warp = batch.warps![0]!;
    // The shader has eight numbers a warp.
    expect(warp.values.length).toBeLessThanOrEqual(8);
    for (const [x, y] of [[0, 0], [130, 470], [-200, 333]] as const) expect(warpPoint(warp, x, y)).toEqual(tunnelPoint(warp.values, x, y));
    const painter = createPainter();
    expect(painter.update(geo, 1).batches).toBe(1);
    painter.dispose();
  });
});
