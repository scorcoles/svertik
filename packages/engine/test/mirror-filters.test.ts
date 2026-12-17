import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '../src';

const scene = (mirrorOn: 'group' | 'object'): SceneV1 => {
  const mirror = { id: 'm', type: 'mirror', params: {} }, blur = { id: 'b', type: 'blur', params: { amount: 8 } };
  return {
    version: 1, document: { width: 400, height: 400 },
    objects: [{ kind: 'group', id: 'all', name: 'All', stack: [{ id: 'n', type: 'neon', params: {} }], children: [
      { kind: 'group', id: 'half', name: 'Half', stack: mirrorOn === 'group' ? [mirror] : [], children: [
        { kind: 'shape', id: 'dot', name: 'Dot', shape: 'ellipse', params: {}, stack: mirrorOn === 'object' ? [mirror, blur] : [blur] },
      ] },
      { kind: 'shape', id: 'back', name: 'Back', shape: 'rectangle', params: {}, stack: [] },
    ] }],
  } as SceneV1;
};
const wraps = (s: SceneV1) => createEngine(builtins).evaluateDocument(s).geometry.shapes.map((shape) => shape.wrap);

describe('filters and Mirror', () => {
  it("reflects the filters of what it mirrors, and leaves its group's as one", () => {
    expect(wraps(scene('group'))).toEqual([['all'], ['all', 'dot--mirror-0'], ['all', 'dot--mirror-1']]);
  });
  it("keeps the mirrored object's own filter as one over both halves", () => {
    expect(wraps(scene('object'))).toEqual([['all'], ['all', 'dot'], ['all', 'dot']]);
  });
});
