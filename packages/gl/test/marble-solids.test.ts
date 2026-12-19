import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { builtins, createEngine, solidBatchOf, solidsApart, transformGeo, type SceneV1, type Shape } from '@svertik/engine';
import { liquidOf } from '../src/marble';
import { glModifiers } from '../src/modifiers';
import { tuning } from '../src/tuning';

describe('Marble on solids', () => {
  const compute = tuning.compute;
  beforeAll(() => { tuning.compute = true; });
  afterAll(() => { tuning.compute = compute; });
  const marble = { id: 'm', type: 'marble', params: {} };
  const scene = (shape: string, params: object, stack: object[] = [marble], camera?: object) => ({
    version: 1, document: { width: 800, height: 600 },
    objects: [...(camera ? [{ kind: 'camera', id: 'cam', name: 'Camera', stack: [], transform: camera }] : []), { kind: 'shape', id: 'o', name: 'O', shape, params, stack }],
  }) as unknown as SceneV1;
  const whole = (...args: Parameters<typeof scene>) => createEngine(glModifiers(builtins), { locals: true }).evaluateDocument(scene(...args)).geometry;
  /** Its faces, which the GPU draws as one. */
  const drawn = (...args: Parameters<typeof scene>) => solidsApart(whole(...args), transformGeo);
  const specs = (shapes: Shape[]) => new Set(shapes.map((shape) => liquidOf(shape)?.spec));

  it('runs one liquid over all its faces, each with its light', () => {
    for (const shape of ['sphere', 'torus', 'cube', 'cylinder3d', 'platonic']) {
      const { shapes } = drawn(shape, {});
      expect(shapes.length).toBeGreaterThan(2);
      expect(specs(shapes).size).toBe(1);
      const { spec } = liquidOf(shapes[0]!)!;
      for (const s of shapes) {
        const at = s.surface!.at!;
        for (let k = 0; k < at.length; k += 3) {
          const u = at[k]! / at[k + 2]!, v = at[k + 1]! / at[k + 2]!;
          expect(u).toBeGreaterThan(spec.box[0] - 1e-3); expect(u).toBeLessThan(spec.box[0] + spec.box[2] + 1e-3);
          expect(v).toBeGreaterThan(spec.box[1] - 1e-3); expect(v).toBeLessThan(spec.box[1] + spec.box[3] + 1e-3);
        }
      }
    }
  });
  it('goes round where the surface does', () => {
    const wrap = (shape: string, params: object = {}, stack: object[] = [marble]) => liquidOf(drawn(shape, params, stack).shapes[0]!)!.spec.wrap;
    expect(wrap('torus')).toEqual([true, true]);
    expect(wrap('sphere')).toEqual([true, false]);
    expect(wrap('cube')).toEqual([false, false]);
    expect(wrap('torus', {}, [{ ...marble, params: { start: 'stripes' } }])).toEqual([false, false]);
    const half = { id: 'r', type: 'revolve', params: { sweep: 270, close: false } };
    expect(wrap('ellipse', {}, [half, marble])).not.toEqual([true, true]);
  });
  it('keeps its grid while the solid turns, and stays a solid for a Clone 3D and a 3D camera', () => {
    const turn = (rotateY: number) => liquidOf(drawn('torus', { rotateY }).shapes[0]!)!.spec;
    expect([turn(0).cols, turn(0).rows]).toEqual([turn(50).cols, turn(50).rows]);
    const copies = drawn('sphere', {}, [marble, { id: 'c', type: 'clone3d', params: { columns: 2, rows: 1, layers: 1 } }]).shapes;
    expect(specs(copies).size).toBe(1); expect(liquidOf(copies[0]!)).not.toBeNull();
    const after = drawn('sphere', {}, [{ id: 'c', type: 'clone3d', params: { columns: 2, rows: 1, layers: 1 } }, marble]).shapes;
    expect(specs(after).size).toBe(1); expect(liquidOf(after[0]!)).not.toBeNull();
    const [seen] = whole('torus', {}, [marble], { x: 0, y: 0, scale: 1, rotation: 0, rotateY: 30 }).shapes;
    expect(seen!.space).toBeDefined(); expect(solidBatchOf(seen!)!.faces.every((f) => f.base.liquid)).toBe(true);
  });
  it('is the first colour, lit, once an effect has cut its faces', () => {
    const { shapes } = drawn('cube', {}, [marble, { id: 'v', type: 'voronoi', params: {} }]);
    expect(shapes.some((s) => liquidOf(s) && s.subpaths.some((p) => p.segs.length !== 4))).toBe(false);
  });
});
