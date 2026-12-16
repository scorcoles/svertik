import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '../src';

const web = (params: Record<string, unknown>, shape = 'ellipse', size: Record<string, unknown> = { width: 200, height: 200 }) =>
  createEngine(builtins).evaluateDocument({ version: 1, objects: [{ kind: 'shape', id: 'o', name: 'O', shape, params: { ...size, fill: true, fillColor: '#ff0000' }, stack: [{ id: 'w', type: 'spiderweb', params }] }] } as unknown as SceneV1).geometry.shapes;

describe('spiderweb', () => {
  it('Orb: the spokes, the spiral and the frame, each thread an open line in the figure\'s colour', () => {
    const shapes = web({ spokes: 12, turns: 5, irregularity: 0, sag: 0 });
    expect(shapes).toHaveLength(12 + 12 * 5 + 12);
    expect(shapes.every((s) => s.style.fill === 'none' && s.style.stroke === '#ff0000' && s.subpaths.every((sp) => !sp.closed))).toBe(true);
    for (const s of shapes.slice(0, 12)) expect(Math.hypot(...(s.subpaths[0]!.segs[0]!.p as [number, number]))).toBeCloseTo(100, 0);
  });
  it('keeps every thread inside the figure, over no hole', () => {
    for (const params of [{ web: 'orb', irregularity: 1 }, { web: 'tangle', sag: 0.4, irregularity: 1 }]) {
      const ring = web(params, 'donut', { radius: 100, innerRadius: 50 });
      expect(ring.length).toBeGreaterThan(20);
      for (const s of ring) for (const sp of s.subpaths) for (const [x, y] of [sp.start, ...sp.segs.map((g) => g.p)]) {
        expect(Math.hypot(x, y)).toBeLessThan(100.5);
        expect(Math.hypot(x, y)).toBeGreaterThan(48.5);
      }
    }
  });
  it('is the same for the same seed, another for another', () => {
    const at = (seed: number) => JSON.stringify(web({ web: 'tangle', threads: 30, seed }).map((s) => s.subpaths));
    expect(at(1)).toBe(at(1));
    expect(at(1)).not.toBe(at(2));
  });
});
