// Palette files: reading the formats other tools save swatches in, and writing them back. Adobe Swatch Exchange
// (.ase: Illustrator, InDesign, Photoshop), Photoshop swatches (.aco), GIMP / Inkscape / Krita palettes (.gpl),
// Lospec's .hex, and any text with colours in it (CSS, JSON, a list, a Coolors link).

import { parseColor, toHex } from './color';
import type { Palette } from './palettes';

const clamp255 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
const rgbHex = (r: number, g: number, b: number) => toHex([clamp255(r), clamp255(g), clamp255(b), 1]);
const cmykHex = (c: number, m: number, y: number, k: number) => rgbHex(255 * (1 - c) * (1 - k), 255 * (1 - m) * (1 - k), 255 * (1 - y) * (1 - k));
/** CIELAB (D50, as Adobe stores it) to sRGB. */
function labHex(l: number, a: number, b: number): string {
  const fy = (l + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const f = (t: number) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);
  // D50 white, then Bradford D50 → D65 and XYZ → linear sRGB.
  const X = 0.9642 * f(fx), Y = f(fy), Z = 0.8249 * f(fz);
  const r = 3.1338561 * X - 1.6168667 * Y - 0.4906146 * Z;
  const g = -0.9787684 * X + 1.9161415 * Y + 0.033454 * Z;
  const bl = 0.0719453 * X - 0.2289914 * Y + 1.4052427 * Z;
  const gamma = (c: number) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
  return rgbHex(gamma(r), gamma(g), gamma(bl));
}
function hsbHex(h: number, s: number, v: number): string {
  const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  const [r, g, b] = ([[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]] as const)[((i % 6) + 6) % 6]!;
  return rgbHex(r * 255, g * 255, b * 255);
}

const unique = (colors: string[]) => [...new Set(colors)];
const baseName = (file: string) => file.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '') || 'Palette';

/** Adobe Swatch Exchange: each colour group is a palette; loose colours make one named after the file. */
function readASE(bytes: Uint8Array, name: string): Palette[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 12 || String.fromCharCode(...bytes.subarray(0, 4)) !== 'ASEF') return [];
  const count = view.getUint32(8);
  const loose: string[] = [];
  const groups: Palette[] = [];
  let group: Palette | null = null;
  let at = 12;
  for (let i = 0; i < count && at + 6 <= bytes.length; i++) {
    const type = view.getUint16(at), length = view.getUint32(at + 2);
    const body = at + 6;
    at = body + length;
    if (type === 0xc002) { group = null; continue; }
    if (type !== 0xc001 && type !== 0x0001) continue;
    const chars = view.getUint16(body);
    let title = '';
    for (let c = 0; c < chars - 1; c++) title += String.fromCharCode(view.getUint16(body + 2 + c * 2));
    if (type === 0xc001) { group = { name: title || name, colors: [] }; groups.push(group); continue; }
    let p = body + 2 + chars * 2;
    const model = String.fromCharCode(...bytes.subarray(p, p + 4)).trim();
    p += 4;
    const v = (k: number) => view.getFloat32(p + k * 4);
    const hex = model === 'RGB' ? rgbHex(v(0) * 255, v(1) * 255, v(2) * 255)
      : model === 'CMYK' ? cmykHex(v(0), v(1), v(2), v(3))
      : model === 'LAB' ? labHex(v(0) * 100, v(1), v(2))
      : model === 'Gray' ? rgbHex(v(0) * 255, v(0) * 255, v(0) * 255)
      : null;
    if (hex) (group ? group.colors : loose).push(hex);
  }
  const out = groups.filter((g) => g.colors.length).map((g) => ({ ...g, colors: unique(g.colors) }));
  return loose.length ? [{ name, colors: unique(loose) }, ...out] : out;
}

/** Photoshop swatches: version 1 (then perhaps version 2, the same colours with names). */
function readACO(bytes: Uint8Array, name: string): Palette[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 4 || view.getUint16(0) !== 1) return [];
  const count = view.getUint16(2);
  const colors: string[] = [];
  for (let i = 0; i < count && 4 + i * 10 + 10 <= bytes.length; i++) {
    const p = 4 + i * 10, w = (k: number) => view.getUint16(p + 2 + k * 2);
    const space = view.getUint16(p);
    const hex = space === 0 ? rgbHex(w(0) / 257, w(1) / 257, w(2) / 257)
      : space === 1 ? hsbHex(w(0) / 65535, w(1) / 65535, w(2) / 65535)
      : space === 2 ? cmykHex(1 - w(0) / 65535, 1 - w(1) / 65535, 1 - w(2) / 65535, 1 - w(3) / 65535)
      : space === 8 ? rgbHex(255 * (1 - w(0) / 10000), 255 * (1 - w(0) / 10000), 255 * (1 - w(0) / 10000))
      : null;
    if (hex) colors.push(hex);
  }
  return colors.length ? [{ name, colors: unique(colors) }] : [];
}

