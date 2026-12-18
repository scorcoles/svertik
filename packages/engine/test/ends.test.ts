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

  it('Shape › Object puts another object at the end, its longest side Size px, its right side the way the path goes out', () => {
    const at = (turn: boolean) => createEngine(builtins).evaluateDocument({ version: 1, objects: [
      { kind: 'shape', id: 'tip', name: 'Tip', visible: false, shape: 'rectangle', params: { width: 40, height: 20, fillColor: '#ff0000' }, stack: [] },
      { kind: 'shape', id: 'l', name: 'L', shape: 'line', params: { length: 100, angle: 90 }, stack: [{ id: 'e', type: 'ends', params: { shape: 'object', target: 'tip', size: 10, turn } }] },
    ] } as never).geometry.shapes;
    const box = (turn: boolean) => { const shapes = at(turn); expect(shapes).toHaveLength(2); return bounds({ viewBox: [0, 0, 1, 1], shapes: [shapes[1]!] }); };
    // The line goes down: the tip lies along it when turned, and stays as drawn when not.
    const turned = box(true), still = box(false);
    expect([turned.width, turned.height]).toEqual([expect.closeTo(5, 4), expect.closeTo(10, 4)]);
    expect([still.width, still.height]).toEqual([expect.closeTo(10, 4), expect.closeTo(5, 4)]);
    expect(turned.y + turned.height / 2).toBeCloseTo(50, 4);
    expect(at(true)[1]!.style.fill).toBe('#ff0000');
  });

  it('a line lying flat points out of a Clone 3D sphere, every copy from the middle', () => {
    const lines3d = createEngine(builtins).evaluateDocument({ version: 1, objects: [
      { kind: 'shape', id: 'l', name: 'L', shape: 'line', params: { length: 100 }, stack: [{ id: 'c', type: 'clone3d', params: { mode: 'sphere', count: 30, radius: 0, align: 'point' } }] },
    ] } as never).geometry.shapes;
    expect(lines3d).toHaveLength(30);
    for (const line of lines3d) expect(Math.hypot(...line.subpaths[0]!.start)).toBeLessThan(1e-6);
  });
});
