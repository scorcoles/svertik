import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1, type StackInput } from '../src';

// One open path: a straight horizontal line pinned at (0,0) and (100,0), with some slack drawn as a sag.
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M0 0C20 60 80 60 100 0" stroke="#000" fill="none"/></svg>';
const nodes = (time: number, extra: Record<string, unknown> = {}, source = svg) => {
  const engine = createEngine(builtins);
  const geo = engine.evaluateStack({ source, stack: [{ id: 'r', type: 'rope', params: { time, ...extra } }] } as StackInput);
  const sp = geo.shapes[0]!.subpaths[0]!;
  return [sp.start, ...sp.segs.map((s) => s.p)];
};

describe('rope', () => {
  it('keeps both ends pinned', () => {
    const pts = nodes(1.5);
    expect(pts[0]![0]).toBeCloseTo(0); expect(pts[0]![1]).toBeCloseTo(0);
    expect(pts[pts.length - 1]![0]).toBeCloseTo(100); expect(pts[pts.length - 1]![1]).toBeCloseTo(0);
  });

  it('does not stretch: links keep their rest length', () => {
    const rest = nodes(0), moved = nodes(1.5);
    const link = (p: readonly (readonly [number, number])[], i: number) => Math.hypot(p[i + 1]![0] - p[i]![0], p[i + 1]![1] - p[i]![1]);
    for (let i = 0; i < rest.length - 1; i++) expect(link(moved, i)).toBeCloseTo(link(rest, i), 0);
  });

  it('drops a slack rope drawn as a hump, and is deterministic', () => {
    const hump = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -60 100 120"><path d="M0 0C20 -80 80 -80 100 0" stroke="#000" fill="none"/></svg>';
    const start = nodes(0, {}, hump)[12]![1];
    expect(start).toBeLessThan(-30);
    // (Another drawing, so it does not share the cached chain of the one below.)
    const other = hump.replace('C20 -80 80 -80 100 0', 'C20 -80 80 -80 101 0');
    expect(nodes(1.5, { gravity: 0 }, other)[12]![1]).toBeCloseTo(nodes(0, {}, other)[12]![1], 0);
    const a = nodes(1.5, {}, hump), b = nodes(1.5, {}, hump);
    expect(a).toEqual(b);
    expect(a[12]![1]).toBeGreaterThan(start + 20);
  });

  it('Pinned › Start lets the far end fall, and Keep shape holds the strand as drawn', () => {
    // (Other drawings, so they do not share the cached chains of the tests above.)
    const line = (end: number) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -60 100 120"><path d="M0 0L${end} 0" stroke="#000" fill="none"/></svg>`;
    const hung = nodes(1.5, { pin: 'start' }, line(102));
    expect(hung[0]).toEqual([0, 0]);
    expect(hung[hung.length - 1]![1]).toBeGreaterThan(40);
    const link = (p: readonly (readonly [number, number])[], i: number) => Math.hypot(p[i + 1]![0] - p[i]![0], p[i + 1]![1] - p[i]![1]);
    for (let i = 0; i < hung.length - 1; i++) expect(link(hung, i)).toBeCloseTo(102 / (hung.length - 1), 0);
    const held = nodes(1.5, { pin: 'start', keep: 1, gravity: 0.2 }, line(103));
    expect(Math.abs(held[held.length - 1]![1])).toBeLessThan(hung[hung.length - 1]![1] / 4);
  });

  it('Slack: a straight line hangs with that much more length; Elastic: it stretches under its weight', () => {
    const line = (end: number) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -60 100 120"><path d="M0 0L${end} 0" stroke="#000" fill="none"/></svg>`;
    const length = (p: readonly (readonly [number, number])[]) => p.slice(1).reduce((sum, q, i) => sum + Math.hypot(q[0] - p[i]![0], q[1] - p[i]![1]), 0);
    const loose = nodes(3, { slack: 0.4 }, line(91));
    expect(length(loose) / 91).toBeCloseTo(1.4, 1);
    expect(loose[12]![1]).toBeGreaterThan(25);
    expect(length(nodes(3, {}, line(92))) / 92).toBeCloseTo(1, 1);
    const some = length(nodes(3, { elastic: 0.4, pin: 'start' }, line(93))) / 93, more = length(nodes(3, { elastic: 0.9, pin: 'start' }, line(94))) / 94;
    expect(some).toBeGreaterThan(1.05);
    expect(more).toBeGreaterThan(some);
  });

  it('settles a drawn hump into its rest shape before time 0', () => {
    const hump = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -60 100 120"><path d="M0 0C20 -80 80 -80 100 0" stroke="#000" fill="none"/></svg>';
    expect(nodes(0, { settle: 3 }, hump)[12]![1]).toBeGreaterThan(20);
  });

  it('keeps its state when an upstream effect hands over a new geometry object every frame', () => {
    const hump = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -60 100 120"><path d="M0 0C20 -80 80 -80 100 0" stroke="#000" fill="none"/></svg>';
    const engine = createEngine(builtins);
    const at = (time: number) => engine.evaluateStack({ source: hump, stack: [
      { id: 'c', type: 'clone', params: { mode: 'linear', count: 40, offset: [0, 0.01] } },
      { id: 'r', type: 'rope', params: { time, settle: 6, segments: 40 } },
    ] } as StackInput);
    let t0 = performance.now(); at(0); const first = performance.now() - t0;
    t0 = performance.now(); for (let i = 1; i <= 5; i++) at(i / 60); const next = (performance.now() - t0) / 5;
    expect(next).toBeLessThan(first / 4);
  });

  it('is pushed away by the pointer', () => {
    const free = nodes(0.5, { pointer: [0.5, 0.6], radius: 0 }), pushed = nodes(0.5, { pointer: [0.5, 0.5], radius: 0.25 });
    const mid = (p: readonly (readonly [number, number])[]) => p[Math.floor(p.length / 2)]!;
    expect(Math.hypot(mid(pushed)[0] - 50, mid(pushed)[1] - 50)).toBeGreaterThan(Math.hypot(mid(free)[0] - 50, mid(free)[1] - 50) - 1e-6);
  });

  it('takes the pointer in scene px when asked', () => {
    // Its own drawing (the chain is cached per drawing). Without an obstacle its middle node sits at about (51, -50).
    const hump = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -60 103 120"><path d="M0 0C20 -80 80 -80 103 0" stroke="#000" fill="none"/></svg>';
    const pts = nodes(0.5, { pointer: [51, -50], radius: 0.2, space: 'scene' }, hump);
    for (const [x, y] of pts.slice(1, -1)) expect(Math.hypot(x - 51, y + 50)).toBeGreaterThanOrEqual(19);
  });
});

