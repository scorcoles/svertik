import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, sampleScene, validateScene, type SceneV1 } from '../src';

const line = '<svg viewBox="-80 -80 160 160"><path d="M-80 0H80" fill="none" stroke="#111111" stroke-width="2"/></svg>';
const square = '<svg viewBox="-40 -40 80 80"><rect x="-40" y="-40" width="80" height="80" fill="#09fdd1"/></svg>';
const fall = { id: 'g', type: 'gravity', params: { time: 1.5, gravity: 1, floor: [0.5, 20] } };
const soft = { id: 's', type: 'softbody', params: { stiffness: 0.8, bending: 0.05 } };

describe('Pin', () => {
  it('only adds metadata, carried with the shape', () => {
    const engine = createEngine(builtins);
    const original = engine.evaluateStack({ source: square, stack: [] });
    const pinned = engine.evaluateStack({ source: square, stack: [{ id: 'p', type: 'pin', params: { points: [[0, 0]], radius: 0.05 } }] });
    expect(pinned.shapes[0]!.subpaths).toEqual(original.shapes[0]!.subpaths);
    expect(pinned.shapes[0]!.pins).toEqual([{ strength: 1, centres: [[-40, -40]], radius: 4 }]);
  });

  it('holds one end of a fibre still while the rest hangs', () => {
    const geo = createEngine(builtins).evaluateStack({ source: line, stack: [soft, { id: 'p', type: 'pin', params: { points: [], ends: 'start' } }, fall] });
    const path = geo.shapes[0]!.subpaths[0]!;
    expect(path.start[0]).toBeCloseTo(-80, 6);
    expect(path.start[1]).toBeCloseTo(0, 6);
    expect(path.segs.at(-1)!.p[1]).toBeGreaterThan(60);
  });

  it('holds a rigid shape by one corner: it swings about it instead of falling', () => {
    const geo = createEngine(builtins).evaluateStack({ source: square, stack: [{ id: 'p', type: 'pin', params: { points: [[0, 0]], radius: 0.02 } }, fall] });
    const path = geo.shapes[0]!.subpaths[0]!;
    const corner = [path.start, ...path.segs.map((s) => s.p)].some((q) => Math.hypot(q[0] + 40, q[1] + 40) < 1e-6);
    expect(corner).toBe(true);
    const box = bounds(geo);
    // It turned (the box grew wider than the square), and its far corner hangs below the pin.
    expect(box.width).toBeGreaterThan(85);
    expect(box.y + box.height).toBeGreaterThan(40);
  });

  it('keeps the points it chose at the start while its Region moves away', () => {
    const scene: SceneV1 = { version: 1, animation: { duration: 2, tracks: [{ id: 't', node: 'clip', on: 'node', param: 'x', keys: [{ t: 0, value: 80, ease: 'linear' }, { t: 1, value: -80 }] }] }, objects: [
      { kind: 'shape', id: 'clip', name: 'Clip', shape: 'rectangle', params: { width: 30, height: 30, fill: true }, transform: { x: 80, y: 0 }, visible: false, stack: [] },
      { kind: 'group', id: 'world', name: 'World', stack: [{ id: 'physics', type: 'physics', params: { time: { $expr: 'scene.time', fallback: 0 }, acceleration: [0, 200] } }], children: [
        { kind: 'object', id: 'fibre', name: 'Fibre', source: line, stack: [soft, { id: 'p', type: 'pin', params: { points: [], regions: ['clip'] } }] },
      ] },
    ] };
    const engine = createEngine(builtins);
    const at = (t: number) => engine.evaluateDocument({ ...sampleScene(scene, t), at: t }).geometry.shapes.find((s) => s.node === 'fibre')!.subpaths[0]!;
    for (let f = 0; f < 30; f++) at(f / 30);
    const path = at(1);
    expect(path.segs.at(-1)!.p[0]).toBeCloseTo(80, 3);
    expect(path.segs.at(-1)!.p[1]).toBeCloseTo(0, 3);
    expect(path.start[1]).toBeGreaterThan(40);
  });

  it('pins the points inside a Region object', () => {
    const scene: SceneV1 = { version: 1, objects: [
      { kind: 'shape', id: 'clip', name: 'Clip', shape: 'rectangle', params: { width: 30, height: 30, fill: true }, transform: { x: 80, y: 0 }, visible: false, stack: [] },
      { kind: 'object', id: 'fibre', name: 'Fibre', source: line, stack: [soft, { id: 'p', type: 'pin', params: { points: [], regions: ['clip'] } }, fall] },
    ] };
    expect(validateScene(scene).errors).toEqual([]);
    const geo = createEngine(builtins).evaluateDocument(scene).geometry;
    const path = geo.shapes.find((s) => s.node === 'fibre')!.subpaths[0]!;
    const end = path.segs.at(-1)!.p;
    expect(end[0]).toBeCloseTo(80, 4);
    expect(end[1]).toBeCloseTo(0, 4);
    expect(path.start[1]).toBeGreaterThan(60);
  });

  it('with Strength under 1 the point sags towards its anchor on a spring', () => {
    const hard = createEngine(builtins).evaluateStack({ source: line, stack: [soft, { id: 'p', type: 'pin', params: { points: [], ends: 'both' } }, fall] });
    const springy = createEngine(builtins).evaluateStack({ source: line, stack: [soft, { id: 'p', type: 'pin', params: { points: [], ends: 'both', strength: 0.3 } }, fall] });
    const a = hard.shapes[0]!.subpaths[0]!.start, b = springy.shapes[0]!.subpaths[0]!.start;
    expect(a[1]).toBeCloseTo(0, 6);
    expect(b[1]).toBeGreaterThan(1);
    // A spring, not a release: it stays near its anchor.
    expect(b[1]).toBeLessThan(60);
  });

  it('in a Physics group, a Scene pin stays put while its object is animated', () => {
    const scene: SceneV1 = { version: 1, animation: { duration: 2, tracks: [{ id: 't', node: 'fibre', on: 'node', param: 'x', keys: [{ t: 0, value: 0 }, { t: 1, value: 100 }] }] }, objects: [
      { kind: 'group', id: 'world', name: 'World', stack: [{ id: 'physics', type: 'physics', params: { time: { $expr: 'scene.time', fallback: 0 }, acceleration: [0, 200] } }], children: [
        { kind: 'object', id: 'fibre', name: 'Fibre', source: line, stack: [soft, { id: 'p', type: 'pin', params: { points: [], ends: 'start' } }] },
      ] },
    ] };
    const engine = createEngine(builtins);
    const at = (t: number) => engine.evaluateDocument({ ...sampleScene(scene, t), at: t }).geometry.shapes.find((s) => s.node === 'fibre')!.subpaths[0]!;
    for (let f = 0; f < 30; f++) at(f / 30);
    const path = at(1);
    expect(path.start[0]).toBeCloseTo(-80, 3);
    expect(path.start[1]).toBeCloseTo(0, 3);
    // The rest went with the object and hangs from the pin.
    expect(path.segs.at(-1)!.p[1]).toBeGreaterThan(20);
  });

  it('in a Physics group, an Object pin moves as far as its animated target', () => {
    const scene: SceneV1 = { version: 1, animation: { duration: 2, tracks: [{ id: 't', node: 'hook', on: 'node', param: 'x', keys: [{ t: 0, value: -50, ease: 'linear' }, { t: 1, value: 50 }] }] }, objects: [
      { kind: 'shape', id: 'hook', name: 'Hook', shape: 'ellipse', params: { width: 10, height: 10, fill: true }, transform: { x: -50, y: -60 }, stack: [] },
      { kind: 'group', id: 'world', name: 'World', stack: [{ id: 'physics', type: 'physics', params: { time: { $expr: 'scene.time', fallback: 0 }, acceleration: [0, 200] } }], children: [
        { kind: 'object', id: 'fibre', name: 'Fibre', source: line, stack: [soft, { id: 'p', type: 'pin', params: { points: [], ends: 'start', anchor: 'object', to: 'hook' } }] },
      ] },
    ] };
    expect(validateScene(scene).errors).toEqual([]);
    const engine = createEngine(builtins);
    const at = (t: number) => engine.evaluateDocument({ ...sampleScene(scene, t), at: t }).geometry.shapes.find((s) => s.node === 'fibre')!.subpaths[0]!;
    for (let f = 0; f < 15; f++) at(f / 30);
    // The hook went from -50 to 0: the start, from -80 to -30, at its height.
    const half = at(0.5).start;
    expect(half[0]).toBeCloseTo(-30, 2);
    expect(half[1]).toBeCloseTo(0, 2);
  });

  it('holds several points with one Pin: two corners keep a rigid square still', () => {
    const geo = createEngine(builtins).evaluateStack({ source: square, stack: [{ id: 'p', type: 'pin', params: { points: [[0, 0], [1, 0]], radius: 0.02 } }, fall] });
    const box = bounds(geo);
    expect(box.x).toBeCloseTo(-40, 3);
    expect(box.y).toBeCloseTo(-40, 3);
    expect(box.width).toBeCloseTo(80, 3);
    expect(box.height).toBeCloseTo(80, 3);
  });

  it('adds up Points, Regions and Path ends', () => {
    const scene: SceneV1 = { version: 1, objects: [
      { kind: 'shape', id: 'clip', name: 'Clip', shape: 'rectangle', params: { width: 30, height: 30, fill: true }, transform: { x: 80, y: 0 }, visible: false, stack: [] },
      { kind: 'object', id: 'fibre', name: 'Fibre', source: line, stack: [soft, { id: 'p', type: 'pin', params: { points: [[0.5, 0.5]], radius: 0.01, regions: ['clip'], ends: 'start' } }, fall] },
    ] };
    expect(validateScene(scene).errors).toEqual([]);
    const path = createEngine(builtins).evaluateDocument(scene).geometry.shapes.find((s) => s.node === 'fibre')!.subpaths[0]!;
    const all = [path.start, ...path.segs.map((s) => s.p)];
    for (const x of [-80, 0, 80]) expect(all.some((q) => Math.abs(q[0] - x) < 1e-3 && Math.abs(q[1]) < 1e-3)).toBe(true);
    // Between them it hangs.
    expect(Math.max(...all.map((q) => q[1]))).toBeGreaterThan(3);
  });

  it('validates its Points list', () => {
    const scene = (points: unknown): SceneV1 => ({ version: 1, objects: [{ kind: 'object', id: 'o', name: 'O', source: line, stack: [{ id: 'p', type: 'pin', params: { points } as never }] }] });
    expect(validateScene(scene([[0, 0], [1, 1]])).errors).toEqual([]);
    expect(validateScene(scene([[0]])).errors.length).toBe(1);
  });
  it('holds rigid shapes fixed until each Pin lets go, then they fall from that moment (Each › Pin, no particles)', () => {
    const box = (id: string, x: number, release: number) => ({ kind: 'shape', id, name: id, shape: 'rectangle', params: { width: 40, height: 40, fill: true }, transform: { x, y: 0 }, stack: [
      { id: `${id}-pin`, type: 'pin', params: { points: [[0.25, 0.5], [0.75, 0.5]], radius: 0.05, strength: { $expr: `1 - step(${release}, scene.time)`, fallback: 1 } } },
    ] });
    const scene = { version: 1, objects: [{ kind: 'group', id: 'g', name: 'G', stack: [{ id: 'fall', type: 'gravity', params: { time: { $expr: 'scene.time', fallback: 0 }, floorAt: 'object', floor: [0.5, 30] } }],
      children: [box('early', -60, 0.5), box('late', 60, 1.5)] }] } as unknown as SceneV1;
    const e = createEngine(builtins);
    const y = (t: number, node: string) => { const shapes = e.evaluateDocument({ ...sampleScene(scene, t), at: t } as SceneV1).geometry.shapes.filter((x) => x.node === node); const ys = shapes.flatMap((x) => x.subpaths.flatMap((sp) => [sp.start[1]])); return Math.min(...ys); };
    const track: Record<number, [number, number]> = {};
    for (let f = 0; f <= 60; f++) { const t = f / 30; track[f] = [y(t, 'early'), y(t, 'late')]; }
    // Before 0.5 s both are still; at 1 s the early one has fallen and the late one hasn't; by 2 s both have.
    expect(track[12]![0]).toBeCloseTo(track[0]![0], 3);
    expect(track[30]![0]).toBeGreaterThan(track[0]![0] + 5);
    expect(track[30]![1]).toBeCloseTo(track[0]![1], 3);
    expect(track[60]![1]).toBeGreaterThan(track[0]![1] + 5);
  });
});
