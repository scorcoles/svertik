// Geometry → SVG: as text (a plain SVG) or by updating a live <svg>.

import type { Mat } from './matrix';
import { adjustMarkup } from './adjust';
import { imageFillMatrix, instanceOf, type Geometry, type Gradient, type InstanceRef, type Shape, type Style, type SubPath } from './geometry';

const SVG_NS = 'http://www.w3.org/2000/svg';

// A number as SVG writes it: `toFixed`, without the trailing zeros and without the "-0".
// (It is the same text as `String(Number(n.toFixed(precision)))`, which is what it used to be, but
// without turning the number into a string and back: this runs once per coordinate.)
const fmtSlow = (n: number, precision: number) => {
  const s = n.toFixed(precision);
  if (precision === 0 || s.indexOf('.') < 0) return s === '-0' ? '0' : s;
  let end = s.length;
  while (s.charCodeAt(end - 1) === 48) end--;
  if (s.charCodeAt(end - 1) === 46) end--;
  const t = s.slice(0, end);
  return t === '-0' ? '0' : t;
};

// Two decimals, which is what almost every drawing uses: the same text, in integers instead of
// going through `toFixed` (twice as fast, and this runs once per coordinate). Where the rounding
// could go either way — the product is a hair from a tie, or the number is too big for exact
// integers — it falls back to `toFixed`, which is always right.
const fmt =
  (n: number, precision: number) => {
    if (precision !== 2) return fmtSlow(n, precision);
    const v = n < 0 ? -n : n;
    const x = v * 100;
    const frac = x - Math.floor(x);
    if (x >= 9007199254740992 || Math.abs(frac - 0.5) < 8 * Number.EPSILON * (x > 1 ? x : 1)) return fmtSlow(n, 2);
    const r = Math.round(x);
    if (r === 0) return '0';
    const i = Math.floor(r / 100);
    const f = r - i * 100;
    const out = f === 0 ? '' + i : f < 10 ? i + '.0' + f : f % 10 === 0 ? i + '.' + f / 10 : i + '.' + f;
    return n < 0 ? '-' + out : out;
  };

/**
 * A shape's path data. With `lines`, cubics that are exact straight segments (control points at a third and
 * two thirds, as `line()` makes them) are written as `L`: the same drawing in about half the text, which
 * matters for effects with thousands of polygons (grain, halftone). Off by default: animated SVG interpolates
 * `d` between frames and needs the same commands in every frame.
 */
export function toPathData(shape: Shape, precision = 2, lines = false): string {
  const f = (n: number) => fmt(n, precision);
  let d = '';
  for (const sp of shape.subpaths) {
    d += `M${f(sp.start[0])} ${f(sp.start[1])}`;
    let p0 = sp.start;
    for (const s of sp.segs) {
      if (lines && isLine(p0, s)) d += `L${f(s.p[0])} ${f(s.p[1])}`;
      else d += `C${f(s.c1[0])} ${f(s.c1[1])} ${f(s.c2[0])} ${f(s.c2[1])} ${f(s.p[0])} ${f(s.p[1])}`;
      p0 = s.p;
    }
    if (sp.closed) d += 'Z';
  }
  return d;
}

// Copies drawn as <use>: a Clone copy (moved, turned or scaled as a whole afterwards) is its source outline
// through a matrix, so the outline goes once in <defs> and each copy is a <use> with its matrix and its own
// paint. Per frame only the matrices change, instead of every point of every copy.

/** Each source outline's path data and id, worked out once per outline (copies share the array). */
const outlines = new WeakMap<SubPath[], { id: string; d: string }>();
function outlineOf(source: SubPath[]): { id: string; d: string } {
  let o = outlines.get(source);
  if (!o) {
    const d = toPathData({ subpaths: source, style: {} }, 3, true);
    // FNV-1a of the path data: the same outline gets the same id in every frame.
    let h = 0x811c9dc5;
    for (let i = 0; i < d.length; i++) h = Math.imul(h ^ d.charCodeAt(i), 0x01000193);
    o = { id: (h >>> 0).toString(36) + d.length.toString(36), d };
    outlines.set(source, o);
  }
  return o;
}

/**
 * The copy, if it can be a <use>: still exactly its source through its matrix, painted with plain colours
 * (a gradient is relative to the shape's box, which a turned <use> would not keep) and, with a stroke, not
 * scaled (a <use> would scale the stroke's width too).
 */
