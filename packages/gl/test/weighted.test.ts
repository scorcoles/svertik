import { describe, expect, it } from 'vitest';
import { builtins, createEngine, multiply, parseColor, sampleScene, type Geometry, type SceneV1, type Shape } from '@svertik/engine';
import { copyOf, eachBatchOf, opacityOf } from '../src/each';
import { createNoiseTables } from '../src/deform';
import { glModifiers } from '../src/modifiers';

const N = 24;
const clone = { id: 'c', type: 'clone', params: { mode: 'linear', count: N, offset: [1.5, 0] } };
const ring = {
  kind: 'shape', id: 'ring', name: 'Ring', shape: 'rectangle', visible: false, params: { width: 30, height: 30, fill: true, stroke: false },
  stack: [{ id: 'k', type: 'clone', params: { mode: 'linear', count: N, offset: [0, 1.2], rotateStep: 7 } }],
};
const scene = (stack: unknown[], animation?: unknown): SceneV1 => ({
  version: 1,
  document: { width: 1000, height: 1000 },
  ...(animation ? { animation } : {}),
  objects: [{ kind: 'shape', id: 'b', name: 'B', shape: 'rectangle', params: { width: 20, height: 12, fill: true, fillColor: '#3060c0', stroke: false }, stack: [clone, ...stack] }, ring],
} as unknown as SceneV1);

const gpu = () => createEngine(glModifiers(builtins), { locals: true });
const cpu = () => createEngine(builtins, { locals: true });
const at = (engine: ReturnType<typeof gpu>, s: SceneV1, t: number): Geometry => engine.evaluateDocument({ ...sampleScene(s, t), at: t } as SceneV1).geometry;
const close = (a: readonly number[], b: readonly number[], digits = 2) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, digits));
const rgb = (shape: Shape) => parseColor(shape.style.fill!)!.slice(0, 3).map((v) => v / 255);

/** One shape on the GPU that stands for the copies the engine makes, each as the engine makes it. */
function same(s: SceneV1, times: number[], colours = false) {
  const a = gpu(), b = cpu();
  for (const t of times) {
    const g = at(a, s, t), c = at(b, s, t);
    expect(g.shapes).toHaveLength(1);
    expect(c.shapes).toHaveLength(N);
    const batch = eachBatchOf(g.shapes[0])!;
    expect(batch.binding.layout.count).toBe(N);
    c.shapes.forEach((shape, i) => {
      const own = shape.local!.shape, copy = copyOf(batch, i);
      close(multiply(copy.after, copy.before), own.instance!.matrix);
      if (colours) close(copy.fill, rgb(shape), 2);
    });
  }
}

const move = { id: 't', type: 'transform', params: { y: -80, rotation: 40, scale: 1.8 } };
const field = (params: Record<string, unknown>, children: unknown[] = [move]) => ({ id: 'f', type: 'field', params, children });

