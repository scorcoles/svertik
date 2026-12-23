import { describe, expect, it } from 'vitest';
import { bendsMove, builtins, createEngine, settled, solidBatchOf, type SceneV1 } from '@svertik/engine';
import { glModifiers } from '../src/modifiers';

const drawn = (shape: string, stack: object[], gl = true) => createEngine(gl ? glModifiers(builtins) : builtins, gl ? { locals: true } : undefined).evaluateDocument({
  version: 1, document: { width: 800, height: 600 }, objects: [{ kind: 'shape', id: 'o', name: 'O', shape, params: { fill: true }, stack }],
} as unknown as SceneV1).geometry;
const twist = (params: object = {}) => ({ id: 't', type: 'twist', params });
const batch = (...stack: object[]) => solidBatchOf(drawn('cube', stack).shapes[0]!)!;

describe('Twist on a solid', () => {
  it('turns each end half the angle, opposite ways, about its axis, and leaves the middle still', () => {
    for (const [k, axis] of (['x', 'y', 'z'] as const).entries()) {
      const bends = batch(twist({ angle: 180, axis })).bends!, [mx, my, mz, rate] = bends[0]!.values as [number, number, number, number], mid = [mx, my, mz], half = Math.PI / 2 / rate;
      const move = bendsMove(bends), from = (along: number) => { const p = [...mid]; p[k]! += along; p[(k + 1) % 3]! += 10; return move(p[0]!, p[1]!, p[2]!).map((v, i) => v - mid[i]!); };
      const near = (got: number[], want: number[]) => want.forEach((v, i) => expect(got[i]).toBeCloseTo(v, 6));
      const at = (along: number, a: number, b: number) => { const p = [0, 0, 0]; p[k] = along; p[(k + 1) % 3] = a; p[(k + 2) % 3] = b; return p; };
      near(from(0), at(0, 10, 0)); near(from(half), at(half, 0, 10)); near(from(-half), at(-half, 0, -10));
    }
  });
  it('keeps one mesh whatever the angle, and goes with Noise and Chisel', () => {
    expect(batch(twist({ angle: 0 })).body).toBe(batch(twist({ angle: 700 })).body);
    expect(batch({ id: 'n', type: 'noise', params: { amount: 0.1 } }, twist(), { id: 'k', type: 'chisel', params: {} }).bends!.map((b) => b.type)).toEqual(['noise', 'twist', 'chisel']);
  });
  it('is still a whirl on a flat drawing, and works as SVG', () => {
    expect(solidBatchOf(drawn('rectangle', [twist()]).shapes[0]!)).toBeNull();
    expect(drawn('cube', [twist()], false).shapes.length).toBeGreaterThan(100);
  }, 20000);
});

describe('Bend on a solid', () => {
  const bend = (params: object = {}) => ({ id: 'b', type: 'bend', params });
  it('makes an arc of its axis, as long as it was, its ends towards Direction', () => {
    for (const [k, along] of (['x', 'y', 'z'] as const).entries()) for (const direction of [0, 90, 200]) {
      const bends = batch(bend({ angle: 180, along, direction })).bends!, [mx, my, mz, rate, ...way] = bends[0]!.values as number[], mid = [mx!, my!, mz!], move = bendsMove(bends);
      const from = (on: number) => { const p = [...mid]; p[k]! += on; return move(p[0]!, p[1]!, p[2]!).map((v, i) => v - mid[i]!); };
      const radius = 1 / rate!, end = from((Math.PI / 2) * radius);
      from(0).forEach((v) => expect(v).toBeCloseTo(0, 6));
      // (Half a circle: each end a radius along and a radius to the side.)
      end.forEach((v, i) => expect(v).toBeCloseTo((i === k ? radius : 0) + way[i]! * radius, 5));
      expect(Math.hypot(...way.slice(0, 3))).toBeCloseTo(1, 6);
      expect(way[k]).toBe(0);
    }
  });
  it('is as it was at 0, on the same mesh as bent, and chains after a Twist', () => {
    const still = batch(bend({ angle: 0 })), [x, y, z] = bendsMove(still.bends!)(80, -90, 70);
    [x - 80, y + 90, z - 70].forEach((v) => expect(Math.abs(v)).toBeLessThan(0.01));
    expect(still.body).toBe(batch(bend({ angle: 300 })).body);
    expect(batch(twist(), bend()).bends!.map((b) => b.type)).toEqual(['twist', 'bend']);
  });
});

