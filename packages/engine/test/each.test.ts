import { describe, expect, it } from 'vitest';
import { builtins, createEngine, evaluateExpression, validateExpression, validateScene, type SceneV1 } from '../src';

const clone = { id: 'c', type: 'clone', params: { mode: 'grid', columns: 3, rows: 3, spacing: [1.5, 1.5] } };
// A 3 × 3 grid of donuts with an Each after the Clone.
const grid = (children: unknown[], stack?: unknown[], extra: Partial<SceneV1> = {}): SceneV1 => ({
  version: 1,
  ...extra,
  objects: [{
    kind: 'shape', id: 'd', name: 'Donut', shape: 'donut',
    params: { radius: 20, innerRadius: 15, fill: true, stroke: false },
    stack: stack ?? [clone, { id: 'e', type: 'each', params: {}, children }],
  }],
} as unknown as SceneV1);
const shape = (params: Record<string, unknown>) => ({ id: 's', type: 'shapevalues', params });

/** Per copy, in order: the hole's radius (0 without a hole) and the ring's centre. */
const copies = (scene: SceneV1) => {
  const svg = createEngine(builtins).toSVG(scene);
  return [...svg.matchAll(/ d="([^"]+)"/g)].map((m) => {
    const subs = m[1]!.split('M').filter(Boolean);
    const xs = (s: string) => (s.match(/-?\d+(\.\d+)?/g) ?? []).map(Number).filter((_, i) => i % 2 === 0);
    const outer = xs(subs[0]!);
    return { hole: subs.length < 2 ? 0 : Math.round((Math.max(...xs(subs[1]!)) - Math.min(...xs(subs[1]!))) / 2), x: Math.round((Math.max(...outer) + Math.min(...outer)) / 2) };
  });
};

