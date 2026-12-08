import { describe, expect, it } from 'vitest';
import { builtins, createEngine, packNode, restorePacks, stripPackGeometry, unpackNode, validateScene, type SceneV1 } from '../src';

describe('pack keeps the filters', () => {
  const scene = (): SceneV1 => ({
    version: 1,
    document: { width: 800, height: 600 },
    objects: [{
      kind: 'group', id: 'g', name: 'Group', stack: [{ id: 'gb', type: 'blur', params: { amount: 3 } }], children: [
        { kind: 'shape', id: 'd', name: 'Disc', shape: 'ellipse', params: { width: 100, height: 100 }, transform: { x: 40, y: 20 }, stack: [
          { id: 'h', type: 'halo', params: { reach: { $expr: '20 + scene.time', fallback: 20 }, color: '#102030' }, children: [{ id: 'hb', type: 'twist', params: { angle: 50 } }] } as never,
        ] },
        { kind: 'shape', id: 'r', name: 'Rect', shape: 'rectangle', params: { width: 60, height: 60 }, transform: { x: -120, y: 0 }, stack: [] },
      ],
    }],
  });
  const filtersOf = (s: SceneV1) => Object.values(createEngine(builtins).evaluateDocument(s).geometry.filters ?? {});

  it('a packed object draws as it did: its filters (and those inside it) stay, with the values they had', () => {
    const engine = createEngine(builtins);
    const s = scene();
    const before = filtersOf(s);
    const packed = packNode(s, 'g', engine.evaluateDocument(s), 'k1')!;
    expect(packed.node.packed!.geometry!.frozen).toBeDefined();
    const after = filtersOf(s);
    // The same filters on the same areas: the disc's Halo (with its Twist inside) and the group's Blur.
    const shape = (list: typeof before) => list.map((f) => [f.steps!.map((st) => [st.type, st.children?.map((c) => c.type)]), f.region.map((v) => Math.round(v))]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    expect(shape(after)).toEqual(shape(before));
    const halo = after.flatMap((f) => f.steps!).find((st) => st.type === 'halo')!;
    expect(halo.params).toMatchObject({ reach: 20, color: '#102030' });
    expect(halo.children![0]!.params.angle).toBe(50);
    expect(engine.toSVG(s)).toContain('flood-color="#102030"');
    expect(validateScene(s).errors).toEqual([]);
  });

  it('effects given to the pack go on top of it; saved without its geometry it comes back the same; unpacked, the original', () => {
    const engine = createEngine(builtins);
    const s = scene();
    const original = JSON.stringify([(s.objects[0] as { stack: unknown }).stack, s.objects[0]!.children]);
    const { node } = packNode(s, 'g', engine.evaluateDocument(s), 'k1')!;
    node.stack.push({ id: 'pg', type: 'grain', params: {} });
    const types = filtersOf(s).map((f) => f.steps!.map((st) => st.type).join('+')).sort();
    expect(types).toEqual(['blur', 'grain', 'halo']);
    const saved = stripPackGeometry(s);
    expect((saved.objects[0] as typeof node).packed!.geometry).toBeUndefined();
    expect(restorePacks(saved, (x) => engine.evaluateDocument(x))).toBe(1);
    expect(filtersOf(saved).map((f) => f.steps!.map((st) => st.type).join('+')).sort()).toEqual(types);
    node.stack.pop();
    unpackNode(s, 'g', (old) => old + '-2');
    expect(JSON.stringify([(s.objects[0] as { stack: unknown }).stack, s.objects[0]!.children])).toBe(original);
  });
});
