import { describe, expect, it } from 'vitest';
import { builtins, spaceBefore, unfitIn3d } from '../src';

const stack = (...types: string[]) => types.map((type) => ({ type }));

describe('effects in 3D', () => {
  it('knows what stands in space before an effect', () => {
    expect(spaceBefore(stack('clone3d'), 1, false)).toBe('cards');
    expect(spaceBefore(stack('clone3d', 'rotate3d', 'ends'), 3, false)).toBe('cards');
    expect(spaceBefore(stack('clone3d', 'rope'), 2, false)).toBeNull();
    expect(spaceBefore(stack('extrude', 'clone3d'), 2, false)).toBe('solid');
    expect(spaceBefore([], 0, true)).toBe('solid');
    // (A Marble leaves a solid one; a flat drawing stays flat.)
    expect(spaceBefore(stack('marble'), 1, true)).toBe('solid');
    expect(spaceBefore(stack('clone3d', 'marble'), 2, false)).toBeNull();
  });
  it('tells the effects with nothing to do on a solid, or on the copies of a Clone 3D', () => {
    expect(unfitIn3d('metaball', [], 0, true)).toBe('solid');
    expect(unfitIn3d('metaball', stack('extrude', 'wave'), 2, false)).toBe('solid');
    expect(unfitIn3d('metaball', stack('metaball', 'extrude'), 1, false)).toBeNull();
    expect(unfitIn3d('twist', [], 0, true)).toBeNull();
    expect(unfitIn3d('marble', [], 0, true)).toBeNull();
    expect(unfitIn3d('extrude', stack('clone3d'), 1, false)).toBe('cards');
    expect(unfitIn3d('rope', stack('clone3d'), 1, false)).toBeNull();
  });
  it('names real effects only', () => {
    const real = new Set(builtins.map((d) => d.type));
    for (const type of ['castshadow', 'shapevalues', 'spiderweb', 'widthprofile', 'softbody']) expect(real.has(type) && unfitIn3d(type, [], 0, true)).toBe('solid');
  });
});
