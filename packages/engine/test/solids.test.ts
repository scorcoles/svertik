import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, type SceneV1 } from '../src';
import type { Face } from '../src/modifiers/extrude';

const engine = createEngine(builtins);
const square = (stack: SceneV1['objects'][number]['stack']): SceneV1 => ({
  version: 1,
  objects: [{ kind: 'shape', id: 's', name: 'S', shape: 'rectangle', params: { width: 100, height: 100, fill: true, fillColor: '#808080' }, stack }],
});

describe('extrude', () => {
  it('makes a box: the faces seen, each an element, the nearest last', () => {
    const geo = engine.evaluateDocument(square([{ id: 'e', type: 'extrude', params: { depth: 50, rotateX: 20, rotateY: -30 } }])).geometry;
    // Front, top and one side are seen; back and the other sides face away.
    expect(geo.shapes.length).toBe(3);
    expect(geo.shapes.map((s) => s.clone)).toEqual([0, 1, 2]);
    expect(new Set(geo.shapes.map((s) => s.style.fill)).size).toBeGreaterThan(1);
  });
  it('seen straight on with no depth, is the drawing as it was', () => {
    const geo = engine.evaluateDocument(square([{ id: 'e', type: 'extrude', params: { depth: 0, rotateX: 0, rotateY: 0, shade: 0 } }])).geometry;
    expect(geo.shapes.length).toBe(1);
    expect(geo.shapes[0]!.style.fill).toBe('#808080');
  });
});

describe('revolve', () => {
  it('turns a profile into a ring of faces', () => {
    const geo = engine.evaluateDocument(square([{ id: 'r', type: 'revolve', params: { at: -1, segments: 12, rotateX: 30, rotateY: 0 } }])).geometry;
    expect(geo.shapes.length).toBeGreaterThan(12);
    const b = geo.shapes.flatMap((s) => s.subpaths.map((sp) => sp.start[0]));
    // About an axis 100 px to the left of the square: as wide as 2 × 200 px across.
    expect(Math.max(...b) - Math.min(...b)).toBeGreaterThan(300);
  });
});

describe('inflate', () => {
  // (As the effect leaves it, before it is turned.)
  const made = (params: object): Face[] => {
    const outline = engine.evaluateDocument(square([])).geometry, def = builtins.find((d) => d.type === 'inflate')!;
    const p = { ...Object.fromEntries(Object.entries(def.params as Record<string, { default: unknown }>).map(([k, spec]) => [k, spec.default])), ...params };
    return def.apply(outline, p as never, { bounds: bounds(outline) } as never).solid3d!.faces as Face[];
  };
  it('is closed: every side of its triangles is shared by two, run opposite ways', () => {
    const sides = new Map<string, number>(), name = (q: readonly number[]) => q.map((x) => Math.round(x * 1000)).join();
    for (const f of made({})) f.points.forEach((p, i) => { const q = f.points[(i + 1) % 3]!, a = name(p), b = name(q); sides.set(`${a}|${b}`, (sides.get(`${a}|${b}`) ?? 0) + 1); });
    for (const [side, n] of sides) { expect(n).toBe(1); expect(sides.get(side.split('|').reverse().join('|'))).toBe(1); }
  });
  it('swells in the middle, not on its outline, and only in front with Back at 0', () => {
    const z = made({ amount: 1 }).flatMap((f) => f.points.map((p) => p[2]));
    expect(Math.max(...z)).toBeGreaterThan(40); expect(Math.min(...z)).toBeCloseTo(-Math.max(...z), 6);
    expect(Math.min(...made({ back: 0 }).flatMap((f) => f.points.map((p) => p[2]))) + 0).toBeCloseTo(0, 6);
  });
  it('is still a solid with a Texture on it, every face knowing its place on the drawing', () => {
    const { geometry } = engine.evaluateDocument(square([{ id: 'i', type: 'inflate', params: {} }, { id: 't', type: 'texture', params: { pattern: 'stripes' } }, { id: 'c', type: 'clone3d', params: { mode: 'line', count: 2 } }]));
    expect(new Set(geometry.shapes.map((s) => s.clone)).size).toBe(2);
    for (const s of geometry.shapes) { expect(s.texture).toBeDefined(); expect(s.surface!.at).toHaveLength(9); }
  });
});