describe('Each', () => {
  it('Shape in a Field goes by its weight from the shape values, and a Shape after it starts from what that one gave', () => {
    // A circle Field at the grid's centre: the middle copy all the way to Inner 5, the corners not at all.
    const field = (children: unknown[], id = 'f', params: Record<string, unknown> = {}) => ({ id, type: 'field', params: { shape: 'circle', width: 0.4, height: 0.4, softness: 0, ...params }, children });
    const r = copies(grid([], [clone, field([shape({ innerRadius: 5 })])]));
    expect(r[4]!.hole).toBe(5);
    expect(r[0]!.hole).toBe(15);
    // A second Field's Shape, on another value, keeps what the first gave the copy (Inner 5 stays in the middle).
    const both = copies(grid([], [clone, field([shape({ innerRadius: 5 })]), field([{ id: 's2', type: 'shapevalues', params: { radius: 30 } }], 'g', { width: 4, height: 4 })]));
    expect(both[4]!.hole).toBe(5);
    expect(both[0]!.hole).toBe(15);
  });

  it('Each › Shape rebuilds every copy with values from element.*, in its place', () => {
    const r = copies(grid([shape({ innerRadius: { $expr: '15 * (1 - element.distance)', fallback: 15 } })]));
    expect(r).toHaveLength(9);
    expect(r[4]!.hole).toBe(15);
    expect(r[0]!.hole).toBe(0);
    expect(r[1]!.hole).toBe(Math.round(15 * (1 - 1 / Math.SQRT2)));
    // Copies stay where the Clone put them.
    const plain = copies(grid([]));
    expect(r.map((c) => c.x)).toEqual(plain.map((c) => c.x));
  });

  it('element.x and element.y are the centre of each copy, in the drawing\'s px', () => {
    const before = copies(grid([]));
    // Moved back by its own x, every copy lands on the same place: x = 0.
    const after = copies(grid([{ id: 't', type: 'transform', params: { x: { $expr: '-element.x', fallback: 0 } } }]));
    expect(new Set(before.map((c) => c.x)).size).toBe(3);
    expect(new Set(after.map((c) => c.x))).toEqual(new Set([0]));
    expect(validateExpression('element.x + element.y')).toBeNull();
  });

  it('element.span is 2 for a packed 2×2 copy and 1 for the rest', () => {
    const packed = { id: 'c', type: 'clone', params: { mode: 'grid', columns: 4, rows: 4, packLarge: '2x2', largeRatio: 0.5, gridSeed: 2, gap: 0 } };
    /** The outer width of every copy, rounded. */
    const widths = (children: unknown[]) => [...createEngine(builtins).toSVG(grid(children, [packed, { id: 'e', type: 'each', params: {}, children }])).matchAll(/ d="([^"]+)"/g)]
      .map((m) => { const xs = (m[1]!.split('M')[1]!.match(/-?\d+(\.\d+)?/g) ?? []).map(Number).filter((_, i) => i % 2 === 0); return Math.round(Math.max(...xs) - Math.min(...xs)); });
    const plain = widths([]);
    expect(new Set(plain)).toEqual(new Set([40, 80]));
    // Shrunk by its span, a big copy comes out the size of a small one.
    expect(new Set(widths([{ id: 't', type: 'transform', params: { scale: { $expr: '1 / element.span', fallback: 1 } } }]))).toEqual(new Set([40]));
  });

  it('gives row, column, u, v, index and count per element', () => {
    const r = copies(grid([shape({ innerRadius: { $expr: '2 + element.column * 3 + element.row * 4 + element.u + element.v * 2 + element.index * 0 + element.count * 0', fallback: 0 } })]));
    expect(r[5]!.hole).toBe(14);
    expect(r[0]!.hole).toBe(2);
  });

  it('applies ordinary effects per element with formulas (Transform scale by distance)', () => {
    const svg = createEngine(builtins).toSVG(grid([{ id: 't', type: 'transform', params: { scale: { $expr: '1 - 0.5 * element.distance', fallback: 1 } } }]));
    const widths = [...svg.matchAll(/ d="([^"]+)"/g)].map((m) => {
      const xs = (m[1]!.split('M').filter(Boolean)[0]!.match(/-?\d+(\.\d+)?/g) ?? []).map(Number).filter((_, i) => i % 2 === 0);
      return Math.round(Math.max(...xs) - Math.min(...xs));
    });
    expect(widths[4]).toBe(40);
    expect(widths[0]).toBe(20);
  });

  it('follows the scene: a formula with scene.time changes between frames', () => {
    const engine = createEngine(builtins);
    const at = (t: number) => engine.toSVG({ ...grid([shape({ innerRadius: { $expr: '5 + scene.time', fallback: 5 } })]), at: t } as SceneV1);
    expect(at(0)).not.toBe(at(3));
  });

  it('element.* only works in Each; an unknown field is a parse error', () => {
    expect(validateExpression('element.distance')).toBeNull();
    expect(validateExpression('element.size')).toMatch(/element value/);
    expect(() => evaluateExpression('element.index', { time: 0, frame: 0, fps: 30, duration: 0, progress: 0, seedGenerator: 1, custom: {} })).toThrow(/Each/);
  });

  it('validation: Shape needs Each, a shape object and numeric parameters', () => {
    const report = validateScene(grid([shape({ fillColor: 1, innerRadius: { $expr: 'element.u', fallback: 0 } })]));
    expect(report.warnings.join('\n')).toMatch(/"fillColor" is not a numeric parameter/);
    expect(report.warnings.join('\n')).not.toMatch(/unknown parameter/);
    const loose = validateScene(grid([], [clone, shape({ innerRadius: 5 })]));
    expect(loose.warnings.join('\n')).toMatch(/Shape only works inside Each/);
    expect(validateScene(grid([shape({ innerRadius: 'x' })])).errors.join('\n')).toMatch(/must be a number/);
  });
});