function usableInstance(shape: Shape): InstanceRef | null {
  if (!shape.instance || shape.image || shape.imageFill || shape.gradients?.length) return null;
  const { fill, stroke } = shape.style;
  if (fill?.startsWith('url(') || stroke?.startsWith('url(')) return null;
  const ref = instanceOf(shape);
  if (!ref) return null;
  if (stroke && stroke !== 'none') {
    const [a, b, c, d] = ref.matrix;
    if (Math.abs(a * a + b * b - 1) > 1e-6 || Math.abs(c * c + d * d - 1) > 1e-6 || Math.abs(a * c + b * d) > 1e-6) return null;
  }
  return ref;
}

const matrixAttr = ([a, b, c, d, e, f]: Mat, precision: number) =>
  `matrix(${fmt(a, 6)} ${fmt(b, 6)} ${fmt(c, 6)} ${fmt(d, 6)} ${fmt(e, precision)} ${fmt(f, precision)})`;

/** For each shape, the outline its <use> draws (or null: a path), and the <defs> those outlines take. */
function instancesOf(geo: Geometry, prefix: string): { uses: ({ id: string; ref: InstanceRef } | null)[]; defs: string } {
  const seen = new Map<string, string>();
  const uses = geo.shapes.map((shape) => {
    const ref = usableInstance(shape);
    if (!ref) return null;
    const o = outlineOf(ref.source);
    if (!seen.has(o.id)) seen.set(o.id, `<path id="${prefix}sv-u-${o.id}" d="${o.d}"/>`);
    return { id: `${prefix}sv-u-${o.id}`, ref };
  });
  return { uses, defs: [...seen.values()].join('') };
}

/** Whether a cubic is an exact straight segment from `p0` (control points on the chord at 1/3 and 2/3). */
function isLine(p0: readonly number[], s: Shape['subpaths'][number]['segs'][number]): boolean {
  const dx = s.p[0] - p0[0]!, dy = s.p[1] - p0[1]!;
  const eps = 1e-6 * Math.max(1, Math.abs(dx), Math.abs(dy));
  return (
    Math.abs(s.c1[0] - (p0[0]! + dx / 3)) <= eps && Math.abs(s.c1[1] - (p0[1]! + dy / 3)) <= eps &&
    Math.abs(s.c2[0] - (p0[0]! + (2 * dx) / 3)) <= eps && Math.abs(s.c2[1] - (p0[1]! + (2 * dy) / 3)) <= eps
  );
}

const escapeAttr = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** Properties that only exist as CSS in SVG (not as attributes): they go in `style`. */
const CSS_ONLY = new Set(['mix-blend-mode', 'isolation']);
const cssOf = (style: Style) =>
  Object.entries(style)
    .filter(([k]) => CSS_ONLY.has(k))
    .map(([k, v]) => `${k}:${v}`)
    .join(';');

/** A shape's style attributes, as text (` fill="…" stroke="…"`). */
export const styleAttrs = (style: Style) => {
  const css = cssOf(style);
  return (
    Object.entries(style)
      .filter(([k]) => !CSS_ONLY.has(k))
      .map(([k, v]) => ` ${k}="${escapeAttr(v)}"`)
      .join('') + (css ? ` style="${escapeAttr(css)}"` : '')
  );
};

