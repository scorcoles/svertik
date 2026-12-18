import { describe, expect, it } from 'vitest';
import { builtins, EFFECT_MENUS, menuOf } from '../src';

describe('Effect menus', () => {
  const inMenu = (menu: string) => builtins.filter((d) => menuOf(d) === menu).map((d) => d.type);
  it('has a menu for every effect, and effects in every menu', () => {
    expect(inMenu('Other')).toEqual([]);
    expect(EFFECT_MENUS.filter((menu) => !inMenu(menu).length)).toEqual([]);
  });
  it('keeps what cuts the drawing together, apart from what bends or repeats it', () => {
    expect(inMenu('Cut').sort()).toEqual(['boolean', 'crack', 'damage', 'layers', 'mosaic', 'partition', 'radialcut', 'ribs', 'separate', 'trim', 'voronoi']);
    expect(inMenu('Repeat').sort()).toEqual(['clone', 'dust', 'echo', 'fractal', 'mirror', 'objectfill', 'particles']);
  });
});
