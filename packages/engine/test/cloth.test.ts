import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, sampleScene, validateScene, type SceneV1 } from '../src';

const square = '<svg viewBox="-50 -50 100 100"><rect x="-50" y="-50" width="100" height="100" fill="#09fdd1"/></svg>';
const banner = '<svg viewBox="-100 -50 200 100"><rect x="-100" y="-50" width="200" height="100" fill="#09fdd1"/><path d="M-90 0H90" fill="none" stroke="#111111" stroke-width="4"/></svg>';
const top = { id: 'pin', type: 'pin', params: { points: [[0, 0], [1, 0]], radius: 0.01 } };
const fall = (time: number) => ({ id: 'g', type: 'gravity', params: { time, gravity: 1, floor: [0.5, 30] } });

describe('Cloth', () => {
  it('only adds metadata', () => {
    const engine = createEngine(builtins);
    const geo = engine.evaluateStack({ source: square, stack: [{ id: 'c', type: 'cloth', params: { cells: 8 } }] });
    expect(geo.shapes[0]!.subpaths).toEqual(engine.evaluateStack({ source: square, stack: [] }).shapes[0]!.subpaths);
    expect(geo.shapes[0]!.cloth?.cells).toBe(8);
  });

  it('hangs from two pinned corners: the free edge drops and the top edge sags between them', () => {
    const geo = createEngine(builtins).evaluateStack({ source: square, stack: [{ id: 'c', type: 'cloth', params: {} }, top, fall(2)] });
    const pts = geo.shapes[0]!.subpaths.flatMap((sp) => [sp.start, ...sp.segs.map((s) => s.p)]);
    for (const q of pts) expect(q.every(Number.isFinite)).toBe(true);
    // Corners still there.
    for (const x of [-50, 50]) expect(pts.some((q) => Math.abs(q[0] - x) < 0.5 && Math.abs(q[1] + 50) < 0.5)).toBe(true);
    const box = bounds(geo);
    // It barely stretches: it hangs about its own height below the pins.
    expect(box.y + box.height).toBeGreaterThan(30);
    expect(box.y + box.height).toBeLessThan(80);
  });

  it('carries what is drawn on it: the stripe goes down with the sheet', () => {
    const geo = createEngine(builtins).evaluateStack({ source: banner, stack: [{ id: 'c', type: 'cloth', params: {} }, { ...top, params: { points: [[0, 0], [0, 1]], radius: 0.01 } }, fall(2)] });
    const stripe = geo.shapes.find((s) => s.style.stroke === '#111111')!;
    const end = stripe.subpaths[0]!.segs.at(-1)!.p;
    // Pinned on its left edge, the banner swings down: the stripe's far end is well below where it was.
    expect(end[1]).toBeGreaterThan(60);
  });

  it('flaps in the wind: it folds in depth, so its silhouette shrinks and changes over time', () => {
    const scene: SceneV1 = { version: 1, animation: { duration: 4, tracks: [] }, objects: [{ kind: 'group', id: 'world', name: 'World', stack: [
      { id: 'w', type: 'wind', params: { speed: 500, gust: 0.5, turbulence: 0.6, scale: 120, catch: 4 } },
      { id: 'physics', type: 'physics', params: { time: { $expr: 'scene.time', fallback: 0 }, acceleration: [0, 300] } },
    ], children: [{ kind: 'object', id: 'flag', name: 'Flag', source: banner, stack: [
      { id: 'c', type: 'cloth', params: { cells: 16 } },
      { id: 'pin', type: 'pin', params: { points: [[0, 0], [0, 1]], radius: 0.01 } },
    ] }] }] };
    expect(validateScene(scene).warnings).toEqual([]);
    const engine = createEngine(builtins);
    const widths: number[] = [];
    for (let f = 0; f <= 90; f++) {
      const geo = engine.evaluateDocument({ ...sampleScene(scene, f / 30), at: f / 30 }).geometry;
      if (f >= 45 && f % 5 === 0) widths.push(bounds(geo).width);
    }
    // Blown out to the right, not hanging down; and not frozen.
    expect(Math.max(...widths)).toBeGreaterThan(120);
    expect(Math.max(...widths) - Math.min(...widths)).toBeGreaterThan(2);
  });

  it('one sheet for the shapes it receives that touch (a striped flag); Clone copies apart are several', () => {
    const stripes: SceneV1 = { version: 1, objects: [{ kind: 'group', id: 'flag', name: 'Flag', stack: [
      { id: 'c', type: 'cloth', params: { cells: 8 } },
      { id: 'pin', type: 'pin', params: { points: [[0, 0]], radius: 0.01 } },
      { id: 'g', type: 'gravity', params: { time: 2, gravity: 1, floor: [0.5, 30] } },
    ], children: [
      { kind: 'shape', id: 'a', name: 'A', shape: 'rectangle', params: { width: 100, height: 50, fill: true }, transform: { y: -25 }, stack: [] },
      { kind: 'shape', id: 'b', name: 'B', shape: 'rectangle', params: { width: 100, height: 50, fill: true }, transform: { y: 25 }, stack: [] },
    ] }] };
    const geo = createEngine(builtins).evaluateDocument(stripes).geometry;
    // Held by one corner of the top stripe, the bottom one hangs with it instead of falling away.
    const b = bounds({ ...geo, shapes: geo.shapes.filter((s) => s.node === 'b') });
    expect(b.y + b.height).toBeLessThan(200);
    const copies = createEngine(builtins).evaluateStack({ source: square, stack: [
      { id: 'k', type: 'clone', params: { mode: 'linear', count: 2, offset: [200, 0] } },
      { id: 'c', type: 'cloth', params: { cells: 8 } },
      { id: 'g', type: 'gravity', params: { time: 0.5, gravity: 1, floor: [0.5, 30] } },
    ] });
    const xs = copies.shapes.map((s) => bounds({ ...copies, shapes: [s] }).x).sort((p, q) => p - q);
    // Two sheets, still apart (one sheet would have been stretched between them).
    expect(xs[1]! - xs[0]!).toBeGreaterThan(150);
  });

  it('warns when it is after the last simulation', () => {
    const scene: SceneV1 = { version: 1, objects: [{ kind: 'object', id: 'o', name: 'O', source: square, stack: [{ id: 'g', type: 'gravity', params: {} }, { id: 'c', type: 'cloth', params: {} }] }] };
    expect(validateScene(scene).warnings.some((w) => w.includes('Cloth is after'))).toBe(true);
  });

  it('other bodies collide with it: a box thrown at a hanging curtain pushes it instead of passing through', () => {
    const scene = (collide: boolean): SceneV1 => ({ version: 1, objects: [{ kind: 'group', id: 'room', name: 'Room', stack: [
      { id: 'physics', type: 'physics', params: { time: 1.2, collisions: collide } },
    ], children: [
      { kind: 'shape', id: 'curtain', name: 'Curtain', shape: 'rectangle', params: { width: 120, height: 200, fill: true }, stack: [
        { id: 'c', type: 'cloth', params: { cells: 12 } },
        { id: 'pin', type: 'pin', params: { points: [[0, 0], [0.5, 0], [1, 0]], radius: 0.02 } },
      ] },
      { kind: 'shape', id: 'box', name: 'Box', shape: 'rectangle', params: { width: 30, height: 30, fill: true }, transform: { x: -200, y: 40 }, stack: [
        { id: 'throw', type: 'rigidbody', params: { velocity: [400, 0] } },
      ] },
    ] }] });
    const boxX = (collide: boolean) => {
      const geo = createEngine(builtins).evaluateDocument(scene(collide)).geometry;
      return bounds({ ...geo, shapes: geo.shapes.filter((s) => s.node === 'box') }).x;
    };
    // Without contacts it flies through (to about 280); with them the curtain holds it back.
    expect(boxX(false)).toBeGreaterThan(200);
    expect(boxX(true)).toBeLessThan(boxX(false) - 100);
  });

  it('Shade is optional: off, nothing is added; on, translucent shading inside the sheet, over it', () => {
    const scene = (shade: number): SceneV1 => ({ version: 1, objects: [{ kind: 'group', id: 'world', name: 'World', stack: [
      { id: 'w', type: 'wind', params: { speed: 500, turbulence: 0.6, scale: 120, catch: 4 } },
      { id: 'physics', type: 'physics', params: { time: 1.5, acceleration: [0, 300] } },
    ], children: [{ kind: 'object', id: 'flag', name: 'Flag', source: banner, stack: [
      { id: 'c', type: 'cloth', params: { cells: 12, shade } },
      { id: 'pin', type: 'pin', params: { points: [[0, 0], [0, 1]], radius: 0.01 } },
    ] }] }] });
    const engine = createEngine(builtins);
    const plain = engine.evaluateDocument(scene(0)).geometry, shaded = engine.evaluateDocument(scene(1)).geometry;
    expect(plain.shapes.length).toBe(2);
    expect(shaded.shapes.length).toBeGreaterThan(2);
    const extra = shaded.shapes.slice(2);
    for (const s of extra) {
      expect(['#000000', '#ffffff']).toContain(s.style.fill);
      expect(Number(s.style.opacity)).toBeGreaterThan(0);
      expect(Number(s.style.opacity)).toBeLessThanOrEqual(0.6);
    }
    // Within the sheet's silhouette (its box, with a little slack for rounding).
    const sheet = bounds({ ...shaded, shapes: shaded.shapes.slice(0, 1) }), shade = bounds({ ...shaded, shapes: extra });
    expect(shade.x).toBeGreaterThanOrEqual(sheet.x - 1);
    expect(shade.x + shade.width).toBeLessThanOrEqual(sheet.x + sheet.width + 1);
  });

  it('drapes over a Solid that lies left of the origin (its volume reads the box as corners, not a size)', () => {
    const ball = '<svg viewBox="-100 -100 200 200"><circle cx="0" cy="0" r="80" fill="#111111"/></svg>';
    const scene: SceneV1 = { version: 1, animation: { duration: 2, tracks: [] }, objects: [
      { kind: 'group', id: 'world', name: 'World', stack: [
        { id: 'physics', type: 'physics', params: { time: { $expr: 'scene.time', fallback: 0 }, acceleration: [0, 600], solids: ['ball'] } },
      ], children: [{ kind: 'object', id: 'sheet', name: 'Sheet', source: square, transform: { x: -300, y: -180 }, stack: [{ id: 'c', type: 'cloth', params: { cells: 10 } }] }] },
      { kind: 'object', id: 'ball', name: 'Ball', source: ball, transform: { x: -300 }, stack: [] },
    ] };
    const engine = createEngine(builtins);
    let geo = engine.evaluateDocument({ ...sampleScene(scene, 0), at: 0 }).geometry;
    for (let f = 1; f <= 30; f++) geo = engine.evaluateDocument({ ...sampleScene(scene, f / 30), at: f / 30 }).geometry;
    const pts = geo.shapes.flatMap((s) => s.subpaths.flatMap((sp) => [sp.start, ...sp.segs.map((g) => g.p)]));
    expect(pts.length).toBeGreaterThan(0);
    for (const q of pts) expect(q.every(Number.isFinite)).toBe(true);
  });
});
