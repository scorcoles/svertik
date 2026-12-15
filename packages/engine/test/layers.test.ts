import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '../src/index';

const engine = createEngine(builtins);
const disc = (stack: SceneV1['objects'][number]['stack']): SceneV1 => ({ version: 1, document: { width: 800, height: 600 }, objects: [
  { kind: 'shape', id: 's', name: 'S', shape: 'ellipse', params: { width: 400, height: 400, fillColor: '#ffffff' }, stack },
] } as SceneV1);
const shapes = (scene: SceneV1) => engine.evaluateDocument(scene).geometry.shapes;
const box = (s: { subpaths: readonly { start: readonly number[]; segs: readonly { p: readonly number[] }[] }[] }) => {
  const xs = s.subpaths.flatMap((sp) => [sp.start[0]!, ...sp.segs.map((g) => g.p[0]!)]);
  return Math.max(...xs) - Math.min(...xs);
};

describe('Layers', () => {
  it('cuts a disc into nested layers Step px apart, each an element, the drawing itself at the bottom', () => {
    const out = shapes(disc([{ id: 'l', type: 'layers', params: { source: 'distance', step: 20, count: 0 } }]));
    // 200 px deep: up to 9 layers over the disc (the deepest may round away at its softened centre).
    expect(out.length).toBeGreaterThanOrEqual(9);
    expect(out.map((s) => s.clone)).toEqual(out.map((_, i) => i));
    // Each one 2 × Step narrower than the one below (within the field's detail).
    expect(box(out[1]!)).toBeCloseTo(360, -1);
    expect(box(out[5]!)).toBeCloseTo(200, -1);
  });
  it('stops after Count, and from the Inflate membrane cuts at heights', () => {
    expect(shapes(disc([{ id: 'l', type: 'layers', params: { step: 20, count: 3 } }])).length).toBe(4);
    // A sphere of radius 200 cut at height 100: a disc of radius √(200² − 100²) ≈ 173.
    const out = shapes(disc([{ id: 'l', type: 'layers', params: { source: 'inflate', step: 100, count: 1 } }]));
    expect(box(out[1]!)).toBeGreaterThan(320);
    expect(box(out[1]!)).toBeLessThan(370);
  });
});

describe('Layers › Image', () => {
  it('cuts the drawing by another object\'s brightness: a gradient gives straight bands, one per level', () => {
    const scene: SceneV1 = { version: 1, document: { width: 800, height: 600 }, objects: [
      { kind: 'shape', id: 'map', name: 'Map', shape: 'rectangle', visible: false, params: { width: 400, height: 400, fillColor: '#808080' },
        stack: [{ id: 'g', type: 'gradient', params: { apply: 'fill', kind: 'linear', angle: 0, from: '#000000', to: '#ffffff' } }] },
      { kind: 'shape', id: 's', name: 'S', shape: 'rectangle', params: { width: 400, height: 400, fillColor: '#ffffff' },
        stack: [{ id: 'l', type: 'layers', params: { source: 'image', map: 'map', count: 3 } }] },
    ] } as SceneV1;
    const out = shapes(scene);
    expect(out.length).toBe(4);
    // Each level further along the gradient: each band narrower than the one under it, by a similar amount.
    const w = out.map((s) => box(s));
    expect(w[0]! > w[1]! && w[1]! > w[2]! && w[2]! > w[3]!).toBe(true);
    expect(w[1]! - w[2]!).toBeGreaterThan(50);
    expect(w[2]! - w[3]!).toBeGreaterThan(50);
  });
});

describe('Layers › Image while its map changes', () => {
  it('cuts again when only the map\'s paint changes (its opacity, its colour), not just its shape', () => {
    const scene = (opacity: number): SceneV1 => ({ version: 1, document: { width: 800, height: 600 }, objects: [
      { kind: 'group', id: 'map', name: 'Map', visible: false, stack: [], children: [
        { kind: 'shape', id: 'dot', name: 'Dot', shape: 'ellipse', opacity, params: { width: 200, height: 200, fillColor: '#808080' }, stack: [] },
        { kind: 'shape', id: 'ramp', name: 'Ramp', shape: 'rectangle', params: { width: 400, height: 400, fillColor: '#808080' },
          stack: [{ id: 'g', type: 'gradient', params: { apply: 'fill', kind: 'linear', angle: 0, from: '#000000', to: '#ffffff' } }] },
      ] },
      { kind: 'shape', id: 's', name: 'S', shape: 'rectangle', params: { width: 400, height: 400, fillColor: '#ffffff' },
        stack: [{ id: 'l', type: 'layers', params: { source: 'image', map: 'map', count: 6, smoothing: 20 } }] },
    ] } as unknown as SceneV1);
    const sig = (geo: ReturnType<typeof shapes>) => geo.map((s) => s.subpaths.reduce((n, sp) => n + sp.segs.length, 0)).join('.');
    const fresh = sig(createEngine(builtins).evaluateDocument(scene(0.9)).geometry.shapes);
    const same = createEngine(builtins);
    same.evaluateDocument(scene(0));
    expect(sig(same.evaluateDocument(scene(0.9)).geometry.shapes)).toBe(fresh);
  });
});

