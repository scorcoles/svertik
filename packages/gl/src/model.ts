// A GLB as a Model of svertik, with meshoptimizer (it comes with three.js) for the files it packed and for making the heavy ones lighter.
import { packModel, readGlb, type GlbModel, type GlbOptions } from '@svertik/engine';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
// @ts-ignore (three.js brings no types for it)
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';

/** A model keeps at most this many triangles: what a phone turns with ease. */
export const MOST_TRIANGLES = 60_000;

export async function modelFromGlb(bytes: Uint8Array, options: Pick<GlbOptions, 'most' | 'picture'> = {}): Promise<Omit<GlbModel, 'model'> & { mesh: string }> {
  await Promise.all([MeshoptDecoder.ready, MeshoptSimplifier.ready]);
  const { model, ...rest } = await readGlb(bytes, {
    most: MOST_TRIANGLES, ...options,
    simplify(index, positions, target) {
      for (const error of [0.02, 0.1]) {
        const [made] = MeshoptSimplifier.simplify(index, positions, 3, target, error) as [Uint32Array, number];
        if (made.length <= target * 1.1) return made;
      }
      // (Many small loose pieces can't be thinned keeping their outlines: then roughly.)
      return (MeshoptSimplifier.simplifySloppy(index, positions, 3, null, target, 1) as [Uint32Array, number])[0];
    },
    meshopt(count, stride, source, mode, filter) {
      const out = new Uint8Array(count * stride);
      (MeshoptDecoder as unknown as { decodeGltfBuffer(...a: unknown[]): void }).decodeGltfBuffer(out, count, stride, source, mode, filter);
      return out;
    },
  });
  return { ...rest, mesh: packModel(model) };
}
