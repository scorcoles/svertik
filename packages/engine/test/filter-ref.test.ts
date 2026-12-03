import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '../src';

describe('filter references', () => {
  it('an object id with a space still gets its filter (the url(#…) reference stays valid)', () => {
    const scene: SceneV1 = { version: 1, objects: [{ kind: 'shape', id: 'Inner light', name: 'Inner light', shape: 'ellipse', params: { width: 100, height: 100, fill: true }, stack: [{ id: 'b', type: 'blur', params: { amount: 4 } }] }] };
    const svg = createEngine(builtins).toSVG(scene);
    const ref = /filter="url\(#([^)]*)\)"/.exec(svg)?.[1];
    expect(ref).toBeDefined();
    expect(ref).not.toMatch(/\s/);
    expect(svg).toContain(`<filter id="${ref}"`);
  });
});

describe('luminance masks', () => {
  it('keep the filters of the shapes inside them (a blurred shape gives a soft mask)', () => {
    const scene: SceneV1 = { version: 1, objects: [
      { kind: 'shape', id: 'art', name: 'Art', shape: 'rectangle', params: { width: 200, height: 200, fill: true }, stack: [{ id: 'm', type: 'mask', params: { source: 'soft', mode: 'luminance' } }] },
      { kind: 'shape', id: 'soft', name: 'Soft', shape: 'ellipse', params: { width: 100, height: 100, fill: true, fillColor: '#ffffff' }, visible: false, stack: [{ id: 'b', type: 'blur', params: { amount: 10 } }] },
    ] };
    const svg = createEngine(builtins).toSVG(scene);
    const mask = /<mask[^>]*>(.*?)<\/mask>/s.exec(svg)?.[1] ?? '';
    const ref = /filter="url\(#([^)]*)\)"/.exec(mask)?.[1];
    expect(ref).toBeDefined();
    expect(svg).toContain(`<filter id="${ref}"`);
  });
});