describe('Each › Where, and the parts of a copy', () => {
  // A group of a small square in front of a big one, cloned 3 times in a row.
  const holes = (each: Record<string, unknown>): SceneV1 => ({
    version: 1,
    objects: [{
      kind: 'group', id: 'g', name: 'G',
      children: [
        { kind: 'shape', id: 'hole', name: 'Hole', shape: 'rectangle', params: { width: 10, height: 10, fill: true }, stack: [] },
        { kind: 'shape', id: 'sq', name: 'Square', shape: 'rectangle', params: { width: 40, height: 40, fill: true }, stack: [] },
      ],
      stack: [
        { id: 'c', type: 'clone', params: { mode: 'linear', count: 3, spacing: [1.5, 0] } },
        { id: 'e', type: 'each', params: each, children: [{ id: 'b', type: 'boolean', params: { mode: 'subtract' } }] },
      ],
    }],
  } as unknown as SceneV1);
  /** Per path drawn: how many subpaths it has (2: a square with a hole). */
  const paths = (scene: SceneV1) => [...createEngine(builtins).toSVG(scene).matchAll(/ d="([^"]+)"/g)].map((m) => m[1]!.split('M').filter(Boolean).length);

  it('inside Each, a copy of a group has its children as elements: a nested Boolean cuts within each copy', () => {
    // Three squares with a hole, and no loose hole squares left.
    expect(paths(holes({}))).toEqual([2, 2, 2]);
  });

  it('Where leaves out the elements whose formula gives 0 or less', () => {
    // Only the middle copy is cut; the others keep both their squares.
    const r = paths(holes({ where: { $expr: 'step(1, element.index) * step(element.index, 1)', fallback: 1 } }));
    expect(r.filter((n) => n === 2)).toHaveLength(1);
    expect(r.filter((n) => n === 1)).toHaveLength(4);
    // A plain 0 leaves them all out.
    expect(paths(holes({ where: 0 }))).toEqual([1, 1, 1, 1, 1, 1]);
  });
});

describe('Each that breaks its elements', () => {
  const broken = (after: unknown[]) => createEngine(builtins).evaluateDocument(grid([], [clone,
    { id: 'e', type: 'each', params: { where: { $expr: 'step(1, element.index)', fallback: 1 } }, children: [{ id: 'v', type: 'voronoi', params: { spacing: 12, seed: { $expr: 'element.index', fallback: 1 } } }] }, ...after])).geometry.shapes;

  it('leaves the pieces as the elements of what follows, the copies left out whole', () => {
    const pieces = broken([]);
    expect(pieces.length).toBeGreaterThan(20);
    expect(pieces.map((s) => s.clone)).toEqual(pieces.map((_, i) => i));
    const tinted = broken([{ id: 'f', type: 'each', params: {}, children: [{ id: 't', type: 'texture', params: { evolution: { $expr: 'element.index', fallback: 0 } } }] }]);
    expect(tinted.map((s) => s.texture!.evolution)).toEqual(pieces.map((_, i) => i));
  });

  it('in the same Each, what comes after still reads the copy', () => {
    const shapes = createEngine(builtins).evaluateDocument(grid([], [clone, { id: 'e', type: 'each', params: {}, children: [
      { id: 'v', type: 'voronoi', params: { spacing: 12 } }, { id: 't', type: 'texture', params: { evolution: { $expr: 'element.index', fallback: 0 } } }] }])).geometry.shapes;
    expect(new Set(shapes.map((s) => s.texture!.evolution)).size).toBe(9);
  });
});

describe('liftNodeEach', () => {
  it('turns a 0.0.8 node-level each into Each › Shape right after the Clone', async () => {
    const { liftNodeEach } = await import('../src');
    const scene = { version: 1, objects: [{ kind: 'shape', id: 'd', name: 'Donut', shape: 'donut', params: { radius: 20, innerRadius: 15 },
      each: { innerRadius: { $expr: '15 * (1 - element.distance)', fallback: 15 } },
      stack: [clone, { id: 't', type: 'transform', params: {} }] }] } as unknown as SceneV1;
    liftNodeEach(scene);
    const node = scene.objects[0] as unknown as { each?: unknown; stack: { type: string; children?: { type: string; params: Record<string, unknown> }[] }[] };
    expect(node.each).toBeUndefined();
    expect(node.stack.map((m) => m.type)).toEqual(['clone', 'each', 'transform']);
    expect(node.stack[1]!.children![0]!.type).toBe('shapevalues');
    expect(copies(scene)[0]!.hole).toBe(0);
  });
});
