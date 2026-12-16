// @vitest-environment happy-dom
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '@svertik/engine';
import { glModifiers } from '../src/modifiers';
import { sandBatchOf } from '../src/sand';
import { tuning } from '../src/tuning';

const scene = (stack: unknown[]) => ({ version: 1, document: { width: 800, height: 600 }, objects: [{ kind: 'shape', id: 'r', name: 'R', shape: 'rectangle', params: { width: 200, height: 100, fill: true, fillColor: '#e9cf9b' }, stack }] }) as unknown as SceneV1;
const sand = { id: 'sand', type: 'sand', params: { drop: 100, grain: 5 } };
const boom = (amount: number, more = {}) => ({ id: 'x', type: 'explosion', params: { amount, force: 0.5, spin: 90, ...more } });

describe('Sand with Explosion', () => {
  const was = tuning.compute;
  beforeAll(() => { tuning.compute = true; });
  afterAll(() => { tuning.compute = was; });
  const engine = createEngine(glModifiers(builtins), { locals: true });
  const only = (stack: unknown[]) => { const { shapes } = engine.evaluateDocument(scene(stack)).geometry; return { shape: shapes[0]!, batch: sandBatchOf(shapes[0]) }; };

  it('after it, throws the grains: the sand stays on the GPU', () => {
    const { shape, batch } = only([sand, boom(0.5)]);
    expect(batch?.blast).toMatchObject({ center: [0, 0], distance: 50, way: null });
    expect(shape.roams).toBe(true);
    expect(only([sand, boom(0)]).batch?.blast).toBeUndefined();
    expect(only([sand, boom(1, { aim: 'vector', center: [0.5, 0.5], to: [1, 0.5] })]).batch?.blast?.way).toEqual([1, 0]);
  });
  it('with Inertia, they leave at Start and never stop', () => {
    const at = (time: number) => only([sand, boom(0, { motion: 'inertia', start: 4, drag: 0, gravity: 1, time })]).batch?.blast;
    expect(at(4)).toBeUndefined();
    expect(at(5)).toMatchObject({ distance: 100, fall: 100 });
    expect(at(14)).toMatchObject({ distance: 1000, fall: 10000 });
  });
  it('before it, the sand keeps its grid while the pieces move on it', () => {
    const steps = [0.2, 0.22, 0.24, 0.26].map((t) => only([boom(t, { spin: 0, shrink: 0 }), { ...sand, id: 'moving' }]).batch!.spec);
    expect(new Set(steps.slice(1).map((s) => `${s.cols}x${s.rows}@${s.box}`)).size).toBe(1);
  });
  it('an Explosion still works on what is not sand', () => {
    const copies = engine.evaluateDocument(scene([{ id: 'c', type: 'clone', params: { mode: 'grid', columns: 3, rows: 3 } }, boom(0.5)])).geometry.shapes;
    expect(copies).toHaveLength(9);
  });
});
