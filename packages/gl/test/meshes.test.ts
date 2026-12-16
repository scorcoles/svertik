import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '@svertik/engine';
import { BackSide, FrontSide, type BufferGeometry, type Mesh, type MeshBasicMaterial } from 'three';
import { fanGeometry, flatten, meshesOf, strokeGeometry } from '../src/meshes';

const engine = createEngine(builtins);
const frame = (objects: SceneV1['objects']) => engine.evaluateDocument({ version: 1, document: { width: 400, height: 400 }, objects }).geometry;

/** Total area of a triangle list. */
function area(g: BufferGeometry): number {
  const p = g.getAttribute('position');
  const index = g.getIndex();
  const n = index ? index.count : p.count;
  const at = (i: number) => (index ? index.getX(i) : i);
  let sum = 0;
  for (let i = 0; i < n; i += 3) {
    const a = at(i), b = at(i + 1), c = at(i + 2);
    sum += Math.abs((p.getX(b) - p.getX(a)) * (p.getY(c) - p.getY(a)) - (p.getX(c) - p.getX(a)) * (p.getY(b) - p.getY(a))) / 2;
  }
  return sum;
}

/**
 * What the stencil holds at (x, y) after a fan is drawn, as the GPU would: each triangle covering the point adds
 * one (front face) or takes one (back face) for nonzero; evenodd only counts them.
 */
function winding(fan: BufferGeometry, x: number, y: number): { signed: number; count: number } {
  const p = fan.getAttribute('position');
  let signed = 0, count = 0;
  for (let i = 0; i < p.count; i += 3) {
    const ax = p.getX(i), ay = p.getY(i), bx = p.getX(i + 1), by = p.getY(i + 1), cx = p.getX(i + 2), cy = p.getY(i + 2);
    const d1 = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    const d2 = (cx - bx) * (y - by) - (cy - by) * (x - bx);
    const d3 = (ax - cx) * (y - cy) - (ay - cy) * (x - cx);
    const inside = (d1 > 0 && d2 > 0 && d3 > 0) || (d1 < 0 && d2 < 0 && d3 < 0);
    if (inside) { count++; signed += d1 > 0 ? 1 : -1; }
  }
  return { signed, count };
}

const square = (x: number, reverse = false) => {
  const pts = [[x + 100, 0], [x + 100, 100], [x, 100], [x, 0]];
  const order = reverse ? [[x, 100], [x + 100, 100], [x + 100, 0], [x, 0]] : pts;
  return { start: [x, 0] as const, closed: true, segs: order.map((q) => ({ c1: q as never, c2: q as never, p: q as never })) };
};

describe('svertikGL meshes', () => {
  it('marks a rectangle inside and nothing outside', () => {
    const geo = frame([{ kind: 'shape', id: 'r', name: 'R', shape: 'rectangle', params: { width: 200, height: 100, fill: true, fillColor: '#ff0000' }, stack: [] }]);
    const fan = fanGeometry(geo.shapes[0]!)!;
    expect(area(fan)).toBeCloseTo(20000, 0);
    const [vx, vy] = [geo.shapes[0]!.subpaths[0]!.start[0], geo.shapes[0]!.subpaths[0]!.start[1]];
    expect(Math.abs(winding(fan, vx + 50 * Math.sign(-vx || 1), vy + 30 * Math.sign(-vy || 1)).signed)).toBe(1);
    expect(winding(fan, 9999, 9999).count).toBe(0);
  });

  it('nonzero fills where contours overlap; evenodd leaves the overlap out', () => {
    const fan = fanGeometry({ subpaths: [square(0), square(50)], style: { fill: '#000' } } as never)!;
    // In the overlap both contours count: winding 2 (nonzero: inside), count 2 (evenodd: outside).
    const overlap = winding(fan, 75, 50);
    expect(Math.abs(overlap.signed)).toBe(2);
    expect(overlap.count % 2).toBe(0);
    const single = winding(fan, 25, 50);
    expect(Math.abs(single.signed)).toBe(1);
    expect(single.count % 2).toBe(1);
  });

  it('opposite contours make a hole under nonzero', () => {
    const fan = fanGeometry({ subpaths: [square(0), square(0, true)], style: { fill: '#000' } } as never)!;
    expect(winding(fan, 50, 50).signed).toBe(0);
  });

  it('keeps the hole of a donut', () => {
    const geo = frame([{ kind: 'shape', id: 'd', name: 'D', shape: 'donut', params: { radius: 100, innerRadius: 50, fill: true }, stack: [] }]);
    const shape = geo.shapes[0]!;
    const fan = fanGeometry(shape, 4)!;
    const segs = shape.subpaths[0]!.segs;
    const c = [segs.reduce((n, s) => n + s.p[0], 0) / segs.length, segs.reduce((n, s) => n + s.p[1], 0) / segs.length] as const;
    expect(winding(fan, c[0], c[1]).signed).toBe(0);
    expect(Math.abs(winding(fan, c[0] + 3, c[1] + 75).signed)).toBe(1);
  });

  it('gives a stroke its width', () => {
    const geo = frame([{ kind: 'shape', id: 'l', name: 'L', shape: 'line', params: { length: 200, stroke: true, strokeWidth: 10, strokeCap: 'butt' }, stack: [] }]);
    expect(area(strokeGeometry(geo.shapes[0]!)!)).toBeCloseTo(2000, -1);
  });

  it('draws each shape in passes, in SVG order, with its colours and opacity', () => {
    const geo = frame([
      { kind: 'shape', id: 'front', name: 'Front', shape: 'rectangle', params: { width: 50, height: 50, fill: true, fillColor: '#00ff00' }, stack: [] },
      { kind: 'shape', id: 'back', name: 'Back', shape: 'rectangle', params: { width: 100, height: 100, fill: true, fillColor: '#0000ff' }, stack: [], opacity: 0.5 },
    ]);
    const meshes = (meshesOf(geo).children as Mesh<BufferGeometry, MeshBasicMaterial>[]).sort((a, b) => a.renderOrder - b.renderOrder);
    // Per fill: front-face and back-face stencil passes, then the colour.
    expect(meshes).toHaveLength(6);
    expect(meshes[0]!.material.side).toBe(FrontSide);
    expect(meshes[1]!.material.side).toBe(BackSide);
    expect(meshes[0]!.material.colorWrite).toBe(false);
    // The back object first (painted under), at half opacity; the front one last.
    expect(meshes[2]!.material.color.getHexString()).toBe('0000ff');
    expect(meshes[2]!.material.opacity).toBeCloseTo(0.5);
    expect(meshes[5]!.material.color.getHexString()).toBe('00ff00');
  });
});

describe('flatten', () => {
  it('cuts a long curve as finely beside many tiny segments as alone', () => {
    const curve = { c1: [0, 55], c2: [45, 100], p: [100, 100] } as const;
    const tiny = Array.from({ length: 100 }, (_, i) => ({ c1: [100 + i * 0.1, 100.02], c2: [100.05 + i * 0.1, 100.02], p: [100.1 + i * 0.1, 100] }) as const);
    const alone = flatten({ start: [0, 0], segs: [curve], closed: false } as never, 1), both = flatten({ start: [0, 0], segs: [curve, ...tiny], closed: false } as never, 1);
    expect(alone.length).toBeGreaterThan(10);
    expect(both.slice(0, alone.length)).toEqual(alone);
  });
});
