// A frame in one submission. three hands the GPU each painting and each computation on its own as soon as it is
// recorded, which a phone pays for every time (a scene with Neon: eighteen a frame). Here they are held while a frame
// is being painted and handed over together, in the same order. What is written to a buffer in between (a pass's
// numbers) has to keep its place among them: it goes as a copy from one buffer that is filled just before.

// (WebGPU's own types aren't known wherever this is compiled, the editor for one: its objects go untyped.)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Gpu = any;

/** The most a single write may be to wait with the rest; a larger one (a drawing's vertices) is written at once. */
const SMALL = 1 << 16;
// (GPUBufferUsage's, by number: the types here don't know the global.)
const MAP_READ = 1, COPY_SRC = 4, COPY_DST = 8;

/** The most commands handed over together: a simulation that catches up takes thousands of steps, and so long a piece of work at once makes the system take the GPU away. */
const TOGETHER = 48;

export interface Submissions {
  /** From here to `end`, what is submitted waits. */
  begin(): void;
  end(): void;
}

/** `onCanvas`: whether what is being painted goes on the canvas (nothing of its smoothing or its depth is read again: it isn't kept). */
export function createSubmissions(device: Gpu, onCanvas: () => boolean = () => false): Submissions {
  const queue = device.queue;
  const submit = queue.submit.bind(queue), write = queue.writeBuffer.bind(queue) as (buffer: Gpu, offset: number, data: BufferSource, from?: number, size?: number) => void;
  const encoderOf = device.createCommandEncoder.bind(device);
  let holding = false, used = 0, room = 1 << 18;
  let bytes = new Uint8Array(room), staging: Gpu | null = null, copying: Gpu | null = null;
  const waiting: Gpu[] = [];
  const flush = () => {
    if (copying) { waiting.push(copying.finish()); copying = null; }
    if (!waiting.length) return;
    if (used) write(staging!, 0, bytes as BufferSource, 0, used);
    used = 0;
    submit(waiting.splice(0));
  };
  /** Before whatever can't wait its turn: what is held goes first, so the order stays. */
  const before = <T extends object, K extends keyof T>(of: T, name: K) => {
    // (Not every WebGPU has them all: Deno's lacks copyExternalImageToTexture.)
    if (typeof of[name] !== 'function') return;
    const own = (of[name] as (...args: unknown[]) => unknown).bind(of);
    (of as Record<K, unknown>)[name] = (...args: unknown[]) => { flush(); return own(...args); };
  };
  queue.submit = ((list: Iterable<Gpu>) => {
    if (!holding) { submit(list); return undefined; }
    if (copying) { waiting.push(copying.finish()); copying = null; }
    waiting.push(...list);
    if (waiting.length >= TOGETHER) flush();
    return undefined;
  });
  queue.writeBuffer = ((buffer: Gpu, offset: number, data: ArrayBuffer | ArrayBufferView, from = 0, count?: number) => {
    // (Nothing waits: it goes before all that comes, as it is.)
    if (!holding || (!waiting.length && !copying)) return write(buffer, offset, data as BufferSource, from, count);
    const view = ArrayBuffer.isView(data), unit = (view && (data as Uint8Array).BYTES_PER_ELEMENT) || 1;
    const size = count === undefined ? data.byteLength - from * unit : count * unit;
    if (size > SMALL) { flush(); return write(buffer, offset, data as BufferSource, from, count); }
    if (used + size > room) { flush(); room *= 2; bytes = new Uint8Array(room); staging?.destroy(); staging = null; }
    staging ??= device.createBuffer({ label: 'writes', size: room, usage: COPY_SRC | COPY_DST });
    bytes.set(view ? new Uint8Array(data.buffer, data.byteOffset + from * unit, size) : new Uint8Array(data, from, size), used);
    copying ??= encoderOf();
    copying.copyBufferToBuffer(staging, used, buffer, offset, size);
    used += size;
    return undefined;
  });
  before(queue, 'writeTexture');
  before(queue, 'copyExternalImageToTexture');
  before(queue, 'onSubmittedWorkDone');
  // What is let go or read back may be in what waits.
  const buffers = device.createBuffer.bind(device), textures = device.createTexture.bind(device);
  device.createBuffer = (descriptor: Gpu) => {
    const made = buffers(descriptor);
    before(made, 'destroy');
    if (descriptor.usage & MAP_READ) before(made, 'mapAsync');
    return made;
  };
  device.createTexture = (descriptor: Gpu) => { const made = textures(descriptor); before(made, 'destroy'); return made; };
  // The canvas is painted once a frame: a phone's GPU needn't store the samples of its smoothing, nor its depth.
  device.createCommandEncoder = (descriptor: Gpu) => {
    const made = encoderOf(descriptor);
    const pass = made.beginRenderPass.bind(made);
    made.beginRenderPass = (d: Gpu) => {
      if (onCanvas()) {
        for (const a of d.colorAttachments) if (a?.resolveTarget && a.loadOp === 'clear') a.storeOp = 'discard';
        const depth = d.depthStencilAttachment;
        if (depth?.depthLoadOp === 'clear') depth.depthStoreOp = 'discard';
        if (depth?.stencilLoadOp === 'clear') depth.stencilStoreOp = 'discard';
      }
      return pass(d);
    };
    return made;
  };
  return {
    begin() { holding = true; },
    end() { holding = false; flush(); },
  };
}
