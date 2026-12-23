import { colourAt } from '../brightness';
import { hslToRgb, mixColor, parseColor, rgbToHsl, toHex } from '../color';
import { bounds, type Geometry, type Shape, type Style } from '../geometry';
import { defineModifier, type ModifierContext, type ParamSchema, type ParamValues } from '../modifier';
import { rng } from '../random';
import { colouredSolids, solidsOf } from '../solidpaint';

/**
 * Colour variation per element (Clone copies; without Clone, each shape):
 * shift rotates the hue and adjusts saturation and lightness; gradient spreads a gradient; random varies at random;
 * field colours each element by how near it is to other objects (Points): each point gives its own colour, full at
 * its centre and none at Radius, and an element between several takes their colours by nearness; image gives each
 * element the colour another object (Object: a picture, a drawing, a gradient, hidden or moving) has under its centre.
 */
// Color › Image: the colours read from a source at each point, kept for as long as the source is the same drawing (the
// engine hands the same one while nothing in it changes), so copies that stay put aren't read again every frame.
const readings = new WeakMap<object, Map<string, ReturnType<typeof colourAt>>>();
function sampled(map: Parameters<typeof colourAt>[0], q: [number, number]): ReturnType<typeof colourAt> {
  let seen = readings.get(map);
  if (!seen) readings.set(map, (seen = new Map()));
  const key = `${q[0]},${q[1]}`;
  let c = seen.get(key);
  if (!c) {
    // (Copies that move leave readings they won't ask for again: a bound keeps it from growing.)
    if (seen.size > 200_000) seen.clear();
    seen.set(key, (c = colourAt(map, q)));
  }
  return c;
}

const params = {
  mode: { type: 'enum', default: 'shift', options: ['solid', 'shift', 'gradient', 'random', 'palette', 'field', 'image'] as const, animatable: false },
  palette: { type: 'palette', default: ['#ff6b5e', '#ffc857', '#09fdd1', '#4d8dff', '#b894f6'], label: 'Colors', group: 'Palette', animatable: false, showIf: { mode: ['palette'] } },
  paletteMode: { type: 'enum', default: 'random', options: ['random', 'index'] as const, label: 'Choose', group: 'Palette', animatable: false, showIf: { mode: ['palette'] } },
  index: { type: 'number', default: 0, step: 1, label: 'Index', group: 'Palette', showIf: { mode: ['palette'], paletteMode: ['index'] } },
  color: { type: 'color', default: '#D2502F', solid: true, label: 'Color', showIf: { mode: ['solid'] } },
  hue: { type: 'angle', default: 30, label: 'Hue', random: [-180, 180], showIf: { mode: ['shift'] } },
  saturation: { type: 'number', display: 'percent', default: 0, min: -1, max: 1, step: 0.01, random: [-0.4, 0.4], showIf: { mode: ['shift'] } },
  lightness: { type: 'number', display: 'percent', default: 0, min: -1, max: 1, step: 0.01, random: [-0.3, 0.3], showIf: { mode: ['shift'] } },
  points: { type: 'nodes', default: [], label: 'Points', group: 'Field', animatable: false, random: false, showIf: { mode: ['field'] } },
  radius: { type: 'number', default: 300, min: 1, max: 4000, step: 1, unit: 'px', label: 'Radius', group: 'Field', ramp: false, showIf: { mode: ['field'] } },
  source: { type: 'node', default: '', label: 'Object', group: 'Image', showIf: { mode: ['image'] } },
  from: { type: 'color', solid: true, default: '#09fdd1', group: 'Gradient' },
  to: { type: 'color', solid: true, default: '#ff6b5e', group: 'Gradient' },
  variation: { type: 'number', display: 'percent', default: 0.3, min: 0, max: 1, step: 0.01, group: 'Random' },
  seed: { type: 'seed', default: 1, group: 'Random' },
  target: { type: 'enum', default: 'fill', options: ['fill', 'stroke', 'both'] as const, animatable: false },
} satisfies ParamSchema;

