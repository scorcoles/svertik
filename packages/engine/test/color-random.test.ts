import { describe, expect, it } from 'vitest';
import { builtins, createEngine, parseColor, type SceneV1 } from '../src/index';

const fills = (fillColor: string, variation = 0.3) => createEngine(builtins).evaluateDocument({ version: 1, document: { width: 400, height: 400 }, objects: [{ kind: 'shape', id: 'o', name: 'o', shape: 'rectangle', params: { width: 10, height: 10, fill: true, fillColor }, stack: [
  { id: 'c', type: 'clone', params: { mode: 'grid', columns: 4, rows: 4 } }, { id: 'k', type: 'color', params: { mode: 'random', variation } }] }] } as unknown as SceneV1).geometry.shapes.map((s) => s.style.fill!);
const vivid = (hex: string) => { const [r, g, b] = parseColor(hex)!; return Math.max(r, g, b) - Math.min(r, g, b); };

describe('Color › Random', () => {
  it('gives greys, black and white a hue of their own', () => {
    for (const grey of ['#333333', '#000000', '#ffffff']) {
      const all = fills(grey);
      expect(new Set(all).size, grey).toBe(16);
      expect(Math.min(...all.map(vivid)), grey).toBeGreaterThan(40);
    }
  });
  it('changes nothing at no Variation', () => {
    expect(new Set(fills('#333333', 0))).toEqual(new Set(['#333333']));
  });
});
