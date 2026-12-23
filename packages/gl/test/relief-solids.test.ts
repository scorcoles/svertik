import { describe, expect, it } from 'vitest';
import { builtins, createEngine, solidBatchOf, unfitIn3d, type ModifierInstance, type SceneV1 } from '@svertik/engine';
import { glModifiers } from '../src/modifiers';
import { solidLook } from '../src/solids';

const engine = createEngine(glModifiers(builtins));
const drawn = (stack: Partial<ModifierInstance>[]) => engine.evaluateDocument({
  version: 1, document: { width: 400, height: 400 },
  objects: [{ kind: 'shape', id: 's', name: 'S', shape: 'sphere', params: { radius: 100 }, stack: stack.map((m, i) => ({ id: `m${i}`, params: {}, ...m })) }],
} as SceneV1).geometry.shapes;
const texture = { type: 'texture', params: { pattern: 'noise' } }, relief = { type: 'relief', params: { depth: 9 } };

describe('Relief on a solid', () => {
  it('leaves it one solid, with the depth of what is laid on it', () => {
    for (const stack of [[texture, relief], [{ type: 'noise' }, { type: 'chisel' }, texture, relief], [texture, relief, { type: 'material' }], [texture, relief, { type: 'twist' }], [texture, relief, { type: 'clone3d' }], [texture, { type: 'clone3d' }, relief]]) {
      const shapes = drawn(stack), batch = solidBatchOf(shapes[0]!)!;
      expect(shapes).toHaveLength(1);
      expect(batch.faces.every((f) => f.base.bump === 9 && !f.base.relief && f.base.texture)).toBe(true);
    }
  });
  it('does nothing on a plain one, and is a shader of its own on a painted one', () => {
    const [plain] = drawn([relief]);
    expect(solidBatchOf(plain!)!.faces.some((f) => f.base.bump)).toBe(false);
    const [shape] = drawn([texture, { type: 'bend' }, relief]), batch = solidBatchOf(shape!)!;
    expect(solidLook(shape!, batch, true)).not.toBe(solidLook(shape!, batch));
    expect(unfitIn3d('relief', [], 0, true)).toBeNull();
  });
});
