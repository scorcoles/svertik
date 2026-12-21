// How bright a drawing is at a point (Field › Image): its fills composited front over back, over black.

import { parseColor, type RGBA } from './color';
import { flatten, imageCorners, imageFillMatrix, insidePolygons, type Geometry, type Gradient, type Shape, type Vec2 } from './geometry';
import { apply, invert, type Mat } from './matrix';

/** A picture's pixels: RGBA, 4 bytes a pixel, row after row. */
export interface Pixels { data: Uint8Array | Uint8ClampedArray; width: number; height: number }

/**
 * Reads a picture (its href, a data: URL or a path) as pixels, or null while it isn't there yet. The host sets it:
 * the editor and the players decode pictures in the browser (and paint again once one is ready), the command line
 * reads them at once. Without one, pictures count as black.
 */
let reader: ((href: string) => Pixels | null) | null = null;
export function setPictureReader(read: ((href: string) => Pixels | null) | null): void {
  reader = read;
}
export function picturePixels(href: string): Pixels | null {
  return (reader ?? browserReader)(href);
}

// In a browser (the editor, the players), pictures are decoded in the background: null until one is ready, and
// then `onPicturesRead`'s listeners hear it (to draw again).
const decoded = new Map<string, Pixels | null>();
const decoding = new Map<string, Promise<Pixels | null>>();
const listeners = new Set<() => void>();
let version = 0;
/** Changes every time a picture has been decoded: what read pictures is worked out again. */
export const picturesVersion = (): number => version;
/** Calls `listener` each time a picture has been decoded; returns how to stop. */
export function onPicturesRead(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
/** Decodes a picture in the browser (once); null where it can't be. */
export function readPicture(href: string): Promise<Pixels | null> {
  if (decoded.has(href)) return Promise.resolve(decoded.get(href)!);
  let p = decoding.get(href);
  if (!p) {
    p = (async () => {
      try {
        const g = globalThis as unknown as { createImageBitmap?: (b: Blob) => Promise<ImageBitmap>; OffscreenCanvas?: new (w: number, h: number) => OffscreenCanvas };
        if (!g.createImageBitmap || !g.OffscreenCanvas) return null;
        const bitmap = await g.createImageBitmap(await (await fetch(href)).blob());
        const canvas = new g.OffscreenCanvas(bitmap.width, bitmap.height);
        const c = canvas.getContext('2d');
        if (!c) return null;
        c.drawImage(bitmap, 0, 0);
        const { data, width, height } = c.getImageData(0, 0, bitmap.width, bitmap.height);
        return { data, width, height };
      } catch {
        return null;
      }
    })();
    decoding.set(href, p);
    void p.then((px) => {
      decoded.set(href, px);
      decoding.delete(href);
      version++;
      for (const l of listeners) l();
    });
  }
  return p;
}
function browserReader(href: string): Pixels | null {
  if (decoded.has(href)) return decoded.get(href)!;
  void readPicture(href);
  return null;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** The colour of a gradient at `q` (in the shape's coordinates); its gradientTransform text is not read. */
function gradientAt(g: Gradient, shape: Shape, q: Vec2): RGBA | null {
  let x = q[0], y = q[1];
  if (g.gradientUnits !== 'userSpaceOnUse') {
    const [x0, y0, x1, y1] = outlineOf(shape).box;
    x = x1 > x0 ? (x - x0) / (x1 - x0) : 0;
    y = y1 > y0 ? (y - y0) / (y1 - y0) : 0;
  }
  if (g.matrix) [x, y] = apply(invert(g.matrix), [x, y]);
  if (g.points?.length) {
    // Points: each weighs by its nearness (power), as svertikGL blends them.
    const power = g.points.length > 1 ? (g.power ?? 2) : 0;
    let sum = 0, r = 0, gg = 0, bl = 0, a = 0;
    for (const pt of g.points) {
      const c = parseColor(pt.color);
      if (!c) continue;
      const w = 1 / Math.max(1e-6, Math.pow(Math.hypot(x - pt.x, y - pt.y), power));
      sum += w; r += c[0] * w; gg += c[1] * w; bl += c[2] * w; a += c[3] * pt.opacity * w;
    }
    return sum ? [r / sum, gg / sum, bl / sum, a / sum] : null;
  }
  const stops = g.stops;
  if (!stops.length) return null;
  let t: number;
  if (g.kind === 'radial') {
    const r = g.r ?? 0.5;
    t = r > 0 ? Math.hypot(x - (g.cx ?? 0.5), y - (g.cy ?? 0.5)) / r : 0;
  } else {
    const x1 = g.x1 ?? 0, y1 = g.y1 ?? 0, dx = (g.x2 ?? 1) - x1, dy = (g.y2 ?? 0) - y1, len = dx * dx + dy * dy;
    t = len > 0 ? ((x - x1) * dx + (y - y1) * dy) / len : 0;
  }
  if (g.spreadMethod === 'repeat') t -= Math.floor(t);
  else if (g.spreadMethod === 'reflect') { t = Math.abs(t) % 2; if (t > 1) t = 2 - t; }
  t = clamp01(t);
  const colourOf = (s: Gradient['stops'][number]): RGBA => {
    const c = parseColor(s.color) ?? [0, 0, 0, 1];
    return [c[0], c[1], c[2], c[3] * (s.opacity ?? 1)];
  };
  if (t <= stops[0]!.offset) return colourOf(stops[0]!);
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1]!, b = stops[i]!;
    if (t <= b.offset) {
      const k = b.offset > a.offset ? (t - a.offset) / (b.offset - a.offset) : 1;
      const ca = colourOf(a), cb = colourOf(b);
      return [ca[0] + (cb[0] - ca[0]) * k, ca[1] + (cb[1] - ca[1]) * k, ca[2] + (cb[2] - ca[2]) * k, ca[3] + (cb[3] - ca[3]) * k];
    }
  }
  return colourOf(stops[stops.length - 1]!);
}

/** The pixel of a picture at (u, v), fractions across and down; null outside it or while it isn't read yet. */
function pixelAt(href: string, u: number, v: number): RGBA | null {
  if (u < 0 || v < 0 || u > 1 || v > 1) return null;
  const px = picturePixels(href);
  if (!px || !px.width || !px.height) return null;
  const i = (Math.min(px.height - 1, Math.floor(v * px.height)) * px.width + Math.min(px.width - 1, Math.floor(u * px.width))) * 4;
  return [px.data[i]!, px.data[i + 1]!, px.data[i + 2]!, px.data[i + 3]! / 255];
}

/** An image object's picture at `q`: its rectangle's corners, the picture fitted in as preserveAspectRatio says. */
function imageAt(shape: Shape, q: Vec2): RGBA | null {
  const image = shape.image!, corners = imageCorners(shape);
  if (!corners) return null;
  const [o, right, down] = corners;
  // From the rectangle (0–1 across and down) to the drawing, and back.
  const frame: Mat = [right[0] - o[0], right[1] - o[1], down[0] - o[0], down[1] - o[1], o[0], o[1]];
  let [u, v] = apply(invert(frame), q);
  const px = picturePixels(image.href);
  if (px && image.width > 0 && image.height > 0 && !/^none/.test(image.preserveAspectRatio)) {
    // Meet (default) or slice, centred: the picture's share of the rectangle along each side.
    const ratio = (px.width / px.height) / (image.width / image.height);
    const slice = /slice/.test(image.preserveAspectRatio);
    const sx = slice ? Math.max(1, ratio) : Math.min(1, ratio), sy = slice ? Math.max(1, 1 / ratio) : Math.min(1, 1 / ratio);
    u = (u - 0.5) / sx + 0.5;
    v = (v - 0.5) / sy + 0.5;
  }
  return pixelAt(image.href, u, v);
}

/** An Image Fill's picture at `q` (its background beyond it). */
function imageFillAt(shape: Shape, q: Vec2): RGBA | null {
  const fill = shape.imageFill!;
  const px = picturePixels(fill.href);
  const m = imageFillMatrix(shape, px?.width || fill.sourceWidth, px?.height || fill.sourceHeight);
  if (!m) return null;
  let [u, v] = apply(invert(m), q);
  if (fill.repeat === 'repeat') { u -= Math.floor(u); v -= Math.floor(v); }
  else if (fill.repeat === 'mirror') { const f = (t: number) => { t = Math.abs(t) % 2; return t > 1 ? 2 - t : t; }; u = f(u); v = f(v); }
  return pixelAt(fill.href, u, v) ?? parseColor(fill.background);
}

// Each shape's outline as polygons and their box, worked out once (a map is read at every element of a frame).
const outlines = new WeakMap<Shape, { polys: Vec2[][]; box: [number, number, number, number] }>();
function outlineOf(shape: Shape) {
  let o = outlines.get(shape);
  if (!o) {
    const polys = shape.subpaths.filter((sp) => sp.closed || shape.image).map((sp) => flatten(sp));
    const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const poly of polys) for (const [x, y] of poly) { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); }
    outlines.set(shape, (o = { polys, box }));
  }
  return o;
}