/** The gradients of all shapes, without repeats, as <defs> content. */
export function gradientDefs(geo: Geometry): string {
  const seen = new Map<string, Gradient>();
  for (const s of geo.shapes) for (const g of s.gradients ?? []) seen.set(g.id, g);
  return [...seen.values()]
    .map((g) => {
      const stops = g.stops
        .map((st) => `<stop offset="${st.offset}" stop-color="${escapeAttr(st.color)}"${st.opacity !== undefined && st.opacity < 1 ? ` stop-opacity="${st.opacity}"` : ''}/>`)
        .join('');
      const attrs = [
        `id="${g.id}"`,
        g.href ? `href="#${escapeAttr(g.href)}"` : '',
        g.gradientUnits && g.gradientUnits !== 'objectBoundingBox' ? `gradientUnits="${g.gradientUnits}"` : '',
        g.gradientTransform ? `gradientTransform="${escapeAttr(g.gradientTransform)}"` : '',
        g.spreadMethod && g.spreadMethod !== 'pad' ? `spreadMethod="${g.spreadMethod}"` : '',
      ];
      if (g.kind === 'radial') {
        attrs.push(
          `cx="${g.cx ?? 0.5}"`,
          `cy="${g.cy ?? 0.5}"`,
          `r="${g.r ?? 0.5}"`,
          `fx="${g.fx ?? g.cx ?? 0.5}"`,
          `fy="${g.fy ?? g.cy ?? 0.5}"`,
        );
        if (g.fr !== undefined) attrs.push(`fr="${g.fr}"`);
        return `<radialGradient ${attrs.filter(Boolean).join(' ')}>${stops}</radialGradient>`;
      }
      attrs.push(`x1="${g.x1 ?? 0}"`, `y1="${g.y1 ?? 0}"`, `x2="${g.x2 ?? 1}"`, `y2="${g.y2 ?? 0}"`);
      return `<linearGradient ${attrs.filter(Boolean).join(' ')}>${stops}</linearGradient>`;
    })
    .join('');
}

/**
 * A filter or mask id fit for `url(#…)`: object ids may hold spaces ("Inner light") or other characters that
 * end or break the reference, which would leave the filter off. Each such character becomes `_` + its code in
 * hex + `_`; everything else (letters, digits, `-`, `_`, `:`, `@`, `.`…) stays as it was.
 */
/** Stands for the render's id prefix inside filter and mask markup built before the prefix is known. */
export const FILTER_PREFIX = '\u0000svp\u0000';

/** The url(#…) of a filter or mask, with the prefix still to be filled in (see FILTER_PREFIX). */
export const filterRef = (id: string, mask = false) => `url(#${FILTER_PREFIX}sv-${mask ? 'm' : 'f'}-${refId(id)})`;

