import { describe, expect, it, vi } from 'vitest';
import { fieldValues, inflateHeight } from '../src/inflate';

// A circle of radius 50 about (50, 50), as four cubic quarters.
const K = 0.5523 * 50;
const circle = [{ start: [100, 50] as [number, number], closed: true, segs: [
  { c1: [100, 50 + K], c2: [50 + K, 100], p: [50, 100] }, { c1: [50 - K, 100], c2: [0, 50 + K], p: [0, 50] },
  { c1: [0, 50 - K], c2: [50 - K, 0], p: [50, 0] }, { c1: [50 + K, 0], c2: [100, 50 - K], p: [100, 50] },
] as { c1: [number, number]; c2: [number, number]; p: [number, number] }[] }];

describe('Relief › Inflate field', () => {
  it('holds the signed distance (negative outside), so the outline falls between texels where it is', () => {
    const f = fieldValues(circle, 64)!;
    const at = (x: number, y: number) => {
      const i = Math.floor(((x - f.box[0]) / f.box[2]) * f.width), j = Math.floor(((y - f.box[1]) / f.box[3]) * f.height);
      return f.values[j * f.width + i]!;
    };
    // (Softened: the cone's tip a little lower than the deepest point's distance.)
    expect(at(50, 50)).toBeGreaterThan(0.75);
    expect(at(50, 50)).toBeGreaterThan(at(80, 50));
    expect(at(80, 50)).toBeGreaterThan(0);
    expect(at(f.box[0] + 0.1, f.box[1] + 0.1)).toBeLessThan(0);
  });
  it('keeps a narrow point rising into the drawing (not flattened by the softening)', () => {
    // A thin spike: 100 long, 12 wide at its base.
    const spike = [{ start: [0, 0] as [number, number], closed: true, segs: [
      { c1: [0, 0], c2: [100, 6], p: [100, 6] }, { c1: [100, 6], c2: [0, 12], p: [0, 12] }, { c1: [0, 12], c2: [0, 0], p: [0, 0] },
    ] as { c1: [number, number]; c2: [number, number]; p: [number, number] }[] }];
    const f = fieldValues(spike, 128)!;
    const at = (x: number, y: number) => {
      const i = Math.floor(((x - f.box[0]) / f.box[2]) * f.width), j = Math.floor(((y - f.box[1]) / f.box[3]) * f.height);
      return f.values[j * f.width + i]!;
    };
    expect(at(80, 6)).toBeGreaterThan(0);
    expect(at(40, 6)).toBeGreaterThan(at(80, 6));
  });
  it('inflates a circle into a sphere: the membrane height squared runs as R² − r²', () => {
    const f = fieldValues(circle, 128)!;
    const at = (x: number, y: number) => {
      const i = Math.floor(((x - f.box[0]) / f.box[2]) * f.width), j = Math.floor(((y - f.box[1]) / f.box[3]) * f.height);
      return f.swell[j * f.width + i]!;
    };
    expect(f.top).toBeGreaterThan(46);
    expect(f.top).toBeLessThan(52);
    expect(at(50, 50)).toBeGreaterThan(0.95);
    // Half way out: 1 − (r / R)² = 0.75, the same whichever way.
    expect(at(75, 50)).toBeCloseTo(0.75, 1);
    expect(at(50, 25)).toBeCloseTo(0.75, 1);
    expect(at(f.box[0] + 0.1, f.box[1] + 0.1)).toBeLessThan(0);
  });
  it('inflates a thin point smoothly down to its tip, with no seam where the drawing gets narrow', () => {
    const spike = [{ start: [0, 0] as [number, number], closed: true, segs: [
      { c1: [0, 0], c2: [100, 6], p: [100, 6] }, { c1: [100, 6], c2: [0, 12], p: [0, 12] }, { c1: [0, 12], c2: [0, 0], p: [0, 0] },
    ] as { c1: [number, number]; c2: [number, number]; p: [number, number] }[] }];
    const f = fieldValues(spike, 128)!;
    const at = (x: number, y: number) => {
      const i = Math.floor(((x - f.box[0]) / f.box[2]) * f.width), j = Math.floor(((y - f.box[1]) / f.box[3]) * f.height);
      return Math.sqrt(Math.max(0, f.swell[j * f.width + i]!));
    };
    let last = at(10, 6);
    expect(last).toBeGreaterThan(0.5);
    for (let x = 12; x <= 96; x += 2) {
      const h = at(x, 6);
      expect(h).toBeGreaterThan(0);
      expect(h).toBeLessThanOrEqual(last + 0.02);
      expect(last - h).toBeLessThan(0.08);
      last = h;
    }
  });
  it('makes a circular profile of it: 0 at the outline and outside, 1 at the deepest point', () => {
    expect(inflateHeight(-0.3)).toBe(0);
    expect(inflateHeight(0)).toBe(0);
    expect(inflateHeight(1)).toBe(1);
    expect(inflateHeight(0.5)).toBeCloseTo(Math.sqrt(0.75), 6);
  });
});

