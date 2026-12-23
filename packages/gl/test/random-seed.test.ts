import { describe, expect, it } from 'vitest';
import { builtins, createEngine, solidBatchOf, type SceneV1, type Shape } from '@svertik/engine';
import { glModifiers } from '../src/modifiers';

const e = (type: string, params: object = {}, children?: object[]) => ({ id: `x-${type}-${JSON.stringify(params).length}`, type, params, ...(children ? { children } : {}) });
const grid = e('clone3d', { mode: 'grid', columns: 4, rows: 3, layers: 1 });
const engine = createEngine(glModifiers(builtins), { locals: true });
const drawn = (stack: object[], more: object = {}): Shape[] => engine.evaluateDocument({ version: 1, document: { width: 1000, height: 1000 }, objects: [{ kind: 'shape', id: 'p', name: 'p', shape: 'prism', params: { fill: true }, stack }], ...more } as unknown as SceneV1).geometry.shapes;
const batches = (stack: object[], more?: object) => drawn(stack, more).map((shape) => solidBatchOf(shape)!);
const placesOf = (list: ReturnType<typeof batches>) => list.flatMap((b) => b.copies!.places.map((place, i) => [place.id ?? i, b.copies!.at.slice(i * 12, i * 12 + 12).map((v) => Math.round(v * 1e3) / 1e3)] as const)).sort((a, b) => a[0] - b[0]);
const planes = (b: ReturnType<typeof batches>[number]) => JSON.stringify(b.bends!.map((bend) => [bend.values, bend.planes]));

describe('Random Seed', () => {
  it('gives each copy a Chisel of its own, where Clone 3D put it', () => {
    const all = batches([grid, e('randomseed', { variants: 12 }), e('chisel', { count: 20 })]);
    expect(all).toHaveLength(12);
    expect(new Set(all.map(planes)).size).toBe(12);
    expect(placesOf(all).map(([, at]) => at)).toEqual(placesOf(batches([grid])).map(([, at]) => at));
    // One mesh for them all.
    expect(new Set(all.map((b) => b.body)).size).toBe(1);
  });
  it('is no more draws than its variants, dealt evenly, and stays as it is while copies are added', () => {
    const of = (columns: number) => batches([e('clone3d', { mode: 'grid', columns: 1, rows: columns, layers: 1 }), e('randomseed', { variants: 4 }), e('noise', { amount: 0.1 })]);
    const all = of(40);
    expect(all.map((b) => b.copies!.places.length)).toEqual([10, 10, 10, 10]);
    const which = (list: typeof all) => new Map(list.flatMap((b) => b.copies!.places.map((place) => [place.id, planes(b)] as const)));
    const few = which(of(10)), many = which(all);
    for (const [id, one] of few) expect(many.get(id)).toBe(one);
  });
  it('works with several effects, colours before and after it, and Gravity', () => {
    const palette = (id: string) => ({ id, type: 'each', params: {}, children: [{ id: `${id}c`, type: 'color', params: { mode: 'palette', palette: ['#ff0000', '#00ff00', '#0000ff'], paletteMode: 'index', index: { $expr: 'element.index', fallback: 0 } } }] });
    const colours = (list: ReturnType<typeof batches>) => list.flatMap((b) => b.copies!.places.map((place, i) => { const base = b.faces[0]!.base; return [place.id ?? i, base.perCopy?.fill?.[i] ?? base.style.fill] as const; })).sort((a, b) => a[0] - b[0]).map(([, c]) => c);
    const plain = colours(batches([grid, palette('a')])), seed = e('randomseed', { variants: 5 }), cut = e('chisel'), rough = e('noise', { layers: 3 });
    expect(colours(batches([grid, palette('a'), seed, cut, rough]))).toEqual(plain);
    expect(colours(batches([grid, seed, cut, rough, palette('a')]))).toEqual(plain);
    const fallen = batches([grid, seed, cut, rough, e('gravity', { time: 0.5, collisions: true })]);
    expect(fallen).toHaveLength(5);
    expect(fallen.reduce((n, b) => n + b.copies!.places.length, 0)).toBe(12);
  });
  it('breaks each copy its own way, and the pieces fall', () => {
    const stack = [e('clone3d', { mode: 'grid', columns: 2, rows: 2, layers: 1 }), e('randomseed', { variants: 2 }), e('crack', { pieces: 5 })];
    const all = batches(stack);
    expect(all).toHaveLength(10);
    const ids = all.flatMap((b) => b.copies!.places.map((place) => place.id));
    expect(new Set(ids).size).toBe(20); expect(ids).toHaveLength(20);
    expect(batches([...stack, e('noise', { amount: 0.05 }), e('gravity', { time: 0.4 })]).reduce((n, b) => n + b.copies!.places.length, 0)).toBe(20);
  });
  it('lets the pieces fall on the GPU under a 3D camera, and turns the variants without joining them', () => {
    const camera = { kind: 'camera', id: 'cam', name: 'cam', stack: [], transform: { x: 0, y: 0, scale: 1, rotation: 0, rotateY: 20 } };
    const stack = [grid, e('randomseed', { variants: 3 }), e('crack', { pieces: 4 }), e('gravity', { time: 0.4 })];
    const shapes = engine.evaluateDocument({ version: 1, document: { width: 1000, height: 1000 }, objects: [camera, { kind: 'shape', id: 'p', name: 'p', shape: 'cube', params: { fill: true }, stack }] } as unknown as SceneV1).geometry.shapes;
    expect(shapes.every((shape) => solidBatchOf(shape)?.copies?.fall)).toBe(true);
    expect(batches([grid, e('randomseed', { variants: 3 }), e('chisel'), e('rotate3d', { rotateY: 40 })])).toHaveLength(3);
  });
  it('leaves a lone solid one, and flat copies as they are', () => {
    expect(batches([e('randomseed'), e('chisel')])).toHaveLength(1);
    const flat = (stack: object[]) => createEngine(glModifiers(builtins)).evaluateDocument({ version: 1, document: { width: 1000, height: 1000 }, objects: [{ kind: 'shape', id: 'p', name: 'p', shape: 'star', params: { fill: true }, stack }] } as unknown as SceneV1).geometry.shapes.length;
    for (const clone of [grid, e('clone', { columns: 4, rows: 3 })]) expect(flat([clone, e('randomseed')])).toBe(flat([clone]));
  });
  it('says the same without a renderer that draws solids whole', () => {
    const shapes = createEngine(builtins).evaluateDocument({ version: 1, document: { width: 1000, height: 1000 }, objects: [{ kind: 'shape', id: 'p', name: 'p', shape: 'cube', params: { fill: true }, stack: [grid, e('randomseed'), e('chisel', { count: 6 })] }] } as unknown as SceneV1).geometry.shapes;
    expect(shapes.length).toBeGreaterThan(100);
  });
});
