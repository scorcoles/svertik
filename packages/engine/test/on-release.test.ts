import { afterEach, describe, expect, it } from 'vitest';
import { builtins, createEngine, interaction, type SceneV1 } from '../src';

afterEach(() => { interaction.adjusting = false; });

describe('slow effects wait for the release', () => {
  const scene = (type: string, params: Record<string, unknown>, after: unknown[] = []): SceneV1 => ({ version: 1, objects: [{ kind: 'shape', id: 'o', name: 'O', shape: 'ellipse', params: { width: 200, height: 200 }, stack: [{ id: 'm', type, params }, ...after] }] }) as unknown as SceneV1;
  const of = (engine: ReturnType<typeof createEngine>, s: SceneV1) => JSON.stringify(engine.evaluateDocument(s).geometry.shapes.map((x) => x.subpaths));

  it('a marked one stays as it was while its values are dragged, and is right once they are let go', () => {
    const engine = createEngine(builtins), before = of(engine, scene('spiderweb', { spokes: 10 })), right = of(createEngine(builtins), scene('spiderweb', { spokes: 14 }));
    interaction.adjusting = true;
    expect(of(engine, scene('spiderweb', { spokes: 12 }))).toBe(before);
    expect(of(engine, scene('spiderweb', { spokes: 14 }))).toBe(before);
    interaction.adjusting = false;
    expect(of(engine, scene('spiderweb', { spokes: 14 }))).toBe(right);
    expect(right).not.toBe(before);
  });
  it('what comes after it still follows the pointer, and so does a quick effect', () => {
    const engine = createEngine(builtins), turn = (rotation: number) => scene('spiderweb', { spokes: 10 }, [{ id: 't', type: 'transform', params: { rotation } }]);
    const before = of(engine, turn(0)), quick = of(engine, scene('twist', { angle: 10 }));
    of(engine, turn(0));
    interaction.adjusting = true;
    expect(of(engine, turn(30))).not.toBe(before);
    of(engine, scene('twist', { angle: 10 }));
    expect(of(engine, scene('twist', { angle: 50 }))).not.toBe(quick);
  });
});
