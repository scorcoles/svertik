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