/** What a shape paints at `q`, or null where it paints nothing: its fill, and over it its stroke. */
function paintOf(shape: Shape, q: Vec2): RGBA | null {
  const under = fillOf(shape, q), over = strokeAt(shape, q);
  if (!over) return under;
  if (!under) return over;
  // The stroke over the fill, as drawn.
  const a = clamp01(over[3]), b = clamp01(under[3]), out = a + b * (1 - a);
  if (out <= 0) return [0, 0, 0, 0];
  return [0, 1, 2].map((k) => (over[k]! * a + under[k]! * b * (1 - a)) / out).concat(out) as RGBA;
}

/** Its fill at `q`, or null outside it (or with none). */
function fillOf(shape: Shape, q: Vec2): RGBA | null {
  const fill = shape.style.fill;
  if (!shape.image && !shape.imageFill && (!fill || fill === 'none')) return null;
  const { polys, box } = outlineOf(shape);
  if (!polys.length || q[0] < box[0] || q[1] < box[1] || q[0] > box[2] || q[1] > box[3] || !insidePolygons(polys, q)) return null;
  return colourOf(shape, q);
}

/** Every subpath of a shape as a polyline (closed ones back to their start), with their box grown by half its stroke. */
const strokeLines = new WeakMap<Shape, { lines: Vec2[][]; box: [number, number, number, number]; half: number }>();
/** Its stroke at `q` (a plain colour; a gradient stroke counts as none), or null off it. */
function strokeAt(shape: Shape, q: Vec2): RGBA | null {
  const stroke = shape.style.stroke;
  if (!stroke || stroke === 'none' || shape.image) return null;
  let o = strokeLines.get(shape);
  if (!o) {
    const half = Math.max(0, Number(shape.style['stroke-width'] ?? 1)) / 2;
    const lines = shape.subpaths.map((sp) => { const pts = flatten(sp); if (sp.closed && pts.length) pts.push(pts[0]!); return pts; });
    const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const line of lines) for (const [x, y] of line) { box[0] = Math.min(box[0], x - half); box[1] = Math.min(box[1], y - half); box[2] = Math.max(box[2], x + half); box[3] = Math.max(box[3], y + half); }
    strokeLines.set(shape, (o = { lines, box, half }));
  }
  const { lines, box, half } = o;
  if (!(half > 0) || q[0] < box[0] || q[1] < box[1] || q[0] > box[2] || q[1] > box[3]) return null;
  const h2 = half * half;
  let on = false;
  for (const line of lines) {
    for (let i = 1; i < line.length && !on; i++) {
      const [ax, ay] = line[i - 1]!, [bx, by] = line[i]!, ex = bx - ax, ey = by - ay, l2 = ex * ex + ey * ey;
      const u = l2 ? Math.max(0, Math.min(1, ((q[0] - ax) * ex + (q[1] - ay) * ey) / l2)) : 0;
      if ((q[0] - ax - u * ex) ** 2 + (q[1] - ay - u * ey) ** 2 <= h2) on = true;
    }
    if (on) break;
  }
  if (!on) return null;
  const colour = parseColor(stroke);
  if (!colour) return null;
  const alpha = Number(shape.style['stroke-opacity'] ?? 1) * Number(shape.style.opacity ?? 1);
  colour[3] *= Number.isFinite(alpha) ? clamp01(alpha) : 1;
  return colour;
}

