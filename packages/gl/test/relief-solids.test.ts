import { describe, expect, it } from 'vitest';
import { bakedOf, builtins, createEngine, solidBatchOf, unfitIn3d, type ModifierInstance, type SceneV1 } from '@svertik/engine';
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

describe('A Texture through a solid', () => {
  const vein = { type: 'texture', params: { pattern: 'marble', through: true } };
  const after = (stack: Partial<ModifierInstance>[]) => { const batch = solidBatchOf(drawn(stack)[0]!)!; return batch.faces[0]!.base.texture!.through! - bakedOf(batch.body); };
  it('says how many of the bends come before it', () => {
    expect(after([vein])).toBe(0);
    expect(after([{ type: 'noise' }, { type: 'chisel' }, vein])).toBe(2);
    expect(after([{ type: 'chisel' }, vein, { type: 'twist' }, relief])).toBe(1);
  });
  it('counts on when the first ones are done by the CPU', () => {
    const four = [{ type: 'noise' }, { type: 'chisel' }, { type: 'twist' }, { type: 'bend' }];
    expect(after([...four, { type: 'taper' }, vein])).toBe(1);
    expect(after([...four, vein, { type: 'taper' }])).toBe(0);
  });
  it('is not for Contours, which follow an outline', () => {
    expect(drawn([{ type: 'texture', params: { pattern: 'contours', through: true } }]).every((shape) => solidBatchOf(shape) && !solidBatchOf(shape)!.faces.some((face) => face.base.texture?.through !== undefined))).toBe(true);
  });
});