describe('Taper and Spherize on a solid', () => {
  const box = (b: ReturnType<typeof batch>) => { const all = settled(b).faces.flatMap((f) => f.points); return { all, mid: b.bends![0]!.values.slice(0, 3) }; };
  it('tapers all round to a point at one end, and leaves the other as it was', () => {
    for (const [k, along] of (['x', 'y', 'z'] as const).entries()) {
      const { all, mid } = box(batch({ id: 'p', type: 'taper', params: { amount: 1, along } })), on = all.map((p) => p[k]!), lo = on.reduce((a, b) => Math.min(a, b)), hi = on.reduce((a, b) => Math.max(a, b));
      const off = (at: number) => all.filter((p) => Math.abs(p[k]! - at) < 0.01).reduce((most, p) => Math.max(most, Math.abs(p[(k + 1) % 3]! - mid[(k + 1) % 3]!), Math.abs(p[(k + 2) % 3]! - mid[(k + 2) % 3]!)), 0);
      expect(off(hi)).toBeLessThan(0.01);
      expect(off(lo)).toBeCloseTo((hi - lo) / 2, 1);
    }
  });
  it('makes a ball of a cube, and draws its corners out below 0', () => {
    const far = (strength: number) => { const { all, mid } = box(batch({ id: 's', type: 'spherize', params: { strength, radius: 0.5 } })), d = all.map((p) => Math.hypot(...p.map((v, i) => v - mid[i]!))); return [d.reduce((a, b) => Math.min(a, b)), d.reduce((a, b) => Math.max(a, b))] as const; };
    const [near, most] = far(1), radius = batch({ id: 's', type: 'spherize', params: {} }).bends![0]!.values[3]!;
    expect(near).toBeCloseTo(radius, 2); expect(most).toBeCloseTo(radius, 2);
    expect(far(-0.5)[1]).toBeGreaterThan(far(0)[1] * 1.1);
  });
});

describe('Wave and Ripple on a solid', () => {
  it('sways across its axis only, and is still at no amplitude', () => {
    for (const [k, along] of (['x', 'y', 'z'] as const).entries()) for (const towards of [0, 90]) {
      const { bends } = batch({ id: 'w', type: 'wave', params: { along, towards, phase: 90, amplitude: 0.1 } }), [far, rate, phase] = bends![0]!.values as number[], p = [3, 5, 7], got = bendsMove(bends!)(3, 5, 7);
      expect(got[k]).toBeCloseTo(p[k]!, 9);
      expect(Math.hypot(...got.map((v, i) => v - p[i]!))).toBeCloseTo(Math.abs(far! * Math.sin(p[k]! * rate! + phase!)), 6);
    }
    expect(bendsMove(batch({ id: 'w', type: 'wave', params: { amplitude: 0 } }).bends!)(3, 5, 7)).toEqual([3, 5, 7]);
  });
  it('rises alike all round its axis', () => {
    const { bends } = batch({ id: 'r', type: 'ripple', params: { along: 'z', decay: 1 } }), [mx, my, mz] = bends![0]!.values as [number, number, number], move = bendsMove(bends!);
    const [a, b] = [move(mx + 30, my, mz), move(mx, my - 30, mz)];
    expect(a[2]).toBeCloseTo(b[2], 9); expect(Math.abs(a[2] - mz)).toBeGreaterThan(0.1); expect(a[0]).toBeCloseTo(mx + 30, 9);
  });
  it('leaves a Texture per copy on one solid of copies', () => {
    const b = batch({ id: 't', type: 'texture', params: { through: true, copyStep: 1 } }, { id: 'c', type: 'clone3d', params: {} });
    expect(b.copies).toBeTruthy(); expect(b.faces[0]!.base.texture!.copyStep).toBe(1);
  });
});
