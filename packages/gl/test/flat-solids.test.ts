import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, solidBatchOf, type SceneV1, type Shape } from '@svertik/engine';
import { eachBatchOf } from '../src/each';
import { glModifiers } from '../src/modifiers';
import { planeGap, solidMesh, solidValues, writeSolid } from '../src/solids';

type Effect = { id: string; type: string; params?: object; children?: Effect[] };
const view = { rotateX: -20, rotateY: 35 };
const grid: Effect = { id: 'grid', type: 'clone3d', params: { mode: 'grid', columns: 4, rows: 3, layers: 2, ...view } };
const object = (stack: Effect[], shape = 'star', params: object = {}, more: object = {}) => ({ kind: 'shape', id: shape, name: shape, shape, params: { fill: true, fillColor: '#ff8800', ...params }, stack, ...more });
const scene = (...objects: object[]): SceneV1 => ({ version: 1, document: { width: 800, height: 600 }, objects } as unknown as SceneV1);
const gl = () => createEngine(glModifiers(builtins), { locals: true });
const drawn = (s: SceneV1, engine = gl()): Shape[] => engine.evaluateDocument(s).geometry.shapes;
const boxOf = (shapes: Shape[]) => { const b = bounds({ viewBox: [0, 0, 0, 0], shapes }); return [b.x, b.y, b.width, b.height]; };
const batchOf = (...stack: Effect[]) => { const shapes = drawn(scene(object(stack))); expect(shapes).toHaveLength(1); return solidBatchOf(shapes[0]!)!; };
const svg = (s: SceneV1) => createEngine(builtins).evaluateDocument(s).geometry.shapes;

describe('containers with nothing in them', () => {
  const fall: Effect = { id: 'g', type: 'gravity', params: { time: 1 } }, chisel: Effect = { id: 'h', type: 'chisel', params: { count: 6 } };
  it.each(['each', 'step', 'stagger', 'range', 'event', 'oscillate', 'wiggle', 'pulse', 'shake', 'keepbounds'])('%s leaves copies one draw, solid or flat', (type) => {
    const empty: Effect = { id: 'x', type, children: [] }, off: Effect = { id: 'y', type, children: [{ id: 'z', type: 'transform', enabled: false } as Effect] };
    for (const [shape, stack] of [['prism', [chisel, grid, empty, off, fall]], ['prism', [chisel, grid, empty]], ['star', [grid, empty, off, fall]]] as const) {
      const shapes = drawn(scene(object([...stack], shape)));
      expect(shapes).toHaveLength(1);
      expect(solidBatchOf(shapes[0]!)!.copies!.places).toHaveLength(24);
    }
  });
});

