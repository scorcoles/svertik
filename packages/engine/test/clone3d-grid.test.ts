import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, type SceneV1, type Shape } from '../src';

const star = { fill: true, fillColor: '#ff8800', radius: 50 };
const draw = (type: string, params: object, objects?: object[]): Shape[] => createEngine(builtins).evaluateDocument({
  version: 1, document: { width: 800, height: 600 },
  objects: objects ?? [{ kind: 'shape', id: 'star', name: 'Star', shape: 'star', params: star, stack: [{ id: 'grid', type, params: { mode: 'grid', ...params } }] }],
} as unknown as SceneV1).geometry.shapes;
/** Each copy's box, wherever it is in the drawing order. */
const boxes = (shapes: Shape[]) => shapes.map((s) => { const b = bounds({ viewBox: [0, 0, 0, 0], shapes: [s] }); return [b.x, b.y, b.width, b.height]; }).sort((a, b) => Math.round(a[1]! - b[1]!) || a[0]! - b[0]!);
const alike = (a: Shape[], b: Shape[]) => { expect(a).toHaveLength(b.length); const other = boxes(b); boxes(a).forEach((box, i) => box.forEach((v, j) => expect(v).toBeCloseTo(other[i]![j]!, 3))); };
/** The same grid by Clone and by a flat Clone 3D. */
const same = (params: { spacing?: number[] }) => alike(draw('clone3d', { flat: true, ...params, spacing: [...(params.spacing ?? [1.1, 1.1]), 1] }), draw('clone', { spacing: [1.1, 1.1], ...params }));

describe('a flat Clone 3D\'s grid', () => {
  it('lays its copies as a Clone does, in every lattice and towards every side', () => {
    for (const lattice of ['square', 'brick', 'hexagon', 'triangle']) for (const direction of ['center', 'n', 'se', 'nw']) same({ columns: 4, rows: 3, lattice, direction } as object);
  });

  it('fits them in cells of a size of their own as a Clone does', () => {
    for (const cellFit of ['contain', 'cover', 'stretch', 'none']) same({ columns: 3, rows: 2, cell: 'fixed', cellSize: [140, 60], cellFit, spacing: [1, 1] } as object);
  });

  it('fits each drawing of a Random Instance by its own box', () => {
    const shape = (id: string, width: number, height: number) => ({ kind: 'shape', id, name: id, shape: 'rectangle', visible: false, params: { width, height, fill: true, fillColor: '#ffffff' }, stack: [] });
    const all = draw('', {}, [{ kind: 'instance', id: 'any', name: 'Any', of: '', random: { targets: ['a', 'b'], seed: 3 }, stack: [{ id: 'g', type: 'clone3d', params: { mode: 'grid', columns: 4, rows: 3, flat: true, cell: 'fixed', cellSize: [80, 80], spacing: [1, 1, 1] } }] }, shape('a', 200, 100), shape('b', 20, 40)]);
    expect(all).toHaveLength(12);
    const made = boxes(all);
    for (const [, , w, h] of made) expect(Math.max(w!, h!)).toBeCloseTo(80, 3);
    expect(new Set(made.map(([, , w]) => Math.round(w!)))).toEqual(new Set([80, 40]));
  });
});

describe('a Clone 3D\'s grid in space', () => {
  it('grows from the drawing, its own cell staying put', () => {
    const [a, b] = [draw('clone3d', { columns: 3, rows: 2, layers: 1, direction: 'se' }), draw('clone3d', { columns: 1, rows: 1, layers: 1 })];
    const own = boxes(b)[0]!, first = boxes(a)[0]!;
    // (Seen turned: the copy where the drawing is stays about there.)
    expect(Math.hypot(first[0]! + first[2]! / 2 - own[0]! - own[2]! / 2, first[1]! + first[3]! / 2 - own[1]! - own[3]! / 2)).toBeLessThan(5);
  });
});

