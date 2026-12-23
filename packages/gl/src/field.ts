// A solid's distance field on the GPU (the engine's solidfield.ts): how its corners are laid in a buffer and how a
// shader reads how far its surface is from a place. Shared by what flies round solids (flock.ts) and what falls on
// them (fall.ts).
import type { SolidField } from '@svertik/engine';
import { dot, float, floor, int, length, max, min, mix, vec3, vec4 } from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** A field as the shader reads it: at each corner its distance, the next one's across, the next one's down and the one after both. */
export function packField({ size: [nx, ny, nz], data }: SolidField, into: Float32Array, at: number): void {
  for (let z = 0, i = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, i++, at += 4) {
    const across = x < nx - 1 ? 1 : 0, down = y < ny - 1 ? nx : 0;
    into[at] = data[i]!; into[at + 1] = data[i + across]!; into[at + 2] = data[i + down]!; into[at + 3] = data[i + across + down]!;
  }
}

/**
 * Where place `p` is from the nearest of a solid's surface (the engine's fromSolid): `back`, `far` (negative inside, in
 * the solid's own size) and `slope`, which way is out there. Its six places in `buffer` from `k` on: three rows that
 * take `p` to its own space, its field's corner and cell, how many corners each way and the first one's place, its scale.
 */
export function readField(buffer: N, k: N, p: N): { back: N; far: N; slope: N } {
  const me: N = vec4(p, 1).toVar();
  const r0: N = buffer.element(k).toVar(), r1: N = buffer.element(k.add(1)).toVar(), r2: N = buffer.element(k.add(2)).toVar();
  const box: N = buffer.element(k.add(3)).toVar(), size: N = buffer.element(k.add(4)).toVar(), scale: N = buffer.element(k.add(5)).x.toVar();
  const own: N = vec3(dot(r0, me), dot(r1, me), dot(r2, me)).sub(box.xyz).div(box.w).toVar();
  const held: N = max(vec3(0, 0, 0), min(size.xyz.sub(1.001), own)).toVar(), base: N = floor(held).toVar(), f: N = held.sub(base).toVar();
  // (Each place holds its corner and the next ones across and down; the layer above, the other four.)
  const at: N = int(size.w).add(int(base.x)).add(int(size.x).mul(int(base.y).add(int(size.y).mul(int(base.z))))).toVar();
  const low: N = buffer.element(at).toVar(), high: N = buffer.element(at.add(int(size.x).mul(int(size.y)))).toVar();
  const q: N = mix(low, high, f.z).toVar(), e: N = high.sub(low).toVar();
  const far: N = mix(mix(q.x, q.y, f.x), mix(q.z, q.w, f.x), f.y).toVar();
  const rise: N = vec3(mix(q.y.sub(q.x), q.w.sub(q.z), f.y), mix(q.z.sub(q.x), q.w.sub(q.y), f.x), mix(mix(e.x, e.y, f.x), mix(e.z, e.w, f.x), f.y)).toVar();
  const o: N = rise.mul(far.div(max(length(rise), float(1e-9)))).add(own.sub(held).mul(box.w)).mul(scale).mul(scale).toVar();
  const out = (d: N): N => r0.xyz.mul(d.x).add(r1.xyz.mul(d.y)).add(r2.xyz.mul(d.z)).toVar();
  return { back: out(o), far, slope: out(rise) };
}
