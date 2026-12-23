import { describe, expect, it } from 'vitest';
import { builtins, createEngine, settled, solidBatchOf, type Geometry, type SceneV1 } from '@svertik/engine';
import { glModifiers } from '../src/modifiers';

const drawn = (shape: string, stack: object[], gl = true): Geometry => createEngine(gl ? glModifiers(builtins) : builtins, gl ? { locals: true } : undefined).evaluateDocument({
  version: 1, document: { width: 800, height: 600 }, objects: [{ kind: 'shape', id: 'o', name: 'O', shape, params: { fill: true, size: 200, radius: 100 }, stack: stack.map((m, i) => ({ id: `m${i}`, ...m })) }],
} as unknown as SceneV1).geometry;
const solids = (geo: Geometry) => geo.shapes.map((shape) => solidBatchOf(shape)!);
type P = readonly number[];
/** How much a closed solid holds, and whether it is closed: every side of a triangle met by as much the other way. */
const measure = (faces: readonly { points: readonly P[] }[]) => {
  let volume = 0; const sum = [0, 0, 0];
  for (const { points: [a, b, c] } of faces as { points: P[] }[]) {
    const n = [b![1]! * c![2]! - b![2]! * c![1]!, b![2]! * c![0]! - b![0]! * c![2]!, b![0]! * c![1]! - b![1]! * c![0]!];
    volume += (a![0]! * n[0]! + a![1]! * n[1]! + a![2]! * n[2]!) / 6;
    const u = [0, 1, 2].map((k) => b![k]! - a![k]!), v = [0, 1, 2].map((k) => c![k]! - a![k]!);
    [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!].forEach((w, k) => { sum[k]! += w / 2; });
  }
  return { volume: Math.abs(volume), open: Math.hypot(...sum) };
};
const crack = (params: object = {}) => ({ type: 'crack', params: { mode: 'shatter', pieces: 12, ...params } });

describe('Crack on a solid', () => {
  it.each([['cube', 200 ** 3], ['sphere', (4 / 3) * Math.PI * 100 ** 3], ['torus', 0]])('breaks a %s into closed pieces that together are all of it', (shape, about) => {
    const all = solids(drawn(shape, [crack()])).map((b) => measure(b.faces)), whole = measure(solids(drawn(shape, [{ type: 'wave', params: { amplitude: 0 } }]))[0]!.faces).volume;
    expect(all.length).toBeGreaterThan(8);
    for (const { volume, open } of all) { expect(volume).toBeGreaterThan(0); expect(open).toBeLessThan(1); }
    expect(all.reduce((n, one) => n + one.volume, 0) / whole).toBeCloseTo(1, 3);
    if (about) expect(Math.abs(whole / about - 1)).toBeLessThan(0.03);
  });
  it('only moves the pieces when it opens', () => {
    const engine = createEngine(glModifiers(builtins), { locals: true }), at = (separation: number) => solids(engine.evaluateDocument({ version: 1, document: { width: 800, height: 600 }, objects: [{ kind: 'shape', id: 'o', name: 'O', shape: 'cube', params: { fill: true }, stack: [{ id: 'c', ...crack({ separation }) }] }] } as unknown as SceneV1).geometry);
    const [a, b] = [at(10), at(30)];
    expect(b.map((one) => one.body)).toEqual(a.map((one) => one.body));
    b.forEach((one, i) => { expect(one.faces).toBe(a[i]!.faces); expect(one.copies!.at).not.toEqual(a[i]!.copies!.at); });
  });
  it('has its pieces where they were while it has not grown, or opens nothing: no wait to be cut when it does', () => {
    for (const params of [{ growth: 0 }, { mode: 'cut', width: 0 }]) for (const b of solids(drawn('cube', [crack(params)]))) b.copies!.at.forEach((v, i) => expect(v).toBeCloseTo(i % 5 === 0 ? 1 : 0, 6));
  });
  it('is not cut again by what moves in a Noise or a Twist before it, which bend the pieces as they would the whole', () => {
    const engine = createEngine(glModifiers(builtins), { locals: true });
    const at = (evolution: number) => solids(engine.evaluateDocument({ version: 1, document: { width: 800, height: 600 }, objects: [{ kind: 'shape', id: 'o', name: 'O', shape: 'sphere', params: { fill: true, radius: 100 }, stack: [{ id: 'n', type: 'noise', params: { amount: 0.15, evolution } }, { id: 't', type: 'twist', params: { angle: 60 + evolution } }, { id: 'c', ...crack({ separation: 0, width: 0 }) }] }] } as unknown as SceneV1).geometry);
    const [a, b] = [at(0), at(1)];
    expect(b.map((one) => one.faces.length)).toEqual(a.map((one) => one.faces.length));
    b.forEach((one, i) => expect(one.body).toBe(a[i]!.body));
    expect(b[0]!.bends!.map((bend) => bend.type)).toEqual(['noise', 'twist']);
    const whole = measure(settled(solids(drawn('sphere', [{ type: 'noise', params: { amount: 0.15 } }, { type: 'twist', params: { angle: 60 } }]))[0]!).faces).volume;
    const all = a.map((one) => measure(settled(one).faces));
    for (const { open } of all) expect(open).toBeLessThan(10);
    expect(all.reduce((n, one) => n + one.volume, 0) / whole).toBeCloseTo(1, 2);
  });
  it('leaves solids for what comes after: paint, Noise, Gravity, Clone 3D', () => {
    const pieces = solids(drawn('cube', [crack()])).length;
    for (const next of [{ type: 'texture' }, { type: 'noise', params: { amount: 0.1 } }, { type: 'gravity', params: { collisions: true } }]) {
      const after = solids(drawn('cube', [crack(), next]));
      expect(after).toHaveLength(pieces); expect(after.every(Boolean)).toBe(true);
    }
    const copied = solids(drawn('cube', [crack(), { type: 'clone3d', params: {} }]));
    expect(copied).toHaveLength(1); expect(copied[0]!.copies!.places.length).toBeGreaterThan(1);
  });
  it('carries on a Texture through it from one middle, and works as SVG', () => {
    const after = solids(drawn('sphere', [{ type: 'texture', params: { through: true } }, crack()]));
    expect(new Set(after.map((b) => String(b.middle))).size).toBe(1);
    expect(after.every((b) => b.faces.every((f) => f.base.texture?.through !== undefined))).toBe(true);
    const svg = drawn('cube', [crack()], false);
    expect(svg.shapes.length).toBeGreaterThan(20);
  });
});
