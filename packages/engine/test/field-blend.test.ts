import { describe, expect, it } from 'vitest';
import { builtins, createEngine, validateScene, type SceneV1 } from '../src';

// Five squares in a row (x = -200 … 200), then the Fields; the last one lifts what it reaches by 100 px.
const lift = { id: 't', type: 'transform', params: { y: -100 } };
const scene = (fields: unknown[]): SceneV1 => ({
  version: 1,
  objects: [{
    kind: 'shape', id: 'r', name: 'Row', shape: 'rectangle', params: { width: 20, height: 20, fill: true, stroke: false },
    stack: [{ id: 'c', type: 'clone', params: { mode: 'linear', count: 5, offset: [100, 0] } }, ...fields],
  }],
} as unknown as SceneV1);
/** How far up each copy went, left to right. */
const lifted = (s: SceneV1) => {
  expect(validateScene(s).errors).toEqual([]);
  const svg = createEngine(builtins).toSVG(s);
  return [...svg.matchAll(/ d="([^"]+)"/g)].map((m) => {
    const n = (m[1]!.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
    const xs = n.filter((_, i) => i % 2 === 0), ys = n.filter((_, i) => i % 2 === 1);
    return { x: (Math.min(...xs) + Math.max(...xs)) / 2, up: -(Math.min(...ys) + Math.max(...ys)) / 2 };
  }).sort((a, b) => a.x - b.x).map((c) => Math.round(c.up - 0) );
};
const field = (id: string, params: Record<string, unknown>, children: unknown[] = []) => ({ id, type: 'field', params: { softness: 0, ...params }, children });
// Hard-edged boxes over the left three copies and over the right three.
const left = { shape: 'box', center: [0.25, 0.5], width: 0.56, height: 2 };
const right = { shape: 'box', center: [0.75, 0.5], width: 0.56, height: 2 };

describe('Field blend and curve', () => {
  it('alone, a Field weighs with its own area', () => {
    const base = lifted(scene([]));
    const up = lifted(scene([field('a', left, [lift])])).map((v, i) => v - base[i]!);
    expect(up).toEqual([100, 100, 100, 0, 0]);
  });

  it('a Field with nothing nested passes its weight on; the next one blends with it', () => {
    const base = lifted(scene([]));
    const run = (blend: string) => lifted(scene([field('a', left), field('b', { ...right, blend }, [lift])])).map((v, i) => v - base[i]!);
    expect(run('normal')).toEqual([0, 0, 100, 100, 100]);
    expect(run('multiply')).toEqual([0, 0, 100, 0, 0]);
    expect(run('min')).toEqual([0, 0, 100, 0, 0]);
    expect(run('add')).toEqual([100, 100, 100, 100, 100]);
    expect(run('max')).toEqual([100, 100, 100, 100, 100]);
    expect(run('subtract')).toEqual([100, 100, 0, 0, 0]);
  });

  it('Decay leaves a wake: what the field has left loses its weight over that time', () => {
    const base = lifted(scene([]));
    // The box sits on the left three copies until 1 s, then on the right three.
    const at = (time: number) => {
      const params = { ...(time < 1 ? left : right), decay: 1, time };
      return lifted(scene([field('wake', params, [lift])])).map((v, i) => v - base[i]!);
    };
    expect(at(0.9)).toEqual([100, 100, 100, 0, 0]);
    // A tenth of a second after it left them, the first two have lost a tenth; at 0.6 s, six.
    expect(at(1)).toEqual([90, 90, 100, 100, 100]);
    expect(at(1.5)).toEqual([40, 40, 100, 100, 100]);
    // The same frame again: the same answer.
    expect(at(1.5)).toEqual([40, 40, 100, 100, 100]);
    expect(at(2.2)).toEqual([0, 0, 100, 100, 100]);
    // A step back starts again.
    expect(at(0.5)).toEqual([100, 100, 100, 0, 0]);
  });

  it('Object: another object of the scene is the field\'s shape', () => {
    const base = lifted(scene([]));
    const s = scene([field('o', { shape: 'object', target: 'zone', distance: 0.01 }, [lift])]);
    // A hidden rectangle over the two copies on the right (the row is centred on its origin, 2000 px apart).
    (s.objects as unknown[]).push({ kind: 'shape', id: 'zone', name: 'Zone', shape: 'rectangle', visible: false, transform: { x: 3000, y: 0 }, params: { width: 2400, height: 80, fill: true }, stack: [] });
    const up = lifted(s).map((v, i) => v - base[i]!);
    expect(up).toEqual([0, 0, 0, 100, 100]);
    // Without its object, it does nothing.
    expect(lifted(scene([field('o', { shape: 'object', target: '' }, [lift])]))).toEqual(base);
  });

  it('a solid Color inside a Field comes in by the weight, not all at once', () => {
    const soft = { shape: 'linear', center: [0, 0.5], distance: 1, softness: 1, invert: true, curve: 'linear' };
    const s = scene([field('a', soft, [{ id: 'k', type: 'color', params: { mode: 'solid', color: '#ffffff' } }])]);
    (s.objects[0] as { params: Record<string, unknown> }).params.fillColor = '#000000';
    const fills = [...createEngine(builtins).toSVG(s).matchAll(/fill="(#[0-9a-f]{6})"/g)].map((m) => parseInt(m[1]!.slice(1, 3), 16));
    // Greys that grow along the row, not black or white only.
    expect(fills.length).toBe(5);
    expect(fills.some((v) => v > 20 && v < 235)).toBe(true);
    expect([...fills].sort((a, b) => a - b)).toEqual(fills);
  });

  it('Object works from an Effector node too', () => {
    const base = lifted(scene([]));
    const s = scene([]);
    (s as { document?: unknown }).document = { width: 1000, height: 1000 };
    (s.objects as unknown[]).push(
      { kind: 'shape', id: 'zone', name: 'Zone', shape: 'rectangle', visible: false, transform: { x: 3000, y: 0 }, params: { width: 2400, height: 80, fill: true }, stack: [] },
      { kind: 'effector', id: 'fx', name: 'Effector', targets: ['r'], stack: [field('o', { shape: 'object', target: 'zone', distance: 0.01 }, [lift])] },
    );
    expect(lifted(s).map((v, i) => v - base[i]!)).toEqual([0, 0, 0, 100, 100]);
  });

  it('Curve shapes the soft edge; Smooth is the default', () => {
    const base = lifted(scene([]));
    const soft = { shape: 'linear', center: [0, 0.5], distance: 1, softness: 1, invert: true };
    const run = (curve?: string) => lifted(scene([field('a', { ...soft, ...(curve ? { curve } : {}) }, [lift])])).map((v, i) => v - base[i]!);
    expect(run()).toEqual(run('smooth'));
    const linear = run('linear'), eased = run('ease-in');
    expect(linear[2]).toBeGreaterThan(0);
    expect(linear[2]).toBeLessThan(100);
    expect(eased).not.toEqual(linear);
  });
});
