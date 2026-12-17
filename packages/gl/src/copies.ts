// Copies of a simulation's state inside the GPU, without reading it back (see rewind.ts).
import type { WebGPURenderer } from 'three/webgpu';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** GPUBufferUsage.COPY_SRC | COPY_DST. */
const COPIED = 0x4 | 0x8;

/** The little of WebGPU this uses. */
interface GPUBuffer { size: number; destroy(): void }
interface GPUDevice {
  createBuffer(of: { size: number; usage: number }): GPUBuffer;
  createCommandEncoder(): { copyBufferToBuffer(from: GPUBuffer, at: number, to: GPUBuffer, into: number, size: number): void; finish(): unknown };
  queue: { submit(commands: unknown[]): void };
}

/** A state kept: a buffer for each of the simulation's. */
export type Copy = { buffers: GPUBuffer[] };

export interface Copies {
  /** Copies what the storage nodes hold now (they must have been used by a compute) into `into`, or a new copy. */
  save(nodes: readonly N[], into?: Copy): Copy;
  restore(nodes: readonly N[], from: Copy): void;
  drop(copy: Copy): void;
}

export function createCopies(renderer: WebGPURenderer): Copies {
  const backend = renderer.backend as unknown as { device: GPUDevice; get(of: object): { buffer?: GPUBuffer } };
  const held = (node: N): GPUBuffer => {
    const buffer = backend.get(node.value).buffer;
    if (!buffer) throw new Error('svertikGL: a state was kept before the simulation ran');
    return buffer;
  };
  const copy = (pairs: [GPUBuffer, GPUBuffer][]) => {
    const encoder = backend.device.createCommandEncoder();
    for (const [from, to] of pairs) encoder.copyBufferToBuffer(from, 0, to, 0, Math.min(from.size, to.size));
    backend.device.queue.submit([encoder.finish()]);
  };
  return {
    save(nodes, into) {
      const from = nodes.map(held);
      const kept = into ?? { buffers: from.map((b) => backend.device.createBuffer({ size: b.size, usage: COPIED })) };
      copy(from.map((b, i) => [b, kept.buffers[i]!]));
      return kept;
    },
    restore(nodes, kept) { copy(nodes.map((node, i) => [kept.buffers[i]!, held(node)])); },
    drop(kept) { for (const b of kept.buffers) b.destroy(); },
  };
}
