import { describe, expect, it } from 'vitest';
import { sceneEffectTypes } from '../src/prepare';
import { solids } from '../src/shapes';
import { resolveParams } from '../src/modifier';

describe('3D shapes', () => {
  it('count the effect that makes them solid among the effects a scene needs (Play loads only those)', () => {
    for (const def of solids) {
      const made = def.solid!(resolveParams(def.params, {}) as never);
      const scene = { version: 1 as const, objects: [{ kind: 'shape' as const, id: 'a', name: 'A', shape: def.type, params: {}, stack: [] }] };
      expect(sceneEffectTypes(scene as never)).toContain(made.type);
    }
  });
});
