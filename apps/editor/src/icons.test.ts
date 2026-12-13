import { describe, expect, it } from 'vitest';
import { icons } from '@svertik/ui';
import { ADJUSTMENTS, autonomousGenerators } from '@svertik/engine';
import { modifierTypes } from './editor.svelte';

// The effect menus and the stack show each effect by its icon, experimental ones too.
describe('effect icons', () => {
  it('every effect and drawing generator has one', () => {
    const missing = [...modifierTypes, ...autonomousGenerators.map((g) => g.type)].filter((type) => !(type in icons));
    expect(missing).toEqual([]);
  });
  it('every image adjustment has one', () => {
    expect(Object.keys(ADJUSTMENTS).filter((name) => !(`adjust-${name}` in icons))).toEqual([]);
  });
});