describe('Cast Shadow', () => {
  it('puts a soft shadow just behind every element, moved by Offset', () => {
    const out = shapes(disc([
      { id: 'l', type: 'layers', params: { step: 40, count: 2 } },
      { id: 'c', type: 'castshadow', params: { offset: [0, 10], softness: 8, opacity: 0.5 } },
    ]));
    const layers = out.filter((s) => s.style.fill === '#ffffff');
    expect(layers.length).toBe(3);
    // Each layer comes right after its own shadow's bands, in black.
    out.forEach((s, i) => {
      if (s.style.fill === '#ffffff' && i > 0) expect(out[i - 1]!.style.fill).toBe('#000000');
    });
    const shadow = out.find((s) => s.style.fill === '#000000')!;
    expect(Number(shadow.style['fill-opacity'])).toBeLessThan(0.5);
    // The faintest band reaches about Softness past the outline all round (the disc is 400 across).
    const wide = (s: (typeof out)[number]) => { const xs = s.subpaths.flatMap((sp) => sp.segs.map((g) => g.p[0])); return Math.max(...xs) - Math.min(...xs); };
    expect(wide(shadow)).toBeGreaterThan(400 + 2 * 8 * 0.8);
  });
});

describe('Ribs', () => {
  const rect = (stack: SceneV1['objects'][number]['stack']): SceneV1 => ({ version: 1, document: { width: 800, height: 600 }, objects: [
    { kind: 'shape', id: 's', name: 'S', shape: 'rectangle', params: { width: 400, height: 200, fillColor: '#ffffff' }, stack },
  ] } as SceneV1);
  const tall = (s: ReturnType<typeof shapes>[number]) => {
    const ys = s.subpaths.flatMap((sp) => [sp.start[1]!, ...sp.segs.map((g) => g.p[1]!)]);
    return Math.max(...ys) - Math.min(...ys);
  };
  it('cuts the drawing into ribs Spacing px apart, each an element, the furthest (top) first', () => {
    const out = shapes(rect([{ id: 'r', type: 'ribs', params: { source: 'distance', spacing: 20, lift: 0, thickness: 4 } }]));
    expect(out.length).toBeGreaterThanOrEqual(10);
    expect(out.map((s) => s.clone)).toEqual(out.map((_, i) => i));
    // Back to front: the first rib is the highest on the page.
    const top = (s: ReturnType<typeof shapes>[number]) => Math.min(...s.subpaths.flatMap((sp) => sp.segs.map((g) => g.p[1]!)));
    expect(top(out[0]!)).toBeLessThan(top(out.at(-1)!));
    // No Lift: every rib as tall as its Thickness.
    expect(tall(out[3]!)).toBeCloseTo(4, 0);
  });
  it('raises the ribs by Lift where the body is high: the middle ones more than the edges', () => {
    const out = shapes(rect([{ id: 'r', type: 'ribs', params: { source: 'inflate', spacing: 20, lift: 100, thickness: 2 } }]));
    const middle = tall(out[Math.floor(out.length / 2)]!), edge = tall(out[0]!);
    expect(middle).toBeGreaterThan(60);
    expect(middle).toBeGreaterThan(edge + 20);
  });
  it('draws no rib where it has no height, and Tilt lays the ribs down about their foot, Tilt step more each one', () => {
    const flat = shapes(rect([{ id: 'r', type: 'ribs', params: { source: 'distance', spacing: 20, lift: 0, thickness: 0 } }]));
    expect(flat.length).toBe(0);
    const up = shapes(rect([{ id: 'r', type: 'ribs', params: { source: 'distance', spacing: 20, lift: 0, thickness: 10 } }]));
    const tilted = shapes(rect([{ id: 'r', type: 'ribs', params: { source: 'distance', spacing: 20, lift: 0, thickness: 10, tilt: 60 } }]));
    expect(tall(tilted[3]!)).toBeCloseTo(tall(up[3]!) / 2, 0);
    // Tilt step: the furthest upright, each nearer one further down (cos), past 90° over to the other side.
    const stepped = shapes(rect([{ id: 'r', type: 'ribs', params: { source: 'distance', spacing: 20, lift: 0, thickness: 10, tiltStep: 30 } }]));
    expect(tall(stepped[0]!)).toBeCloseTo(10, 0);
    expect(tall(stepped[3]!)).toBeLessThan(1);
    expect(tall(stepped[6]!)).toBeCloseTo(10, 0);
  });
});

describe('Cast Shadow › Stretch', () => {
  it('stretches the shadow from the base towards Offset by Stretch × the height: a tall shape casts further', () => {
    const engine = createEngine(builtins);
    const reach = (h: number) => {
      const scene = { version: 1, objects: [{ kind: 'shape', id: 'r', name: 'R', shape: 'rectangle', params: { width: 40, height: h, fillColor: '#ffffff' }, stack: [
        { id: 'c', type: 'castshadow', params: { offset: [0, -1], stretch: 0.5, opacity: 0.8 } },
      ] }] } as unknown as SceneV1;
      const shapes = engine.evaluateDocument(scene).geometry.shapes;
      const top = (s: (typeof shapes)[number]) => Math.min(...s.subpaths.flatMap((sp) => [sp.start[1], ...sp.segs.map((g) => g.p[1])]));
      return top(shapes.at(-1)!) - Math.min(...shapes.slice(0, -1).map(top));
    };
    // The longest copy: 0.5 × the height above the shape, plus the offset.
    expect(reach(100)).toBeCloseTo(51, 0);
    expect(reach(20)).toBeCloseTo(11, 0);
  });
});
