import { describe, expect, it } from 'vitest';
import { builtins, createEngine, GlbError, packModel, readGlb, solidBatchOf, unpackModel, validateScene, type SceneV1 } from '@svertik/engine';
import { modelFromGlb } from '../src/model';
import { glModifiers } from '../src/modifiers';
import { createPainter } from '../src/painter';
import { solidMesh } from '../src/solids';

/** A GLB of one mesh: a closed box of 1 × 2 × 3, moved and turned by its node, in two materials. */
function glb(change: (json: any) => void = () => {}, normals = false): Uint8Array {
  const at = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [i & 1 ? 1 : 0, i & 2 ? 2 : 0, i & 4 ? 3 : 0]);
  // (Counter-clockwise seen from outside, as glTF asks.)
  const index = [4, 5, 7, 4, 7, 6, 1, 0, 2, 1, 2, 3, 5, 1, 3, 5, 3, 7, 0, 4, 6, 0, 6, 2, 6, 7, 3, 6, 3, 2, 0, 1, 5, 0, 5, 4];
  const bin = new Uint8Array(96 + 72 + 64 + 96), view = new DataView(bin.buffer);
  at.forEach((v, i) => view.setFloat32(i * 4, v, true));
  index.forEach((v, i) => view.setUint16(96 + i * 2, v, true));
  for (let i = 0; i < 8; i++) { view.setFloat32(168 + i * 8, i & 1, true); view.setFloat32(172 + i * 8, (i >> 1) & 1, true); }
  for (let i = 0; i < 8; i++) { const n = [0, 1, 2].map((k) => ((i >> k) & 1 ? 1 : -1) / Math.sqrt(3)); n.forEach((v, k) => view.setFloat32(232 + i * 12 + k * 4, v, true)); }
  const attributes = { POSITION: 0, TEXCOORD_0: 3, ...(normals ? { NORMAL: 4 } : {}) };
  const json: any = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ children: [1], translation: [10, 0, 0] }, { mesh: 0, scale: [2, 2, 2] }],
    meshes: [{ primitives: [{ attributes, indices: 1, material: 0 }, { attributes, indices: 2, material: 1 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 1] } }, { pbrMetallicRoughness: { baseColorFactor: [0, 0, 1, 1] }, doubleSided: true }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 8, type: 'VEC3' }, { bufferView: 1, componentType: 5123, count: 18, type: 'SCALAR' }, { bufferView: 1, byteOffset: 36, componentType: 5123, count: 18, type: 'SCALAR' }, { bufferView: 2, componentType: 5126, count: 8, type: 'VEC2' }, { bufferView: 3, componentType: 5126, count: 8, type: 'VEC3' }],
    bufferViews: [{ buffer: 0, byteLength: 96 }, { buffer: 0, byteOffset: 96, byteLength: 72 }, { buffer: 0, byteOffset: 168, byteLength: 64 }, { buffer: 0, byteOffset: 232, byteLength: 96 }], buffers: [{ byteLength: bin.length }],
  };
  change(json);
  let text = JSON.stringify(json); while (text.length % 4) text += ' ';
  const head = new TextEncoder().encode(text), out = new Uint8Array(28 + head.length + bin.length), o = new DataView(out.buffer);
  [0x46546c67, 2, out.length, head.length, 0x4e4f534a].forEach((v, i) => o.setUint32(i * 4, v, true));
  out.set(head, 20); o.setUint32(20 + head.length, bin.length, true); o.setUint32(24 + head.length, 0x004e4942, true); out.set(bin, 28 + head.length);
  return out;
}
const PICTURE = 'data:image/png;base64,iVBORw0KGgo=';
const pictured = (json: any) => { json.images = [{ uri: PICTURE }]; json.textures = [{ source: 0 }]; json.materials[0].pbrMetallicRoughness.baseColorTexture = { index: 0 }; };
const scene = (mesh: string | undefined, stack: object[] = [], params: object = {}) => ({ version: 1, document: { width: 800, height: 600 }, objects: [{ kind: 'shape', id: 'o', name: 'O', shape: 'model', mesh, params: { size: 300, ...params }, stack }] }) as unknown as SceneV1;
const drawn = (mesh: string, stack: object[] = [], params: object = {}) => createEngine(glModifiers(builtins), { locals: true }).evaluateDocument(scene(mesh, stack, params)).geometry;
const problem = (bytes: Uint8Array) => readGlb(bytes).then(() => 'read', (e: GlbError) => e.problem);

