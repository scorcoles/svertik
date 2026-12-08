import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, type StackInput } from '../src';

const lines = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M0 0L100 0M0 50L100 50" stroke="#123456" stroke-opacity="0.5" fill="none"/><path d="M10 10h20v20h-20z" stroke="#000"/></svg>';
const run = (params: Record<string, unknown>, before: StackInput['stack'] = []) =>
  createEngine(builtins).evaluateStack({ source: lines, stack: [...before, { id: 'e', type: 'ends', params }] } as StackInput).shapes;

describe('ends', () => {
  it('puts a dot of the stroke colour at the end of every open path, in front of it', () => {
    const shapes = run({ size: 10 });
    // The two open paths' shape, its dots, and the closed one untouched.
    expect(shapes).toHaveLength(3);
    const dots = shapes[1]!;
    expect(dots.style).toEqual({ fill: '#123456', 'fill-opacity': '0.5' });
    expect(dots.subpaths).toHaveLength(2);
    const box = bounds({ viewBox: [0, 0, 1, 1], shapes: [{ ...dots, subpaths: [dots.subpaths[0]!] }] });
    expect(box.x + box.width / 2).toBeCloseTo(100, 6);
    expect(box.y + box.height / 2).toBeCloseTo(0, 6);
    expect(box.width).toBeCloseTo(10, 1);
  });

  it('At chooses the start or both ends, and Paint a colour of its own', () => {
    expect(run({ at: 'both' })[1]!.subpaths).toHaveLength(4);
    const start = run({ at: 'start', paint: 'color', color: '#ff0000' })[1]!;
    expect(start.style).toEqual({ fill: '#ff0000' });
    const box = bounds({ viewBox: [0, 0, 1, 1], shapes: [{ ...start, subpaths: [start.subpaths[0]!] }] });
    expect(box.x + box.width / 2).toBeCloseTo(0, 6);
  });

  it('leaves the drawing as it is with no size, and gives each Clone copy its own dots', () => {
    expect(run({ size: 0 })).toHaveLength(2);
    const copies = run({}, [{ id: 'c', type: 'clone', params: { mode: 'linear', count: 3 } }]);
    expect(copies.filter((s) => s.style.fill === '#123456').map((s) => s.clone)).toEqual([0, 1, 2]);
  });
});
