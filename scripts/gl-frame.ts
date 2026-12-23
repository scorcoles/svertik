// Paints one frame of a scene with svertikGL on this machine's GPU and writes it as a PNG: for what only the GPU
// paints (Texture, Relief, World…), which the command line's SVG renders leave as plain fills. Runs in Deno, whose
// WebGPU needs no browser; three draws into a canvas stand-in whose texture is read back.
//
//   deno run --unstable-webgpu --unstable-sloppy-imports --node-modules-dir=manual --allow-read --allow-write --allow-env \
//     scripts/gl-frame.ts scene.json 1.5 out.png [scale]
//
// The scene is a SceneV1 or a project ({ scene }); its time in seconds; the scale of its document (default 1).
// GL_PLAY=30: plays the scene from 0 up to that time first, as Play does. GL_POINTER=x0,y0,x1,y1: with the pointer moving.
// Fonts: Commit Mono (400, 700) is registered from the editor's packages; GL_FONT="Poppins 800=file.woff" adds one more
// (several, separated by commas).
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

// Pictures (Image Fill, images): decoded by ffmpeg into RGBA and handed to three as data, as no browser decodes them here.
/** Pictures still being decoded: the last picture is painted once they are all there. */
const loading = new Set<Promise<void>>();
if (!g.Image) {
  // (three's own module, by its real path: the one the painter loads.)
  const core = Deno.realPathSync(new URL('packages/gl/node_modules/three/build/three.core.js', root));
  const { Texture } = await import(`file://${core}`);
  // A texture whose picture is decoded data is uploaded as data.
  Object.defineProperty(Texture.prototype, 'isDataTexture', { get() { return this._isData ?? !!this.image?.decoded; }, set(v: boolean) { this._isData = v; }, configurable: true });
  g.Image = class {
    naturalWidth = 0; naturalHeight = 0; width = 0; height = 0; data: Uint8Array | null = null; decoded = false;
    onload: (() => void) | null = null; onerror: (() => void) | null = null; crossOrigin = '';
    set src(href: string) {
      let done = () => {};
      const wait: Promise<void> = new Promise<void>((ok) => { done = ok; }).then(() => { loading.delete(wait); });
      loading.add(wait);
      queueMicrotask(() => {
        try {
          const bytes = href.startsWith('data:') ? Uint8Array.from(atob(href.slice(href.indexOf(',') + 1)), (c) => c.charCodeAt(0)) : Deno.readFileSync(href);
          const probe = new Deno.Command('ffprobe', { args: ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', '-i', 'pipe:0'], stdin: 'piped', stdout: 'piped' }).spawn();
          const w0 = probe.stdin.getWriter(); w0.write(bytes).then(() => w0.close());
          probe.output().then(async (o) => {
            const [w, h] = new TextDecoder().decode(o.stdout).trim().split(',').map(Number);
            const dec = new Deno.Command('ffmpeg', { args: ['-v', 'error', '-i', 'pipe:0', '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'], stdin: 'piped', stdout: 'piped' }).spawn();
            const w1 = dec.stdin.getWriter(); w1.write(bytes).then(() => w1.close());
            const out = await dec.output();
            this.data = out.stdout; this.width = this.naturalWidth = w!; this.height = this.naturalHeight = h!; this.decoded = true;
            this.onload?.();
          }).catch(() => this.onerror?.()).finally(done);
        } catch { this.onerror?.(); done(); }
      });
    }
  };
}

// The SVG importer uses DOMParser: happy-dom's, as the command line does.
if (!g.DOMParser) {
  const { Window } = await import(new URL('packages/cli/node_modules/happy-dom/lib/index.js', root).href);
  g.DOMParser = new Window().DOMParser;
}
const engineSrc = new URL('packages/engine/src/index.ts', root).href;
const glSrc = new URL('packages/gl/src/index.ts', root).href;
const { builtins, createEngine, initKernels, registerFont, sampleScene, setPictureReader } = await import(engineSrc);
// Pictures as pixels for the engine (Field › Image), decoded at once by ffmpeg.
const pixelsOf = new Map<string, unknown>();
setPictureReader((href: string) => {
  if (pixelsOf.has(href)) return pixelsOf.get(href);
  let out: unknown = null;
  try {
    const bytes = href.startsWith('data:') ? Uint8Array.from(atob(href.slice(href.indexOf(',') + 1)), (c) => c.charCodeAt(0)) : Deno.readFileSync(href);
    const run = (args: string[]) => {
      const tmp = Deno.makeTempFileSync();
      Deno.writeFileSync(tmp, bytes);
      const o = new Deno.Command(args[0]!, { args: [...args.slice(1), tmp], stdout: 'piped' }).outputSync();
      Deno.removeSync(tmp);
      return o.stdout;
    };
    const [w, h] = new TextDecoder().decode(run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', '-i'])).trim().split(',').map(Number);
    const tmp = Deno.makeTempFileSync();
    Deno.writeFileSync(tmp, bytes);
    const data = new Deno.Command('ffmpeg', { args: ['-v', 'error', '-i', tmp, '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'], stdout: 'piped' }).outputSync().stdout;
    Deno.removeSync(tmp);
    out = { data, width: w, height: h };
  } catch { out = null; }
  pixelsOf.set(href, out);
  return out;
});
const { createGLView, glModifiers } = await import(glSrc);

await initKernels();
for (const weight of [400, 700]) {
  const font = new URL(`apps/editor/node_modules/@fontsource/commit-mono/files/commit-mono-latin-${weight}-normal.woff`, root);
  try {
    const data = Deno.readFileSync(font);
    await registerFont(`Commit Mono ${weight}`, data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
  } catch { /* no font: texts in it are left out */ }
}
for (const one of (Deno.env.get('GL_FONT') ?? '').split(',').filter(Boolean)) {
  const [name, file] = one.split('='), data = Deno.readFileSync(file!);
  await registerFont(name!, data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
}

const json = JSON.parse(Deno.readTextFileSync(file));
const scene = json.scene ?? json;
const time = Number(at), scale = Number(scaleArg);
const engine = createEngine(glModifiers(builtins), { locals: true });
// (Only for its size: with a fixed document any time will do, and time 0 has no simulation to catch up with on the CPU.)
const sizedAt = scene.document ? 0 : time;
const geo = engine.evaluateDocument({ ...sampleScene(scene, sizedAt), at: sizedAt }).geometry;
const [, , vw, vh] = geo.viewBox as number[];
canvas.width = Math.max(1, Math.round(vw * scale));
canvas.height = Math.max(1, Math.round(vh * scale));
const view = await createGLView(canvas as unknown as HTMLCanvasElement);
view.resize({ width: canvas.width, height: canvas.height });
// Again, now that the view runs compute shaders: what simulates on the GPU (Particles, Swarm) is left to it.
let frame = createEngine(glModifiers(builtins), { locals: true }).evaluateDocument({ ...sampleScene(scene, time), at: time }).geometry;
// Twice: what loads on the first (pictures, kept drawings) is in place for the second.
// GL_PLAY=fps: played from 0 up to that time at that rate first, as Play does (simulations step on from frame to frame).
const play = Number(Deno.env.get('GL_PLAY') ?? 0);
// GL_CLIP=seconds: from that time on, that many seconds more as numbered frames (out_0000.png…) at GL_FPS (30).
// GL_POINTER=x0,y0,x1,y1[,1]: while it plays, the pointer goes from one point to the other (document px; 1: pressed).
const [px0, py0, px1, py1, pressed = 0] = (Deno.env.get('GL_POINTER') ?? '').split(',').filter(Boolean).map(Number);
const pointer = (t: number) => py1 === undefined ? {} : { pointer: {
  posX: px0 + (px1 - px0) * t / time, posY: py0 + (py1 - py0) * t / time, velX: (px1 - px0) / time, velY: (py1 - py0) / time, inside: 1, down: pressed,
} };
let player = createEngine(glModifiers(builtins), { locals: true });
if (play > 0) {
  const spent = { engine: [] as number[], paint: [] as number[], gpu: [] as number[] }, timed = !!Deno.env.get('GL_TIMES');
  for (let t = 0; t < time; t += 1 / play) {
    const t0 = performance.now(), geo = player.evaluateDocument({ ...sampleScene(scene, t), at: t, ...pointer(t) }).geometry, t1 = performance.now();
    view.render(geo);
    const t2 = performance.now();
    if (timed) await device!.queue.onSubmittedWorkDone();
    spent.engine.push(t1 - t0); spent.paint.push(t2 - t1); spent.gpu.push(performance.now() - t2);
  }
  // GL_TIMES=1: the middle frame's time in the engine and in the painter (its CPU part), and until the GPU has done it, in ms.
  const middle = (list: number[]) => [...list].sort((a, b) => a - b)[list.length >> 1]?.toFixed(1);
  if (timed) console.log(`engine ${middle(spent.engine)} ms, paint ${middle(spent.paint)} ms, gpu ${middle(spent.gpu)} ms`);
  // (By the same engine: another's drawings are new ones to the view, and a Swarm on them starts again.)
  frame = player.evaluateDocument({ ...sampleScene(scene, time), at: time, ...pointer(time) }).geometry;
}
view.render(frame);
await new Promise((r) => setTimeout(r, Number(Deno.env.get('GL_WAIT') ?? 50)));
// (One picture may bring another: a map with its own.)
for (let i = 0; i < 5 && loading.size; i++) { await Promise.all(loading); view.render(frame); }
view.render(frame);
// GL_FRAMES=n: that many more frames of the same picture first (what grows from frame to frame, as a Reaction).
for (let i = Number(Deno.env.get('GL_FRAMES') ?? 0); i > 0; i--) view.render(frame);

async function write(out: string) {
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
}
const clip = Number(Deno.env.get('GL_CLIP') ?? 0);
if (clip > 0) {
  // (Played on by the engine that played up to the start: simulations carry on from frame to frame.)
  if (!(play > 0)) player = createEngine(glModifiers(builtins), { locals: true });
  const fps = Number(Deno.env.get('GL_FPS') ?? 30), count = Math.round(clip * fps);
  for (let k = 0; k < count; k++) {
    const t = time + k / fps;
    view.render(player.evaluateDocument({ ...sampleScene(scene, t), at: t, ...pointer(t) }).geometry);
    await device!.queue.onSubmittedWorkDone();
    await write(out.replace(/\.png$/, '') + `_${String(k).padStart(4, '0')}.png`);
  }
  console.log(`${out}: ${count} frames of ${canvas.width}×${canvas.height} from ${time}s`);
} else {
  await write(out);
  console.log(`${out}: ${canvas.width}×${canvas.height} at ${time}s`);
}
view.dispose();
Deno.exit(0);