export const refId = (id: string) => id.replace(/[\s()'"\\#%<>&]/g, (c) => `_${c.codePointAt(0)!.toString(16)}_`);

/** The filters wrapping a shape, only those that exist (an `@key` not yet placed on a node is left out). */
export const wrapOf = (geo: Geometry, shape: Shape): string[] => (shape.wrap ?? []).filter((id) => geo.filters?.[id]);

/** The geometry's filters (and masks), as <defs> content (with `prefix` before each id). */
export function filterDefs(geo: Geometry, prefix = ''): string {
  return Object.entries(geo.filters ?? {})
    .map(([id, f]) => {
      const [x, y, w, h] = f.region.map((n) => Math.round(n * 100) / 100);
      // A mask's content may point at other filters (a blurred shape inside it): give them the same prefix.
      const markup = f.markup.split(FILTER_PREFIX).join(prefix);
      if (f.kind === 'mask')
        return `<mask id="${prefix}sv-m-${refId(id)}" maskUnits="userSpaceOnUse" x="${x}" y="${y}" width="${w}" height="${h}"${f.alpha ? ' style="mask-type:alpha"' : ''}>${markup}</mask>`;
      return `<filter id="${prefix}sv-f-${refId(id)}" filterUnits="userSpaceOnUse" x="${x}" y="${y}" width="${w}" height="${h}" color-interpolation-filters="sRGB">${markup}</filter>`;
    })
    .join('');
}

/**
 * Clip each directly placed raster to its evaluated path; SVG patterns use confusing nested coordinate spaces. An
 * image with adjustments gets its filter here too.
 */
function imageFillDefs(geo: Geometry, prefix = ''): string {
  return geo.shapes.map((shape, i) => shape.imageFill
    ? `<clipPath id="${prefix}sv-if-clip-${i}" clipPathUnits="userSpaceOnUse"><path d="${toPathData(shape, 3, true)}" clip-rule="${escapeAttr(shape.style['fill-rule'] ?? 'nonzero')}"/></clipPath>`
    : shape.image?.adjust ? `<filter id="${prefix}sv-adj-${i}" color-interpolation-filters="sRGB">${adjustMarkup(shape.image.adjust)}</filter>` : '').join('');
}

/** The filter attribute of an image with adjustments (empty without). */
const adjustAttr = (shape: Shape, i: number, prefix = ''): string => (shape.image?.adjust ? ` filter="url(#${prefix}sv-adj-${i})"` : '');

function imageFillPlacement(shape: Shape): { x: number; y: number; width: number; height: number; transform?: string } {
  // The picture as a unit square through its matrix (rotation and the shape's frame included; one picture: the
  // GPU's Repeat is not drawn here).
  const m = imageFillMatrix(shape, Math.max(1, shape.imageFill!.sourceWidth), Math.max(1, shape.imageFill!.sourceHeight));
  return m ? { x: 0, y: 0, width: 1, height: 1, transform: `matrix(${m.join(' ')})` } : { x: 0, y: 0, width: 0, height: 0 };
}

function imageFillMarkup(shape: Shape, i: number, prefix = '', precision = 2): string {
  const image = shape.imageFill!;
  const placement = imageFillPlacement(shape);
  const fillStyle: Style = { fill: image.background || 'none', 'fill-rule': shape.style['fill-rule'] ?? 'nonzero' };
  if (shape.style['fill-opacity'] !== undefined) fillStyle['fill-opacity'] = shape.style['fill-opacity'];
  const strokeStyle: Style = { fill: 'none' };
  for (const key of ['stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-opacity'] as const)
    if (shape.style[key] !== undefined) strokeStyle[key] = shape.style[key]!;
  const d = toPathData(shape, precision, true);
  const fillOpacity = shape.style['fill-opacity'] ? ` opacity="${escapeAttr(shape.style['fill-opacity'])}"` : '';
  const transform = placement.transform ? ` transform="${placement.transform}"` : '';
  const bg = image.background && image.background !== 'none' ? `<path d="${d}"${styleAttrs(fillStyle)}/>` : '';
  const raster = `<image href="${escapeAttr(image.href)}" x="${placement.x}" y="${placement.y}" width="${placement.width}" height="${placement.height}"${transform} preserveAspectRatio="none"${fillOpacity}/>`;
  const stroke = shape.style.stroke && shape.style.stroke !== 'none' ? `<path d="${d}"${styleAttrs(strokeStyle)}/>` : '';
  return `<g clip-path="url(#${prefix}sv-if-clip-${i})" opacity="${escapeAttr(shape.style.opacity ?? '1')}"${shape.style['mix-blend-mode'] ? ` style="mix-blend-mode:${escapeAttr(shape.style['mix-blend-mode'])}"` : ''}>${bg}${raster}${stroke}</g>`;
}

function setSvgAttrs(el: Element, attrs: Record<string, string | undefined>): void {
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined) el.removeAttribute(key);
    else if (el.getAttribute(key) !== value) el.setAttribute(key, value);
  }
}

/** The attribute of the group that wraps shapes with a filter or a mask: [name, value]. */
export const wrapAttr = (geo: Geometry, id: string, prefix = ''): [string, string] =>
  geo.filters?.[id]?.kind === 'mask' ? ['mask', `url(#${prefix}sv-m-${refId(id)})`] : ['filter', `url(#${prefix}sv-f-${refId(id)})`];

/**
 * The blend of each filter group: that of all the shapes inside it, when they share one. A filter isolates what it
 * holds, so a blend left on the shapes alone would only mix them with each other inside it: it goes on the group
 * too (every level), so the shapes blend with each other in it and the group with what is behind.
 */
function filterBlends(geo: Geometry): Map<string, string | null> {
  const blends = new Map<string, string | null>();
  for (const shape of geo.shapes) {
    const blend = shape.style['mix-blend-mode'] ?? null;
    for (const id of wrapOf(geo, shape)) {
      if (!blends.has(id)) blends.set(id, blend);
      else if (blends.get(id) !== blend) blends.set(id, null);
    }
  }
  return blends;
}

