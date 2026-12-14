import { describe, expect, it } from 'vitest';
import { brightnessAt, brightnessGrid } from '../src/brightness';
import { builtins, createEngine, type SceneV1 } from '../src/index';

describe('brightnessGrid', () => {
  it('gives at every texel what brightnessAt gives at its centre (fills, gradients, opacity, holes)', () => {
    const geo = createEngine(builtins).evaluateDocument({ version: 1, document: { width: 800, height: 600 }, objects: [
      { kind: 'shape', id: 'ring', name: 'Ring', shape: 'donut', opacity: 0.6, params: { radius: 150, innerRadius: 70, fillColor: '#ff8000' }, stack: [] },
      { kind: 'shape', id: 'ramp', name: 'Ramp', shape: 'rectangle', params: { width: 500, height: 400, fillColor: '#808080' },
        stack: [{ id: 'g', type: 'gradient', params: { apply: 'fill', kind: 'linear', angle: 30, from: '#000000', to: '#ffffff' } }] },
    ] } as unknown as SceneV1).geometry;
    const [x0, y0, cw, ch, w, h] = [-300, -260, 7.3, 6.1, 80, 85];
    const grid = brightnessGrid(geo, x0, y0, cw, ch, w, h);
    let worst = 0;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) worst = Math.max(worst, Math.abs(grid[j * w + i]! - brightnessAt(geo, [x0 + (i + 0.5) * cw, y0 + (j + 0.5) * ch])));
    expect(worst).toBeLessThan(1e-4);
  });
});