describe('copies of different sizes', () => {
  const line = { mode: 'line', count: 5, flat: true, offsetX: 1.2, lineDirection: 'both' }, clone = { mode: 'linear', count: 5, offset: [1.2, 0] };
  it('a flat line with steps, or even gaps, is as a Clone\'s', () => {
    for (const steps of [{ scaleStep: 0.8 }, { rotateStep: 25, scaleStep: 1.2 }, { scaleStep: 0.7, even: true }]) alike(draw('clone3d', { ...line, ...steps }), draw('clone', { ...clone, ...steps }));
  });

  it('Scale min and max size each at random, the same each time, and Pivot is the point that stays', () => {
    const params = { mode: 'grid', columns: 5, rows: 4, flat: true, scaleMin: 0.5, scaleMax: 1.5, spacing: [2, 2, 2] }, all = boxes(draw('clone3d', params)), plain = boxes(draw('clone3d', { ...params, scaleMin: 1, scaleMax: 1 }));
    const widths = all.map((b) => b[2]! / plain[0]![2]!);
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(0.5 - 1e-6);
    expect(Math.max(...widths)).toBeLessThanOrEqual(1.5 + 1e-6);
    expect(new Set(widths.map((w) => w.toFixed(4))).size).toBe(20);
    expect(boxes(draw('clone3d', params))).toEqual(all);
    // (On their feet: every copy of a row as low as it was.)
    const lows = (pivot: number[]) => new Set(draw('clone3d', { ...params, pivot }).map((s) => { const [b] = boxes([s]); return (b![1]! + b![3]!).toFixed(2); }));
    expect(lows([0.5, 1]).size).toBe(4);
    expect(lows([0.5, 0.5]).size).toBe(20);
  });

  it('Position jitter moves them, and copies that point out keep their foot where it was whatever their size', () => {
    const grid = { mode: 'grid', columns: 3, rows: 3, flat: true, spacing: [2, 2, 2] };
    const [a, b] = [draw('clone3d', grid), draw('clone3d', { ...grid, jitter: [0.2, 0.2, 0.2] })].map((all) => all.map((s) => boxes([s])[0]!));
    const far = a!.map((box, i) => Math.hypot(box[0]! - b![i]![0]!, box[1]! - b![i]![1]!));
    expect(Math.max(...far)).toBeGreaterThan(5);
    expect(Math.max(...far)).toBeLessThan(0.2 * 100 * Math.SQRT2);
    const rays = draw('clone3d', { mode: 'radial', count: 1, radius: 2, flat: true, align: 'point', scaleMin: 0.5, scaleMax: 0.5 }), whole = draw('clone3d', { mode: 'radial', count: 1, radius: 2, flat: true, align: 'point' });
    const [r, w] = [boxes(rays)[0]!, boxes(whole)[0]!];
    expect(r[1]! + r[3]!).toBeCloseTo(w[1]! + w[3]!, 3);
    expect(r[3]!).toBeCloseTo(w[3]! / 2, 3);
  });
});

describe('rings, and grids with holes or large copies', () => {
  const ring = { mode: 'radial', flat: true, count: 6, rings: 3, radius: 1.5, ringSpacing: 1.1, ringAdd: 4 };
  const colours = (type: string, params: object) => createEngine(builtins).evaluateDocument({
    version: 1, document: { width: 800, height: 600 },
    objects: [{ kind: 'shape', id: 'dot', name: 'Dot', shape: 'ellipse', params: { width: 50, height: 50, fill: true, fillColor: '#ffffff' }, stack: [
      { id: 'c', type, params }, { id: 'e', type: 'each', params: {}, children: [{ id: 'k', type: 'color', params: { mode: 'palette', palette: ['#111111', '#222222', '#333333'], paletteMode: 'index', index: { $expr: 'element.ring - 1', fallback: 0 } } }] },
    ] }],
  } as unknown as SceneV1).geometry.shapes.map((s) => s.style.fill);

  it('rings one round another, Per ring more in each, as a Clone\'s that starts at the top', () => {
    const all = draw('clone3d', ring);
    expect(all).toHaveLength(6 + 10 + 14);
    alike(all, draw('clone', { mode: 'radial', count: 6, rings: 3, radius: 1.5, ringSpacing: 1.1, ringAdd: 4, startAngle: -90 }));
  });

  it('each copy knows its ring, and Count may read this.ring', () => {
    const count = (fills: (string | undefined)[]) => ['#111111', '#222222', '#333333'].map((c) => fills.filter((f) => f === c).length);
    expect(count(colours('clone3d', ring))).toEqual([6, 10, 14]);
    expect(count(colours('clone3d', { ...ring, ringAdd: 0, count: { $expr: '3 + 2 * this.ring', fallback: 5 } }))).toEqual([5, 7, 9]);
  });

  it('keeps the same share of cells as a Clone does, and none at 0', () => {
    for (const fill of [{ fill: 0.5 }, { fill: 0.6, fillDirection: 1, fillAngle: 90, fillSeed: 4 }]) same({ columns: 6, rows: 5, ...fill } as object);
    expect(draw('clone3d', { columns: 3, fill: 0 })).toHaveLength(0);
    expect(draw('clone3d', { columns: 4, rows: 4, layers: 4, fill: 0.5 })).toHaveLength(32);
  });

  it('packs large copies in the cells a Clone does', () => {
    const square = (type: string, params: object) => draw('', {}, [{ kind: 'shape', id: 'r', name: 'R', shape: 'rectangle', params: { width: 60, height: 60, fill: true, fillColor: '#fff' }, stack: [{ id: 'g', type, params: { mode: 'grid', columns: 6, rows: 5, packLarge: '2x2', largeRatio: 0.3, gap: 8, gridSeed: 3, ...params } }] }]);
    alike(square('clone3d', { flat: true }), square('clone', {}));
  });
});

