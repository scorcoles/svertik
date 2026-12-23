// A Transform 3D's perspective is in the w of a kept shape's matrix (see place.ts). three takes a point to the camera
// as xyz and leaves its w out, which draws it skewed instead of seen in perspective: here the whole vec4 goes through.
import { cameraProjectionMatrix, modelViewMatrix, positionLocal, vec4 } from 'three/tsl';
import { NodeMaterial } from 'three/webgpu';

/** Every material's points projected with their w. */
export function keepPerspective(): void {
  (NodeMaterial.prototype as any).setupModelViewProjection = () => (cameraProjectionMatrix as any).mul((modelViewMatrix as any).mul(vec4(positionLocal as any, 1)));
}