describe('Model (GLB)', () => {
  it('reads a box where its nodes put it, centred, its longest side 1, every face looking out', async () => {
    for (const mirrored of [false, true]) for (const normals of [false, true]) {
      const { model, triangles, left } = await readGlb(glb((j) => { if (mirrored) j.nodes[1].scale = [-2, 2, 2]; }, normals));
      expect(triangles).toEqual([12, 12]); expect(left).toEqual([]);
      const box = [0, 1, 2].map((k) => Math.max(...model.positions.filter((_, i) => i % 3 === k)));
      expect(box[0]).toBeCloseTo(1 / 6); expect(box[1]).toBeCloseTo(1 / 3); expect(box[2]).toBeCloseTo(0.5);
      expect(model.parts.map((p) => [p.color, p.count, !!p.twoSided])).toEqual([['#ff0000', 18, false], ['#0000ff', 18, true]]);
      for (let i = 0; i < model.index.length; i += 3) {
        const [p, q, r] = [0, 1, 2].map((k) => [...model.positions.subarray(model.index[i + k]! * 3, model.index[i + k]! * 3 + 3)]) as [number[], number[], number[]];
        const e = q.map((v, k) => v - p[k]!), f = r.map((v, k) => v - p[k]!), n = [e[1]! * f[2]! - e[2]! * f[1]!, e[2]! * f[0]! - e[0]! * f[2]!, e[0]! * f[1]! - e[1]! * f[0]!];
        // (The box is about the origin: out is away from it.)
        expect(n.reduce((s, v, k) => s + v * (p[k]! + q[k]! + r[k]!), 0)).toBeGreaterThan(0);
        for (let k = 0; k < 3; k++) { const own = model.normals.subarray(model.index[i + k]! * 3); expect(n[0]! * own[0]! + n[1]! * own[1]! + n[2]! * own[2]!).toBeGreaterThan(0); }
      }
    }
  });
  it('is kept as text and read back the same', async () => {
    const { model } = await readGlb(glb(pictured)), back = unpackModel(packModel(model))!;
    expect([...back.index]).toEqual([...model.index]); expect(back.parts).toEqual(model.parts); expect(back.pictures).toEqual([PICTURE]);
    back.positions.forEach((v, i) => expect(v).toBeCloseTo(model.positions[i]!, 4));
    expect(unpackModel('{}')).toBeNull(); expect(unpackModel('no')).toBeNull();
  });
  it('says what it leaves out and why it can’t read a file', async () => {
    expect((await readGlb(glb((j) => { j.animations = [{}]; j.materials[0].alphaMode = 'BLEND'; }))).left.sort()).toEqual(['animation', 'transparency']);
    expect(await problem(glb((j) => { j.extensionsRequired = ['KHR_draco_mesh_compression']; }))).toBe('draco');
    expect(await problem(glb((j) => { j.extensionsRequired = ['X_odd']; }))).toBe('extension');
    expect(await problem(glb((j) => { j.buffers[0].uri = 'other.bin'; }))).toBe('outside-files');
    expect(await problem(glb((j) => { j.nodes = [{}]; }))).toBe('empty');
    expect(await problem(glb((j) => { j.accessors[0].bufferView = 9; }))).toBe('damaged');
    expect(await problem(new TextEncoder().encode('hello'))).toBe('not-gltf');
  });
  it('poses a skinned mesh by its joints', async () => {
    const { model } = await readGlb(glb((j) => {
      // Every corner on the one joint, which makes it twice as tall; the mesh's own node counts for nothing.
      j.nodes = [{ mesh: 0, skin: 0, scale: [50, 1, 1] }, { scale: [1, 2, 1] }]; j.scenes[0].nodes = [0, 1]; j.skins = [{ joints: [1] }];
      j.accessors.push({ componentType: 5121, count: 8, type: 'VEC4' }, { componentType: 5126, count: 8, type: 'VEC4', sparse: { count: 8, indices: { bufferView: 4, componentType: 5121 }, values: { bufferView: 5 } } });
      const ones = new Float32Array(32); for (let i = 0; i < 8; i++) ones[i * 4] = 1;
      const uri = (b: Uint8Array) => `data:;base64,${btoa(String.fromCharCode(...b))}`;
      j.buffers.push({ uri: uri(Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7])) }, { uri: uri(new Uint8Array(ones.buffer)) });
      j.bufferViews.push({ buffer: 1, byteLength: 8 }, { buffer: 2, byteLength: 128 });
      for (const p of j.meshes[0].primitives) Object.assign(p.attributes, { JOINTS_0: 5, WEIGHTS_0: 6 });
    }));
    // 1 × 4 × 3.
    const box = [0, 1, 2].map((k) => Math.max(...model.positions.filter((_, i) => i % 3 === k)));
    expect(box[0]).toBeCloseTo(0.125); expect(box[1]).toBeCloseTo(0.5); expect(box[2]).toBeCloseTo(0.375);
  });
  it('stays one solid on the GPU, in its own colours and pictures or in one', async () => {
    const { mesh } = await modelFromGlb(glb(pictured));
    for (const stack of [[], [{ id: 'm', type: 'material', params: {} }], [{ id: 'c', type: 'clone3d', params: {} }], [{ id: 't', type: 'texture', params: {} }], [{ id: 'b', type: 'bevel', params: {} }]]) {
      const g = drawn(mesh, stack);
      expect(g.shapes).toHaveLength(1);
      const painter = createPainter();
      expect(() => painter.update(g, 1)).not.toThrow();
    }
    const own = solidBatchOf(drawn(mesh).shapes[0]!)!, one = solidBatchOf(drawn(mesh, [], { paint: 'one', fillColor: '#00ff00' }).shapes[0]!)!;
    expect(solidMesh(own).parts.map((p) => own.faces[p.first]!.base).map((b) => [b.style.fill, b.imageFill?.href])).toEqual([['#ff0000', PICTURE], ['#0000ff', undefined]]);
    expect(solidMesh(one).parts.map((p) => one.faces[p.first]!.base.style.fill)).toEqual(['#00ff00']);
  });
  it('is worked out once while it only turns', async () => {
    const { mesh } = await modelFromGlb(glb()), metal = [{ id: 'm', type: 'material', params: { glass: 0 } }];
    const [a, b] = [10, 50].map((rotateY) => solidBatchOf(drawn(mesh, metal, { rotateY }).shapes[0]!)!);
    expect(a!.body).toBe(b!.body); expect(a!.faces).toBe(b!.faces);
  });
  it('is made lighter when it has too many triangles', async () => {
    // (A grid of 40 × 40 squares, nearly flat.)
    const n = 41, at = new Float32Array(n * n * 3), index: number[] = [];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { at.set([x, y, Math.sin(x / 9) * 2], (y * n + x) * 3); if (x && y) { const i = y * n + x; index.push(i - n - 1, i - n, i, i - n - 1, i, i - 1); } }
    const bytes = new Uint8Array(at.byteLength + index.length * 4); bytes.set(new Uint8Array(at.buffer)); bytes.set(new Uint8Array(Uint32Array.from(index).buffer), at.byteLength);
    let s = ''; for (const b of bytes) s += String.fromCharCode(b);
    const file = new TextEncoder().encode(JSON.stringify({ asset: { version: '2.0' }, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }], accessors: [{ bufferView: 0, componentType: 5126, count: n * n, type: 'VEC3' }, { bufferView: 1, componentType: 5125, count: index.length, type: 'SCALAR' }], bufferViews: [{ buffer: 0, byteLength: at.byteLength }, { buffer: 0, byteOffset: at.byteLength, byteLength: index.length * 4 }], buffers: [{ byteLength: bytes.length, uri: `data:;base64,${btoa(s)}` }] }));
    const { triangles } = await modelFromGlb(file, { most: 400 });
    expect(triangles[0]).toBe(3200); expect(triangles[1]).toBeLessThanOrEqual(440); expect(triangles[1]).toBeGreaterThan(50);
    await expect(readGlb(file, { most: 400 })).rejects.toMatchObject({ problem: 'too-large' });
  });
  it('warns of a Model with nothing in it', async () => {
    expect(validateScene(scene(undefined)).warnings.join()).toContain('mesh');
    expect(validateScene(scene('{}')).warnings.join()).toContain('mesh');
    expect(validateScene(scene((await modelFromGlb(glb())).mesh))).toEqual({ errors: [], warnings: [] });
  });
});
