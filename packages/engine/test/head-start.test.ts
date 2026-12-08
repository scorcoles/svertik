import { describe, expect, it } from 'vitest';
import { builtins, createEngine, validateScene, type SceneV1 } from '../src';

const scene = (extra: Partial<SceneV1>): SceneV1 => ({
  version: 1,
  document: { width: 400, height: 400 },
  animation: { duration: 10, infinite: true, loop: false, tracks: [] },
  objects: [{ kind: 'shape', id: 'hair', name: 'Hair', shape: 'line', params: { length: 100, stroke: true }, stack: [{ id: 'rp', type: 'rope', params: { pin: 'start', segments: 8 } }] }],
  ...extra,
} as SceneV1);

describe('headStart', () => {
  const tip = (s: SceneV1, at: number) => {
    const sp = createEngine(builtins).evaluateDocument({ ...s, at }).geometry.shapes[0]!.subpaths[0]!;
    return sp.segs[sp.segs.length - 1]!.p;
  };

  it('starts the simulations that many seconds in', () => {
    // As drawn at time 0 without it; with it, already hanging, where the plain scene is at that time.
    const drawn = tip(scene({}), 0), ahead = tip(scene({ headStart: 1.5 }), 0), later = tip(scene({}), 1.5);
    expect(Math.hypot(ahead[0] - drawn[0], ahead[1] - drawn[1])).toBeGreaterThan(40);
    expect(ahead[0]).toBeCloseTo(later[0], 6);
    expect(ahead[1]).toBeCloseTo(later[1], 6);
  });

  it('is validated', () => {
    expect(validateScene(scene({ headStart: 3 }), builtins).errors).toEqual([]);
    expect(validateScene(scene({ headStart: -1 }), builtins).errors.length).toBe(1);
    expect(validateScene(scene({ headStart: 60 }), builtins).errors.length).toBe(1);
  });
});
