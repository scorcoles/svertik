import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, sampleScene, type SceneV1, type Shape } from '../src';

type Stack = SceneV1['objects'][number]['stack'];
// A square that grows from scale 1 to 3 over 2 s (its placement, not its drawing).
const scene = (stack: Stack, at: number, loop = false): SceneV1 => ({ ...sampleScene(raw(stack, loop), at), at } as SceneV1);
const raw = (stack: Stack, loop: boolean): SceneV1 => ({
  version: 1,
  animation: { duration: 2, fps: 10, loop, tracks: [{ id: 't', node: 'sq', on: 'node', param: 'scale', keys: [{ t: 0, value: 1, ease: 'linear' }, { t: 2, value: 3, ease: 'linear' }] }] },
  objects: [{ kind: 'shape', id: 'sq', name: 'Square', shape: 'rectangle', params: { width: 10, height: 10, fill: true, fillColor: '#ffffff' }, stack }],
} as SceneV1);
const width = (s: Shape) => bounds({ viewBox: [0, 0, 0, 0], shapes: [s] }).width;

describe('Echo', () => {
  it('draws the object as it was, delay seconds apart, behind it', () => {
    const engine = createEngine(builtins);
    const shapes = engine.evaluateDocument(scene([{ id: 'e', type: 'echo', params: { count: 4, delay: 0.5 } }], 2)).geometry.shapes;
    expect(shapes).toHaveLength(5);
    // Farthest first (scale 1 at t 0), the drawing itself last (scale 3).
    expect(shapes.map((s) => Math.round(width(s)))).toEqual([10, 15, 20, 25, 30]);
  });
  it('has nothing to echo before time 0, unless it loops', () => {
    const engine = createEngine(builtins);
    expect(engine.evaluateDocument(scene([{ id: 'e', type: 'echo', params: { count: 4, delay: 0.5 } }], 0.6)).geometry.shapes).toHaveLength(2);
    const looped = engine.evaluateDocument(scene([{ id: 'e', type: 'echo', params: { count: 4, delay: 0.5, loop: true } }], 0.6, true)).geometry.shapes;
    expect(looped).toHaveLength(5);
  });
  it('fades, goes in front and stays put without Follow placement', () => {
    const engine = createEngine(builtins);
    const shapes = engine.evaluateDocument(scene([{ id: 'e', type: 'echo', params: { count: 2, delay: 1, fade: 0.5, order: 'front', follow: false } }], 2)).geometry.shapes;
    expect(shapes.map((s) => Number(s.style.opacity ?? 1))).toEqual([1, 0.5, 0.25]);
    // Without its placement, the drawing doesn't change: every echo is the same size.
    expect(new Set(shapes.map((s) => Math.round(width(s)))).size).toBe(1);
  });
  it('makes each echo an element for what follows', () => {
    const engine = createEngine(builtins);
    const shapes = engine.evaluateDocument(scene([
      { id: 'e', type: 'echo', params: { count: 2, delay: 0.5 } },
      { id: 'each', type: 'each', params: {}, children: [
        { id: 'c', type: 'color', params: { mode: 'palette', palette: ['#ff0000', '#00ff00', '#0000ff'], paletteMode: 'index', index: { $expr: 'element.index', fallback: 0 }, target: 'fill' } },
      ] },
    ], 2)).geometry.shapes;
    expect(shapes.map((s) => s.style.fill)).toEqual(['#0000ff', '#00ff00', '#ff0000']);
  });
  it('follows the time when the same engine plays frame after frame', () => {
    const engine = createEngine(builtins);
    const stack: Stack = [{ id: 'e', type: 'echo', params: { count: 2, delay: 0.5 } }];
    engine.evaluateDocument(scene(stack, 1));
    const shapes = engine.evaluateDocument(scene(stack, 2)).geometry.shapes;
    expect(shapes.map((s) => Math.round(width(s)))).toEqual([20, 25, 30]);
  });
});
