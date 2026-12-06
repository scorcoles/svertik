import { describe, expect, it } from 'vitest';
import type { Shape, SubPath } from '@svertik/engine';
import type { BufferGeometry } from 'three';
import { strokeFrame } from '../src/meshes';

const line = (points: [number, number][], closed = false): SubPath => ({
  start: points[0]!, closed,
  segs: points.slice(1).map((p) => ({ c1: p, c2: p, p })),
} as unknown as SubPath);
const shape = (subpaths: SubPath[], style: Record<string, string> = {}): Shape => ({ subpaths, style: { fill: 'none', stroke: '#000', ...style } } as Shape);

/** The triangles of a stroke's frame at a width: [x, y] × 3 each. */
function triangles(g: BufferGeometry, width: number): [number, number][][] {
  const c = g.getAttribute('center'), p = g.getAttribute('push'), index = g.getIndex()!;
  const at = (i: number): [number, number] => [c.getX(i) + p.getX(i) * width, c.getY(i) + p.getY(i) * width];
  const out: [number, number][][] = [];
  for (let i = 0; i < index.count; i += 3) out.push([at(index.getX(i)), at(index.getX(i + 1)), at(index.getX(i + 2))]);
  return out;
}
const area = (t: [number, number][][]) => t.reduce((s, [a, b, c]) => s + Math.abs((b![0] - a![0]) * (c![1] - a![1]) - (c![0] - a![0]) * (b![1] - a![1])) / 2, 0);
const inside = (t: [number, number][][], x: number, y: number) => t.some(([a, b, c]) => {
  const side = (p: [number, number], q: [number, number]) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
  const d = [side(a!, b!), side(b!, c!), side(c!, a!)];
  return d.every((v) => v >= -1e-9) || d.every((v) => v <= 1e-9);
});

describe('stroke frame', () => {
  it('a straight line is a rectangle as wide as asked, whatever the width', () => {
    const g = strokeFrame(shape([line([[0, 0], [100, 0]])]))!;
    expect(g.getAttribute('center').count).toBe(4);
    expect(area(triangles(g, 1))).toBeCloseTo(100);
    expect(area(triangles(g, 6))).toBeCloseTo(600);
    expect(inside(triangles(g, 6), 50, 2.9)).toBe(true);
    expect(inside(triangles(g, 6), 50, 3.1)).toBe(false);
  });

  it('a line cut in pieces costs two vertices per piece', () => {
    const g = strokeFrame(shape([line([[0, 0], [100, 0]])], { 'stroke-linejoin': 'round' }), 1, 5)!;
    expect(g.getAttribute('center').count).toBe(42);
    expect(area(triangles(g, 2))).toBeCloseTo(200);
  });

  it('caps: square reaches half a width further, round is half a disc', () => {
    const square = triangles(strokeFrame(shape([line([[0, 0], [100, 0]])], { 'stroke-linecap': 'square' }))!, 4);
    expect(area(square)).toBeCloseTo(104 * 4);
    expect(inside(square, -1.9, 0)).toBe(true);
    const round = triangles(strokeFrame(shape([line([[0, 0], [100, 0]])], { 'stroke-linecap': 'round' }))!, 4);
    expect(inside(round, -1.9, 0)).toBe(true);
    expect(inside(round, 101.9, 0)).toBe(true);
    expect(inside(round, -1.9, 1.9)).toBe(false);
    // Two half discs of radius 2, cut in eighths of a turn: a little under π r².
    expect(area(round) - 400).toBeGreaterThan(Math.PI * 4 * 0.9);
    expect(area(round) - 400).toBeLessThan(Math.PI * 4);
  });

  it('corners: the join is on the outside, by its kind', () => {
    const corner = [line([[0, 0], [10, 0], [10, 10]])];
    const tip: [number, number] = [10.9, -0.9];
    expect(inside(triangles(strokeFrame(shape(corner, { 'stroke-linejoin': 'miter' }))!, 2), ...tip)).toBe(true);
    expect(inside(triangles(strokeFrame(shape(corner, { 'stroke-linejoin': 'bevel' }))!, 2), ...tip)).toBe(false);
    expect(inside(triangles(strokeFrame(shape(corner, { 'stroke-linejoin': 'bevel' }))!, 2), 10.4, -0.4)).toBe(true);
    const round = triangles(strokeFrame(shape(corner, { 'stroke-linejoin': 'round' }))!, 2);
    expect(inside(round, ...tip)).toBe(false);
    expect(inside(round, 10.65, -0.65)).toBe(true);
    // A mitre longer than the limit allows is a bevel.
    const sharp = [line([[0, 0], [10, 0], [0, 1]])];
    expect(inside(triangles(strokeFrame(shape(sharp, { 'stroke-linejoin': 'miter' }))!, 2), 14, 0)).toBe(false);
    // The other way round, the join is on the other side.
    const left = [line([[0, 0], [10, 0], [10, -10]])];
    expect(inside(triangles(strokeFrame(shape(left, { 'stroke-linejoin': 'miter' }))!, 2), 10.9, 0.9)).toBe(true);
  });

  it('a closed outline has no ends', () => {
    const g = strokeFrame(shape([line([[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], true)], { 'stroke-linecap': 'round', 'stroke-linejoin': 'miter' }))!;
    const t = triangles(g, 2);
    for (const [x, y] of [[-0.9, -0.9], [10.9, -0.9], [10.9, 10.9], [-0.9, 10.9]]) expect(inside(t, x!, y!)).toBe(true);
    expect(inside(t, 5, 5)).toBe(false);
    expect(inside(t, -1.5, 5)).toBe(false);
  });
});
