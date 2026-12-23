import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, solidBatchOf, type SceneV1 } from '@svertik/engine';
import { glModifiers } from '../src/modifiers';
import { solidAlpha, solidMesh } from '../src/solids';

type Extra = { opacity?: number; transform?: object; params?: object };
const object = (stack: object[], shape = 'rectangle', { params = {}, ...extra }: Extra = {}) => ({ kind: 'shape', id: 'o', name: 'O', shape, params, stack: stack.map((m, i) => ({ id: `m${i}`, params: {}, ...m })), ...extra });
const scene = (objects: object[]) => ({ version: 1, document: { width: 800, height: 600 }, objects }) as unknown as SceneV1;
const gl = () => createEngine(glModifiers(builtins), { locals: true });
const shapesOf = (...args: Parameters<typeof object>) => gl().evaluateDocument(scene([object(...args)])).geometry.shapes;
const batchOf = (...args: Parameters<typeof object>) => solidBatchOf(shapesOf(...args)[0]!);

describe('Solids on the GPU', () => {
  const stripes = { type: 'texture', params: { pattern: 'stripes' } };

  it('go as one shape when nothing needs their faces', () => {
    for (const type of ['extrude', 'revolve', 'polyhedron', 'inflate']) {
      expect(shapesOf([{ type }])).toHaveLength(1);
      expect(batchOf([{ type }])).not.toBeNull();
    }
    expect(batchOf([{ type: 'extrude' }, stripes, { type: 'clone3d' }, { type: 'rotate3d' }])).not.toBeNull();
    expect(batchOf([], 'sphere', { transform: { x: 50, y: 20, scale: 2, rotation: 30 } })).not.toBeNull();
  });
  it('stay whole for an effect that would work on their faces', () => {
    for (const stack of [[{ type: 'extrude' }, { type: 'explosion', params: { amount: 0.5 } }], [{ type: 'extrude' }, { type: 'voronoi' }], [{ type: 'extrude' }, { type: 'texture', params: { mapping: 'world' } }]]) expect(batchOf(stack)).toBeTruthy();
  });
  it('are as large on the page as their faces', () => {
    for (const stack of [[{ type: 'inflate' }], [{ type: 'extrude' }, { type: 'clone3d' }, { type: 'rotate3d' }]]) {
      const doc = scene([object(stack, 'star', { transform: { x: 40, y: 10, scale: 1.5, rotation: 20 } })]);
      const one = bounds(gl().evaluateDocument(doc).geometry), faces = bounds(createEngine(builtins).evaluateDocument(doc).geometry);
      // (Turned, a box round their box: never smaller.)
      expect(one.width).toBeGreaterThanOrEqual(faces.width - 1e-6); expect(one.height).toBeGreaterThanOrEqual(faces.height - 1e-6);
    }
  });
  it('keep their mesh while they turn or change colour pattern', () => {
    const engine = gl(), at = (rotateY: number, size: number) => solidMesh(solidBatchOf(engine.evaluateDocument(scene([object([{ type: 'texture', params: { size } }, { type: 'clone3d' }], 'torus', { params: { rotateY } })])).geometry.shapes[0]!)!);
    const first = at(0, 40);
    expect(at(30, 40)).toBe(first); expect(at(60, 80)).toBe(first);
  });
  it('close each outline of a drawing with its own cap, holes left open', () => {
    const square = (x: number, half: number): [number, number, number][] => [[x - half, -half, 0], [x + half, -half, 0], [x + half, half, 0], [x - half, half, 0]];
    const faces = [{ points: square(0, 10), holes: [square(0, 5), square(0, 2), square(40, 10)], base: { subpaths: [], style: { fill: '#000000' } }, paint: 'fill' as const, cap: true }];
    const { position } = solidMesh({ faces, body: faces, uvs: faces });
    let sum = 0;
    for (let i = 0; i < position.count; i += 3) {
      const [ax, ay, bx, by, cx, cy] = [0, 1, 2].flatMap((k) => [position.getX(i + k), position.getY(i + k)]) as [number, number, number, number, number, number];
      sum += Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2;
    }
    // A square with a hole and an island in it, and another square beside it.
    expect(sum).toBeCloseTo(400 - 100 + 16 + 400, 3);
  });
  it('stay whole when they are translucent or blended', () => {
    for (const extra of [{ opacity: 0.5 }, { blend: 'screen' }]) expect(batchOf([{ type: 'inflate' }, { type: 'material' }], 'rectangle', extra as Extra)).not.toBeNull();
    const alpha = (stack: object[], extra: Extra) => { const [shape] = shapesOf(stack, 'cube', extra); return solidAlpha(shape!, solidBatchOf(shape!)!); };
    expect(alpha([], {})).toBe(1);
    expect(alpha([], { opacity: 0.5 })).toBeCloseTo(0.5);
    expect(alpha([{ type: 'opacity', params: { opacity: 0.5 } }, { type: 'clone3d' }], { opacity: 0.5 })).toBeCloseTo(0.25);
    expect(alpha([], { opacity: 0.5, params: { fillColor: '#ff000080' } })).toBeCloseTo(0.25, 2);
  });
  it('stay whole under a Material, before or after what else keeps them', () => {
    const glass = { type: 'material', params: { glass: 1, refraction: 9 } };
    for (const stack of [[{ type: 'inflate' }, glass], [{ type: 'extrude' }, glass, { type: 'clone3d' }], [{ type: 'extrude' }, stripes, glass, { type: 'rotate3d' }], [{ type: 'extrude' }, glass, stripes]]) {
      const batch = batchOf(stack);
      expect(batch!.faces.every((f) => f.base.finish?.glass === 1 && f.base.finish.refraction === 2.5)).toBe(true);
    }
    expect(batchOf([{ type: 'extrude' }, stripes, glass])!.faces[0]!.base.texture).toBeDefined();
    // On a flat drawing it does nothing.
    expect(shapesOf([glass])).toEqual(shapesOf([]));
  });
  it('are cut by the flat drawings they go through in a 3D space', () => {
    const camera = { kind: 'camera', id: 'cam', name: 'Camera', stack: [], transform: { x: 0, y: 0, scale: 1, rotation: 0, rotateY: 30 } };
    const sheet = { ...object([], 'rectangle'), id: 'sheet' };
    const parts = (z: number) => gl().evaluateDocument(scene([camera, sheet, object([], 'sphere', { transform: { x: 0, y: 0, scale: 1, rotation: 0, z } })])).geometry.shapes.filter(solidBatchOf);
    expect(parts(0).map((s) => s.space!.between)).toHaveLength(2);
    expect(parts(400)).toHaveLength(1); expect(parts(400)[0]!.space!.between).toBeUndefined();
  });
});
