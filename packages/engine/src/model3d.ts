// A 3D model brought from another program (a GLB): triangles, what way they face, their colours and pictures, kept in the
// object itself (`mesh`) as one text, as an imported SVG keeps its source.
export interface ModelPart { /** Its first index and how many. */ from: number; count: number; color: string; /** One of `pictures`, laid by the model's own `uv`. */ picture?: number; twoSided?: boolean }
/** `positions`: centred, the longest side 1, as the page has them (Y down, Z towards the viewer). `uv`: fractions of the picture, from its top left corner. */
export interface Model3D { positions: Float32Array; normals: Float32Array; uv: Float32Array; index: Uint32Array; parts: ModelPart[]; pictures: string[] }

const base64 = (a: ArrayBufferView): string => {
  const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
export const bytesOf = (text: string): Uint8Array<ArrayBuffer> => {
  const s = atob(text), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
};
const sixteenths = (a: Float32Array, by: number) => Int16Array.from(a, (v) => Math.round(Math.max(-1, Math.min(1, v * by)) * 32767));

export function packModel({ positions, normals, uv, index, parts, pictures }: Model3D): string {
  const few = positions.length / 3 <= 65536;
  return JSON.stringify({ svertik: 'model', version: 1, positions: base64(sixteenths(positions, 2)), normals: base64(sixteenths(normals, 1)), uv: base64(uv), [few ? 'index16' : 'index32']: base64(few ? Uint16Array.from(index) : index), parts, pictures });
}

/** A packed model, or null when the text isn't one. */
export function unpackModel(text: string): Model3D | null {
  try {
    const m = JSON.parse(text) as Record<string, unknown>;
    if (m.svertik !== 'model') return null;
    const wide = (v: unknown, by: number) => Float32Array.from(new Int16Array(bytesOf(String(v)).buffer), (n) => n / 32767 / by);
    const positions = wide(m.positions, 2), normals = wide(m.normals, 1), uv = new Float32Array(bytesOf(String(m.uv)).buffer), count = positions.length / 3;
    const index = m.index16 !== undefined ? Uint32Array.from(new Uint16Array(bytesOf(String(m.index16)).buffer)) : new Uint32Array(bytesOf(String(m.index32)).buffer);
    if (normals.length !== positions.length || uv.length !== count * 2 || index.some((i) => i >= count) || !Array.isArray(m.parts)) return null;
    return { positions, normals, uv, index, parts: m.parts as ModelPart[], pictures: (m.pictures as string[] | undefined) ?? [] };
  } catch { return null; }
}

// What effects are handed is a short name for a model, not its megabytes: their values are compared every frame.
const keys = new Map<string, string>(), texts = new Map<string, string>(), read = new Map<string, Model3D | null>();
export function modelKey(text: string): string {
  let key = keys.get(text);
  if (!key) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    key = `model-${text.length}-${(h >>> 0).toString(36)}`;
    keys.set(text, key); texts.set(key, text);
  }
  return key;
}
export function modelOf(key: string): Model3D | null {
  let m = read.get(key);
  if (m === undefined) { const text = texts.get(key); read.set(key, (m = text === undefined ? null : unpackModel(text))); }
  return m;
}
