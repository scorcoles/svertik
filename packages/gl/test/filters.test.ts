import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type FilterDef, type SceneV1 } from '@svertik/engine';
import { createFilters, piecesOf, wrapOf } from '../src/filters';
import { createPainter } from '../src/painter';
import { glModifiers } from '../src/modifiers';

const box = (id: string, stack: unknown[], more: Record<string, unknown> = {}) => ({ kind: 'shape', id, name: id, shape: 'rectangle', params: { width: 100, height: 60, fill: true, fillColor: '#4d8dff' }, stack, ...more });
const scene = (objects: unknown[]): SceneV1 => ({ version: 1, document: { width: 800, height: 600 }, objects } as unknown as SceneV1);

describe('svertikGL filters', () => {
  it('the engine gives a filter chain as data, with where its Area is', () => {
    const geo = createEngine(builtins).evaluateDocument(scene([box('a', [
      { id: 'b', type: 'blur', params: { amount: 8, area: 'radial', center: [0.5, 0.5], radius: 0.4 } },
      { id: 's', type: 'shadow', params: { offset: [4, 6], blur: 10, color: '#102030', opacity: 0.4 } },
    ], { transform: { x: 50, y: 20 } })])).geometry;
    const [id] = geo.shapes[0]!.wrap!;
    const steps = geo.filters![id!]!.steps!;
    expect(steps.map((s) => s.type)).toEqual(['blur', 'shadow']);
    expect(steps[0]!.params.amount).toBe(8);
    expect(steps[0]!.size).toBeCloseTo(100);
    // The middle of the rectangle, where the object was moved to.
    const b = geo.shapes[0]!.subpaths[0]!;
    const xs = [b.start[0], ...b.segs.map((g) => g.p[0])], ys = [b.start[1], ...b.segs.map((g) => g.p[1])];
    expect(steps[0]!.center![0]).toBeCloseTo((Math.min(...xs) + Math.max(...xs)) / 2, 3);
    expect(steps[0]!.center![1]).toBeCloseTo((Math.min(...ys) + Math.max(...ys)) / 2, 3);
    expect(steps[1]!.params.offset).toEqual([4, 6]);
  });

  it('groups: filters done on the GPU count, and masks given as data', () => {
    const filters: Record<string, FilterDef> = {
      a: { markup: '', region: [0, 0, 1, 1], steps: [{ type: 'blur', params: {}, size: 1, rotation: 0 }] },
      g: { markup: '', region: [0, 0, 1, 1], steps: [{ type: 'unheard-of', params: {}, size: 1, rotation: 0 }] },
      m: { markup: '', region: [0, 0, 1, 1], kind: 'mask' },
    };
    expect(wrapOf(['m', 'a', 'g'], filters)).toEqual(['a']);
    filters.w = { markup: '', region: [0, 0, 1, 1], kind: 'mask', mask: { shapes: [], invert: false } };
    expect(wrapOf(['w', 'm', 'a'], filters)).toEqual(['w', 'a']);
    expect(wrapOf(['g'], filters)).toEqual([]);
    expect(wrapOf(undefined, filters)).toEqual([]);
  });

  it('the frame in pieces: runs of one group, groups inside groups', () => {
    const items = ['p', 'q', 'r', 's', 't', 'u'];
    const wraps = [[], ['a'], ['a', 'b'], ['a', 'b'], ['a'], ['c']];
    expect(piecesOf(items, wraps)).toEqual([
      { items: ['p'] },
      { filter: 'a', pieces: [{ items: ['q'] }, { filter: 'b', pieces: [{ items: ['r', 's'] }] }, { items: ['t'] }] },
      { filter: 'c', pieces: [{ items: ['u'] }] },
    ]);
  });

  it('every mesh says its groups; shapes of different groups are not drawn together', () => {
    const clone = { id: 'c', type: 'clone', params: { mode: 'grid', columns: 3, rows: 1 } };
    const engine = createEngine(glModifiers(builtins), { locals: true });
    const geo = engine.evaluateDocument(scene([
      box('a', [{ ...clone, id: 'c1' }, { id: 'b', type: 'blur', params: { amount: 6 } }]),
      box('n', [{ ...clone, id: 'c2' }], { transform: { y: 200 } }),
    ])).geometry;
    const painter = createPainter();
    painter.update(geo, 1);
    const wraps = painter.group.children.map((mesh) => mesh.userData.wrap as string[]);
    const blurred = geo.shapes.find((s) => s.wrap?.length)!.wrap!;
    expect(new Set(wraps.map((w) => w.join())).size).toBe(2);
    expect(wraps.filter((w) => w.length).every((w) => w.join() === blurred.join())).toBe(true);
    // In painting order each group is one run.
    expect(piecesOf(painter.group.children, wraps)).toHaveLength(2);
    painter.dispose();
  });

  it('its passes are built without a GPU', () => {
    const filters = createFilters({} as never);
    filters.dispose();
  });
});