// A shape keeps its blend inside its filter group too (the group carries it as well, for what is behind): there it
// mixes with the shapes before it in the group, as it would without the filter (RGB Split's plates add up so).
function drawnStyle(_geo: Geometry, shape: Shape, _blends: Map<string, string | null>): Style {
  if (!shape.image) return shape.style;
  const style = { ...shape.style };
  for (const key of ['fill', 'fill-rule', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin']) delete style[key];
  return style;
}

export interface ToSVGOptions {
  precision?: number;
  /**
   * Clone copies as `<use>` of one outline in `<defs>` (see `Shape.instance`): far less to write and to parse
   * per frame. Off by default in `toSVG` (files keep plain paths); on in `renderInto` unless the <svg> has the
   * `wire` class (the editor's outline view styles paths).
   */
  instances?: boolean;
}

/** SVG plano, autocontenido. */
export function toSVG(geo: Geometry, { precision = 2, instances = false }: ToSVGOptions = {}): string {
  const [x, y, w, h] = geo.viewBox;
  const blends = filterBlends(geo);
  const used = instances ? instancesOf(geo, '') : null;
  // The shapes of an object with filters go inside its <g filter> (nested if needed).
  const lines: string[] = [];
  let open: string[] = [];
  for (const [i, shape] of geo.shapes.entries()) {
    const wrap = wrapOf(geo, shape);
    let same = 0;
    while (same < open.length && same < wrap.length && open[same] === wrap[same]) same++;
    for (let i = open.length - 1; i >= same; i--) lines.push(`${'  '.repeat(i + 1)}</g>`);
    for (let i = same; i < wrap.length; i++) {
      const [k, v] = wrapAttr(geo, wrap[i]!);
      const blend = blends.get(wrap[i]!);
      lines.push(`${'  '.repeat(i + 1)}<g ${k}="${v}"${blend ? ` style="mix-blend-mode:${escapeAttr(blend)}"` : ''}>`);
    }
    open = wrap;
    if (shape.image) {
      const image = imagePlacement(shape);
      lines.push(`${'  '.repeat(wrap.length + 1)}<image href="${escapeAttr(shape.image.href)}" x="0" y="0" width="${shape.image.width}" height="${shape.image.height}" transform="${image}" preserveAspectRatio="${escapeAttr(shape.image.preserveAspectRatio)}"${adjustAttr(shape, i)}${styleAttrs(drawnStyle(geo, shape, blends))}/>`);
    } else if (shape.imageFill) {
      lines.push(`${'  '.repeat(wrap.length + 1)}${imageFillMarkup(shape, i, '', precision)}`);
    } else if (used?.uses[i]) {
      const use = used.uses[i]!;
      lines.push(`${'  '.repeat(wrap.length + 1)}<use href="#${use.id}" transform="${matrixAttr(use.ref.matrix, precision)}"${styleAttrs(drawnStyle(geo, shape, blends))}/>`);
    } else {
      const baseStyle = drawnStyle(geo, shape, blends);
      lines.push(`${'  '.repeat(wrap.length + 1)}<path d="${toPathData(shape, precision, true)}"${styleAttrs(baseStyle)}/>`);
    }
  }
  for (let i = open.length - 1; i >= 0; i--) lines.push(`${'  '.repeat(i + 1)}</g>`);
  const paths = lines.join('\n');
  const defs = imageFillDefs(geo) + gradientDefs(geo) + filterDefs(geo) + (used?.defs ?? '');
  return `<svg xmlns="${SVG_NS}" viewBox="${x} ${y} ${w} ${h}">\n${defs ? `  <defs>${defs}</defs>\n` : ''}${backgroundRect(geo.viewBox, geo.background)}${paths}\n</svg>\n`;
}

/** The scene's background as a rectangle over the whole viewBox (empty without one), first in the drawing. */
export function backgroundRect([x, y, w, h]: readonly number[], background: string | undefined): string {
  return background ? `  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${escapeAttr(background)}"/>\n` : '';
}

/** Affine map from the source image rectangle onto its transformed path footprint. */
function imagePlacement(shape: Shape): string {
  const sp = shape.subpaths[0];
  if (!sp || sp.segs.length < 3 || !shape.image) return 'matrix(1 0 0 1 0 0)';
  const [x, y] = sp.start;
  const [rx, ry] = sp.segs[0]!.p;
  const [bx, by] = sp.segs[2]!.p;
  return `matrix(${(rx - x) / shape.image.width} ${(ry - y) / shape.image.width} ${(bx - x) / shape.image.height} ${(by - y) / shape.image.height} ${x} ${y})`;
}

/**
 * Paints the geometry into an existing <svg>, reusing the <path> elements
 * between calls so the animation doesn't create nodes every frame.
 */
export function renderInto(svg: SVGSVGElement, geo: Geometry, { precision = 2, instances }: ToSVGOptions = {}): void {
  svg.setAttribute('viewBox', geo.viewBox.join(' '));
  const blends = filterBlends(geo);
  // Filter ids of this <svg>: the same page may have others with the same objects.
  const prefix = prefixOf(svg);
  const copies = (instances ?? !svg.classList.contains('wire')) ? instancesOf(geo, prefix) : null;
  // Gradients, filters and the outlines of copies: a <defs> of its own, only rewritten when it changes.
  const defs = imageFillDefs(geo, prefix) + gradientDefs(geo) + filterDefs(geo, prefix) + (copies?.defs ?? '');
  let defsEl = svg.querySelector(':scope > defs[data-svertik]');
  if (defs && !defsEl) {
    defsEl = svg.ownerDocument.createElementNS(SVG_NS, 'defs');
    defsEl.setAttribute('data-svertik', '');
    svg.insertBefore(defsEl, svg.firstChild);
  }
  if (defsEl && defsEl.innerHTML !== defs) defsEl.innerHTML = defs;
  const shapes = Array.from(svg.querySelectorAll('[data-svertik-shape]'));
  const groups = new Map(Array.from(svg.querySelectorAll('g[data-svertik-fx]'), (g) => [g.getAttribute('data-svertik-fx')!, g]));
  const used = new Set<Element>();
  // The last thing placed in each container: so only what is out of place moves.
  const lastIn = new Map<Element, Element | null>();
  const place = (parent: Element, el: Element) => {
    const prev = lastIn.has(parent) ? lastIn.get(parent)! : parent === svg ? (svg.querySelector(':scope > defs[data-svertik]') as Element | null) : null;
    if (el.parentNode !== parent || el.previousElementSibling !== prev) {
      if (prev) prev.after(el);
      else parent.prepend(el);
    }
    lastIn.set(parent, el);
  };
  geo.shapes.forEach((shape, i) => {
    const use = copies?.uses[i] ?? null;
    const tag = shape.image ? 'image' : shape.imageFill ? 'g' : use ? 'use' : 'path';
    let path = shapes[i];
    if (path?.localName !== tag) {
      path?.remove();
      path = undefined;
    }
    if (!path) path = svg.ownerDocument.createElementNS(SVG_NS, tag);
    path.setAttribute('data-svertik-shape', '');
    // Inside the filter groups that apply to it (from outside in).
    let parent: Element = svg;
    for (const id of wrapOf(geo, shape)) {
      let g = groups.get(id);
      if (!g) {
        g = svg.ownerDocument.createElementNS(SVG_NS, 'g');
        g.setAttribute('data-svertik-fx', id);
        groups.set(id, g);
      }
      if (!used.has(g)) {
        place(parent, g);
        used.add(g);
        const [k, url] = wrapAttr(geo, id, prefix);
        if (g.getAttribute(k) !== url) g.setAttribute(k, url);
        g.removeAttribute(k === 'mask' ? 'filter' : 'mask');
        const blend = blends.get(id);
        if (blend) g.setAttribute('style', `mix-blend-mode:${blend}`);
        else g.removeAttribute('style');
      }
      parent = g;
    }
    place(parent, path);
    if (shape.imageFill) {
      const image = shape.imageFill;
      const placement = imageFillPlacement(shape);
      const ensurePart = (key: string, tag: string) => {
        let el = path.querySelector(`:scope > [data-svertik-if-part="${key}"]`);
        if (el?.localName !== tag) { el?.remove(); el = null; }
        if (!el) {
          el = svg.ownerDocument.createElementNS(SVG_NS, tag);
          el.setAttribute('data-svertik-if-part', key);
          path.appendChild(el);
        }
        return el;
      };
      const base = ensurePart('base', 'path');
      const raster = ensurePart('image', 'image');
      const outline = ensurePart('stroke', 'path');
      const d = toPathData(shape, precision, true);
      setSvgAttrs(path, { 'clip-path': `url(#${prefix}sv-if-clip-${i})`, opacity: shape.style.opacity ?? '1' });
      const bgAttrs: Record<string, string | undefined> = { d, fill: image.background || 'none', 'fill-rule': shape.style['fill-rule'] ?? 'nonzero', 'fill-opacity': shape.style['fill-opacity'] };
      setSvgAttrs(base, bgAttrs);
      setSvgAttrs(raster, {
        href: image.href, x: String(placement.x), y: String(placement.y), width: String(placement.width), height: String(placement.height),
        transform: placement.transform, preserveAspectRatio: 'none',
        opacity: shape.style['fill-opacity'],
      });
      const strokeAttrs: Record<string, string | undefined> = { d, fill: 'none' };
      for (const key of ['stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-opacity']) strokeAttrs[key] = shape.style[key];
      setSvgAttrs(outline, strokeAttrs);
      if (shape.style['mix-blend-mode']) path.setAttribute('style', `mix-blend-mode:${shape.style['mix-blend-mode']}`);
      else path.removeAttribute('style');
      path.setAttribute('data-svertik-shape', '');
      if (shape.node) path.setAttribute('data-node', shape.node); else path.removeAttribute('data-node');
      if (shape.rangeSelections?.length) path.setAttribute('data-ranges', JSON.stringify(shape.rangeSelections)); else path.removeAttribute('data-ranges');
      const hidden = Number(shape.style.opacity ?? 1) <= 0;
      if (hidden) path.setAttribute('pointer-events', 'none'); else path.removeAttribute('pointer-events');
      return;
    }
    if (shape.image) {
      const placement = imagePlacement(shape);
      const attrs: Record<string, string> = { href: shape.image.href, x: '0', y: '0', width: String(shape.image.width), height: String(shape.image.height), transform: placement, preserveAspectRatio: shape.image.preserveAspectRatio };
      for (const [k, v] of Object.entries(attrs)) if (path.getAttribute(k) !== v) path.setAttribute(k, v);
      const filter = shape.image.adjust ? `url(#${prefix}sv-adj-${i})` : null;
      if (filter) { if (path.getAttribute('filter') !== filter) path.setAttribute('filter', filter); }
      else path.removeAttribute('filter');
    } else if (use) {
      const href = `#${use.id}`, transform = matrixAttr(use.ref.matrix, precision);
      if (path.getAttribute('href') !== href) path.setAttribute('href', href);
      if (path.getAttribute('transform') !== transform) path.setAttribute('transform', transform);
    } else {
      // Rewriting an unchanged `d` still makes the browser parse and repaint the path: only set what changed.
      const d = toPathData(shape, precision, true);
      if (path.getAttribute('d') !== d) path.setAttribute('d', d);
    }
    if (shape.node) { if (path.getAttribute('data-node') !== shape.node) path.setAttribute('data-node', shape.node); }
    else path.removeAttribute('data-node');
    if (shape.rangeSelections?.length) path.setAttribute('data-ranges', JSON.stringify(shape.rangeSelections));
    else path.removeAttribute('data-ranges');
    // Style attributes it no longer has (an opacity, a stroke…) are removed: otherwise it would keep
    // the previous frame's. The renderer remembers which ones it set in data-svertik.
    const before = (path.getAttribute('data-svertik') ?? '').split(' ').filter(Boolean);
    const now: string[] = [];
    const baseImageStyle = drawnStyle(geo, shape, blends);
    const imageStyle = baseImageStyle;
    for (const [k, v] of Object.entries(imageStyle)) {
      if (CSS_ONLY.has(k)) continue;
      now.push(k);
      if (path.getAttribute(k) !== v) path.setAttribute(k, v);
    }
    for (const k of before) if (!now.includes(k)) path.removeAttribute(k);
    // Invisible (opacity 0): lets the pointer through to what is below (a faded flash doesn't block clicks).
    const hidden = Number(shape.style.opacity ?? 1) <= 0;
    if (hidden !== path.hasAttribute('pointer-events')) {
      if (hidden) path.setAttribute('pointer-events', 'none');
      else path.removeAttribute('pointer-events');
    }
    const list = now.join(' ');
    if ((path.getAttribute('data-svertik') ?? '') !== list) path.setAttribute('data-svertik', list);
    const css = cssOf(imageStyle);
    if ((path.getAttribute('style') ?? '') !== css) {
      if (css) path.setAttribute('style', css);
      else path.removeAttribute('style');
    }
  });
  for (const extra of shapes.slice(geo.shapes.length)) extra.remove();
  for (const g of groups.values()) if (!used.has(g)) g.remove();
}

const prefixes = new WeakMap<SVGSVGElement, string>();
let svgCount = 0;
const prefixOf = (svg: SVGSVGElement) => {
  let p = prefixes.get(svg);
  if (!p) prefixes.set(svg, (p = `s${++svgCount}-`));
  return p;
};
