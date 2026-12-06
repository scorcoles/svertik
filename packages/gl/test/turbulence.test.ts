import { describe, expect, it } from 'vitest';
import { turbulenceAt, turbulenceTable } from '../src/turbulence';

describe('feTurbulence', () => {
  it('the table of a seed: a shuffled lattice and unit gradients, the same every time', () => {
    const a = turbulenceTable(7), b = turbulenceTable(7), c = turbulenceTable(8);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    const lattice = Array.from({ length: 256 }, (_, i) => a[i * 4]!);
    expect([...lattice].sort((x, y) => x - y)).toEqual(Array.from({ length: 256 }, (_, i) => i));
    expect(lattice.some((v, i) => v !== i)).toBe(true);
    for (let i = 0; i < 256; i++) for (const row of [1, 2]) for (const o of [0, 2]) {
      const at = (row * 256 + i) * 4 + o;
      expect(Math.hypot(a[at]!, a[at + 1]!)).toBeCloseTo(1, 5);
    }
  });

  it('fractal noise: around the middle grey, as the engine\'s Grain expects (mean ½, sd about 0.1)', () => {
    const table = turbulenceTable(1);
    const values: number[] = [];
    for (let i = 0; i < 4000; i++) values.push(turbulenceAt(table, (i % 63) * 1.37 + 0.31, Math.floor(i / 63) * 1.37 + 0.17, 1.37, 1)[3]);
    const mean = values.reduce((s, v) => s + v, 0) / values.length;
    const sd = Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length);
    expect(mean).toBeCloseTo(0.5, 1);
    expect(sd).toBeGreaterThan(0.07);
    expect(sd).toBeLessThan(0.14);
    // On the lattice the noise is flat.
    expect(turbulenceAt(table, 3, 5, 1, 1)).toEqual([0.5, 0.5, 0.5, 0.5]);
  });
});
