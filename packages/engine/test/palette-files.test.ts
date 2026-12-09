import { describe, expect, it } from 'vitest';
import { colorsInText, readPaletteFile, validateScene, writePaletteFile, type SceneV1 } from '../src';

const palette = { name: 'Riso', colors: ['#2f4bd8', '#ff48b0', '#ffe800'] };

describe('palette files', () => {
  it('reads colours out of any text: CSS, JSON, a list, a Coolors link', () => {
    expect(colorsInText(':root { --a: #2F4BD8; --b: #ff48b0cc; color: rgb(255, 232, 0) }')).toEqual(palette.colors);
    expect(colorsInText('https://coolors.co/2f4bd8-ff48b0-ffe800')).toEqual(palette.colors);
    expect(colorsInText('2f4bd8\nff48b0\nffe800\n')).toEqual(palette.colors);
    expect(colorsInText('["#2f4bd8", "#2f4bd8", "#fff"]')).toEqual(['#2f4bd8', '#ffffff']);
  });

  it('writes and reads back Adobe Swatch Exchange (.ase), GIMP (.gpl) and Lospec (.hex)', () => {
    for (const format of ['ase', 'gpl', 'hex'] as const) {
      const [back] = readPaletteFile(`riso.${format}`, writePaletteFile(palette, format));
      expect(back!.colors).toEqual(palette.colors);
      if (format !== 'hex') expect(back!.name).toBe('Riso');
      else expect(back!.name).toBe('riso');
    }
    expect(writePaletteFile(palette, 'css')).toContain('--riso-2: #ff48b0;');
  });

  it('reads Photoshop swatches (.aco): RGB and grey', () => {
    const words = [1, 2, 0, 0xffff, 0, 0, 0, 8, 5000, 0, 0, 0];
    const bytes = new Uint8Array(words.flatMap((w) => [w >> 8, w & 255]));
    expect(readPaletteFile('two.aco', bytes)).toEqual([{ name: 'two', colors: ['#ff0000', '#808080'] }]);
  });

  it('a scene keeps its palettes; validation refuses broken ones', () => {
    const scene = { version: 1, objects: [], palettes: [palette] } as unknown as SceneV1;
    expect(validateScene(scene).errors).toEqual([]);
    expect(validateScene({ ...scene, palettes: [{ name: 'x', colors: ['red'] }] } as unknown as SceneV1).errors).toHaveLength(1);
  });
});
