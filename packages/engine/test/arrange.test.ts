import { describe, expect, it } from 'vitest';
import { builtins, createEngine, validateScene, type SceneV1 } from '../src';

// A row of four squares (x = -300 … 300) and, hidden, a column of copies of a bigger square (y = -300 … 300).
const row = (stack: unknown[]) => ({
  kind: 'shape', id: 'row', name: 'Row', shape: 'rectangle', params: { width: 20, height: 20, fill: true, stroke: false },
  stack: [{ id: 'c', type: 'clone', params: { mode: 'linear', count: 4, offset: [10, 0] } }, ...stack],
});
const column = (count: number) => ({
  kind: 'shape', id: 'col', name: 'Column', shape: 'rectangle', visible: false, params: { width: 40, height: 40, fill: true, stroke: false },
  stack: [{ id: 'k', type: 'clone', params: { mode: 'linear', count, offset: [0, 5] } }],
});
const scene = (stack: unknown[], count = 4): SceneV1 => ({ version: 1, objects: [row(stack), column(count)] } as unknown as SceneV1);
/** Centre and width of every shape drawn, in paint order. */
const drawn = (s: SceneV1) => {
  expect(validateScene(s).errors).toEqual([]);
  return [...createEngine(builtins).toSVG(s).matchAll(/ d="([^"]+)"/g)].map((m) => {
    const n = (m[1]!.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
    const xs = n.filter((_, i) => i % 2 === 0), ys = n.filter((_, i) => i % 2 === 1);
    const r = (v: number) => Math.round(v) + 0;
    return { x: r((Math.min(...xs) + Math.max(...xs)) / 2), y: r((Math.min(...ys) + Math.max(...ys)) / 2), w: r(Math.max(...xs) - Math.min(...xs)) };
  });
};
const arrange = (params: Record<string, unknown> = {}) => ({ id: 'a', type: 'arrange', params: { target: 'col', ...params } });

describe('Arrange', () => {
  it('moves each element to its counterpart in the other object, by its order', () => {
    expect(drawn(scene([])).map((c) => [c.x, c.y, c.w])).toEqual([[-300, 0, 20], [-100, 0, 20], [100, 0, 20], [300, 0, 20]]);
    expect(drawn(scene([arrange({ amount: 1 })])).map((c) => [c.x, c.y, c.w])).toEqual([[0, -300, 40], [0, -100, 40], [0, 100, 40], [0, 300, 40]]);
    expect(drawn(scene([arrange({ amount: 0.5 })])).map((c) => [c.x, c.y, c.w])).toEqual([[-150, -150, 30], [-50, -50, 30], [50, 50, 30], [150, 150, 30]]);
    expect(drawn(scene([arrange({ amount: 1, resize: false })])).map((c) => c.w)).toEqual([20, 20, 20, 20]);
  });

  it('spare elements shrink away, and the other object\'s spare ones grow in', () => {
    // Two there: the last two here shrink where they are.
    const fewer = drawn(scene([arrange({ amount: 0.5 })], 2));
    expect(fewer.slice(2).map((c) => [c.x, c.y, c.w])).toEqual([[100, 0, 10], [300, 0, 10]]);
    // Six there: two more grow in at their places.
    const more = drawn(scene([arrange({ amount: 0.5 })], 6));
    expect(more.length).toBe(6);
    expect(more.slice(4).map((c) => c.w)).toEqual([20, 20]);
  });

  it('nested in a Stagger, each element still goes to its own counterpart', () => {
    const s = scene([{ id: 's', type: 'stagger', params: { progress: 1, direction: 'out', stagger: 0 }, children: [arrange({ amount: 1 })] }]);
    expect(drawn(s).map((c) => [c.x, c.y])).toEqual([[0, -300], [0, -100], [0, 100], [0, 300]]);
  });
});
