// Expand: the outline moved outwards or inwards along the real shape.
import { describe, expect, it } from 'vitest';
import { bounds, type Geometry, type SubPath, type Vec2 } from '../src/geometry';
import { expand } from '../src/modifiers/expand';

const square = (x: number, y: number, s: number): SubPath => {
  const pts: Vec2[] = [[x + s, y], [x + s, y + s], [x, y + s], [x, y]];
  return { start: [x, y], closed: true, segs: pts.map((p) => ({ c1: p, c2: p, p })) };
};
const run = (subpaths: SubPath[], amount: number) => {
  const geo: Geometry = { viewBox: [0, 0, 1000, 1000], shapes: [{ subpaths, style: { fill: '#000000' }, clone: 3 }] };
  return expand.apply(geo, { amount, quality: 120 }, {} as never);
};
const near = (a: number, b: number, tol = 3) => expect(Math.abs(a - b)).toBeLessThan(tol);

describe('Expand', () => {
  it('grows the outline by Amount on every side, keeping the shape and its tags', () => {
    const out = run([square(0, 0, 200)], 20);
    const b = bounds(out);
    near(b.x, -20); near(b.width, 240);
    expect(out.shapes[0]!.clone).toBe(3);
    expect(out.shapes[0]!.style.fill).toBe('#000000');
  });

  it('shrinks it with a negative Amount, and a part thinner than twice the amount vanishes', () => {
    near(bounds(run([square(0, 0, 200)], -50)).width, 100);
    expect(run([square(0, 0, 200)], -120).shapes).toHaveLength(0);
  });

  it('respects holes: growing the shape narrows its hole', () => {
    const hole: SubPath = { start: [100, 100], closed: true, segs: ([[100, 200], [200, 200], [200, 100], [100, 100]] as Vec2[]).map((p) => ({ c1: p, c2: p, p })) };
    const out = run([square(0, 0, 300), hole], 10);
    const subs = out.shapes[0]!.subpaths;
    expect(subs).toHaveLength(2);
    const widths = subs.map((sp) => bounds({ viewBox: out.viewBox, shapes: [{ subpaths: [sp], style: {} }] }).width).sort((a, b) => a - b);
    near(widths[0]!, 80); near(widths[1]!, 320);
  });
});
