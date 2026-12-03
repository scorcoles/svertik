// svertikGL's instanced draws: every copy's data in one interleaved buffer (WebGPU allows 8 vertex buffers per
// draw: one for all of it, besides the geometry's), and the vertex position and colour from it. A copy is its
// drawing through a 2D matrix (`m`), its stroke as wide as it should be in its own units (the engine doesn't scale
// strokes with their shape), at its own depth (strokes drawn together, see painter.ts); with Noise left to the GPU
// (deform.ts), the noise moves it where its matrix was when Noise ran, and `after` takes it the rest of the way.
// The mesh's own matrix places the object.
import type { ShapeDeform } from '@svertik/engine';
import { DynamicDrawUsage, InstancedInterleavedBuffer, type Color } from 'three';
import { Fn, instancedBufferAttribute, attribute, vec3 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { noiseNode, type NoiseTables } from './deform';

/**
 * Floats per copy, as vec4s: 0 matrix a b c d · 4 matrix e f, depth, stroke width · 8 after Noise a b c d ·
 * 12 after e f, Evolution, amount (px) · 16 Noise box x y, frequency, row for x · 20 fill rgb, row for y ·
 * 24 stroke rgb, unused.
 */
export const STRIDE = 28;

export interface InstanceData {
  buffer: InstancedInterleavedBuffer;
  capacity: number;
}

export function instanceData(capacity: number): InstanceData {
  const buffer = new InstancedInterleavedBuffer(new Float32Array(capacity * STRIDE), STRIDE);
  buffer.setUsage(DynamicDrawUsage);
  return { buffer, capacity };
}

/** Writes copy `i`. */
export function writeInstance(
  data: InstanceData, i: number, m: readonly number[], z: number, width: number,
  deform: { d: ShapeDeform; after: readonly number[]; tables: NoiseTables } | null,
  fill: Color | null, stroke: Color | null,
) {
  const a = data.buffer.array as Float32Array, o = i * STRIDE;
  a[o] = m[0]!; a[o + 1] = m[1]!; a[o + 2] = m[2]!; a[o + 3] = m[3]!;
  a[o + 4] = m[4]!; a[o + 5] = m[5]!; a[o + 6] = z; a[o + 7] = width;
  if (deform) {
    const { d, after, tables } = deform;
    const size = Math.max(d.bounds.width, d.bounds.height);
    a[o + 8] = after[0]!; a[o + 9] = after[1]!; a[o + 10] = after[2]!; a[o + 11] = after[3]!;
    a[o + 12] = after[4]!; a[o + 13] = after[5]!; a[o + 14] = d.params.evolution ?? 0; a[o + 15] = (d.params.amount ?? 0) * size;
    a[o + 16] = d.bounds.x; a[o + 17] = d.bounds.y; a[o + 18] = (d.params.scale ?? 4) / size; a[o + 19] = tables.row(d.params.seed ?? 1);
    a[o + 23] = tables.row((d.params.seed ?? 1) + 7919);
  }
  if (fill) { a[o + 20] = fill.r; a[o + 21] = fill.g; a[o + 22] = fill.b; }
  if (stroke) { a[o + 24] = stroke.r; a[o + 25] = stroke.g; a[o + 26] = stroke.b; }
}

export function markInstances(data: InstanceData) {
  data.buffer.needsUpdate = true;
}

// TSL's node types are too strict to write this with; it works on untyped nodes.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

const slot = (data: InstanceData, at: number): N => instancedBufferAttribute(data.buffer as never, 'vec4', STRIDE, at);

/**
 * The vertex position of an instanced pass. `stroke`: the geometry is a stroke frame (meshes.ts strokeFrame), widened
 * here. `tables`: the copies carry Noise.
 */
export function instancePosition(data: InstanceData, stroke: boolean, tables: NoiseTables | null): Node {
  const m0 = slot(data, 0), m1 = slot(data, 4);
  const after0 = tables ? slot(data, 8) : null, after1 = tables ? slot(data, 12) : null;
  const noise0 = tables ? slot(data, 16) : null, fill = tables ? slot(data, 20) : null;
  const noise = tables ? noiseNode(tables) : null;
  return Fn(() => {
    const src: N = stroke ? (attribute('center', 'vec3') as N).add((attribute('push', 'vec3') as N).mul(m1.w)) : attribute('position', 'vec3');
    let x: N = m0.x.mul(src.x).add(m0.z.mul(src.y)).add(m1.x);
    let y: N = m0.y.mul(src.x).add(m0.w.mul(src.y)).add(m1.y);
    if (noise) {
      const evolution = after1.z, amount = after1.w;
      const u = x.sub(noise0.x).mul(noise0.z).add(evolution);
      const v = y.sub(noise0.y).mul(noise0.z);
      const dx = x.add(noise(u, v, noise0.w).mul(amount));
      const dy = y.add(noise(u, v.add(evolution), fill.w).mul(amount));
      x = after0.x.mul(dx).add(after0.z.mul(dy)).add(after1.x);
      y = after0.y.mul(dx).add(after0.w.mul(dy)).add(after1.y);
    }
    return vec3(x, y, m1.z);
  })() as unknown as Node;
}

/** Each copy's fill or stroke colour. */
export function instanceColor(data: InstanceData, which: 'fill' | 'stroke'): Node {
  return slot(data, which === 'fill' ? 20 : 24).xyz as Node;
}

/** Copy `i`'s depth (for tests). */
export const instanceDepth = (data: InstanceData, i: number) => (data.buffer.array as Float32Array)[i * STRIDE + 6]!;