describe('Relief › Inflate while its drawing changes', () => {
  it('makes coarser fields while the outline changes frame after frame, then the last one in full, and paints again', async () => {
    const { inflateField } = await import('../src/inflate');
    const { onImage } = await import('../src/image');
    // (A clock of its own: the frames are 16 ms apart however busy the machine is.)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    let painted = 0;
    const stop = onImage(() => painted++);
    // An oval that gets a little rounder each frame (another shape, not only another size: those share a field).
    const ring = (h: number) => [{ start: [120, 0] as [number, number], closed: true, segs: [
      { c1: [120, h * 0.55], c2: [66, h], p: [0, h] }, { c1: [-66, h], c2: [-120, h * 0.55], p: [-120, 0] },
      { c1: [-120, -h * 0.55], c2: [-66, -h], p: [0, -h] }, { c1: [66, -h], c2: [120, -h * 0.55], p: [120, 0] },
    ] as { c1: [number, number]; c2: [number, number]; p: [number, number] }[] }];
    const width = (f: ReturnType<typeof inflateField>) => (f!.texture.image as { width: number }).width;
    const first = inflateField(ring(80));
    const frames: { s: ReturnType<typeof ring>; f: ReturnType<typeof inflateField> }[] = [];
    // (A frame apart each, as when playing: each frame has its own time to make fields.)
    for (const r of [84, 88, 92]) {
      vi.advanceTimersByTime(16);
      const s = ring(r);
      frames.push({ s, f: inflateField(s) });
    }
    // (Half the detail: about half as many texels across.)
    expect(width(frames[2]!.f)).toBeLessThan(width(first) * 0.6);
    vi.advanceTimersByTime(1000);
    // (Painted again once the full fields are made: a few at a time, so maybe more than once.)
    expect(painted).toBeGreaterThanOrEqual(1);
    // The last outline now has its full field; the ones passed by were never made in full.
    expect(width(inflateField(frames[2]!.s))).toBeGreaterThan(width(first) * 0.9);
    stop();
    vi.useRealTimers();
  });
});

describe('Relief › Inflate on many changing drawings', () => {
  it('makes no more fields in a frame than its time allows (a stack of layers that change does not freeze the page)', async () => {
    const { inflateField } = await import('../src/inflate');
    const blob = (r: number, k: number) => [{ start: [r, 0] as [number, number], closed: true, segs: [
      { c1: [r, r * 0.55 + k], c2: [r * 0.55, r], p: [0, r] }, { c1: [-r * 0.55, r], c2: [-r, r * 0.55], p: [-r, 0] },
      { c1: [-r, -r * 0.55], c2: [-r * 0.55, -r - k], p: [0, -r] }, { c1: [r * 0.55, -r], c2: [r, -r * 0.55], p: [r, 0] },
    ] as { c1: [number, number]; c2: [number, number]; p: [number, number] }[] }];
    await new Promise((done) => setTimeout(done, 400));
    const t0 = performance.now();
    // Twenty different outlines in one frame, each costly.
    for (let i = 0; i < 20; i++) inflateField(blob(300, i * 9 + 3));
    expect(performance.now() - t0).toBeLessThan(400);
  });
});

describe('Relief › Inflate solved on the GPU', () => {
  const ring = (h: number) => [{ start: [120, 0] as [number, number], closed: true, segs: [
    { c1: [120, h * 0.55], c2: [66, h], p: [0, h] }, { c1: [-66, h], c2: [-120, h * 0.55], p: [-120, 0] },
    { c1: [-120, -h * 0.55], c2: [-66, -h], p: [0, -h] }, { c1: [66, -h], c2: [120, -h * 0.55], p: [120, 0] },
  ] as { c1: [number, number]; c2: [number, number]; p: [number, number] }[] }];
  it('leaves drawings that change to the view’s solver, all of a frame in one go, each in a square of its own', async () => {
    const { inflateField, solveFieldsWith } = await import('../src/inflate');
    const { createSolver } = await import('../src/fields');
    const runs: unknown[] = [];
    const solver = createSolver((nodes) => runs.push(nodes));
    solveFieldsWith(solver);
    solver.begin();
    inflateField(ring(31));
    const a = inflateField(ring(33))!, shape = ring(37), b = inflateField(shape)!;
    expect(a.solved).toBeDefined();
    expect(b.solved).not.toEqual(a.solved);
    expect(b.texture).toBe(a.texture);
    // (The middle of its square is the middle of the drawing's box, give or take its empty part.)
    expect(b.box[0] + b.solved![0] * b.box[2]).toBeCloseTo(0, -1);
    solver.flush(); solver.flush();
    expect(runs).toHaveLength(1);
    // Still there while it is asked for; its square is another's once it isn't.
    solver.begin();
    expect(inflateField(shape)).toBe(b);
    solver.flush();
    expect(runs).toHaveLength(1);
    // What reads only the distance has a field of its own.
    expect(inflateField(shape, false)!.solved).toBeUndefined();
    solveFieldsWith(null);
    expect(inflateField(shape)!.solved).toBeUndefined();
    solver.dispose();
  });
  it('takes no more drawings in a frame than it has squares', async () => {
    const { createSolver } = await import('../src/fields');
    const solver = createSolver(() => {});
    solver.begin();
    const given = Array.from({ length: 330 }, (_, i) => solver.add(ring(20 + i)));
    // (64 large ones; the rest on the sheet for small ones, 256.)
    expect(given.filter(Boolean)).toHaveLength(64 + 256);
    solver.flush(); solver.begin();
    expect(solver.holds(given[0]!.slot, given[0]!.turn)).toBe(true);
    expect(solver.add(ring(200))!.slot).not.toBe(given[0]!.slot);
    expect(solver.holds(given[1]!.slot, given[1]!.turn)).toBe(false);
    solver.dispose();
  });
});
