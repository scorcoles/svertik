// svertikGL's instanced draws: every copy's data in one interleaved buffer (WebGPU allows 8 vertex buffers per
// draw: one for all of it, besides the geometry's), and the vertex position and colour from it. A copy is its
// drawing through a 2D matrix (`m`), its stroke as wide as it should be in its own units (the engine doesn't scale
// strokes with their shape), at its own depth (strokes drawn together, see painter.ts); with Noise left to the GPU
// (deform.ts), the noise moves it where its matrix was when Noise ran, and `after` takes it the rest of the way.
// The mesh's own matrix places the object.
import type { ShapeDeform } from '@svertik/engine';
import { DynamicDrawUsage, InstancedInterleavedBuffer, InterleavedBufferAttribute, type BufferGeometry, type Color } from 'three';
import { Fn, attribute, float, length, max, select, vec2, vec3 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { layeredNoiseNode, type NoiseTables } from './deform';
import { tuning } from './tuning';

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
  /** The copy's own share of its fill's opacity (see `instanceAlpha`): 1 but for copies of one fill drawn in order. */
  alpha = 1,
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
  a[o + 27] = alpha;
}

export function markInstances(data: InstanceData) {
  data.buffer.needsUpdate = true;
}

// TSL's node types are too strict to write this with; it works on untyped nodes.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

// The copies' data reaches the shader as attributes of the geometry (`copy0`…, four floats each), not as nodes made
// for one buffer: three keeps a compiled shader by the nodes it is made of, so every draw of the same kind shares
// its nodes and compiles once. (A node per buffer was a shader per draw: seconds for a thousand separate strokes.)
const slot = (at: number): N => attribute(`copy${at / 4}`, 'vec4');

/** Puts the copies' data on the geometry they are drawn with. */
export function attachInstances(geometry: BufferGeometry, data: InstanceData) {
  for (let at = 0; at < STRIDE; at += 4) geometry.setAttribute(`copy${at / 4}`, new InterleavedBufferAttribute(data.buffer, 4, at));
}

const positionNodes = new WeakMap<object, Map<string, Node>>(), PLAIN = {};
const colorNodes = new Map<string, Node>();

/**
 * The vertex position of an instanced pass. `stroke`: the geometry is a stroke frame (meshes.ts strokeFrame), widened
 * here. `tables`: the copies carry Noise.
 */
export function instancePosition(stroke: boolean, tables: NoiseTables | null, layers = 1): Node {
  const own = positionNodes.get(tables ?? PLAIN) ?? new Map<string, Node>();
  positionNodes.set(tables ?? PLAIN, own);
  const key = `${stroke}|${tuning.fastNoise}|${layers}`;
  const had = own.get(key);
  if (had) return had;
  const m0 = slot(0), m1 = slot(4);
  const after0 = tables ? slot(8) : null, after1 = tables ? slot(12) : null;
  const noise0 = tables ? slot(16) : null, fill = tables ? slot(20) : null;
  const noise = tables ? layeredNoiseNode(tables, layers) : null;
  const node = Fn(() => {
    const push: N = stroke ? (attribute('push', 'vec3') as N).mul(m1.w) : null;
    // (With Noise, the outline's own point: the stroke is pushed from where the noise takes it.)
    const src: N = !stroke ? attribute('position', 'vec3') : noise ? attribute('center', 'vec3') : (attribute('center', 'vec3') as N).add(push);
    let x: N = m0.x.mul(src.x).add(m0.z.mul(src.y)).add(m1.x);
    let y: N = m0.y.mul(src.x).add(m0.w.mul(src.y)).add(m1.y);
    if (noise) {
      const evolution = after1.z, amount = after1.w;
      const moved = (px: N, py: N): [N, N] => {
        const u = px.sub(noise0.x).mul(noise0.z).add(evolution).toVar();
        const v = py.sub(noise0.y).mul(noise0.z).toVar();
        return [px.add(noise(u, v, noise0.w).mul(amount)).toVar(), py.add(noise(u, v.add(evolution), fill.w).mul(amount)).toVar()];
      };
      x = x.toVar(); y = y.toVar();
      let [dx, dy] = moved(x, y);
      if (push) {
        // As wide all along as the engine strokes the moved outline: the push, which is across it, turns as what is
        // across it does, measured a short part of the finest wave away.
        const ox: N = m0.x.mul(push.x).add(m0.z.mul(push.y)).toVar(), oy: N = m0.y.mul(push.x).add(m0.w.mul(push.y)).toVar();
        const step: N = float(0.02 / 2 ** (layers - 1)).div(max(noise0.z, float(1e-9))).toVar();
        const right = moved(x.add(step), y), down = moved(x, y.add(step));
        const jxx = right[0].sub(dx).toVar(), jxy = right[1].sub(dy).toVar(), jyx = down[0].sub(dx).toVar(), jyy = down[1].sub(dy).toVar();
        const side = select(jxx.mul(jyy).sub(jyx.mul(jxy)).lessThan(0), float(-1), float(1));
        const across: N = vec2(jyy.mul(ox).sub(jxy.mul(oy)), jxx.mul(oy).sub(jyx.mul(ox))).toVar();
        const far = length(vec2(ox, oy)).mul(side).div(max(length(across), float(1e-12)));
        dx = dx.add(across.x.mul(far)).toVar(); dy = dy.add(across.y.mul(far)).toVar();
      }
      x = after0.x.mul(dx).add(after0.z.mul(dy)).add(after1.x);
      y = after0.y.mul(dx).add(after0.w.mul(dy)).add(after1.y);
    }
    return vec3(x, y, m1.z);
  })() as unknown as Node;
  own.set(key, node);
  return node;
}

/** Each copy's fill or stroke colour. */
export function instanceColor(which: 'fill' | 'stroke'): Node {
  if (!colorNodes.has(which)) colorNodes.set(which, slot(which === 'fill' ? 20 : 24).xyz as Node);
  return colorNodes.get(which)!;
}

/** A copy's own share of its fill's opacity (beside its stroke's colour): translucent copies of one fill, each its own (Cast Shadow's bands). */
export function instanceAlpha(): Node {
  return slot(24).w as Node;
}

/** Copy `i`'s depth (for tests). */
export const instanceDepth = (data: InstanceData, i: number) => (data.buffer.array as Float32Array)[i * STRIDE + 6]!;
