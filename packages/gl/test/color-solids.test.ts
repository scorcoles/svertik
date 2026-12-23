import { describe, expect, it } from 'vitest';
import { builtins, createEngine, solidBatchOf, type SceneV1, type Shape } from '@svertik/engine';
import { glModifiers } from '../src/modifiers';

type Effect = { id: string; type: string; params?: object; children?: Effect[] };
const PALETTE = ['#ff0000', '#00ff00', '#0000ff'];
const scene = (stack: Effect[], params: object = {}): SceneV1 => ({
  version: 1, document: { width: 800, height: 600 },
  objects: [
    { kind: 'shape', id: 'cube', name: 'Cube', shape: 'cube', params: { size: 40, fill: true, fillColor: '#808080', ...params }, stack },
    { kind: 'shape', id: 'dot', name: 'Dot', shape: 'ellipse', visible: false, params: { width: 10, height: 10, fill: true, fillColor: '#ff0000' }, transform: { x: -100, y: 0, scale: 1, rotation: 0 }, stack: [] },
  ],
} as unknown as SceneV1);
const grid: Effect = { id: 'grid', type: 'clone3d', params: { mode: 'grid', columns: 3, rows: 2, layers: 1 } };
const color = (params: object, id = 'c'): Effect => ({ id, type: 'color', params });
const byIndex = { mode: 'palette', palette: PALETTE, paletteMode: 'index' };
const drawn = (s: SceneV1, engine = createEngine(glModifiers(builtins), { locals: true })): Shape[] => engine.evaluateDocument(s).geometry.shapes.filter((shape) => shape.subpaths.length);
const whole = (s: SceneV1) => { const shapes = drawn(s); expect(shapes.every((shape) => solidBatchOf(shape))).toBe(true); return shapes.map((shape) => solidBatchOf(shape)!); };
const dyes = (s: SceneV1) => { const [batch, ...more] = whole(s); expect(more).toEqual([]); return batch!.faces[0]!.base.perCopy?.fill; };

describe('Color on solids drawn whole', () => {
  it('gives each copy of a Clone 3D its colour, in one draw', () => {
    expect(dyes(scene([grid, color({ mode: 'gradient', from: '#000000', to: '#ffffff' })]))).toEqual(['#000000', '#161616', '#484848', '#808080', '#bebebe', '#ffffff']);
    expect(new Set(dyes(scene([grid, color({ mode: 'random', variation: 1 }, 'r')], { fillColor: '#cc4422' }))).size).toBe(6);
    expect(dyes(scene([grid, color({ mode: 'palette', palette: PALETTE })]))!.every((c) => PALETTE.includes(c))).toBe(true);
  });

  it('gives the same colour to all with one style', () => {
    const [batch] = whole(scene([grid, color({ mode: 'gradient' }), color({ mode: 'solid', color: '#123456' }, 'd')]));
    expect(batch!.faces.every((f) => f.base.style.fill === '#123456' && !f.base.perCopy)).toBe(true);
    expect(whole(scene([color({ mode: 'solid', color: '#123456' })]))[0]!.faces.every((f) => f.base.style.fill === '#123456')).toBe(true);
  });

  it('colours by nearness to another object, by where each copy is seen', () => {
    const list = dyes(scene([grid, color({ mode: 'field', points: ['dot'], radius: 120 })]))!;
    // (Its left column, the nearest, the reddest.)
    const red = (c: string) => parseInt(c.slice(1, 3), 16) - parseInt(c.slice(3, 5), 16);
    expect(red(list[0]!)).toBeGreaterThan(red(list[2]!));
  });

  it('shifts copies that have colours of their own already, each from its own', () => {
    expect(dyes(scene([grid, color({ mode: 'gradient', from: '#ff0000', to: '#0000ff' }), color({ mode: 'shift', hue: 120 }, 'd')]))![0]).toBe('#00ff00');
  });

  it('works inside an Each and a Range, whole still', () => {
    const each: Effect = { id: 'e', type: 'each', children: [color({ ...byIndex, index: { $expr: 'element.index', fallback: 0 } })] };
    expect(dyes(scene([grid, each]))).toEqual([...PALETTE, ...PALETTE]);
    const range: Effect = { id: 'e', type: 'range', params: { shape: 'ramp up' }, children: [color({ mode: 'solid', color: '#ff0000' })] };
    expect(new Set(dyes(scene([grid, range]))).size).toBeGreaterThan(2);
  });

  it('keeps the colours under what comes after: a Material, a Twist, a Gravity, another Clone 3D', () => {
    const after = (...more: Effect[]) => whole(scene([grid, color({ mode: 'gradient', from: '#000000', to: '#ffffff' }), ...more]));
    expect(after({ id: 'm', type: 'material' })[0]!.faces[0]!.base.perCopy!.fill).toHaveLength(6);
    expect(after({ id: 'g', type: 'gravity', params: { time: 1 } })[0]!.faces[0]!.base.perCopy!.fill).toHaveLength(6);
    const twice = after({ id: 'g2', type: 'clone3d', params: { mode: 'line', count: 2 } })[0]!;
    expect([twice.copies!.places.length, twice.faces[0]!.base.perCopy!.fill!.length]).toEqual([12, 6]);
    // (Bent together, the copies are one drawing: six colours among its faces.)
    expect(new Set(after({ id: 't', type: 'twist', params: { angle: 40 } })[0]!.faces.map((f) => f.base.style.fill)).size).toBe(6);
    expect(new Set(whole(scene([grid, { id: 't', type: 'twist', params: { angle: 40 } }, color({ mode: 'gradient' })]))[0]!.faces.map((f) => f.base.style.fill)).size).toBe(6);
  });

  it('gives each face of a lone solid its own, the same however it turns and is bent', () => {
    const own = (stack: Effect[], params = {}) => { const map = new Map<string, number>(); for (const f of whole(scene(stack, params))[0]!.faces) map.set(f.base.style.fill!, (map.get(f.base.style.fill!) ?? 0) + 1); return [...map.keys()]; };
    const paint = color({ mode: 'gradient', from: '#000000', to: '#ffffff' });
    const still = own([paint]);
    expect(still).toHaveLength(6);
    expect(own([paint], { rotateY: 130 })).toEqual(still);
    expect(own([{ id: 'n', type: 'noise' }, paint]).sort()).toEqual([...still].sort());
  });

  it('gives each piece of a Crack its own', () => {
    const pieces = whole(scene([{ id: 'k', type: 'crack', params: { mode: 'shatter', pieces: 6, growth: 1 } }, color({ mode: 'gradient', from: '#000000', to: '#ffffff' })]));
    expect(pieces.length).toBeGreaterThan(3);
    expect(new Set(pieces.map((b) => b.faces[0]!.base.style.fill)).size).toBe(pieces.length);
  });

  it('draws the same colours as faces, without a renderer', () => {
    const s = scene([grid, color({ mode: 'gradient', from: '#ff0000', to: '#0000ff' })], { shade: 0 }), byCopy = new Map<number, string>();
    // (The Clone 3D's own light off too.)
    (s.objects[0] as unknown as { stack: Effect[] }).stack[0]!.params = { ...grid.params, shade: 0 };
    for (const shape of drawn(s, createEngine(builtins))) byCopy.set(shape.clone!, shape.style.fill!);
    expect([...byCopy].sort((a, b) => a[0] - b[0]).map(([, fill]) => fill)).toEqual(dyes(s));
  });
});