describe('rope held by Pin', () => {
  const hung = (points: number[][], pin: Record<string, unknown> = {}, shape = 'ellipse', rope: Record<string, unknown> = {}) => {
    const engine = createEngine(builtins);
    const at = (time: number) => engine.evaluateDocument({ version: 1, objects: [{ kind: 'shape', id: 'o', name: 'O', shape, params: { width: 200, height: 200, length: 200, fill: true, fillColor: '#ff0000', stroke: true }, stack: [
      ...(points.length || pin.ends ? [{ id: 'p', type: 'pin', params: { points, radius: 0, ...pin } }] : []), { id: 'r', type: 'rope', params: { time, ...rope } },
    ] }] } as unknown as SceneV1).geometry.shapes[0]!;
    let shape_ = at(0);
    for (let f = 1; f <= 60; f++) shape_ = at(f / 20);
    const sp = shape_.subpaths[0]!;
    return { sp, style: shape_.style, pts: [sp.start, ...sp.segs.map((g) => g.p)] };
  };
  const near = (pts: readonly (readonly [number, number])[], x: number, y: number) => Math.min(...pts.map((q) => Math.hypot(q[0] - x, q[1] - y)));
  const low = (pts: readonly (readonly [number, number])[]) => Math.max(...pts.map((q) => q[1]));

  it('a closed path hangs whole from one point, still closed and filled; from none it stays', () => {
    expect(low(hung([]).pts)).toBeCloseTo(100, 3);
    const { sp, pts, style } = hung([[0.5, 0]]);
    expect(sp.closed).toBe(true);
    expect(style.fill).toBe('#ff0000');
    expect(near(pts, 0, -100)).toBeLessThan(0.01);
    // (The loop, folded: half its length below the point.)
    expect(low(pts)).toBeGreaterThan(180);
    expect(Math.hypot(sp.segs.at(-1)!.p[0] - sp.start[0], sp.segs.at(-1)!.p[1] - sp.start[1])).toBeLessThan(1e-6);
  });
  it('each stretch between two points is a rope of its own, and what the Radius covers stays as drawn', () => {
    const two = hung([[0, 0.5], [1, 0.5]]);
    expect(near(two.pts, -100, 0)).toBeLessThan(0.01);
    expect(near(two.pts, 100, 0)).toBeLessThan(0.01);
    expect(two.pts.every((q) => q[1] > -5)).toBe(true);
    const wide = hung([[0.5, 0]], { radius: 0.2 });
    expect(near(wide.pts, 0, -100)).toBeLessThan(0.01);
    expect(Math.abs(wide.pts.filter((q) => q[1] < -80).length)).toBeGreaterThan(2);
  });
  it('an open path hangs from its pins alone: both its ends fall from a point in the middle', () => {
    const { pts, sp } = hung([[0.5, 0.5]], {}, 'line', { damping: 3 });
    expect(sp.closed).toBe(false);
    expect(near(pts, 0, 0)).toBeLessThan(0.01);
    expect(pts[0]![1]).toBeGreaterThan(60);
    expect(pts.at(-1)![1]).toBeGreaterThan(60);
  });
});