/** The colour (with its opacity) a shape paints at `q`, taken to be inside it. */
function colourOf(shape: Shape, q: Vec2): RGBA | null {
  const fill = shape.style.fill;
  let colour: RGBA | null;
  if (shape.image) colour = imageAt(shape, q);
  else if (shape.imageFill) colour = imageFillAt(shape, q);
  else {
    const ref = /^url\(#([^)]+)\)$/.exec(fill!.trim());
    colour = ref ? (() => { const g = shape.gradients?.find((x) => x.id === ref[1]); return g ? gradientAt(g, shape, q) : null; })() : parseColor(fill);
  }
  if (!colour) return null;
  const alpha = Number(shape.style['fill-opacity'] ?? 1) * Number(shape.style.opacity ?? 1);
  colour[3] *= Number.isFinite(alpha) ? clamp01(alpha) : 1;
  return colour;
}

/**
 * Which texels of a grid (`width` × `height` cells of `cw` × `ch` from `x0`, `y0`; their centres) are inside
 * `polys` (even-odd, as insidePolygons): row by row, the crossings of each row found once and the spans between
 * them filled. Calls `span(row, from, to)` for each run of texels inside (`to` excluded).
 */
export function scanSpans(polys: readonly (readonly Vec2[])[], x0: number, y0: number, cw: number, ch: number, width: number, height: number, span: (row: number, from: number, to: number) => void): void {
  const xs: number[] = [];
  let top = Infinity, bottom = -Infinity;
  for (const poly of polys) for (const [, y] of poly) { top = Math.min(top, y); bottom = Math.max(bottom, y); }
  const j0 = Math.max(0, Math.floor((top - y0) / ch - 0.5)), j1 = Math.min(height - 1, Math.ceil((bottom - y0) / ch - 0.5));
  for (let j = j0; j <= j1; j++) {
    const y = y0 + (j + 0.5) * ch;
    xs.length = 0;
    for (const poly of polys) for (let i = 0, k = poly.length - 1; i < poly.length; k = i++) {
      const [xi, yi] = poly[i]!, [xk, yk] = poly[k]!;
      if (yi > y !== yk > y) xs.push(((xk - xi) * (y - yi)) / (yk - yi) + xi);
    }
    if (xs.length < 2) continue;
    xs.sort((a, b) => a - b);
    for (let n = 0; n + 1 < xs.length; n += 2) {
      // (Centres x with x0 + (i + 0.5)·cw in [xs[n], xs[n + 1]).)
      const from = Math.max(0, Math.ceil((xs[n]! - x0) / cw - 0.5)), to = Math.min(width, Math.ceil((xs[n + 1]! - x0) / cw - 0.5));
      if (to > from) span(j, from, to);
    }
  }
}

/**
 * How bright `geo` is over a grid (as brightnessAt at each texel's centre, strokes too, `width` × `height` cells of `cw` × `ch`
 * from `x0`, `y0`), all at once: each shape's inside found by rows, its colour worked out once where it is plain.
 */
export function brightnessGrid(geo: Geometry, x0: number, y0: number, cw: number, ch: number, width: number, height: number): Float32Array {
  const r = new Float32Array(width * height), g = new Float32Array(width * height), b = new Float32Array(width * height);
  const over = (k: number, c: RGBA) => { const a = clamp01(c[3]); r[k] = c[0] * a + r[k]! * (1 - a); g[k] = c[1] * a + g[k]! * (1 - a); b[k] = c[2] * a + b[k]! * (1 - a); };
  let marked: Uint8Array | null = null;
  for (const shape of geo.shapes) {
    const fill = shape.style.fill;
    if (shape.image || shape.imageFill || (fill && fill !== 'none')) {
      const { polys } = outlineOf(shape);
      // (A plain colour is the same everywhere: worked out once.)
      const plain = !shape.image && !shape.imageFill && !/^url\(/.test(fill!.trim()) ? colourOf(shape, [0, 0]) : undefined;
      if (polys.length && plain !== null) scanSpans(polys, x0, y0, cw, ch, width, height, (j, from, to) => {
        for (let i = from; i < to; i++) {
          const c = plain ?? colourOf(shape, [x0 + (i + 0.5) * cw, y0 + (j + 0.5) * ch]);
          if (c) over(j * width + i, c);
        }
      });
    }
    // Its stroke over its fill: the texels within half its width of a line, each painted once.
    const stroke = shape.style.stroke, colour = stroke && stroke !== 'none' && !shape.image ? parseColor(stroke) : null;
    const half = Math.max(0, Number(shape.style['stroke-width'] ?? 1)) / 2;
    if (!colour || !(half > 0)) continue;
    const alpha = Number(shape.style['stroke-opacity'] ?? 1) * Number(shape.style.opacity ?? 1);
    colour[3] *= Number.isFinite(alpha) ? clamp01(alpha) : 1;
    marked ??= new Uint8Array(width * height);
    const touched: number[] = [], h2 = half * half;
    for (const sp of shape.subpaths) {
      const pts = flatten(sp);
      if (sp.closed && pts.length) pts.push(pts[0]!);
      for (let n = 1; n < pts.length; n++) {
        const [ax, ay] = pts[n - 1]!, [bx, by] = pts[n]!, ex = bx - ax, ey = by - ay, l2 = ex * ex + ey * ey;
        const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - half - x0) / cw)), i1 = Math.min(width - 1, Math.floor((Math.max(ax, bx) + half - x0) / cw));
        const j0 = Math.max(0, Math.floor((Math.min(ay, by) - half - y0) / ch)), j1 = Math.min(height - 1, Math.floor((Math.max(ay, by) + half - y0) / ch));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const k = j * width + i;
          if (marked[k]) continue;
          const qx = x0 + (i + 0.5) * cw, qy = y0 + (j + 0.5) * ch;
          const u = l2 ? Math.max(0, Math.min(1, ((qx - ax) * ex + (qy - ay) * ey) / l2)) : 0;
          if ((qx - ax - u * ex) ** 2 + (qy - ay - u * ey) ** 2 <= h2) { marked[k] = 1; touched.push(k); }
        }
      }
    }
    for (const k of touched) { over(k, colour); marked[k] = 0; }
  }
  const out = new Float32Array(width * height);
  for (let k = 0; k < out.length; k++) out[k] = clamp01((0.2126 * r[k]! + 0.7152 * g[k]! + 0.0722 * b[k]!) / 255);
  return out;
}

