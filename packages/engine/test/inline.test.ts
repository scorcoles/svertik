// Inline: bands along the inside of the outline; text formulas that pick characters and words.
import { describe, expect, it } from 'vitest';
import { bounds, type Geometry, type SubPath, type Vec2 } from '../src/geometry';
import { inline } from '../src/modifiers/inline';
import { evaluateExpression, evaluateTextExpression } from '../src/expression';

const square = (x: number, y: number, s: number): SubPath => {
  const pts: Vec2[] = [[x + s, y], [x + s, y + s], [x, y + s], [x, y]];
  return { start: [x, y], closed: true, segs: pts.map((p) => ({ c1: p, c2: p, p })) };
};
const run = (width: number, lines = 1, gap = 4) => {
  const geo: Geometry = { viewBox: [0, 0, 400, 400], shapes: [{ subpaths: [square(0, 0, 200)], style: { fill: '#000000' } }] };
  return inline.apply(geo, { width, lines, gap, quality: 120 }, {} as never);
};

describe('Inline', () => {
  it('keeps a band inside the outline: the outline and one inside it, even-odd', () => {
    const out = run(10);
    const s = out.shapes[0]!;
    expect(s.style['fill-rule']).toBe('evenodd');
    expect(s.subpaths).toHaveLength(2);
    const inner = bounds({ viewBox: out.viewBox, shapes: [{ ...s, subpaths: [s.subpaths[1]!] }] });
    expect(inner.x).toBeCloseTo(10, 0);
    expect(inner.width).toBeCloseTo(180, 0);
  });

  it('draws several lines a gap apart', () => {
    expect(run(5, 3, 5).shapes[0]!.subpaths).toHaveLength(6);
  });

  it('is whole at its neutral width (weight 0 in an effector)', () => {
    expect(inline.params.width.neutral).toBeGreaterThan(1000);
  });

  it('is the whole shape again once a band reaches the middle', () => {
    const s = run(150).shapes[0]!;
    expect(s.subpaths).toHaveLength(1);
  });
});

describe('Text formulas: char and word', () => {
  const ctx = { time: 1.3, custom: {} } as never;
  it('picks a character by a formula, wrapping', () => {
    expect(evaluateTextExpression('char("ABC", 4)', ctx)).toBe('B');
    expect(evaluateTextExpression('char("ABC", -1)', ctx)).toBe('C');
    expect(evaluateTextExpression('char("ÁÑ", scene.time)', ctx)).toBe('Ñ');
  });
  it('picks a word from a list separated by |', () => {
    expect(evaluateTextExpression("word('uno|dos|tres', 2.7)", ctx)).toBe('tres');
  });
});

describe('Noise functions: perlin, fbm, worley, cells', () => {
  const ctx = { time: 0, custom: {} } as never;
  const at = (f: string) => evaluateExpression(f, ctx);
  it('stay in their ranges and are smooth or cell-wise as named', () => {
    for (let i = 0; i < 40; i++) {
      const x = i * 0.37, y = i * 0.61;
      expect(Math.abs(at(`perlin(${x}, ${y})`))).toBeLessThanOrEqual(1);
      expect(Math.abs(at(`fbm(${x}, ${y}, 0, 5)`))).toBeLessThan(2);
      expect(at(`worley(${x}, ${y})`)).toBeGreaterThanOrEqual(0);
      const c = at(`cells(${x}, ${y})`);
      expect(c).toBeGreaterThanOrEqual(0);
      expect(c).toBeLessThan(1);
    }
    expect(at('cells(2.1, 3.2)')).toBe(at('cells(2.9, 3.8)'));
  });
});
