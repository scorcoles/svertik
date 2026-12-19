// Reads a glTF 2.0 file (.glb, or a .gltf that carries its data inside) as one still model: its default scene, every
// mesh where its node puts it (skinned ones in the pose they are saved in), with each material's colour and picture.
import { bytesOf, type Model3D, type ModelPart } from './model3d';

export interface GlbOptions {
  /** More triangles than this are simplified (with `simplify`) or refused. */
  most?: number;
  /** Fewer triangles for a part: new indices into the same corners, about `target` of them. */
  simplify?(index: Uint32Array, positions: Float32Array, target: number): Uint32Array;
  /** EXT_meshopt_compression: meshoptimizer's decoder. */
  meshopt?(count: number, stride: number, source: Uint8Array, mode: string, filter?: string): Uint8Array;
  /** A picture as the address to keep it by (a smaller one, if wanted); its own bytes as they are without it. */
  picture?(bytes: Uint8Array<ArrayBuffer>, type: string): Promise<string>;
}
/** What the file has that svertik leaves out. */
export type GlbLeft = 'animation' | 'transparency' | 'vertex-colors' | 'pictures';
export interface GlbModel { model: Model3D; /** Its triangles in the file, and now. */ triangles: [number, number]; left: GlbLeft[] }
/** Why a file can't be read. */
export type GlbProblem = 'not-gltf' | 'outside-files' | 'draco' | 'meshopt' | 'extension' | 'empty' | 'too-large' | 'damaged';
export class GlbError extends Error { constructor(readonly problem: GlbProblem, readonly detail = '') { super(`svertik: can't read this model (${problem}${detail ? `: ${detail}` : ''})`); } }

type Json = Record<string, any>;
/** 4 × 4, by columns, as glTF has them. */
type M4 = number[];
const ONE: M4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const times = (a: M4, b: M4): M4 => Array.from({ length: 16 }, (_, i) => { const r = i % 4, c = i - r; return a[r]! * b[c]! + a[r + 4]! * b[c + 1]! + a[r + 8]! * b[c + 2]! + a[r + 12]! * b[c + 3]!; });
function placeOf(n: Json): M4 {
  if (n.matrix) return n.matrix as M4;
  const [x, y, z, w] = (n.rotation ?? [0, 0, 0, 1]) as [number, number, number, number], [a, b, c] = (n.scale ?? [1, 1, 1]) as [number, number, number], t = (n.translation ?? [0, 0, 0]) as number[];
  return [
    (1 - 2 * (y * y + z * z)) * a, 2 * (x * y + z * w) * a, 2 * (x * z - y * w) * a, 0,
    2 * (x * y - z * w) * b, (1 - 2 * (x * x + z * z)) * b, 2 * (y * z + x * w) * b, 0,
    2 * (x * z + y * w) * c, 2 * (y * z - x * w) * c, (1 - 2 * (x * x + y * y)) * c, 0,
    t[0]!, t[1]!, t[2]!, 1,
  ];
}
/** What a matrix does to what way a surface faces (its cofactors), by columns; and whether it mirrors. */
function facingOf(m: M4): { n: number[]; mirrors: boolean } {
  const [a, b, c, , d, e, f, , g, h, i] = m as [number, number, number, number, number, number, number, number, number, number, number];
  const n = [e * i - f * h, f * g - d * i, d * h - e * g, c * h - b * i, a * i - c * g, b * g - a * h, b * f - c * e, c * d - a * f, a * e - b * d];
  const mirrors = a * n[0]! + b * n[1]! + c * n[2]! < 0;
  return { n: mirrors ? n.map((v) => -v) : n, mirrors };
}