describe('copies of a flat drawing on the GPU', () => {
  it('are one draw, where the engine draws them one by one', () => {
    const s = scene(object([grid])), [one, ...more] = drawn(s), cards = svg(s);
    expect(more).toEqual([]);
    expect(solidBatchOf(one!)!.copies!.places).toHaveLength(24);
    expect(cards).toHaveLength(24);
    boxOf([one!]).forEach((v, i) => expect(v).toBeCloseTo(boxOf(cards)[i]!, 1));
  });

  it('stay so through colours, turns and another Clone 3D, spaced as cards are', () => {
    const again: Effect = { id: 'again', type: 'clone3d', params: { mode: 'radial', count: 5, ...view } }, turn: Effect = { id: 't', type: 'rotate3d', params: { rotateY: 40 } };
    const color: Effect = { id: 'c', type: 'color', params: { mode: 'gradient', from: '#000000', to: '#ffffff' } }, each: Effect = { id: 'e', type: 'each', children: [{ id: 'p', type: 'color', params: { mode: 'palette', palette: ['#ff0000', '#00ff00'], paletteMode: 'index', index: { $expr: 'element.index', fallback: 0 } } }] };
    expect(batchOf(grid, color).faces[0]!.base.perCopy?.fill).toHaveLength(24);
    expect(batchOf(grid, each).faces[0]!.base.perCopy?.fill).toHaveLength(24);
    expect(batchOf(grid, turn, again).copies!.places).toHaveLength(120);
    const s = scene(object([grid, turn, again]));
    boxOf(drawn(s)).forEach((v, i) => expect(v).toBeCloseTo(boxOf(svg(s))[i]!, 0));
  });

  it('keep their mesh and their places while the view turns', () => {
    const engine = gl(), at = (rotateY: number) => solidBatchOf(drawn(scene(object([{ ...grid, params: { ...grid.params, rotateY } }])), engine)[0]!)!, [a, b] = [at(0), at(50)];
    expect(solidMesh(a)).toBe(solidMesh(b));
    expect(a.copies!.at).toBe(b.copies!.at);
    expect(a.view).not.toEqual(b.view);
  });

  it('take strokes too, over their fill', () => {
    const s = scene(object([grid], 'star', { stroke: true, strokeColor: '#0044ff', strokeWidth: 6 })), [one, ...more] = drawn(s), batch = solidBatchOf(one!)!;
    expect(more).toEqual([]);
    expect([...new Set(batch.faces.map((f) => `${f.paint}${f.layer}`))]).toEqual(['fill0', 'stroke1']);
    const side = solidMesh(batch).side.array as Float32Array, layers = new Set<number>();
    for (let i = 3; i < side.length; i += 4) layers.add(side[i]!);
    expect([...layers]).toEqual([1, 2]);
  });

  it('are cards again for an effect that works on outlines, as the engine has them', () => {
    const wave: Effect = { id: 'w', type: 'roughen', params: { amount: 4 } }, s = scene(object([grid, wave]));
    expect(drawn(s)).toHaveLength(24);
    expect(drawn(s).some((shape) => solidBatchOf(shape))).toBe(false);
    expect(boxOf(drawn(s))).toEqual(boxOf(svg(s)));
  });

  it('fall in space, each a body as its outline is', () => {
    const fall: Effect = { id: 'g', type: 'gravity', params: { time: 1, collisions: true } }, batch = batchOf(grid, fall), { world } = batch.copies!.fall!;
    expect(world.kindOf).toHaveLength(24);
    const balls = world.kinds[0]!.spheres;
    expect(balls.length / 4).toBeGreaterThan(8);
    for (let i = 0; i < balls.length; i += 4) expect(balls[i + 2]).toBe(0);
    expect(batchOf(grid, { id: 'c', type: 'color', params: { mode: 'random' } }, fall).faces[0]!.base.perCopy?.fill).toHaveLength(24);
    // (As the command line draws it: the same cards, fallen.)
    const s = scene(object([grid, fall]));
    expect(svg(s)).toHaveLength(24);
    expect(boxOf(svg(s))[1]).not.toBeCloseTo(boxOf(svg(scene(object([grid]))))[1]!, 0);
  });

  it('of a Random Instance are one draw for each of its drawings, where cards are', () => {
    const hidden = { visible: false }, mix = { kind: 'instance', id: 'mix', name: 'Mix', of: '', random: { targets: ['star', 'ellipse'], seed: 3 }, stack: [grid] };
    const s = scene(mix, object([], 'star', {}, hidden), object([], 'ellipse', { width: 90, height: 40 }, hidden)), shapes = drawn(s);
    expect(shapes).toHaveLength(2);
    expect(shapes.reduce((n, shape) => n + solidBatchOf(shape)!.copies!.places.length, 0)).toBe(24);
    boxOf(shapes).forEach((v, i) => expect(Math.abs(v - boxOf(svg(s))[i]!)).toBeLessThan(6));
  });

  it('in a layer with a 3D camera stand in its space', () => {
    const camera = { kind: 'camera', id: 'cam', name: 'Cam', stack: [], transform: { x: 0, y: 0, scale: 1, rotation: 0, rotateY: 30 } }, s = scene(camera, object([grid]));
    const [one, ...more] = drawn(s);
    expect(more).toEqual([]);
    expect(one!.space).toBeDefined();
    expect(svg(s)).toHaveLength(24);
  });

  it('lie one over another in order where they are parallel, never past the next plane', () => {
    const at = (params: object) => batchOf({ ...grid, params: { ...grid.params, ...params } });
    expect(planeGap(at({ layers: 1 }).copies!)).toBe(Infinity);
    // (A star 160 px across, its layers 1.4 times that apart.)
    expect(planeGap(at({}).copies!)).toBeGreaterThan(100);
    expect(planeGap(at({ mode: 'sphere' }).copies!)).toBe(0);
    const batch = at({ layers: 1, rotateX: 0, rotateY: 0 }), values = solidValues();
    writeSolid(values, { subpaths: batch.outline, style: {} }, batch, [1, 0, 0, 1, 0, 0], { lo: 0, by: 1000, span: 10 });
    expect(values.turn2.w).toBeGreaterThan(0);
    expect(values.turn2.w * 12).toBeLessThanOrEqual(0.5 + 1e-9);
  });

  it('Flat: lie where a Clone puts them, whatever the view was, and fall held in their plane', () => {
    const flat = { ...grid, params: { ...grid.params, flat: true, spacing: [1.2, 1.2, 1.2] } };
    const clone: Effect = { id: 'grid', type: 'clone', params: { mode: 'grid', columns: 4, rows: 3, spacing: [1.2, 1.2] } };
    const own = boxOf(svg(scene(object([clone]))));
    boxOf(drawn(scene(object([flat])))).forEach((v, i) => expect(v).toBeCloseTo(own[i]!, 0));
    const world = (one: Effect) => batchOf(one, { id: 'g', type: 'gravity', params: { time: 1, collisions: true } }).copies!.fall!.world;
    expect(world(flat).held).toBe(true);
    expect(world(grid).held).toBeUndefined();
  });

  it('of different sizes: the fall is told how large each one is, and its turn without that', () => {
    const fall: Effect = { id: 'g', type: 'gravity', params: { time: 1, collisions: true } }, world = (more: object) => batchOf({ ...grid, params: { ...grid.params, ...more } }, fall).copies!.fall!.world;
    expect(world({}).scales).toBeUndefined();
    const { scales, starts } = world({ scaleMin: 0.5, scaleMax: 1.5, rotateJitter: 20 });
    expect(new Set(scales).size).toBe(24);
    for (let b = 0; b < 24; b++) expect(Math.hypot(starts[b * 12]!, starts[b * 12 + 1]!, starts[b * 12 + 2]!)).toBeCloseTo(1, 5);
  });

  it('Flat, are handed over as a Clone\'s: one draw through what works on its copies', () => {
    const flat = { ...grid, params: { ...grid.params, columns: 8, flat: true, spacing: [1.2, 1.2, 1.2] } }, clone: Effect = { id: 'grid', type: 'clone', params: { mode: 'grid', columns: 8, rows: 3, spacing: [1.2, 1.2] } };
    const after: Effect[][] = [[], [{ id: 'e', type: 'each', children: [{ id: 't', type: 'transform', params: { scale: { $expr: '0.5 + element.u / 2', fallback: 1 }, rotation: 20 } }] }], [{ id: 'w', type: 'wave' }], [{ id: 't', type: 'twist', params: { angle: 40 } }], [{ id: 'h', type: 'hop', params: { time: 2 } }], [{ id: 'k', type: 'color', params: { mode: 'random' } }]];
    for (const stack of after) {
      const [a, b] = [flat, clone].map((first) => drawn(scene(object([first, ...stack], 'star', { stroke: true, strokeWidth: 3 })))) as [Shape[], Shape[]];
      expect(a).toHaveLength(1);
      expect(eachBatchOf(a[0]!)).toBeTruthy();
      expect(b).toHaveLength(1);
      const [x, y] = [flat, clone].map((first) => boxOf(svg(scene(object([first, ...stack]))))) as [number[], number[]];
      x.forEach((v, k) => expect(v).toBeCloseTo(y[k]!, 1));
    }
  });

  it('Flat, stay a solid\'s for a Gravity or a Transform 3D, colours before it or not', () => {
    const flat = { ...grid, params: { ...grid.params, flat: true } }, color: Effect = { id: 'k', type: 'color', params: { mode: 'random' } };
    expect(batchOf(flat, color, { id: 'g', type: 'gravity', params: { time: 1 } }).copies!.fall).toBeTruthy();
    expect(batchOf(flat, { id: 'r', type: 'rotate3d', params: { rotateY: 40 } }).copies!.places).toHaveLength(12);
  });

  it('Flat, stay a solid\'s in a layer with a 3D camera', () => {
    const spacing = [1.2, 1.2, 1.2], flat = { ...grid, params: { ...grid.params, flat: true, spacing } }, camera = { kind: 'camera', id: 'cam', name: 'Camera', stack: [], transform: { x: 0, y: 0, scale: 1, rotation: 0, rotateY: 40 } };
    const look = (first: Effect) => drawn(scene(camera, object([first])));
    expect(look(flat)).toHaveLength(look({ ...grid, params: { ...grid.params, spacing } }).length);
    const [a, b] = [flat, { id: 'grid', type: 'clone', params: { mode: 'grid', columns: 4, rows: 3, spacing: [1.2, 1.2] } } as Effect].map((first) => boxOf(svg(scene(camera, object([first]))))) as [number[], number[]];
    a.forEach((v, k) => expect(Math.abs(v - b[k]!)).toBeLessThan(2));
  });

  it('fall as heavy as they are large: a flat one by its area, a solid by its volume', () => {
    const fall: Effect = { id: 'g', type: 'gravity', params: { time: 1, collisions: true } }, line = (scaleStep: number, flat: boolean): Effect => ({ id: 'c', type: 'clone3d', params: { mode: 'line', count: 2, flat, scaleStep, even: false } });
    const worldOf = (shape: string, by: number, flat: boolean) => solidBatchOf(drawn(scene(object([line(by, flat), fall], shape)))[0]!)!.copies!.fall!.world;
    expect(worldOf('star', 1, true).masses).toBeUndefined();
    for (const [shape, flat, power] of [['star', true, 2], ['cube', false, 3]] as const) {
      const { masses, scales } = worldOf(shape, 0.5, flat);
      expect(masses).toHaveLength(2);
      masses!.forEach((m, k) => expect(m).toBeCloseTo(scales![k]! ** power, 4));
    }
  });
});