/** GIMP palette (GIMP, Inkscape, Krita, Aseprite, Lospec): `R G B name` lines under a header. */
function readGPL(text: string, name: string): Palette[] {
  let title = name;
  const colors: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const named = line.match(/^Name:\s*(.+)$/);
    if (named) { title = named[1]!.trim() || title; continue; }
    const rgb = line.match(/^\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})/);
    if (rgb) colors.push(rgbHex(+rgb[1]!, +rgb[2]!, +rgb[3]!));
  }
  return colors.length ? [{ name: title, colors: unique(colors) }] : [];
}

/**
 * The colours in any text, in order and without repeats: `#rrggbb` / `#rgb` / `#rrggbbaa` (the alpha dropped),
 * `rgb(…)`; and, when the text has no `#` at all, bare six-digit hex (Lospec's .hex, a Coolors link
 * `coolors.co/264653-2a9d8f-e9c46a`).
 */
export function colorsInText(text: string): string[] {
  const found: string[] = [];
  const re = /#[0-9a-f]{8}\b|#[0-9a-f]{6}\b|#[0-9a-f]{3}\b|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}[^)]*\)/gi;
  for (const m of text.match(re) ?? []) {
    const c = parseColor(m.length === 9 && m.startsWith('#') ? m.slice(0, 7) : m);
    if (c) found.push(toHex([c[0], c[1], c[2], 1]));
  }
  if (!found.length && !text.includes('#')) {
    for (const m of text.match(/(?<![0-9a-z])[0-9a-f]{6}(?![0-9a-z])/gi) ?? []) found.push(`#${m.toLowerCase()}`);
  }
  return unique(found);
}

/**
 * The palettes in a file another tool saved (or in pasted text): `.ase`, `.aco`, `.gpl`, `.hex`, or any text
 * with colours. `file` is its name (the palette is named after it when the file names none). Empty when
 * there are none.
 */
export function readPaletteFile(file: string, data: Uint8Array | string): Palette[] {
  const name = baseName(file);
  const ext = file.toLowerCase().match(/\.([a-z]+)$/)?.[1] ?? '';
  if (typeof data !== 'string') {
    if (ext === 'ase' || String.fromCharCode(...data.subarray(0, 4)) === 'ASEF') return readASE(data, name);
    if (ext === 'aco') return readACO(data, name);
    data = new TextDecoder().decode(data);
  }
  if (/^\s*GIMP Palette/.test(data)) return readGPL(data, name);
  const colors = colorsInText(data);
  return colors.length ? [{ name, colors }] : [];
}

export type PaletteFormat = 'ase' | 'gpl' | 'hex' | 'css';

/** A palette in another tool's format: `.ase` as bytes (Illustrator: Swatches › Open Swatch Library), the rest as text. */
export function writePaletteFile(palette: Palette, format: PaletteFormat): Uint8Array | string {
  const colors = palette.colors.map((c) => parseColor(c)).filter((c) => c !== null);
  if (format === 'hex') return colors.map((c) => toHex([c[0], c[1], c[2], 1]).slice(1)).join('\n') + '\n';
  if (format === 'css') {
    const slug = palette.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'palette';
    return `:root {\n${colors.map((c, i) => `  --${slug}-${i + 1}: ${toHex([c[0], c[1], c[2], 1])};`).join('\n')}\n}\n`;
  }
  if (format === 'gpl') return `GIMP Palette\nName: ${palette.name}\nColumns: ${Math.min(colors.length, 8)}\n#\n${colors.map((c) => `${String(c[0]).padStart(3)} ${String(c[1]).padStart(3)} ${String(c[2]).padStart(3)}\t${toHex([c[0], c[1], c[2], 1])}`).join('\n')}\n`;
  // ASE: one colour group with the palette's name, each colour an RGB global swatch named by its hex.
  const chunks: number[] = [];
  const u16 = (v: number) => chunks.push((v >> 8) & 255, v & 255);
  const u32 = (v: number) => chunks.push((v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255);
  const f32 = (v: number) => { const b = new DataView(new ArrayBuffer(4)); b.setFloat32(0, v); chunks.push(...new Uint8Array(b.buffer)); };
  const title = (s: string) => { u16(s.length + 1); for (const ch of s) u16(ch.charCodeAt(0)); u16(0); };
  const block = (type: number, body: () => void) => {
    u16(type);
    const at = chunks.length;
    u32(0);
    body();
    const length = chunks.length - at - 4;
    chunks.splice(at, 4, (length >>> 24) & 255, (length >> 16) & 255, (length >> 8) & 255, length & 255);
  };
  chunks.push(...[...'ASEF'].map((c) => c.charCodeAt(0)));
  u16(1); u16(0);
  u32(colors.length + 2);
  block(0xc001, () => title(palette.name));
  for (const c of colors) block(0x0001, () => {
    title(toHex([c[0], c[1], c[2], 1]));
    chunks.push(...[...'RGB '].map((ch) => ch.charCodeAt(0)));
    f32(c[0] / 255); f32(c[1] / 255); f32(c[2] / 255);
    u16(0); // global
  });
  block(0xc002, () => undefined);
  return new Uint8Array(chunks);
}