const KNOWN = new Set(['KHR_mesh_quantization', 'KHR_texture_transform', 'EXT_meshopt_compression', 'KHR_meshopt_compression', 'EXT_texture_webp', 'KHR_materials_pbrSpecularGlossiness']);
const SIZES: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const KINDS: Record<number, [size: number, get: 'getInt8' | 'getUint8' | 'getInt16' | 'getUint16' | 'getUint32' | 'getFloat32', most: number]> = {
  5120: [1, 'getInt8', 127], 5121: [1, 'getUint8', 255], 5122: [2, 'getInt16', 32767], 5123: [2, 'getUint16', 65535], 5125: [4, 'getUint32', 1], 5126: [4, 'getFloat32', 1],
};
const hex = (rgb: readonly number[]) => `#${[0, 1, 2].map((k) => { const v = Math.min(1, Math.max(0, rgb[k] ?? 1)); return Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255).toString(16).padStart(2, '0'); }).join('')}`;

function fileOf(bytes: Uint8Array): { json: Json; bin: Uint8Array | null } {
  const at = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), text = (b: Uint8Array) => JSON.parse(new TextDecoder().decode(b)) as Json;
  try {
    if (bytes.length > 20 && at.getUint32(0, true) === 0x46546c67) {
      if (at.getUint32(4, true) !== 2) throw new GlbError('not-gltf', 'version 1');
      let json: Json | null = null, bin: Uint8Array | null = null;
      for (let o = 12; o + 8 <= bytes.length;) {
        const size = at.getUint32(o, true), kind = at.getUint32(o + 4, true), chunk = bytes.subarray(o + 8, o + 8 + size);
        if (kind === 0x4e4f534a) json ??= text(chunk); else if (kind === 0x004e4942) bin ??= chunk;
        o += 8 + size;
      }
      if (json) return { json, bin };
    } else { const json = text(bytes); if (json.asset?.version?.startsWith('2')) return { json, bin: null }; }
  } catch (e) { if (e instanceof GlbError) throw e; }
  throw new GlbError('not-gltf');
}

