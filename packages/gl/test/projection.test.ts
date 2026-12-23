import { expect, it } from 'vitest';
import { NodeMaterial } from 'three/webgpu';
import { keepPerspective } from '../src/projection';

it('a Transform 3D’s perspective takes the place of three’s projection, which leaves w out', () => {
  // (Should three rename it, the perspective would be lost with no error.)
  const proto = NodeMaterial.prototype as unknown as Record<string, () => unknown>, theirs = proto.setupModelViewProjection;
  expect(theirs).toBeTypeOf('function');
  keepPerspective();
  expect(proto.setupModelViewProjection).not.toBe(theirs);
  expect(proto.setupModelViewProjection!()).toBeTruthy();
});