function coloured(geo: Geometry, p: ParamValues<typeof params>, ctx: ModifierContext): Geometry {
  const tagged = geo.shapes.some((s) => s.clone !== undefined);
  const keyOf = (s: Shape, i: number) => (tagged ? (s.clone ?? -1) : i);
  const keys = [...new Set(geo.shapes.map(keyOf))].filter((k) => k >= 0).sort((a, b) => a - b);
  const index = new Map(keys.map((k, i) => [k, i]));
  const n = keys.length;
  const props = p.target === 'both' ? ['fill', 'stroke'] : [p.target];
  const palette = (Array.isArray(p.palette) ? p.palette : []).map(c => typeof c === 'string' ? parseColor(c) : null).filter(c => c !== null);
  const paletteIndex = Number.isFinite(p.index) ? Math.floor(p.index) : 0;
  const paletteColor = (key: number, emission?: number) => {
    if (!palette.length) return undefined;
    if (p.paletteMode === 'index') return toHex(palette[((paletteIndex % palette.length) + palette.length) % palette.length]!);
    // Mouse copies from one input event share a palette choice; ordinary elements (including
    // Clone copies) each get their own stable choice from the effect seed and element key.
    const seed = emission !== undefined
      ? (p.seed >>> 0) ^ Math.imul(emission, 0x9e3779b9)
      : p.seed * 7919 + key;
    return toHex(palette[Math.floor(rng(seed)() * palette.length)]!);
  };
  const assigned = typeof p.color === 'string' ? parseColor(p.color) : null;
  const from = parseColor(p.from) ?? [0, 0, 0, 1];
  const to = parseColor(p.to) ?? [255, 255, 255, 1];

  // Field: where each point is and what colour it gives (its fill, or its stroke without one).
  const points: { x: number; y: number; rgb: [number, number, number] }[] = [];
  const centres = new Map<number, [number, number]>();
  // Image: the other object as it is drawn now, its paint included.
  const map = p.mode === 'image' && p.source ? ctx.target?.(p.source, true) ?? null : null;
  if (p.mode === 'image' && !map) return geo;
  if (p.mode === 'field') {
    for (const id of new Set(Array.isArray(p.points) ? p.points : [])) {
      const other = ctx.target?.(id);
      const painted = other?.shapes.map((s) => parseColor(s.style.fill === 'none' ? s.style.stroke : s.style.fill ?? '#000000')).find((c) => c);
      if (!other || !painted) continue;
      const b = bounds(other);
      points.push({ x: b.x + b.width / 2, y: b.y + b.height / 2, rgb: [painted[0], painted[1], painted[2]] });
    }
  }
  if (p.mode === 'field' || map) {
    // Each element's centre: of all its shapes together.
    const boxes = new Map<number, [number, number, number, number]>();
    geo.shapes.forEach((shape, si) => {
      const key = keyOf(shape, si);
      if (key < 0 || !shape.subpaths.length) return;
      const b = bounds({ viewBox: geo.viewBox, shapes: [shape] });
      const was = boxes.get(key);
      boxes.set(key, was ? [Math.min(was[0], b.x), Math.min(was[1], b.y), Math.max(was[2], b.x + b.width), Math.max(was[3], b.y + b.height)] : [b.x, b.y, b.x + b.width, b.y + b.height]);
    });
    for (const [key, b] of boxes) centres.set(key, [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]);
  }
  const radius = Math.max(1e-6, p.radius);
  /** The field's colour at an element and how much of it (0: too far from every point). */
  const fieldAt = (key: number): { rgb: [number, number, number]; amount: number } | null => {
    const c = centres.get(key);
    if (!c) return null;
    let r = 0, g = 0, b = 0, sum = 0, most = 0;
    for (const point of points) {
      const w = 1 - Math.hypot(point.x - c[0], point.y - c[1]) / radius;
      if (!(w > 0)) continue;
      r += point.rgb[0] * w; g += point.rgb[1] * w; b += point.rgb[2] * w;
      sum += w;
      if (w > most) most = w;
    }
    return sum > 0 ? { rgb: [r / sum, g / sum, b / sum], amount: most } : null;
  };

  const recolor = (value: string | undefined, prop: string, i: number, key: number, emission?: number): string | undefined => {
    if (p.mode === 'palette') {
      const pick = paletteColor(key, emission);
      return value === 'none' || value === 'transparent' || !pick ? value : pick;
    }
    if (p.mode === 'solid') return value === 'none' || !assigned ? value : toHex(assigned);
    // Without a declared fill, SVG paints black.
    const c = parseColor(value ?? (prop === 'fill' ? '#000000' : undefined));
    if (!c) return value;
    if (p.mode === 'field') {
      const at = fieldAt(key);
      return at ? toHex(mixColor(c, [at.rgb[0], at.rgb[1], at.rgb[2], c[3]], at.amount)) : value;
    }
    if (map) {
      // Where the object covers the element's centre, its colour; where it draws nothing, the element's own.
      const c0 = centres.get(key), under = c0 ? sampled(map, c0) : null;
      return under && under[3] > 0 ? toHex(mixColor(c, [under[0], under[1], under[2], c[3]], Math.min(1, under[3]))) : value;
    }
    if (p.mode === 'gradient') return toHex(mixColor(from, to, n > 1 ? i / (n - 1) : 0));
    const [h, s, l] = rgbToHsl(c);
    if (p.mode === 'random') {
      const r = rng(p.seed * 7919 + key);
      // A grey (black, white) has no hue to vary: it takes any, the more vivid and the nearer to a middle lightness the more Variation.
      if (Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]) < 10) {
        const vivid = Math.min(1, p.variation * 2);
        return toHex(hslToRgb(r() * 360, Math.max(s * (1 - vivid), vivid), l + (0.5 - l) * vivid + (r() - 0.5) * p.variation * 0.6, c[3]));
      }
      return toHex(hslToRgb(h + (r() - 0.5) * 2 * p.variation * 180, s, l + (r() - 0.5) * p.variation * 0.6, c[3]));
    }
    return toHex(hslToRgb(h + p.hue, s + p.saturation, l + p.lightness, c[3]));
  };

  const whole = p.mode === 'solid' || p.mode === 'gradient' || p.mode === 'palette';
  const partial = whole && ctx.weight !== undefined ? Math.max(0, Math.min(1, ctx.weight)) : 1;
  const shapes = geo.shapes.map((shape, si) => {
    const key = keyOf(shape, si);
    const i = index.get(key);
    if (i === undefined) return shape;
    const style: Style = { ...shape.style };
    for (const prop of props) {
      if (prop === 'stroke' && !style.stroke) continue;
      let next = recolor(style[prop], prop, i, key, shape.emission);
      // A colour given whole (not a shift of the element's own) comes in by the weight a Field or Range gives.
      if (partial < 1 && next !== undefined && next !== style[prop]) {
        const was = parseColor(style[prop] ?? (prop === 'fill' ? '#000000' : undefined)), now = parseColor(next);
        if (was && now) next = toHex(mixColor(was, now, partial));
      }
      if (next !== undefined) style[prop] = next;
    }
    return { ...shape, style };
  });
  return { viewBox: geo.viewBox, shapes };
}

export const color = defineModifier({
  type: 'color',
  label: 'Color',
  kind: 'style',
  params,
  apply(geo, p, ctx) {
    const solids = solidsOf(geo);
    if (!solids) return coloured(geo, p, ctx);
    // Solids stay whole: a colour for each copy, piece or face.
    const placed = p.mode === 'field' || p.mode === 'image', alike = p.mode === 'solid' || p.mode === 'shift' || (p.mode === 'palette' && p.paletteMode === 'index');
    return colouredSolids(geo, solids, ctx.light, (flat) => coloured(flat, p, ctx), { alike, placed, ...(placed || ctx.weight !== undefined ? {} : { key: `color${JSON.stringify([p, geo.shapes[0]?.emission])}` }) });
  },
});
