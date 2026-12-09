import { describe, expect, it } from 'vitest';
import type { Shape, SubPath } from '@svertik/engine';
import { fillMesh, overlapping, unnested, type FillMesh } from '../src/meshes';

const polygon = (points: [number, number][]): SubPath => ({ start: points[0]!, closed: true, segs: points.slice(1).map((p) => ({ c1: p, c2: p, p })) }) as SubPath;
const square = (x: number, y: number, size: number, turned = false) => {
  const points: [number, number][] = [[x, y], [x + size, y], [x + size, y + size], [x, y + size]];
  return polygon(turned ? points.reverse() : points);
};
const shape = (subpaths: SubPath[], rule?: string): Shape => ({ subpaths, style: { fill: '#000000', ...(rule ? { 'fill-rule': rule } : {}) } });
/** The area its triangles cover, each counted (so overlapping ones would add up). */
const area = ({ points, index }: FillMesh) => {
  let sum = 0;
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t]!, index[t + 1]!, index[t + 2]!];
    sum += Math.abs((points[b * 2]! - points[a * 2]!) * (points[c * 2 + 1]! - points[a * 2 + 1]!) - (points[c * 2]! - points[a * 2]!) * (points[b * 2 + 1]! - points[a * 2 + 1]!)) / 2;
  }
  return sum;
};

describe('fillMesh', () => {
  it('covers a shape once', () => {
    expect(area(fillMesh(shape([square(0, 0, 100)]))!)).toBeCloseTo(10000, 6);
    expect(area(fillMesh(shape([square(0, 0, 100), square(300, 0, 50)]))!)).toBeCloseTo(12500, 6);
  });

  it('holes follow the fill rule', () => {
    const inner = (turned: boolean) => [square(0, 0, 100), square(25, 25, 50, turned)];
    // Turning the other way: a hole. The same way: nonzero paints it, evenodd doesn't.
    expect(area(fillMesh(shape(inner(true)))!)).toBeCloseTo(7500, 6);
    expect(area(fillMesh(shape(inner(false)))!)).toBeCloseTo(10000, 6);
    expect(area(fillMesh(shape(inner(false), 'evenodd'))!)).toBeCloseTo(7500, 6);
    // A ring (a band of triangles, no ears): a hole off centre, and a round one in a round outline.
    expect(area(fillMesh(shape(inner(true).slice(0, 1).concat([square(60, 10, 30, true)])))!)).toBeCloseTo(9100, 6);
    const round = (r: number, n: number, back: boolean) => polygon(Array.from({ length: n }, (_, i) => { const t = ((back ? -i : i) / n) * 2 * Math.PI + 0.3; return [50 + r * Math.cos(t), 40 + r * Math.sin(t)] as [number, number]; }));
    const ngon = (r: number, n: number) => (n * r * r * Math.sin((2 * Math.PI) / n)) / 2;
    expect(area(fillMesh(shape([round(40, 37, false), round(22, 11, true)]))!)).toBeCloseTo(ngon(40, 37) - ngon(22, 11), 6);
    // An island in the hole is painted again.
    expect(area(fillMesh(shape([...inner(true), square(40, 40, 20)]))!)).toBeCloseTo(7900, 6);
    expect(area(fillMesh(shape([...inner(false), square(40, 40, 20)], 'evenodd'))!)).toBeCloseTo(7900, 6);
  });

  it('says when contours cross (asked to check)', () => {
    const bow = polygon([[0, 0], [100, 100], [100, 0], [0, 100]]);
    expect(fillMesh(shape([bow]), 1, Infinity, true)).toBeNull();
    expect(fillMesh(shape([square(0, 0, 100), square(50, 50, 100)]), 1, Infinity, true)).toBeNull();
    expect(fillMesh(shape([square(0, 0, 100), square(25, 25, 50, true)]), 1, Infinity, true)).not.toBeNull();
  });

  it('to be bent: short pieces all over, the same area, no gaps', () => {
    const mesh = fillMesh(shape([square(0, 0, 100), square(25, 25, 50, true)]), 1, 5)!;
    expect(area(mesh)).toBeCloseTo(7500, 4);
    const { points, index } = mesh;
    const edges = new Map<string, number>();
    let longest = 0;
    for (let t = 0; t < index.length; t += 3) for (let k = 0; k < 3; k++) {
      const a = index[t + k]!, b = index[t + ((k + 1) % 3)]!;
      longest = Math.max(longest, Math.hypot(points[a * 2]! - points[b * 2]!, points[a * 2 + 1]! - points[b * 2 + 1]!));
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
    expect(longest).toBeLessThanOrEqual(40 + 1e-9);
    // Every edge belongs to two triangles, or to one on the outline (whose pieces are 5 long at most).
    for (const [key, n] of edges) {
      expect(n).toBeLessThanOrEqual(2);
      if (n === 1) {
        const [a, b] = key.split(',').map(Number) as [number, number];
        expect(Math.hypot(points[a * 2]! - points[b * 2]!, points[a * 2 + 1]! - points[b * 2 + 1]!)).toBeLessThanOrEqual(5 + 1e-9);
      }
    }
  });
});

describe('opaque outlines that touch or overlap', () => {
  // Two squares overlapping, one turned the other way (as a Mirror leaves them), and one apart.
  const outlines = () => [square(0, 0, 10), square(5, 2, 10, true), square(30, 0, 10)];

  it('are refused by the check, and each filled whole once known to be such', () => {
    const subpaths = outlines();
    expect(fillMesh(shape(subpaths), 1, Infinity, true)).toBeNull();
    expect(unnested(subpaths)).toBe(true);
    overlapping.add(subpaths);
    expect(area(fillMesh(shape(subpaths))!)).toBeCloseTo(300);
  });

  it('not when one lies inside another: it may be a hole', () => {
    expect(unnested([square(0, 0, 10), square(2, 2, 4, true)])).toBe(false);
  });
});