export async function readGlb(bytes: Uint8Array, options: GlbOptions = {}): Promise<GlbModel> {
  const { json, bin } = fileOf(bytes), left = new Set<GlbLeft>(), accessors = new Map<number, Float64Array>();
  for (const name of (json.extensionsRequired ?? []) as string[]) {
    if (name === 'KHR_draco_mesh_compression') throw new GlbError('draco');
    // (Compressed pictures can be done without; anything else says the shapes themselves can't be read.)
    if (!KNOWN.has(name) && name !== 'KHR_texture_basisu' && !name.startsWith('KHR_materials')) throw new GlbError('extension', name);
  }
  try { return await build(); } catch (e) { throw e instanceof GlbError ? e : new GlbError('damaged', e instanceof Error ? e.message : ''); }

  function bufferOf(i: number): Uint8Array {
    const uri = json.buffers[i].uri as string | undefined;
    if (uri === undefined) { if (!bin) throw new GlbError('damaged', 'no data'); return bin; }
    if (!uri.startsWith('data:')) throw new GlbError('outside-files', uri);
    return bytesOf(uri.slice(uri.indexOf(',') + 1));
  }
  function viewOf(i: number): { bytes: Uint8Array; stride?: number } {
    const v = json.bufferViews[i] as Json, packed = v.extensions?.EXT_meshopt_compression ?? v.extensions?.KHR_meshopt_compression;
    if (packed) {
      if (!options.meshopt) throw new GlbError('meshopt');
      return { bytes: options.meshopt(packed.count, packed.byteStride, bufferOf(packed.buffer).subarray(packed.byteOffset ?? 0, (packed.byteOffset ?? 0) + packed.byteLength), packed.mode, packed.filter), stride: packed.byteStride };
    }
    return { bytes: bufferOf(v.buffer).subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength), stride: v.byteStride };
  }
  function numbers(view: number, offset: number, kind: number, count: number, size: number, whole: boolean): Float64Array {
    const { bytes: b, stride } = viewOf(view), at = new DataView(b.buffer, b.byteOffset, b.byteLength), [wide, get, most] = KINDS[kind]!, step = stride ?? wide * size, out = new Float64Array(count * size);
    for (let i = 0, o = 0; i < count; i++) for (let k = 0; k < size; k++) { const v = at[get](offset + i * step + k * wide, true); out[o++] = whole ? Math.max(-1, v / most) : v; }
    return out;
  }
  function accessor(i: number): Float64Array {
    let out = accessors.get(i);
    if (out) return out;
    const a = json.accessors[i] as Json, size = SIZES[a.type] ?? 1;
    out = a.bufferView === undefined ? new Float64Array(a.count * size) : numbers(a.bufferView, a.byteOffset ?? 0, a.componentType, a.count, size, !!a.normalized);
    if (a.sparse) {
      const { count, indices, values } = a.sparse, at = numbers(indices.bufferView, indices.byteOffset ?? 0, indices.componentType, count, 1, false), v = numbers(values.bufferView, values.byteOffset ?? 0, a.componentType, count, size, !!a.normalized);
      for (let k = 0; k < count; k++) for (let c = 0; c < size; c++) out[at[k]! * size + c] = v[k * size + c]!;
    }
    accessors.set(i, out);
    return out;
  }

  async function build(): Promise<GlbModel> {
    if (json.animations?.length) left.add('animation');
    const nodes = (json.nodes ?? []) as Json[], world = new Map<number, M4>();
    const roots: number[] = json.scenes?.[json.scene ?? 0]?.nodes ?? nodes.map((_, i) => i).filter((i) => !nodes.some((n) => n.children?.includes(i)));
    const walk = (i: number, above: M4) => { if (world.has(i)) return; const m = times(above, placeOf(nodes[i]!)); world.set(i, m); for (const c of nodes[i]!.children ?? []) walk(c, m); };
    for (const r of roots) walk(r, ONE);

    const positions: number[] = [], normals: number[] = [], uv: number[] = [], byMaterial = new Map<number, number[]>();
    for (const [i, own] of world) {
      const n = nodes[i]!;
      if (n.mesh === undefined) continue;
      const skin = n.skin === undefined ? null : json.skins[n.skin] as Json;
      const binds = skin?.inverseBindMatrices === undefined ? null : accessor(skin.inverseBindMatrices);
      const joints = skin ? (skin.joints as number[]).map((j, k) => times(world.get(j) ?? ONE, binds ? Array.from(binds.subarray(k * 16, k * 16 + 16)) : ONE)) : null;
      for (const p of json.meshes[n.mesh].primitives as Json[]) {
        if (p.extensions?.KHR_draco_mesh_compression && json.accessors[p.attributes.POSITION]?.bufferView === undefined) throw new GlbError('draco');
        const mode = p.mode ?? 4;
        if (mode < 4 || p.attributes.POSITION === undefined) continue;
        const at = accessor(p.attributes.POSITION), count = at.length / 3, given = p.attributes.NORMAL === undefined ? null : accessor(p.attributes.NORMAL);
        const material = p.material === undefined ? null : json.materials[p.material] as Json, look = lookOf(material), laid = p.attributes[`TEXCOORD_${look.set}`], places = laid === undefined ? null : accessor(laid);
        if (p.attributes.COLOR_0 !== undefined && !look.picture) left.add('vertex-colors');
        const jointsOf = joints && p.attributes.JOINTS_0 !== undefined ? accessor(p.attributes.JOINTS_0) : null, weights = jointsOf && p.attributes.WEIGHTS_0 !== undefined ? accessor(p.attributes.WEIGHTS_0) : null;
        const first = positions.length / 3;
        let turn = facingOf(own), m = own;
        for (let k = 0; k < count; k++) {
          if (jointsOf && weights) {
            const sum = new Array<number>(16).fill(0);
            for (let c = 0; c < 4; c++) { const w = weights[k * 4 + c]!, j = w ? joints![jointsOf[k * 4 + c]!] : undefined; if (j) for (let e = 0; e < 16; e++) sum[e]! += j[e]! * w; }
            m = sum; turn = facingOf(m);
          }
          const x = at[k * 3]!, y = at[k * 3 + 1]!, z = at[k * 3 + 2]!;
          // (glTF's Y goes up, the page's down.)
          positions.push(m[0]! * x + m[4]! * y + m[8]! * z + m[12]!, -(m[1]! * x + m[5]! * y + m[9]! * z + m[13]!), m[2]! * x + m[6]! * y + m[10]! * z + m[14]!);
          if (given) {
            const [a, b, c] = [given[k * 3]!, given[k * 3 + 1]!, given[k * 3 + 2]!], q = turn.n, u = [q[0]! * a + q[3]! * b + q[6]! * c, -(q[1]! * a + q[4]! * b + q[7]! * c), q[2]! * a + q[5]! * b + q[8]! * c], l = Math.hypot(...u) || 1;
            normals.push(u[0]! / l, u[1]! / l, u[2]! / l);
          } else normals.push(0, 0, 0);
          if (places) { const [s, t] = look.place(places[k * 2]!, places[k * 2 + 1]!); uv.push(s, t); } else uv.push(NaN, NaN);
        }
        const order = p.indices === undefined ? null : accessor(p.indices), many = order?.length ?? count, get = (k: number) => first + (order ? order[k]! : k);
        let list = byMaterial.get(p.material ?? -1);
        if (!list) byMaterial.set(p.material ?? -1, (list = []));
        const add = (a: number, b: number, c: number) => {
          // (Turning Y over turns every triangle the other way round; so does a mirror.)
          if (!turn.mirrors) [b, c] = [c, b];
          const P = (q: number, k: number) => positions[q * 3 + k]!;
          const e = [0, 1, 2].map((k) => P(b, k) - P(a, k)) as [number, number, number], f = [0, 1, 2].map((k) => P(c, k) - P(a, k)) as [number, number, number];
          const face = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...face);
          if (!(l > 0)) return;
          if (given) { list!.push(a, b, c); return; }
          // (With nothing said of what way it faces, it is flat, with corners of its own.)
          for (const q of [a, b, c]) { list!.push(positions.length / 3); positions.push(P(q, 0), P(q, 1), P(q, 2)); normals.push(face[0]! / l, face[1]! / l, face[2]! / l); uv.push(uv[q * 2]!, uv[q * 2 + 1]!); }
        };
        if (mode === 4) for (let k = 0; k + 2 < many; k += 3) add(get(k), get(k + 1), get(k + 2));
        else if (mode === 5) for (let k = 0; k + 2 < many; k++) add(get(k), get(k + 1 + (k % 2)), get(k + 2 - (k % 2)));
        else for (let k = 1; k + 1 < many; k++) add(get(0), get(k), get(k + 1));
      }
    }
    const total = [...byMaterial.values()].reduce((n, l) => n + l.length, 0);
    if (!total) throw new GlbError('empty');

    // Centred, its longest side 1.
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const l of byMaterial.values()) for (const q of l) for (let k = 0; k < 3; k++) { const v = positions[q * 3 + k]!; if (v < lo[k]!) lo[k] = v; if (v > hi[k]!) hi[k] = v; }
    const size = Math.max(...hi.map((v, k) => v - lo[k]!));
    if (!(size > 0 && Number.isFinite(size))) throw new GlbError('empty');
    const placed = Float32Array.from(positions, (v, i) => (v - (lo[i % 3]! + hi[i % 3]!) / 2) / size);

    const share = options.most ? (options.most * 3) / total : 1;
    if (share < 1 && !options.simplify) throw new GlbError('too-large', String(total / 3));
    const index: number[] = [], parts: ModelPart[] = [], pictures: string[] = [], held = new Map<number, Promise<string | null>>(), kept = new Map<string, number>();
    for (const [material, list] of byMaterial) {
      const own = share < 1 ? options.simplify!(Uint32Array.from(list), placed, Math.max(12, Math.floor((list.length * share) / 3) * 3)) : list;
      if (!own.length) continue;
      const given = material < 0 ? null : json.materials[material] as Json, look = lookOf(given), from = index.length;
      for (const i of own) index.push(i);
      if (given?.alphaMode === 'BLEND') left.add('transparency');
      let picture: number | undefined;
      if (look.picture) {
        if (!held.has(look.picture.image)) held.set(look.picture.image, pictureOf(look.picture.image));
        const href = await held.get(look.picture.image)!;
        if (href) { if (!kept.has(href)) { kept.set(href, pictures.length); pictures.push(href); } picture = kept.get(href); } else left.add('pictures');
      } else if (look.unread) left.add('pictures');
      parts.push({ from, count: own.length, color: look.color, ...(picture !== undefined ? { picture } : {}), ...(given?.doubleSided ? { twoSided: true } : {}) });
    }
    // Only the corners still in use.
    const now = new Map<number, number>(), at: number[] = [];
    const final = Uint32Array.from(index, (i) => { let k = now.get(i); if (k === undefined) { now.set(i, (k = at.length)); at.push(i); } return k; });
    const take = (from: ArrayLike<number>, n: number) => { const out = new Float32Array(at.length * n); at.forEach((i, k) => { for (let c = 0; c < n; c++) out[k * n + c] = from[i * n + c]!; }); return out; };
    return { model: { positions: take(placed, 3), normals: take(normals, 3), uv: take(uv, 2), index: final, parts, pictures }, triangles: [total / 3, final.length / 3], left: [...left] };
  }

  function lookOf(m: Json | null): { color: string; set: number; picture?: { image: number }; unread?: boolean; place(u: number, v: number): [number, number] } {
    const old = m?.extensions?.KHR_materials_pbrSpecularGlossiness as Json | undefined, pbr = (m?.pbrMetallicRoughness ?? {}) as Json;
    const info = (pbr.baseColorTexture ?? old?.diffuseTexture) as Json | undefined, color = hex(pbr.baseColorFactor ?? old?.diffuseFactor ?? [1, 1, 1]), move = info?.extensions?.KHR_texture_transform as Json | undefined;
    const tex = info && (json.textures[info.index] as Json), image = tex?.source ?? tex?.extensions?.EXT_texture_webp?.source;
    const [ox, oy] = (move?.offset ?? [0, 0]) as [number, number], [sx, sy] = (move?.scale ?? [1, 1]) as [number, number], c = Math.cos(move?.rotation ?? 0), s = Math.sin(move?.rotation ?? 0);
    return {
      color, set: move?.texCoord ?? info?.texCoord ?? 0, ...(image !== undefined ? { picture: { image } } : info ? { unread: true } : {}),
      place: (u, v) => [ox + u * sx * c + v * sy * s, oy - u * sx * s + v * sy * c],
    };
  }
  async function pictureOf(i: number): Promise<string | null> {
    const image = json.images[i] as Json, uri = image.uri as string | undefined;
    if (uri !== undefined && !uri.startsWith('data:')) return null;
    const type = (image.mimeType ?? uri?.slice(5, uri.indexOf(';')) ?? 'image/png') as string;
    if (!/^image\/(png|jpeg|webp)$/.test(type)) return null;
    const own = Uint8Array.from(uri !== undefined ? bytesOf(uri.slice(uri.indexOf(',') + 1)) : viewOf(image.bufferView).bytes);
    if (options.picture) return options.picture(own, type);
    let s = '';
    for (let k = 0; k < own.length; k += 0x8000) s += String.fromCharCode(...own.subarray(k, k + 0x8000));
    return `data:${type};base64,${btoa(s)}`;
  }
}
