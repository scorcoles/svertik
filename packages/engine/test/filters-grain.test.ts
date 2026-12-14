import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '../src';

const svgOf = (params: Record<string, unknown>) => createEngine(builtins).toSVG({
  version: 1,
  document: { width: 100, height: 100 },
  objects: [{ kind: 'shape', id: 'c', name: 'C', shape: 'ellipse', params: { width: 60, height: 60 }, stack: [{ id: 'g', type: 'grain', params }] }],
} as SceneV1);

describe('grain', () => {
  it('turns each channel on or off against uniform noise in Dither, by its value, and mixes by Amount', () => {
    const svg = svgOf({ mode: 'dither', amount: 0.8, mono: true, seed: 5 });
    expect(svg).toContain('seed="5"');
    expect(svg).toContain('<feFuncR type="discrete" tableValues="0 1"/>');
    expect(svg).toMatch(/operator="arithmetic" k1="0" k2="1" k3="-1" k4="0.5"/);
    expect(svg).toMatch(/k2="0.2" k3="0.8"/);
    // Monochrome: the red noise in the three channels.
    expect(svg).toContain('values="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 0 0 0 0 1"');
  });
  it('stretches its noise in Tone, so Amount shows', () => {
    const svg = svgOf({ amount: 0.5 });
    expect(svg).toContain('feTurbulence');
    expect(svg).toMatch(/slope="4"/);
    expect(svg).not.toContain('type="discrete"');
  });
  it('turns pixels on or off against the opacity in Stipple, from uniform noise', () => {
    const svg = svgOf({ mode: 'stipple', amount: 0.5, seed: 7 });
    expect(svg).toContain('type="discrete" tableValues="0 1"');
    expect(svg).toMatch(/operator="arithmetic" k1="0" k2="1" k3="-1"/);
    expect(svg).toContain('seed="7"');
    // Not a whole-number frequency: there the noise samples its lattice and comes out flat.
    expect(svg).toContain('baseFrequency="1.37"');
    expect(svg).toContain('type="gamma" amplitude="1" exponent="2"');
    expect(svg).not.toContain('feMorphology');
  });
  it('grows Stipple seeds into dots of its Size, sharing the coverage out over their area', () => {
    const svg = svgOf({ mode: 'stipple', amount: 0.45, size: 3 });
    expect(svg).toContain('operator="dilate" radius="1"');
    // 2 × 45 % over a 3 × 3 dot.
    expect(svg).toMatch(/k2="0\.1"/);
  });
});
