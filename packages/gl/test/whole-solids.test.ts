import { expect, it } from 'vitest';
import { bounds, builtins, createEngine, solidBatchOf, takeSolidFaces, type SceneV1, type Shape } from '@svertik/engine';
import { glModifiers } from '../src/modifiers';

const HOLDERS = new Set(['each', 'step', 'range', 'field', 'stagger', 'event', 'oscillate', 'wiggle', 'pulse', 'shake', 'keepbounds', 'life', 'rigidpieces', 'intersection', 'overlap']);
const copies = { id: 'c', type: 'clone3d', params: { mode: 'grid', columns: 3, rows: 2, layers: 1, rotateY: 30 } };
const drawn = (stack: object[], defs = glModifiers(builtins)): Shape[] => createEngine(defs, { locals: true }).evaluateDocument({ version: 1, document: { width: 1000, height: 1000 }, objects: [
  { kind: 'shape', id: 'p', name: 'p', shape: 'cube', params: { size: 60, fill: true }, stack }, { kind: 'shape', id: 'o', name: 'o', shape: 'ellipse', visible: false, params: { fill: true }, stack: [] },
] } as unknown as SceneV1).geometry.shapes;
const one = (type: string, params: object = {}, children?: object[]) => ({ id: `x-${type}`, type, params, ...(children ? { children } : {}) });

it.each(builtins.filter((d) => d.kind !== 'filter' && !d.mask).map((d) => d.type))('%s never takes a solid apart into faces', (type) => {
  const params = Object.fromEntries(['target', 'source', 'map'].filter((name) => name in builtins.find((d) => d.type === type)!.params).map((name) => [name, 'o']));
  const effect = one(type, params, HOLDERS.has(type) ? [one('transform', { scale: 0.5 })] : undefined);
  takeSolidFaces();
  for (const stack of [[effect], [copies, effect], [copies, effect, one('gravity', { time: 0.5 })]]) {
    const shapes = drawn(stack);
    expect(shapes.every((shape) => solidBatchOf(shape))).toBe(true);
    expect(shapes.length).toBeLessThan(20);
  }
});

it('what moves copies moves them whole, to where their faces go', () => {
  const box = (shapes: Shape[]) => { const b = bounds({ viewBox: [0, 0, 0, 0], shapes }); return [b.x, b.y, b.width, b.height]; };
  for (const effect of [one('transform', { x: 40, rotation: 90, scale: 0.6 }), one('each', {}, [one('transform', { y: { $expr: 'element.index * -30', fallback: 0 } })]), one('stagger', { progress: 0.5 }, [one('transform', { y: -200 })])]) {
    const [a, b] = [drawn([copies, effect]), drawn([copies, effect], builtins as never)];
    expect(a).toHaveLength(1);
    // (In space, not a flat picture moved: near ones and far ones differ by a hair.)
    box(a).forEach((v, k) => expect(Math.abs(v - box(b)[k]!)).toBeLessThan(8));
  }
});

it('copies taken away, made again, coloured and faded are still a few draws', () => {
  const places = (stack: object[]) => drawn([copies, ...stack]).map((shape) => solidBatchOf(shape)!.copies!.places.length);
  expect(places([one('keep', { where: { $expr: 'element.index - 1.5', fallback: 1 } })])).toEqual([4]);
  expect(places([one('clone', { mode: 'grid', columns: 2, rows: 2 })])).toEqual([24]);
  expect(places([one('each', {}, [one('opacity', { opacity: { $expr: '0.25 + 0.75 * step(3, element.index)', fallback: 1 } })])]).sort()).toEqual([3, 3]);
  const tinted = solidBatchOf(drawn([copies, one('each', {}, [one('tint', { amount: { $expr: 'element.u', fallback: 0 }, color: '#0000ff' })])])[0]!)!;
  expect(new Set(tinted.faces[0]!.base.perCopy?.fill).size).toBeGreaterThan(1);
});