describe('on another object', () => {
  const on = (type: string, params: object, targetStack: object[] = [], source = { width: 14, height: 30 }) => draw('', {}, [
    { kind: 'shape', id: 'r', name: 'R', shape: 'rectangle', transform: { x: 40, y: -20 }, params: { ...source, fill: true, fillColor: '#ffffff' }, stack: [{ id: 'c', type, params: { mode: 'object', target: 'star', count: 24, ...params } }] },
    { kind: 'shape', id: 'star', name: 'Star', shape: 'star', visible: false, transform: { x: -30, y: 10 }, params: { radius: 180, fill: true, fillColor: '#ffffff' }, stack: targetStack },
  ]);
  const both = (params: object, own: object = {}, clone: object = {}, stack: object[] = []) => { const all = on('clone3d', { flat: true, ...params, ...own }, stack); expect(all.length).toBeGreaterThan(3); alike(all, on('clone', { ...params, ...clone }, stack)); };

  it('along its outline, turned with it or not, and on its vertices, as a Clone', () => {
    both({ place: 'contour' }, { align: 'face' }, { align: true });
    both({ place: 'contour', pivot: [0.5, 1] }, { align: 'none' }, { align: false });
    both({ place: 'vertices' });
  });

  it('inside it, fitted, or one per piece, as a Clone', () => {
    both({ place: 'inside' }, { placeSeed: 5 }, { seed: 5 });
    both({ place: 'inside', fit: true, orient: 'random', margin: 4 });
    const cut = [{ id: 'cut', type: 'partition', params: { pieces: 9 } }];
    for (const anchor of ['center', 'edge']) both({ place: 'inside', perPiece: true, fit: true, anchor, margin: 3 }, {}, {}, cut);
  });

  it('Point stands each on its foot on the outline, a flat line along itself', () => {
    const upright = on('clone3d', { flat: true, place: 'contour', align: 'point' }), clone = on('clone', { place: 'contour', align: true, pivot: [0.5, 1] });
    alike(upright, clone);
    expect(on('clone3d', { place: 'contour', align: 'point', target: '' })).toHaveLength(1);
  });

  it('follows the object as it moves', () => {
    const engine = createEngine(builtins), at = (x: number) => engine.evaluateDocument({ version: 1, document: { width: 800, height: 600 }, objects: [
      { kind: 'shape', id: 'b', name: 'B', shape: 'cube', params: { size: 20, fill: true, fillColor: '#ffffff' }, stack: [{ id: 'c', type: 'clone3d', params: { mode: 'object', target: 'ring', place: 'contour', count: 12 } }] },
      { kind: 'shape', id: 'ring', name: 'Ring', shape: 'ellipse', visible: false, transform: { x, y: 0 }, params: { width: 200, height: 200, fill: true, fillColor: '#ffffff' }, stack: [] },
    ] } as unknown as SceneV1).geometry;
    const [a, b] = [bounds(at(0)), bounds(at(60))];
    expect(b.x - a.x).toBeGreaterThan(40);
  });
});