it('goes on as its lines change: no start again, and a single frame moves little', () => {
  const engine = createEngine(builtins);
  const at = (time: number) => engine.evaluateDocument({ version: 1, objects: [{ kind: 'shape', id: 'o', name: 'O', shape: 'ellipse', params: { width: 200, height: 200, fill: true }, stack: [
    { id: 'w', type: 'wavelines', params: { time } }, { id: 'carry-r', type: 'rope', params: { time, slack: 0.1 } },
  ] }] } as unknown as SceneV1).geometry.shapes.flatMap((s) => s.subpaths);
  const middle = (subs: ReturnType<typeof at>) => subs.map((sp) => sp.segs[sp.segs.length >> 1]!.p).filter((q) => Math.abs(q[0]) < 12);
  let before = middle(at(1)), most = 0;
  for (let f = 1; f <= 60; f++) {
    const now = middle(at(1 + f / 60));
    for (const q of now) most = Math.max(most, Math.min(...before.map((o) => Math.hypot(o[0] - q[0], o[1] - q[1]))));
    before = now;
  }
  expect(most).toBeGreaterThan(0.05);
  expect(most).toBeLessThan(6);
});

it('a Wind blows it before or after it in the stack', () => {
  const engine = createEngine(builtins);
  // How far the air pushes the middle of the rope along. (Each its own length: equal ropes share their chain.)
  const push = (length: number, ...types: string[]) => {
    const { segs } = engine.evaluateDocument({ version: 1, objects: [{ kind: 'shape', id: 'l', name: 'L', shape: 'line', params: { length }, stack: types.map((type) => ({ id: `${length}-${type}`, type, params: type === 'rope' ? { time: 1, slack: 0.2 } : { time: 1 } })) }] } as unknown as SceneV1).geometry.shapes[0]!.subpaths[0]!;
    return segs[11]!.p[0];
  };
  const still = push(200, 'rope'), before = push(201, 'wind', 'rope'), after = push(202, 'rope', 'wind');
  expect(Math.abs(still)).toBeLessThan(0.5);
  expect(before).toBeGreaterThan(3);
  expect(Math.abs(after - before)).toBeLessThan(1);
});