/**
 * How bright `geo` is at `q`, 0 (black, or nothing there) to 1 (white): its fills (plain colours, gradients,
 * pictures) one over the other in drawing order, over black. Strokes don't count.
 */
export function brightnessAt(geo: Geometry, q: Vec2): number {
  let r = 0, g = 0, b = 0;
  for (const shape of geo.shapes) {
    const c = paintOf(shape, q);
    if (!c) continue;
    const a = clamp01(c[3]);
    r = c[0] * a + r * (1 - a); g = c[1] * a + g * (1 - a); b = c[2] * a + b * (1 - a);
  }
  return clamp01((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255);
}

/**
 * The colour `geo` paints at `q` (fills, strokes, gradients and pictures, one over the other in drawing order, over
 * nothing), with how much of it covers the point (its alpha: 0 where nothing is drawn). Color › Image reads it.
 */
export function colourAt(geo: Geometry, q: Vec2): RGBA {
  let r = 0, g = 0, b = 0, a = 0;
  for (const shape of geo.shapes) {
    const c = paintOf(shape, q);
    if (!c) continue;
    const t = clamp01(c[3]), out = t + a * (1 - t);
    if (out <= 0) continue;
    r = (c[0] * t + r * a * (1 - t)) / out; g = (c[1] * t + g * a * (1 - t)) / out; b = (c[2] * t + b * a * (1 - t)) / out;
    a = out;
  }
  return [r, g, b, a];
}

/** A map's brightness worked out once on a grid, read between texels (for many elements: Field › Image). */
const sampled = new WeakMap<Geometry, (q: Vec2) => number>();
export function brightnessSampler(geo: Geometry, box: { x: number; y: number; width: number; height: number }): (q: Vec2) => number {
  const hit = sampled.get(geo);
  if (hit) return hit;
  const cell = Math.max(0.5, Math.max(box.width, box.height) / 1024);
  const width = Math.max(1, Math.ceil(box.width / cell) + 2), height = Math.max(1, Math.ceil(box.height / cell) + 2);
  const x0 = box.x - cell, y0 = box.y - cell;
  const grid = brightnessGrid(geo, x0, y0, cell, cell, width, height);
  const at = (i: number, j: number) => (i < 0 || j < 0 || i >= width || j >= height ? 0 : grid[j * width + i]!);
  const read = ([x, y]: Vec2) => {
    const u = (x - x0) / cell - 0.5, v = (y - y0) / cell - 0.5, i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
    return (at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fv) + (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fv;
  };
  sampled.set(geo, read);
  return read;
}