describe('svertikGL Range, Field, Stagger and Arrange', () => {
  it('a Field is one draw: each copy by its weight, as the engine\'s', () => {
    same(scene([field({ shape: 'circle', center: [0.3, 0.5], width: 0.5, height: 3, softness: 0.8 })]), [0]);
    same(scene([field({ shape: 'linear', center: [0.5, 0.5], distance: 0.3, angle: 180, curve: 'ease-in' })]), [0]);
    same(scene([field({ shape: 'noise', frequency: 5, coverage: 0.6, softness: 1, speed: 0.5 })]), [0, 0.4, 1.7]);
  });

  it('Fields › Noise are weighed by the shader: nothing is written per copy from frame to frame', () => {
    const noise = (id: string, params: Record<string, unknown>, children: unknown[] = []) => ({ id, type: 'field', params: { shape: 'noise', frequency: 6, speed: 0.7, seed: 3, ...params }, children });
    const times = [0, 0.5, 1.6, 4.1];
    for (const blend of ['add', 'subtract', 'multiply', 'min', 'max']) {
      same(scene([noise('a', { coverage: 0.6, softness: 0.8, invert: true }), noise('b', { coverage: 0.4, softness: 0.3, curve: 'linear', amount: 0.7, blend }, [move])]), times);
    }
    same(scene([noise('a', { coverage: 1, softness: 0 }, [move])]), times);
    const ring = scene([noise('a', { coverage: 0.6, softness: 0, invert: true }), noise('b', { coverage: 0.3, softness: 0, blend: 'max' }, [{ id: 'o', type: 'opacity', params: { opacity: 0 } }])], { duration: 9, fps: 30, tracks: [] });
    const a = gpu(), b = cpu(), first = eachBatchOf(at(a, ring, 0).shapes[0])!, version = first.binding.version;
    expect(first.binding.program.patches).toHaveLength(2);
    expect(first.binding.program.weight).toBe(-1);
    const seen = new Set<string>();
    for (const t of times) {
      const batch = eachBatchOf(at(a, ring, t).shapes[0])!, shapes = at(b, ring, t).shapes;
      const shown = shapes.map((shape) => Number(shape.style.opacity ?? 1));
      expect(shapes.map((_, i) => opacityOf(batch, i))).toEqual(shown);
      expect(batch.binding).toBe(first.binding);
      expect(batch.binding.version).toBe(version);
      seen.add(shown.join());
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it('with Blend after another Field, and a wake (Decay) as time goes by', () => {
    const first = { id: 'a', type: 'field', params: { shape: 'box', center: [0.25, 0.5], width: 0.5, height: 3, softness: 0.3 }, children: [] };
    same(scene([first, field({ shape: 'linear', center: [0.2, 0.5], distance: 0.2, blend: 'multiply' })]), [0]);
    const sweep = field({ shape: 'circle', center: [{ $expr: '0.1 + scene.time * 0.3', fallback: 0.1 }, 0.5], width: 0.2, height: 3, softness: 0.5, decay: 1 });
    same(scene([sweep], { duration: 4, fps: 30, tracks: [] }), [0, 0.1, 0.2, 0.3, 0.9, 1.4]);
  });

  it('a Color shift and an Opacity nested in it follow the weight', () => {
    const tone = { id: 'k', type: 'color', params: { mode: 'shift', hue: 120, saturation: 0.2, lightness: 0.2 } };
    same(scene([field({ shape: 'linear', center: [0.3, 0.5], distance: 0.4, angle: 180 }, [move, tone])]), [0], true);
  });

  it('Range and Stagger too', () => {
    same(scene([{ id: 'r', type: 'range', params: { start: 0.2, end: 0.8, shape: 'triangle' }, children: [move] }]), [0]);
    same(scene([{ id: 's', type: 'stagger', params: { progress: 0.45, direction: 'out', stagger: 0.3, ease: 'back-out' }, children: [move] }]), [0]);
  });

  it('Arrange alone, and nested in a Stagger: each copy on its way to its counterpart', () => {
    same(scene([{ id: 'a', type: 'arrange', params: { target: 'ring', amount: 0.35 } }]), [0]);
    same(scene([{ id: 'a', type: 'arrange', params: { target: 'ring', amount: 1, turn: false, resize: false } }]), [0]);
    same(scene([{ id: 's', type: 'stagger', params: { progress: 0.5, direction: 'out', stagger: 0.2 }, children: [{ id: 'a', type: 'arrange', params: { target: 'ring', amount: 1 } }] }]), [0]);
  });

  it('what the GPU can\'t do stays with the engine', () => {
    const gradient = { id: 'k', type: 'color', params: { mode: 'gradient', from: '#ffffff', to: '#000000' } };
    const g = at(gpu(), scene([field({ shape: 'circle' }, [gradient])]), 0);
    expect(g.shapes).toHaveLength(N);
  });

  it.each([
    ['Solid', { mode: 'solid', color: '#ffffff' }],
    ['Palette', { mode: 'palette', palette: ['#ff6b5e', '#ffc857', '#09fdd1', '#4d8dff'], paletteMode: 'random' }],
  ])('a Color › %s comes into each copy by its weight, one draw, as the engine mixes it', (_, params) => {
    const solid = { id: 'k', type: 'color', params };
    const s = scene([field({ shape: 'circle' }, [solid])]);
    const g = at(gpu(), s, 0), c = at(cpu(), s, 0);
    expect(g.shapes).toHaveLength(1);
    const batch = eachBatchOf(g.shapes[0])!;
    c.shapes.forEach((shape, i) => {
      const want = parseColor(shape.style.fill ?? shape.style.stroke!)!.slice(0, 3).map((v) => v / 255);
      const copy = copyOf(batch, i);
      (batch.binding.layout.fill ? copy.fill : copy.stroke).forEach((v, k) => expect(v).toBeCloseTo(want[k]!, 4));
    });
  });
});

describe('the noise tables', () => {
  it('give the row of the seed unused for longest to a new one once they are full', () => {
    const tables = createNoiseTables(3);
    const [a, b, c] = [tables.row(1), tables.row(2), tables.row(3)];
    expect(new Set([a, b, c]).size).toBe(3);
    expect(tables.row(1)).toBe(a);
    expect(tables.row(4)).toBe(b);
    expect(tables.row(1)).toBe(a);
    expect(tables.row(2)).toBe(c);
  });
});
