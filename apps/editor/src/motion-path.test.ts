import { describe, expect, it } from 'vitest';
import type { Animation } from '@svertik/engine';
import { dragTangent, motionPath, positionKeyTimes } from './motion-path';

const anim = (tracks: Animation['tracks']): Animation => ({ duration: 1, fps: 10, tracks });
const I = [1, 0, 0, 1, 0, 0] as const;

describe('motion path', () => {
  it('is null when x/y are not animated', () => {
    expect(motionPath(anim([]), 'a', [0, 0], [...I], 0, { x: 0, y: 0 })).toBeNull();
  });
  it('places every frame from the transform centre now', () => {
    const a = anim([{ id: 't', node: 'a', on: 'node', param: 'x', keys: [{ t: 0, value: 0, ease: 'linear' }, { t: 1, value: 100 }] }]);
    const p = motionPath(a, 'a', [500, 300], [...I], 0.5, { x: 50, y: 7 })!;
    expect(p.frames).toHaveLength(11);
    expect(p.frames[0]).toEqual([450, 300]);
    expect(p.frames[10]).toEqual([550, 300]);
    expect(p.keys.map((k) => [k.t, k.current])).toEqual([[0, false], [1, false]]);
  });
  it('goes through the parent rotation and scale', () => {
    const a = anim([{ id: 't', node: 'a', on: 'node', param: 'x', keys: [{ t: 0, value: 0, ease: 'linear' }, { t: 1, value: 10 }] }]);
    const p = motionPath(a, 'a', [0, 0], [0, 2, -2, 0, 99, 99], 0, { x: 0, y: 0 })!;
    expect(p.frames[10]).toEqual([0, 20]);
  });
  it('joins keys of both axes closer than half a frame', () => {
    expect(positionKeyTimes({ x: { id: 'x', node: 'a', on: 'node', param: 'x', keys: [{ t: 0, value: 0 }, { t: 1, value: 1 }] }, y: { id: 'y', node: 'a', on: 'node', param: 'y', keys: [{ t: 0.01, value: 0 }, { t: 0.5, value: 1 }] } }, 10)).toEqual([0, 0.5, 1]);
  });
  it('skips formulas', () => {
    const a = anim([{ id: 't', node: 'a', on: 'node', param: 'x', keys: [{ t: 0, value: 0 }] }]);
    expect(motionPath(a, 'a', [0, 0], [...I], 0, { x: { $expr: 'scene.time', fallback: 0 }, y: 0 })).toBeNull();
  });
  it('gives a position track its handles, through the parent', () => {
    const a = anim([{ id: 'p', node: 'a', on: 'node', param: 'position', keys: [
      { t: 0, value: [0, 0], ease: 'linear' }, { t: 0.5, value: [30, 0], out: [0, 10], in: [0, 0] }, { t: 1, value: [60, 0] },
    ] }]);
    const p = motionPath(a, 'a', [100, 100], [2, 0, 0, 2, 0, 0], 0, { x: 0, y: 0 })!;
    expect(p.keys.map((k) => k.point)).toEqual([[100, 100], [160, 100], [220, 100]]);
    expect(p.keys[0]!.in).toBeUndefined();
    expect(p.keys[0]!.out).toEqual([120, 100]);
    expect(p.keys[1]).toMatchObject({ in: [160, 100], out: [160, 120], auto: false, corner: false });
    expect(p.keys[2]!.out).toBeUndefined();
  });
  it('drags a handle linked (opposite, keeping the other length) or alone', () => {
    expect(dragTangent('out', [0, 10], [-3, 0], true)).toEqual({ out: [0, 10], in: [-0, -3] });
    expect(dragTangent('in', [5, 5], [1, 0], false)).toEqual({ in: [5, 5], out: [1, 0] });
  });
});
