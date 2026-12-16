import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '../src';

const web = (params: Record<string, unknown>, shape = 'ellipse', size: Record<string, unknown> = { width: 200, height: 200 }) =>
  createEngine(builtins).evaluateDocument({ version: 1, objects: [{ kind: 'shape', id: 'o', name: 'O', shape, params: { ...size, fill: true, fillColor: '#ff0000' }, stack: [{ id: 'w', type: 'spiderweb', params }] }] } as unknown as SceneV1).geometry.shapes;

describe('spiderweb', () => {
  it('Orb: the spokes, the frame and the spiral, each thread an open line in the figure\'s colour', () => {
    const shapes = web({ spokes: 12, turns: 5, irregularity: 0, sag: 0 });
    expect(shapes.every((s) => s.style.fill === 'none' && s.style.stroke === '#ff0000' && s.subpaths.every((sp) => !sp.closed))).toBe(true);
    const spokes = shapes.filter((s) => Math.hypot(...(s.subpaths[0]!.start as [number, number])) < 0.1);
    expect(spokes).toHaveLength(12);
    for (const s of spokes) expect(Math.hypot(...(s.subpaths[0]!.segs[0]!.p as [number, number]))).toBeCloseTo(100, 0);
    expect(shapes.length).toBeGreaterThanOrEqual(12 + 12 * 5 + 12);
    expect(shapes.length).toBeLessThan(12 + 12 * 7 + 12);
  });
  it('Orb: follows a bent, pointed figure to its tips, with no thread ending on nothing', () => {
    // A crescent: the centre of its box is out of it, and its tips are out of sight of any one point.
    const outer = Array.from({ length: 41 }, (_, i) => { const a = Math.PI * (0.1 + 1.8 * i / 40); return [100 * Math.cos(a), 100 * Math.sin(a)]; });
    const inner = Array.from({ length: 39 }, (_, i) => { const t = (39 - i) / 40, a = Math.PI * (0.1 + 1.8 * t), r = 100 - 50 * Math.sin(Math.PI * t); return [r * Math.cos(a), r * Math.sin(a)]; });
    const points = [...outer, ...inner].map((q) => q.map((v) => +v.toFixed(3)));
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-100 -100 200 200"><path fill="#f00" d="M${points.map((q) => q.join(' ')).join('L')}Z"/></svg>`;
    const shapes = createEngine(builtins).evaluateDocument({ version: 1, objects: [{ kind: 'object', id: 'o', name: 'O', source: svg, stack: [{ id: 'w', type: 'spiderweb', params: { sag: 0.1 } }] }] } as unknown as SceneV1).geometry.shapes;
    const lines = shapes.flatMap((s) => s.subpaths.map((sp) => [sp.start, ...sp.segs.flatMap((g, i) => {
      const a = i ? sp.segs[i - 1]!.p : sp.start;
      return Array.from({ length: 12 }, (_, k) => { const t = (k + 1) / 12, u = 1 - t; return [0, 1].map((c) => u ** 3 * a[c]! + 3 * u * u * t * g.c1[c]! + 3 * u * t * t * g.c2[c]! + t ** 3 * g.p[c]!); });
    })] as [number, number][]));
    const flat = lines.flat(), w = (i: number) => Math.max(...flat.map((q) => q[i]!)) - Math.min(...flat.map((q) => q[i]!));
    const extent = (i: number) => Math.max(...points.map((q) => q[i]!)) - Math.min(...points.map((q) => q[i]!));
    for (const i of [0, 1]) expect(w(i) / extent(i)).toBeGreaterThan(0.95);
    const off = (p: [number, number], line: [number, number][]) => Math.min(...line.slice(1).map((b, i) => {
      const a = line[i]!, dx = b[0] - a[0], dy = b[1] - a[1], own = dx * dx + dy * dy, t = own ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / own)) : 0;
      return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]);
    }));
    const loose = lines.flatMap((line, i) => [line[0]!, line[line.length - 1]!].filter((p) => Math.min(...lines.filter((_, j) => j !== i).map((other) => off(p, other))) > 1.5));
    expect(loose).toEqual([]);
  });
  it('keeps every thread inside the figure, over no hole', () => {
    for (const params of [{ web: 'orb', irregularity: 1 }, { web: 'tangle', sag: 0.4, irregularity: 1 }]) {
      const ring = web(params, 'donut', { radius: 100, innerRadius: 50 });
      expect(ring.length).toBeGreaterThan(20);
      for (const s of ring) for (const sp of s.subpaths) for (const [x, y] of [sp.start, ...sp.segs.map((g) => g.p)]) {
        expect(Math.hypot(x, y)).toBeLessThan(100.5);
        expect(Math.hypot(x, y)).toBeGreaterThan(48.5);
      }
    }
  });
  it('is the same for the same seed, another for another', () => {
    const at = (seed: number) => JSON.stringify(web({ web: 'tangle', threads: 30, seed }).map((s) => s.subpaths));
    expect(at(1)).toBe(at(1));
    expect(at(1)).not.toBe(at(2));
  });
  it('a Rope after it moves it as a net: what ended on a thread still does', () => {
    const engine = createEngine(builtins);
    const at = (stack: unknown[]) => engine.evaluateDocument({ version: 1, objects: [{ kind: 'shape', id: 'o', name: 'O', shape: 'ellipse', params: { width: 200, height: 200, fill: true, fillColor: '#ff0000' }, stack }] } as unknown as SceneV1).geometry.shapes
      .flatMap((s) => s.subpaths.map((sp) => [sp.start, ...sp.segs.map((g) => g.p)] as [number, number][]));
    const spider = { id: 'w', type: 'spiderweb', params: { spokes: 8, turns: 4 } };
    const off = (p: [number, number], lines: [number, number][][], skip: number) => Math.min(...lines.flatMap((line, j) => j === skip ? [] : line.slice(1).map((b, i) => {
      const a = line[i]!, dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]);
    })));
    const drawn = at([spider]), hung = at([spider, { id: 'r', type: 'rope', params: { time: 1.4, slack: 0.1 } }]);
    expect(hung).toHaveLength(drawn.length);
    expect(Math.max(...hung.map((line, i) => Math.abs(line[0]![1] - drawn[i]![0]![1])))).toBeGreaterThan(5);
    hung.forEach((line, i) => { for (const p of [line[0]!, line[line.length - 1]!]) expect(off(p, hung, i)).toBeLessThan(1.5); });
  });
});
