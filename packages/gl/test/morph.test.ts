import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1, type Shape } from '@svertik/engine';
import { COPY, copyOf, eachBatchOf, elementSlot } from '../src/each';
import { glModifiers } from '../src/modifiers';

const grid = (id: string, size: number, extra: unknown[] = [], color = '#3060c0', visible = true) => ({
  kind: 'shape', id, name: id, shape: 'rectangle', visible, params: { width: size, height: size, fill: true, fillColor: color, stroke: false },
  stack: [{ id: `${id}-g`, type: 'clone', params: { mode: 'grid', columns: 4, rows: 3, spacing: [1.5, 1.5] } }, ...extra],
});
const ink = { id: 'ink', type: 'texture', params: { pattern: 'noise', mapping: 'world', evolution: 2, copyStep: 0.25 } };
const scene = (stack: unknown[], color?: string) => ({ version: 1, document: { width: 800, height: 600 }, objects: [grid('a', 20, stack), grid('b', 50, [], color, false)] }) as unknown as SceneV1;
const morph = { id: 'm', type: 'morph', params: { target: 'b', amount: 0.8, steps: 6 } };
const shapes = (s: SceneV1, gl: boolean): Shape[] => createEngine(gl ? glModifiers(builtins) : builtins, { locals: true }).evaluateDocument(s).geometry.shapes;

describe('Morph and Texture › Per copy on the GPU', () => {
  it('steps between two grids are one draw, each copy where the engine puts it', () => {
    const drawn = shapes(scene([morph]), true), made = shapes(scene([morph]), false);
    expect(drawn).toHaveLength(1);
    expect(made).toHaveLength(12 * 8);
    const batch = eachBatchOf(drawn[0])!;
    made.forEach((shape, i) => copyOf(batch, i).before.forEach((v, k) => expect(v).toBeCloseTo(shape.instance!.matrix[k]!, 3)));
  });

  it('steps that change colour stay the engine\'s', () => {
    expect(shapes(scene([morph], '#ff0000'), true)).toHaveLength(12 * 8);
  });

  it('Per copy: the shader gets the step and each copy its element; without a batch each shape its own evolution', () => {
    const [one] = shapes(scene([morph, ink]), true), { data, program } = eachBatchOf(one)!.binding;
    expect(one!.texture).toMatchObject({ evolution: 2, copyStep: 0.25 });
    const index = (i: number) => data[i * program.stride + elementSlot('index')];
    expect([0, 11, 12, 95].map(index)).toEqual([0, 0, 1, 7]);
    expect(elementSlot('index')).toBe(COPY.element);
    const made = shapes(scene([morph, ink]), false);
    expect([0, 11, 12, 95].map((i) => made[i]!.texture!.evolution)).toEqual([2, 2, 2.25, 3.75]);
    expect(made[0]!.texture).not.toHaveProperty('copyStep');
  });
});
