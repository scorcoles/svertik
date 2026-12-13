// Paints one frame of a scene with svertikGL on this machine's GPU and writes it as a PNG: for what only the GPU
// paints (Texture, Relief, World…), which the command line's SVG renders leave as plain fills. Runs in Deno, whose
// WebGPU needs no browser; three draws into a canvas stand-in whose texture is read back.
//
//   deno run --unstable-webgpu --unstable-sloppy-imports --node-modules-dir=manual --allow-read --allow-write --allow-env \
//     scripts/gl-frame.ts scene.json 1.5 out.png [scale]
//
// The scene is a SceneV1 or a project ({ scene }); its time in seconds; the scale of its document (default 1).
// GL_PLAY=30: plays the scene from 0 up to that time first, as Play does.
// Fonts: Commit Mono (400, 700) is registered from the editor's packages; other families are not loaded.
// Simulations that step frame by frame on the GPU (Swarm, Particles, Rope) catch up as they do when time jumps.
const root = new URL('../', import.meta.url);
const [file, at = '0', out = 'frame.png', scaleArg = '1'] = Deno.args;
if (!file) {
  console.error('usage: gl-frame.ts scene.json [seconds] [out.png] [scale]');
  Deno.exit(2);
}

// The canvas three is given: its 'webgpu' context hands over a texture of ours, which is then read back.
let texture: GPUTexture | null = null;
let device: GPUDevice | null = null;
let format: GPUTextureFormat = 'bgra8unorm';
const canvas = {
  width: 1, height: 1, style: {},
  addEventListener() {}, removeEventListener() {},
  getBoundingClientRect() { return { width: canvas.width, height: canvas.height }; },
  getContext(kind: string) {
    if (kind !== 'webgpu') return null;
    return {
      configure(c: { device: GPUDevice; format: GPUTextureFormat }) { device = c.device; format = c.format; texture = null; },
      unconfigure() {},
      getCurrentTexture() {
        if (!texture || texture.width !== canvas.width || texture.height !== canvas.height) {
          texture?.destroy();
          texture = device!.createTexture({ size: [canvas.width, canvas.height], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
        }
        return texture;
      },
    };
  },
};
const g = globalThis as Record<string, unknown>;
g.requestAnimationFrame ??= (f: (t: number) => void) => setTimeout(() => f(performance.now()), 16);
g.cancelAnimationFrame ??= (id: number) => clearTimeout(id);
g.self ??= globalThis;
g.devicePixelRatio ??= 1;

// The SVG importer uses DOMParser: happy-dom's, as the command line does.
if (!g.DOMParser) {
  const { Window } = await import(new URL('packages/cli/node_modules/happy-dom/lib/index.js', root).href);
  g.DOMParser = new Window().DOMParser;
}
const engineSrc = new URL('packages/engine/src/index.ts', root).href;
const glSrc = new URL('packages/gl/src/index.ts', root).href;
const { builtins, createEngine, initKernels, registerFont, sampleScene } = await import(engineSrc);
const { createGLView, glModifiers } = await import(glSrc);

await initKernels();
for (const weight of [400, 700]) {
  const font = new URL(`apps/editor/node_modules/@fontsource/commit-mono/files/commit-mono-latin-${weight}-normal.woff`, root);
  try {
    const data = Deno.readFileSync(font);
    await registerFont(`Commit Mono ${weight}`, data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
  } catch { /* no font: texts in it are left out */ }
}

const json = JSON.parse(Deno.readTextFileSync(file));
const scene = json.scene ?? json;
const time = Number(at), scale = Number(scaleArg);
const engine = createEngine(glModifiers(builtins), { locals: true });
const geo = engine.evaluateDocument({ ...sampleScene(scene, time), at: time }).geometry;
const [, , vw, vh] = geo.viewBox as number[];
canvas.width = Math.max(1, Math.round(vw * scale));
canvas.height = Math.max(1, Math.round(vh * scale));
const view = await createGLView(canvas as unknown as HTMLCanvasElement);
view.resize({ width: canvas.width, height: canvas.height });
// Again, now that the view runs compute shaders: what simulates on the GPU (Particles, Swarm) is left to it.
const frame = createEngine(glModifiers(builtins), { locals: true }).evaluateDocument({ ...sampleScene(scene, time), at: time }).geometry;
// Twice: what loads on the first (pictures, kept drawings) is in place for the second.
// GL_PLAY=fps: played from 0 up to that time at that rate first, as Play does (simulations step on from frame to frame).
const play = Number(Deno.env.get('GL_PLAY') ?? 0);
if (play > 0) {
  const player = createEngine(glModifiers(builtins), { locals: true });
  for (let t = 0; t < time; t += 1 / play) view.render(player.evaluateDocument({ ...sampleScene(scene, t), at: t }).geometry);
}
view.render(frame);
await new Promise((r) => setTimeout(r, 50));
view.render(frame);
// GL_FRAMES=n: that many more frames of the same picture first (what grows from frame to frame, as a Reaction).
for (let i = Number(Deno.env.get('GL_FRAMES') ?? 0); i > 0; i--) view.render(frame);

// Read back: rows padded to 256 bytes, as copies to a buffer need.
const w = canvas.width, h = canvas.height, row = Math.ceil((w * 4) / 256) * 256;
const buffer = device!.createBuffer({ size: row * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
const encoder = device!.createCommandEncoder();
encoder.copyTextureToBuffer({ texture: texture! }, { buffer, bytesPerRow: row }, [w, h]);
device!.queue.submit([encoder.finish()]);
await buffer.mapAsync(GPUMapMode.READ);
const raw = new Uint8Array(buffer.getMappedRange());
const bgra = format.startsWith('bgra');
// PNG rows: a filter byte (0) and RGBA; colours un-premultiplied (the canvas is premultiplied alpha).
const rows = new Uint8Array(h * (1 + w * 4));
for (let y = 0; y < h; y++) {
  const o = y * (1 + w * 4);
  for (let x = 0; x < w; x++) {
    const i = y * row + x * 4, j = o + 1 + x * 4, a = raw[i + 3]!;
    const un = (v: number) => (a ? Math.min(255, Math.round((v * 255) / a)) : 0);
    rows[j] = un(raw[i + (bgra ? 2 : 0)]!);
    rows[j + 1] = un(raw[i + 1]!);
    rows[j + 2] = un(raw[i + (bgra ? 0 : 2)]!);
    rows[j + 3] = a;
  }
}
buffer.unmap();

const deflated = new Uint8Array(await new Response(new Blob([rows]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (bytes: Uint8Array) => { let c = 0xffffffff; for (const b of bytes) c = crcTable[(c ^ b) & 0xff]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type: string, data: Uint8Array) => {
  const body = new Uint8Array(4 + data.length);
  body.set(new TextEncoder().encode(type));
  body.set(data, 4);
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  out.set(body, 4);
  dv.setUint32(8 + data.length, crc(body));
  return out;
};
const header = new Uint8Array(13);
const hv = new DataView(header.buffer);
hv.setUint32(0, w); hv.setUint32(4, h);
header.set([8, 6, 0, 0, 0], 8);
const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflated), chunk('IEND', new Uint8Array())];
const png = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
let offset = 0;
for (const p of parts) { png.set(p, offset); offset += p.length; }
Deno.writeFileSync(out, png);
console.log(`${out}: ${w}×${h} at ${time}s`);
view.dispose();
Deno.exit(0);
