import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, sampleScene, validateScene, type Geometry, type SceneV1 } from '../src';

// An object's props are its own parameters: its formulas read them, and an instance gives its own values for them.
const scene = (instances: unknown[], more: Record<string, unknown> = {}): SceneV1 => ({
  version: 1,
  document: { width: 800, height: 600 },
  objects: [
    ...instances,
    {
      kind: 'shape', id: 'dot', name: 'Dot', shape: 'ellipse',
      props: { size: { value: 40, min: 10, max: 200, step: 1, label: 'Size' }, turn: 0, copies: 3 },
      params: { width: { $expr: 'props.size', fallback: 10 }, height: { $expr: 'props.size / 2', fallback: 10 }, fillColor: '#ff0000' },
      transform: { x: -200, y: 0 },
      stack: [
        { id: 'c', type: 'clone', params: { mode: 'linear', count: { $expr: 'props.copies', fallback: 1 }, offset: [1.5, 0] } },
        { id: 'e', type: 'each', params: {}, children: [{ id: 't', type: 'transform', params: { rotation: { $expr: 'props.turn * element.index', fallback: 0 } } }] },
      ],
      ...more,
    },
  ],
} as unknown as SceneV1);
const of = (geo: Geometry, id: string) => ({ ...geo, shapes: geo.shapes.filter((s) => s.node === id) });
const at = (s: SceneV1, t = 0) => createEngine(builtins).evaluateDocument(sampleScene(s, t)).geometry;

describe('instance props', () => {
  it('an object reads its own props, ranged ones too', () => {
    const g = at(scene([]));
    expect(of(g, 'dot').shapes).toHaveLength(3);
    const b = bounds({ ...g, shapes: [of(g, 'dot').shapes[0]!] });
    expect(b.width).toBeCloseTo(40, 3);
    expect(b.height).toBeCloseTo(20, 3);
  });

  it('an instance with values for its source\'s props draws the source made with them', () => {
    const big = { kind: 'instance', id: 'big', name: 'Big', of: 'dot', props: { size: 100, copies: 5 }, transform: { x: 0, y: 150 }, stack: [] };
    const same = { kind: 'instance', id: 'same', name: 'Same', of: 'dot', transform: { x: 0, y: -150 }, stack: [] };
    const formula = { kind: 'instance', id: 'live', name: 'Live', of: 'dot', props: { size: { $expr: '60 + scene.time * 10', fallback: 60 }, other: 3 }, stack: [{ id: 'o', type: 'opacity', params: { opacity: 0.5 } }] };
    const s = scene([big, same, formula]);
    expect(validateScene(s).errors).toEqual([]);
    for (const t of [0, 2]) {
      const g = at(s, t);
      // The source and a plain instance: as before.
      expect(of(g, 'dot').shapes).toHaveLength(3);
      expect(of(g, 'same').shapes).toHaveLength(3);
      expect(bounds({ ...g, shapes: [of(g, 'same').shapes[0]!] }).width).toBeCloseTo(40, 3);
      // Its own size and number of copies; what it doesn't give stays the source's.
      expect(of(g, 'big').shapes).toHaveLength(5);
      expect(bounds({ ...g, shapes: [of(g, 'big').shapes[0]!] }).width).toBeCloseTo(100, 3);
      expect(bounds({ ...g, shapes: [of(g, 'big').shapes[0]!] }).height).toBeCloseTo(50, 3);
      // A formula in the instance's value, and its own effects on top.
      expect(of(g, 'live').shapes).toHaveLength(3);
      expect(bounds({ ...g, shapes: [of(g, 'live').shapes[0]!] }).width).toBeCloseTo(60 + t * 10, 3);
      expect(of(g, 'live').shapes[0]!.style.opacity).toBe('0.5');
      // Nothing of the variants shows as an object of its own.
      expect(g.shapes.every((shape) => !shape.node?.includes('::'))).toBe(true);
    }
  });

  it('the source\'s formulas see each instance\'s value inside Each too', () => {
    const turned = { kind: 'instance', id: 'turned', name: 'Turned', of: 'dot', props: { turn: 30 }, stack: [] };
    const engine = createEngine(builtins, { locals: true });
    const g = engine.evaluateDocument(sampleScene(scene([turned]), 0)).geometry;
    const angle = (id: string, i: number) => { const m = (of(g, id).shapes[i]!.local?.shape ?? of(g, id).shapes[i]!).instance!.matrix; return Math.round((Math.atan2(m[1], m[0]) * 180) / Math.PI); };
    expect([0, 1, 2].map((i) => angle('dot', i))).toEqual([0, 0, 0]);
    expect([0, 1, 2].map((i) => angle('turned', i))).toEqual([0, 30, 60]);
  });
});
