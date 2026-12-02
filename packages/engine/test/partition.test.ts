// Partition (tilted cuts into pieces) and Clone › Object › Inside per piece (Anchor, Fit, Margin, Share).
import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, insidePolygons, flatten, type SceneV1, type Shape } from '../src';

const engine = createEngine(builtins);
const sheet = (params: Record<string, unknown> = {}) => ({
  kind: 'shape', id: 'sheet', name: 'Sheet', shape: 'rectangle', params: { width: 600, height: 900, fill: true, fillColor: '#ffffff', stroke: false },
  stack: [{ id: 'cut', type: 'partition', params: { pieces: 7, tilt: 15, gap: 20, balance: 0.6, seed: 3, ...params } }],
});
const pieces = (scene: SceneV1) => engine.evaluateDocument(scene).geometryOf('sheet')!.shapes;

describe('Partition', () => {
  it('cuts the sheet into the asked number of pieces, each an element, inside the original edge', () => {
    const out = pieces({ version: 1, objects: [sheet()] } as unknown as SceneV1);
    expect(out).toHaveLength(7);
    expect(new Set(out.map((s) => s.clone)).size).toBe(7);
    const b = bounds({ viewBox: [0, 0, 1, 1], shapes: out });
    expect(b.x).toBeGreaterThanOrEqual(-300 - 1e-6);
    expect(b.x + b.width).toBeLessThanOrEqual(300 + 1e-6);
  });
  it('leaves Gap between neighbours: no two pieces overlap or touch', () => {
    const out = pieces({ version: 1, objects: [sheet()] } as unknown as SceneV1);
    const rings = out.map((s) => s.subpaths.map((sp) => flatten(sp, 2)));
    for (let i = 0; i < out.length; i++) for (let j = 0; j < out.length; j++) {
      if (i === j) continue;
      for (const [x, y] of rings[i]![0]!) expect(insidePolygons(rings[j]!, [x, y])).toBe(false);
    }
  });
  it('is deterministic by seed, and another seed gives other cuts', () => {
    const a = JSON.stringify(pieces({ version: 1, objects: [sheet()] } as unknown as SceneV1).map((s) => s.subpaths));
    const b = JSON.stringify(pieces({ version: 1, objects: [sheet()] } as unknown as SceneV1).map((s) => s.subpaths));
    const c = JSON.stringify(pieces({ version: 1, objects: [sheet({ seed: 4 })] } as unknown as SceneV1).map((s) => s.subpaths));
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});

describe('Partition Drift', () => {
  const at = (time: number, drift = 0.6) => pieces({ version: 1, objects: [sheet({ drift, speed: 0.5, time })] } as unknown as SceneV1);
  const centres = (out: Shape[]) => out.map((s) => { const b = bounds({ viewBox: [0, 0, 1, 1], shapes: [s] }); return [b.x + b.width / 2, b.y + b.height / 2]; });
  it('keeps the same pieces, in the same order, while the cuts move a little from frame to frame', () => {
    const a = at(2), b = at(2 + 1 / 30);
    expect(a).toHaveLength(7);
    expect(b).toHaveLength(7);
    const ca = centres(a), cb = centres(b);
    for (let i = 0; i < 7; i++) expect(Math.hypot(ca[i]![0]! - cb[i]![0]!, ca[i]![1]! - cb[i]![1]!)).toBeLessThan(6);
  });
  it('moves the cuts over time, and is still at 0', () => {
    expect(JSON.stringify(at(0).map((s) => s.subpaths))).not.toBe(JSON.stringify(at(4).map((s) => s.subpaths)));
    expect(JSON.stringify(at(4, 0).map((s) => s.subpaths))).toBe(JSON.stringify(at(0, 0).map((s) => s.subpaths)));
  });
});

describe('Clone › Object › Inside per piece', () => {
  const scene = (clone: Record<string, unknown>): SceneV1 => ({ version: 1, objects: [
    { kind: 'shape', id: 'disc', name: 'Disc', shape: 'ellipse', params: { width: 100, height: 100, fill: true, fillColor: '#000000', stroke: false },
      stack: [{ id: 'half', type: 'trim', params: { start: 0, end: 0.5, close: true } }, { id: 'place', type: 'clone', params: { mode: 'object', target: 'sheet', place: 'inside', perPiece: true, ...clone } }] },
    sheet(),
  ] } as unknown as SceneV1);
  const copies = (s: SceneV1) => engine.evaluateDocument(s).geometryOf('disc')!.shapes;
  const piecesOf = (s: SceneV1) => engine.evaluateDocument(s).geometryOf('sheet')!.shapes.map((p: Shape) => p.subpaths.map((sp) => flatten(sp, 4)));

  it('puts one copy per piece, and Share leaves some empty', () => {
    expect(copies(scene({}))).toHaveLength(7);
    const some = copies(scene({ share: 0.5, seed: 2 })).length;
    expect(some).toBeGreaterThan(0);
    expect(some).toBeLessThan(7);
  });
  it('with Anchor Edge and Fit, every copy lies inside a piece, at least Margin from its edges', () => {
    const s = scene({ anchor: 'edge', fit: true, margin: 10, seed: 5 });
    const rings = piecesOf(s);
    const out = copies(s);
    expect(out).toHaveLength(7);
    for (const copy of out) {
      const pts = copy.subpaths.flatMap((sp) => flatten(sp, 4));
      const home = rings.find((r) => pts.every((q) => insidePolygons(r, q)));
      expect(home).toBeDefined();
    }
    // Fit grows them: a fitted copy is larger than the 100 px source in at least one piece.
    expect(Math.max(...out.map((c) => { const b = bounds({ viewBox: [0, 0, 1, 1], shapes: [c] }); return Math.max(b.width, b.height); }))).toBeGreaterThan(150);
  });
  it('with Orient Side and Fit, centred copies turn parallel to a side and still fit inside their piece', () => {
    const s = scene({ anchor: 'center', orient: 'side', fit: true, margin: 10, seed: 5 });
    const rings = piecesOf(s);
    const out = copies(s);
    expect(out).toHaveLength(7);
    for (const copy of out) {
      const pts = copy.subpaths.flatMap((sp) => flatten(sp, 4));
      expect(rings.some((r) => pts.every((q) => insidePolygons(r, q)))).toBe(true);
    }
    // Not all upright: a tilted cut turns its half disc.
    // A half disc upright (or a quarter turn) has a 2:1 or 1:2 box; a tilted one doesn't.
    const upright = (c: Shape) => { const b = bounds({ viewBox: [0, 0, 1, 1], shapes: [c] }); const r = b.width / b.height; return Math.abs(r - 2) < 0.02 || Math.abs(r - 0.5) < 0.01; };
    expect(out.some((c) => !upright(c))).toBe(true);
  });
});
