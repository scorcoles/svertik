import { blendParam } from './laid';
// SVG filters: they don't change the geometry; they apply to the whole object when it is painted (shadow,
// blur, glow, grain, displacement…). The browser computes them: cheap to tweak, but a large or animated
// blur costs when painting, especially on phones. Units: the document's (px).
import type { Geometry, Vec2 } from '../geometry';
import { defineModifier, type FilterPlace, type ParamSpec } from '../modifier';
import { parseColor } from '../color';
import { spotAmount, spotsOf } from '../area-field';

const same = (geo: Geometry) => geo;
const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const n = (v: number) => String(Math.round(v * 1000) / 1000);

// ── Area: the whole filter, or only inside a circle or a band (with a soft transition to the original), or as much
// as points say, each with its own amount.
const zoned = { area: ['radial', 'band'] } as const;
/** Shown in the modes that use one amount for the whole effect (not with points: each has its own). */
export const notPoints = { area: ['all', 'radial', 'band'] } as const;
/**
 * The Area parameters. `stands`: the effect's amount that each point carries its own of (Blur's `amount`, in px),
 * with its unit, largest value and the two points' defaults; without it, each point is how much of the effect there
 * (0–100 %).
 */
function areaOf(stands?: { param: string; unit: 'px' | 'percent'; max: number; step: number; defaults: [number, number] }) {
  const [a, b] = stands?.defaults ?? [0, 1];
  return {
    area: { type: 'enum', default: 'all', options: ['all', 'radial', 'band', 'points'] as const, label: 'Area', group: 'Area', animatable: false },
    center: { type: 'point', default: [0.5, 0.5], unit: 'fraction', label: 'Center', group: 'Area', showIf: zoned },
    radius: { type: 'number', default: 0.3, min: 0, max: 2, step: 0.01, unit: 'fraction', label: 'Radius', group: 'Area', showIf: zoned },
    falloff: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Falloff', group: 'Area', showIf: zoned },
    angle: { type: 'angle', default: 0, label: 'Angle', group: 'Area', ramp: false, showIf: { area: ['band'] } },
    // Each point: where (fractions of the box) and its own amount; between them it blends by distance.
    points: {
      type: 'points', default: [[0.5, 0.2, a], [0.5, 0.8, b]], unit: 'fraction', label: 'Points', group: 'Area', animatable: false, showIf: { area: ['points'] },
      weight: stands ? 'Amount' : 'Strength', weightUnit: stands?.unit ?? 'percent', weightMax: stands?.max ?? 1, weightStep: stands?.step ?? 0.01,
      weightDefault: stands ? b / 2 : 0.5, ...(stands ? { stands: stands.param } : {}),
    },
    // (Points need none: each one's amount already says how much there, from nothing to all.)
    invert: { type: 'boolean', default: false, label: 'Invert', group: 'Area', showIf: zoned },
  } satisfies Record<string, ParamSpec>;
}
const AREA = areaOf();

type AreaParams = { area: string; center: [number, number]; radius: number; falloff: number; angle: number; invert: boolean; points?: unknown };
const zonedArea = (p: AreaParams) => p.area === 'radial' || p.area === 'band' || p.area === 'points';

/** Cells across the grid an Area › Points is sampled on (smoothed after: its steps don't show). */
const GRID = 24;

/**
 * The area as a picture in the filter (result `<id>-m`): white, as opaque as the effect applies there. A gradient
 * (radial, or a band) or, for points, their amounts sampled on a grid and smoothed.
 */
function areaMask(p: AreaParams, place: FilterPlace, id: string): string {
  const [rx, ry, rw, rh] = place.region;
  const [on, off] = p.invert ? [0, 1] : [1, 0];
  let body: string, smooth = '';
  if (p.area === 'points') {
    const spots = spotsOf(p.points, place), cw = rw / GRID, ch = rh / GRID;
    const cells: string[] = [];
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
      const a = spotAmount(spots, rx + (i + 0.5) * cw, ry + (j + 0.5) * ch);
      if (a > 0.002) cells.push(`<rect x="${n(rx + i * cw)}" y="${n(ry + j * ch)}" width="${n(cw + 0.01)}" height="${n(ch + 0.01)}" fill-opacity="${n(a)}"/>`);
    }
    body = `<g fill="#fff">${cells.join('')}</g>`;
    smooth = `<feGaussianBlur in="${id}-g" stdDeviation="${n(cw * 0.6)} ${n(ch * 0.6)}" edgeMode="duplicate" result="${id}-m"/>`;
  } else {
    const [cx, cy] = place.point(p.center[0], p.center[1]);
    const r = Math.max(1e-3, p.radius * place.size);
    const f = Math.min(1, Math.max(0.001, p.falloff));
    const stop = (o: number, a: number) => `<stop offset="${n(o)}" stop-color="#fff" stop-opacity="${a}"/>`;
    let grad: string;
    if (p.area === 'radial') {
      grad = `<radialGradient id="m" gradientUnits="userSpaceOnUse" cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}">${stop(1 - f, on)}${stop(1, off)}</radialGradient>`;
    } else {
      // Band along `angle` (plus the object's rotation); its width, 2 × radius.
      const a = ((p.angle + place.rotation) * Math.PI) / 180;
      const [nx, ny] = [-Math.sin(a), Math.cos(a)];
      grad = `<linearGradient id="m" gradientUnits="userSpaceOnUse" x1="${n(cx - nx * r)}" y1="${n(cy - ny * r)}" x2="${n(cx + nx * r)}" y2="${n(cy + ny * r)}">${stop(0, off)}${stop(f / 2, on)}${stop(1 - f / 2, on)}${stop(1, off)}</linearGradient>`;
    }
    body = `<defs>${grad}</defs><rect x="${n(rx)}" y="${n(ry)}" width="${n(rw)}" height="${n(rh)}" fill="url(#m)"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(rx)} ${n(ry)} ${n(rw)} ${n(rh)}" width="${n(rw)}" height="${n(rh)}" preserveAspectRatio="none">${body}</svg>`;
  return `<feImage href="data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}" x="${n(rx)}" y="${n(ry)}" width="${n(rw)}" height="${n(rh)}" preserveAspectRatio="none" result="${smooth ? `${id}-g` : `${id}-m`}"/>${smooth}`;
}

/**
 * The effect (written into `<id>-e`) only where the area says: where its mask is opaque, the effect; where not,
 * the original.
 */
function withArea(p: AreaParams, place: FilterPlace, io: { input: string; out: string; id: string }, effect: (out: string) => string): string {
  if (!zonedArea(p)) return effect(io.out);
  const id = io.id;
  return (
    effect(`${id}-e`) +
    areaMask(p, place, id) +
    `<feComposite in="${id}-e" in2="${id}-m" operator="in" result="${id}-ei"/>` +
    `<feComposite in="${io.input}" in2="${id}-m" operator="out" result="${id}-io"/>` +
    // Added, not laid one over the other: the two parts share the mask, and "over" would leave the fade translucent.
    `<feComposite in="${id}-io" in2="${id}-ei" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="${io.out}"/>`
  );
}

/** Blur steps of a graded blur: a few more for a larger amount (each step a small change, so no double image shows). */
export const blurLevels = (amount: number) => Math.min(6, Math.max(2, Math.ceil(amount / 8)));

/**
 * A blur that grows with the area instead of fading between sharp and blurred: the picture blurred by
 * 0, 1/N … N/N of `deviation`, each where the area's value is near its own (a tent on the mask, the tents adding
 * up to one), so the blur's radius itself follows the area.
 */
function gradedBlur(p: AreaParams, place: FilterPlace, io: { input: string; out: string; id: string }, deviation: [number, number], along?: number): string {
  const id = io.id, levels = blurLevels(Math.max(deviation[0], deviation[1]) * 2);
  let out = areaMask(p, place, id);
  for (let i = 0; i <= levels; i++) {
    const table = Array.from({ length: levels + 1 }, (_, k) => (k === i ? 1 : 0)).join(' ');
    out += `<feComponentTransfer in="${id}-m" result="${id}-t${i}"><feFuncA type="table" tableValues="${table}"/></feComponentTransfer>`;
    const level = i === 0 ? io.input : `${id}-b${i}`;
    if (i > 0) out += along === undefined
      ? `<feGaussianBlur in="${io.input}" stdDeviation="${n((deviation[0] * i) / levels)} ${n((deviation[1] * i) / levels)}" result="${level}"/>`
      : lineBlur(io.input, level, `${id}-l${i}`, (deviation[0] * i) / levels, along);
    out += `<feComposite in="${level}" in2="${id}-t${i}" operator="in" result="${id}-c${i}"/>`;
    if (i > 0) out += `<feComposite in="${i === 1 ? `${id}-c0` : `${id}-s${i - 1}`}" in2="${id}-c${i}" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="${i === levels ? io.out : `${id}-s${i}`}"/>`;
  }
  return out;
}

/** An angle in [0, 180) (a line's direction), snapped to 0 or 90 when within a hundredth of a degree of one. */
function axisAngle(deg: number): number {
  const a = ((deg % 180) + 180) % 180;
  for (const axis of [0, 90, 180]) if (Math.abs(a - axis) < 0.01) return axis % 180;
  return a;
}

/**
 * A Gaussian blur of deviation `sigma` along a line at `deg` degrees (clockwise from the x axis), which SVG
 * has no primitive for: copies of `input` shifted along the line, each weighted as the Gaussian says, added up,
 * then a slight blur of the gap between them so they read as one smear.
 */
function lineBlur(input: string, out: string, id: string, sigma: number, deg: number): string {
  if (!(sigma > 0.05)) return `<feOffset in="${input}" dx="0" dy="0" result="${out}"/>`;
  // Each tap is a picture as large as the filter's region: few of them, the final blur fills the gaps between.
  const taps = Math.min(4, Math.max(2, Math.ceil(sigma / 2)));
  const gap = (3 * sigma) / taps;
  const c = Math.cos((deg * Math.PI) / 180), sn = Math.sin((deg * Math.PI) / 180);
  const weights = Array.from({ length: 2 * taps + 1 }, (_, i) => Math.exp(-((i - taps) ** 2) / (2 * (sigma / gap) ** 2)));
  const total = weights.reduce((a, b) => a + b, 0);
  let markup = '';
  let acc = '';
  weights.forEach((w, i) => {
    const k = i - taps;
    markup += `<feOffset in="${input}" dx="${n(c * gap * k)}" dy="${n(sn * gap * k)}" result="${id}-o${i}"/>`;
    const next = `${id}-s${i}`;
    markup += acc
      ? `<feComposite in="${acc}" in2="${id}-o${i}" operator="arithmetic" k1="0" k2="1" k3="${n(w / total)}" k4="0" result="${next}"/>`
      : `<feComposite in="${id}-o${i}" in2="${id}-o${i}" operator="arithmetic" k1="0" k2="${n(w / total)}" k3="0" k4="0" result="${next}"/>`;
    acc = next;
  });
  return markup + `<feGaussianBlur in="${acc}" stdDeviation="${n(gap / 2)}" result="${out}"/>`;
}

/** Shadow: a blurred, shifted copy behind, in one colour. */
export const shadow = defineModifier({
  type: 'shadow',
  label: 'Shadow',
  kind: 'filter',
  params: {
    offset: { type: 'point', default: [6, 8], unit: 'px', step: 0.5, label: 'Offset', handle: false, random: [-20, 20] },
    blur: { type: 'number', default: 6, min: 0, max: 100, step: 0.5, unit: 'px', label: 'Blur' },
    color: { type: 'color', default: '#000000', label: 'Color' },
    opacity: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Opacity' },
  },
  apply: same,
  filter: (p, { input, out }) =>
    `<feDropShadow in="${input}" dx="${n(p.offset[0])}" dy="${n(p.offset[1])}" stdDeviation="${n(Math.max(0, p.blur) / 2)}" flood-color="${esc(p.color)}" flood-opacity="${n(p.opacity)}" result="${out}"/>`,
  filterPad: (p) => Math.max(Math.abs(p.offset[0]), Math.abs(p.offset[1])) + p.blur * 1.5 + 2,
});

/** Blur: in both directions, or only one (a sense of motion); whole or only in an area. */
export const blur = defineModifier({
  type: 'blur',
  label: 'Blur',
  kind: 'filter',
  params: {
    amount: { type: 'number', default: 4, min: 0, max: 400, step: 0.5, unit: 'px', label: 'Amount', showIf: notPoints },
    direction: { type: 'enum', default: 'both', options: ['both', 'horizontal', 'vertical', 'angle'] as const, label: 'Direction', animatable: false },
    // Angle: the line it blurs along, plus the object's rotation (as Area › Band's angle).
    along: { type: 'angle', default: 0, label: 'Angle', showIf: { direction: ['angle'] } },
    ...areaOf({ param: 'amount', unit: 'px', max: 400, step: 0.5, defaults: [0, 24] }),
  },
  apply: same,
  filter: (p, io, place) => {
    const s = Math.max(0, p.amount) / 2;
    const along = p.direction === 'angle' ? axisAngle(p.along + place.rotation) : undefined;
    // Along a line that is an axis: a Gaussian blur along it.
    const [x, y] = p.direction === 'horizontal' || along === 0 ? [s, 0] : p.direction === 'vertical' || along === 90 ? [0, s] : [s, s];
    const line = along !== undefined && along !== 0 && along !== 90 ? along : undefined;
    // With an area, the blur itself grows with it (not a fade from sharp to blurred).
    if (zonedArea(p)) return gradedBlur(p, place, io, [x, y], line);
    return withArea(p, place, io, (out) => line !== undefined ? lineBlur(io.input, out, `${io.id}-l`, s, line) : `<feGaussianBlur in="${io.input}" stdDeviation="${n(x)} ${n(y)}" result="${out}"/>`);
  },
  filterPad: (p) => p.amount * 1.5 + 2,
});

/**
 * Glow: a halo around the drawing, behind it, in one colour; or, From › Light, what is bright in it gives off light
 * of its own colour, over the drawing and around it.
 */
export const glow = defineModifier({
  type: 'glow',
  label: 'Glow',
  kind: 'filter',
  params: {
    from: { type: 'enum', default: 'shape', options: ['shape', 'light'] as const, label: 'From', animatable: false },
    size: { type: 'number', default: 10, min: 0, max: 200, step: 0.5, unit: 'px', label: 'Size' },
    color: { type: 'color', default: '#09fdd1', label: 'Color', showIf: { from: ['shape'] } },
    threshold: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Threshold', showIf: { from: ['light'] } },
    strength: { type: 'number', default: 0.8, min: 0, max: 3, step: 0.05, label: 'Strength' },
  },
  apply: same,
  filter: (p, { input, out, id }) => {
    if (p.from === 'light') {
      // What passes the threshold (here channel by channel), blurred wide and close, added as light.
      const low = Math.min(0.99, Math.max(0, p.threshold)), slope = n(1 / (1 - low)), cut = n(-low / (1 - low));
      const keep = ['R', 'G', 'B'].map((c) => `<feFunc${c} type="linear" slope="${slope}" intercept="${cut}"/>`).join('');
      const s = n(Math.max(0, p.strength) / 2), sigma = Math.max(0, p.size) / 2;
      return (
        `<feComponentTransfer in="${input}" result="${id}-l">${keep}</feComponentTransfer>` +
        // (Where nothing passes there is no light, however opaque the drawing: the opacity is the light's.)
        `<feColorMatrix in="${id}-l" type="matrix" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0.34 0.33 0.33 0 0" result="${id}-a"/>` +
        `<feComposite in="${id}-a" in2="${input}" operator="in" result="${id}-k"/>` +
        `<feGaussianBlur in="${id}-k" stdDeviation="${n(sigma)}" result="${id}-w"/>` +
        `<feGaussianBlur in="${id}-k" stdDeviation="${n(sigma / 4)}" result="${id}-c"/>` +
        `<feComposite in="${id}-w" in2="${id}-c" operator="arithmetic" k1="0" k2="${s}" k3="${s}" k4="0" result="${id}-g"/>` +
        `<feBlend in="${id}-g" in2="${input}" mode="screen" result="${out}"/>`
      );
    }
    // Above 1: the halo adds to itself (more intense, without growing).
    const layers = Math.max(1, Math.ceil(p.strength));
    const each = Math.min(1, p.strength / layers);
    const halo = Array.from({ length: layers }, () => `<feMergeNode in="${id}-c"/>`).join('');
    return (
      `<feGaussianBlur in="${input}" stdDeviation="${n(Math.max(0, p.size) / 2)}" result="${id}-b"/>` +
      `<feFlood flood-color="${esc(p.color)}" flood-opacity="${n(each)}"/>` +
      `<feComposite in2="${id}-b" operator="in" result="${id}-c"/>` +
      `<feMerge result="${out}">${halo}<feMergeNode in="${input}"/></feMerge>`
    );
  },
  filterPad: (p) => p.size * 1.5 + 2,
});

/**
 * Inner shadow: a blurred, shifted shadow cast inwards from the edges, only inside the drawing. It
 * follows the contour (necks, dents), unlike a gradient, which follows the box.
 */
export const innershadow = defineModifier({
  type: 'innershadow',
  label: 'Inner Shadow',
  kind: 'filter',
  params: {
    offset: { type: 'point', default: [4, 6], unit: 'px', step: 0.5, label: 'Offset', handle: false, random: [-20, 20] },
    blur: { type: 'number', default: 10, min: 0, max: 200, step: 0.5, unit: 'px', label: 'Blur' },
    color: { type: 'color', default: '#000000', label: 'Color' },
    opacity: { type: 'number', display: 'percent', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Opacity' },
  },
  apply: same,
  filter: (p, { input, out, id }) =>
    // Outside of the drawing (inverted alpha), shifted and blurred, tinted, then kept only inside it.
    `<feComponentTransfer in="${input}" result="${id}-i"><feFuncA type="table" tableValues="1 0"/></feComponentTransfer>` +
    `<feOffset in="${id}-i" dx="${n(p.offset[0])}" dy="${n(p.offset[1])}" result="${id}-o"/>` +
    `<feGaussianBlur in="${id}-o" stdDeviation="${n(Math.max(0, p.blur) / 2)}" result="${id}-b"/>` +
    `<feFlood flood-color="${esc(p.color)}" flood-opacity="${n(p.opacity)}"/>` +
    `<feComposite in2="${id}-b" operator="in" result="${id}-c"/>` +
    `<feComposite in="${id}-c" in2="${input}" operator="in" result="${id}-s"/>` +
    `<feMerge result="${out}"><feMergeNode in="${input}"/><feMergeNode in="${id}-s"/></feMerge>`,
  // The region must reach past the shifted, blurred edge, or the outside it reads would be cut short.
  filterPad: (p) => Math.max(Math.abs(p.offset[0]), Math.abs(p.offset[1])) + p.blur * 1.5 + 2,
});

/** feTurbulence's fractal noise (close to normal: mean ½, sd 0.106) → uniform over 0–1: its distribution at 21 points. */
const UNIFORM = '0 0 0.0001 0.0005 0.0023 0.0092 0.0296 0.0785 0.1727 0.3186 0.5 0.6814 0.8273 0.9215 0.9704 0.9908 0.9977 0.9995 0.9999 1 1';

/**
 * Grain, in two modes. Tone: fine noise that lightens and darkens the drawing (only inside it), like film or print;
 * coloured (each channel its own noise) or, with Monochrome, grey.
 * Stipple: every pixel is on or off, more often where the drawing is more opaque, in its colour at full strength:
 * the dotted dust of risograph and print. Where the drawing is solid there are no gaps; the dots appear where it
 * fades (after Blur, a Gradient's opacity, Opacity…), so a blurred edge becomes dust that thins out.
 * Dither: every pixel's channels go fully on or off, each as likely as its value, by brightness instead of
 * transparency: white and black stay solid and greys become black and white dots, denser the darker (with
 * Monochrome one draw for the three channels; without, colours break into dots of pure red, green and blue, as
 * print). After Cast Shadow, a soft shadow turns into dust. Amount mixes the dots with the drawing as it was.
 */
export const grain = defineModifier({
  type: 'grain',
  label: 'Grain',
  kind: 'filter',
  params: {
    mode: { type: 'enum', options: ['tone', 'stipple', 'dither'], default: 'tone', animatable: false },
    amount: { type: 'number', display: 'percent', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Amount', showIf: notPoints },
    size: { type: 'number', default: 1, min: 0.25, max: 10, step: 0.05, unit: 'px', label: 'Size' },
    // One noise for the three channels: grey grain. Off, each channel has its own and the grain is coloured.
    mono: { type: 'boolean', default: false, label: 'Monochrome', showIf: { mode: ['tone', 'dither'] } },
    // How quickly the dots thin out as the drawing fades: 1 follows its opacity, higher leaves more black between them.
    curve: { type: 'number', default: 2, min: 0.5, max: 6, step: 0.05, showIf: { mode: ['stipple'] } },
    seed: { type: 'seed', default: 1 },
    ...areaOf({ param: 'amount', unit: 'percent', max: 1, step: 0.01, defaults: [0, 0.6] }),
  },
  apply: same,
  filter: (p, io, place) => {
    const { input, id } = io;
    const stipple = p.mode === 'stipple';
    if (p.mode === 'dither') {
      // Near-white noise (as Stipple's), uniform over 0–1 in each channel (or the red one in all three).
      return withArea(p, place, io, (out) =>
        `<feTurbulence type="fractalNoise" baseFrequency="${n(1.37 / Math.max(1, p.size))}" numOctaves="1" seed="${Math.round(p.seed)}" result="${id}-n"/>` +
        `<feColorMatrix in="${id}-n" type="matrix" values="${p.mono ? '1 0 0 0 0 1 0 0 0 0 1 0 0 0 0' : '1 0 0 0 0 0 1 0 0 0 0 0 1 0 0'} 0 0 0 0 1" result="${id}-r"/>` +
        `<feComponentTransfer in="${id}-r" result="${id}-u"><feFuncR type="table" tableValues="${UNIFORM}"/><feFuncG type="table" tableValues="${UNIFORM}"/><feFuncB type="table" tableValues="${UNIFORM}"/></feComponentTransfer>` +
        // A channel is on where its value beats the noise: value − noise + ½, then everything from ½ up is on.
        `<feComposite in="${input}" in2="${id}-u" operator="arithmetic" k1="0" k2="1" k3="-1" k4="0.5" result="${id}-d"/>` +
        `<feComponentTransfer in="${id}-d" result="${id}-q"><feFuncR type="discrete" tableValues="0 1"/><feFuncG type="discrete" tableValues="0 1"/><feFuncB type="discrete" tableValues="0 1"/><feFuncA type="linear" slope="0" intercept="1"/></feComponentTransfer>` +
        `<feComposite in="${id}-q" in2="${input}" operator="in" result="${id}-o"/>` +
        `<feComposite in="${input}" in2="${id}-o" operator="arithmetic" k1="0" k2="${n(1 - p.amount)}" k3="${n(p.amount)}" k4="0" result="${out}"/>`,
      );
    }
    // Noise, grey and opaque, stretched to the whole 0–1 range: turbulence crowds around the middle grey, so
    // unstretched it barely changes anything.
    const noise =
      `<feTurbulence type="fractalNoise" baseFrequency="${n(0.9 / Math.max(0.25, p.size))}" numOctaves="2" seed="${Math.round(p.seed)}" result="${id}-n"/>` +
      `<feColorMatrix in="${id}-n" type="matrix" values="${p.mono ? '1 0 0 0 0 1 0 0 0 0 1 0 0 0 0' : '1 0 0 0 0 0 1 0 0 0 0 0 1 0 0'} 0 0 0 0 1" result="${id}-r"/>` +
      `<feComponentTransfer in="${id}-r" result="${id}-g"><feFuncR type="linear" slope="4" intercept="-1.5"/><feFuncG type="linear" slope="4" intercept="-1.5"/><feFuncB type="linear" slope="4" intercept="-1.5"/></feComponentTransfer>`;
    if (stipple) {
      // Dots, not static: single pixels are seeds (near-white noise, so each pixel decides alone), each grown to
      // Size and rounded off; seeds that land close merge into an irregular speck. A seed is as likely as the
      // coverage asks for, shared out over the dot's area, so Size changes the dots and not how much is covered.
      const r = Math.max(0, Math.round((p.size - 1) / 2));
      const area = (2 * r + 1) ** 2;
      // Amount sets how far the dots reach: the opacity counts double at 100 %, as it is at 50 %.
      const gain = (2 * p.amount) / area;
      const grow = r > 0
        ? `<feMorphology in="${id}-m" operator="dilate" radius="${r}" result="${id}-x"/>` +
          `<feGaussianBlur in="${id}-x" stdDeviation="${n(r * 0.5)}" result="${id}-b"/>` +
          `<feComponentTransfer in="${id}-b" result="${id}-o"><feFuncA type="discrete" tableValues="0 1"/></feComponentTransfer>`
        : '';
      return withArea(p, place, io, (out) =>
        // Near-white noise: a frequency that isn't a whole number (at 1 or 2 per px it samples the lattice, where
        // the noise is 0, and comes out flat).
        `<feTurbulence type="fractalNoise" baseFrequency="1.37" numOctaves="1" seed="${Math.round(p.seed)}" result="${id}-n"/>` +
        // As transparency (and nothing else), made uniform: the noise is close to normal (mean ½, sd 0.106), so
        // its distribution, as a table, spreads it evenly over 0–1 without clipping either end.
        `<feColorMatrix in="${id}-n" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0" result="${id}-r"/>` +
        `<feComponentTransfer in="${id}-r" result="${id}-na"><feFuncA type="table" tableValues="${UNIFORM}"/></feComponentTransfer>` +
        // The opacity through Curve: dots thin out sooner, with black between them.
        `<feComponentTransfer in="${input}" result="${id}-a"><feFuncA type="gamma" amplitude="1" exponent="${n(Math.max(0.5, p.curve))}" offset="0"/></feComponentTransfer>` +
        // A seed where opacity × gain beats the noise (and a hair more, so the faintest haze lights nothing):
        // a − noise + ½, then everything from ½ up is on, the rest off.
        `<feComposite in="${id}-a" in2="${id}-na" operator="arithmetic" k1="0" k2="${n(gain)}" k3="-1" k4="0.4995" result="${id}-d"/>` +
        `<feComponentTransfer in="${id}-d" result="${id}-m"><feFuncA type="discrete" tableValues="0 1"/></feComponentTransfer>` +
        grow +
        // The drawing's own colour at full strength, kept only on the dots.
        `<feColorMatrix in="${input}" type="matrix" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 0 1" result="${id}-c"/>` +
        `<feComposite in="${id}-c" in2="${r > 0 ? `${id}-o` : `${id}-m`}" operator="in" result="${out}"/>`,
      );
    }
    return withArea(p, place, io, (out) =>
      noise +
      // The noise's grey centred on 0: lightens and darkens equally.
      `<feComposite in="${input}" in2="${id}-g" operator="arithmetic" k1="0" k2="1" k3="${n(p.amount)}" k4="${n(-p.amount / 2)}" result="${id}-m"/>` +
      `<feComposite in="${id}-m" in2="${input}" operator="in" result="${out}"/>`,
    );
  },
});

/**
 * Ink: the drawing as printed or painted by hand, uneven. Mottle: large patches with more and less ink. Dry: fine
 * gaps where the ink did not reach, more of them where there is less ink. Edge: the ink gathers along the outline
 * (the inside lighter, the rim at full strength, Edge width wide), as a wash of watercolour dries, and more where
 * Mottle leaves more ink, so with Mottle the rim comes and goes along the outline. Streaks: bands
 * with less ink and thin scratches along Angle, as a roller or a brush leaves them (svertikGL turns them; as an SVG
 * filter they run along X). It only takes ink
 * away, so several translucent drawings stacked (in Multiply) build up as layers of print do.
 */
export const ink = defineModifier({
  type: 'ink',
  label: 'Ink',
  kind: 'filter',
  params: {
    mottle: { type: 'number', display: 'percent', default: 0.4, min: 0, max: 1, step: 0.01, label: 'Mottle' },
    scale: { type: 'number', default: 120, min: 4, max: 1000, step: 1, unit: 'px', label: 'Scale' },
    dry: { type: 'number', display: 'percent', default: 0.2, min: 0, max: 1, step: 0.01, label: 'Dry' },
    grain: { type: 'number', default: 1.5, min: 0.5, max: 12, step: 0.05, unit: 'px', label: 'Grain' },
    edge: { type: 'number', display: 'percent', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Edge' },
    width: { type: 'number', default: 8, min: 0.5, max: 100, step: 0.5, unit: 'px', label: 'Edge width' },
    streaks: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Streaks' },
    angle: { type: 'angle', default: 0, label: 'Angle' },
    seed: { type: 'seed', default: 1 },
    // Marks: Lift takes the ink away where the patches, gaps, streaks and rim say; Stain lays more of it there
    // instead, in Color, mixed with the drawing's colours as Blend says, Amount of it.
    marks: { type: 'enum', default: 'lift', options: ['lift', 'stain'] as const, label: 'Marks', animatable: false },
    color: { type: 'color', default: '#1b1f3a', label: 'Color', showIf: { marks: ['stain'] } },
    tint: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Amount', showIf: { marks: ['stain'] } },
    blend: { ...blendParam, showIf: { marks: ['stain'] } },
  },
  apply: same,
  filter: (p, { input, out, id }) => {
    const mottle = Math.max(0, Math.min(1, p.mottle)), dry = Math.max(0, Math.min(1, p.dry)), edge = Math.max(0, Math.min(1, p.edge)), streaks = Math.max(0, Math.min(1, p.streaks));
    const seed = Math.round(p.seed);
    const tint = p.marks === 'stain' ? Math.max(0, Math.min(1, Number(p.tint) || 0)) : 0;
    // Stain: what is worked out below is how much ink stays, and where it would not, the stain goes on last.
    const last = tint > 0 ? `${id}-k` : out;
    // How much the rim follows the patches: all of it from a Mottle of 50 %.
    const gather = Math.min(1, mottle * 2);
    // Each part is how much ink stays, as an opacity the drawing is kept "in".
    return (
      // Mottle: slow noise, stretched to the whole range.
      `<feTurbulence type="fractalNoise" baseFrequency="${n(1 / Math.max(4, p.scale))}" numOctaves="4" seed="${seed}" result="${id}-n"/>` +
      `<feColorMatrix in="${id}-n" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0" result="${id}-r"/>` +
      `<feComponentTransfer in="${id}-r" result="${id}-mo"><feFuncA type="linear" slope="${n(4 * mottle)}" intercept="${n(1 - 2.5 * mottle)}"/></feComponentTransfer>` +
      `<feComposite in="${input}" in2="${id}-mo" operator="in" result="${id}-a"/>` +
      // Dry: fine noise, even over 0–1; gone below what Dry asks for (none at all with Dry at 0).
      `<feTurbulence type="fractalNoise" baseFrequency="${n(0.9 / Math.max(0.5, p.grain))}" numOctaves="2" seed="${seed + 7}" result="${id}-f"/>` +
      `<feColorMatrix in="${id}-f" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0" result="${id}-fr"/>` +
      `<feComponentTransfer in="${id}-fr" result="${id}-dr"><feFuncA type="table" tableValues="${UNIFORM}"/></feComponentTransfer>` +
      `<feComponentTransfer in="${id}-dr" result="${id}-dh"><feFuncA type="linear" slope="6" intercept="${n(dry > 0 ? 0.5 - 6 * dry * 0.7 : 1)}"/></feComponentTransfer>` +
      `<feComposite in="${id}-a" in2="${id}-dh" operator="in" result="${id}-b"/>` +
      // Edge: the drawing's opacity blurred is ½ at the outline and 1 well inside. The rim is what the outline has
      // over the inside (up to Edge / 2), and it follows the patches: more where they have more ink.
      `<feGaussianBlur in="${input}" stdDeviation="${n(Math.max(0.5, p.width) / 2)}" result="${id}-e"/>` +
      `<feComponentTransfer in="${id}-e" result="${id}-er"><feFuncA type="table" tableValues="${n(edge / 2)} ${n(edge / 2)} 0"/></feComponentTransfer>` +
      `<feComponentTransfer in="${id}-r" result="${id}-eg"><feFuncA type="linear" slope="${n(4 * gather)}" intercept="${n(1 - 2.5 * gather)}"/></feComponentTransfer>` +
      `<feComposite in="${id}-er" in2="${id}-eg" operator="arithmetic" k1="1" k2="0" k3="0" k4="0" result="${id}-ez"/>` +
      `<feComponentTransfer in="${id}-ez" result="${id}-ed"><feFuncA type="linear" slope="1" intercept="${n(1 - edge / 2)}"/></feComponentTransfer>` +
      `<feComposite in="${id}-b" in2="${id}-ed" operator="in" result="${streaks > 0 ? `${id}-c` : last}"/>` +
      // Streaks: noise far longer than it is tall.
      (streaks > 0
        ? `<feTurbulence type="fractalNoise" baseFrequency="${n(0.2 / Math.max(4, p.scale))} ${n(5 / Math.max(4, p.scale))}" numOctaves="2" seed="${seed + 13}" result="${id}-s"/>` +
          `<feColorMatrix in="${id}-s" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0" result="${id}-sr"/>` +
          `<feComponentTransfer in="${id}-sr" result="${id}-st"><feFuncA type="linear" slope="${n(4 * streaks)}" intercept="${n(1 - 2.3 * streaks)}"/></feComponentTransfer>` +
          `<feComposite in="${id}-c" in2="${id}-st" operator="in" result="${last}"/>`
        : '') +
      // Stain: the ink's colour where the marks took ink away (within the drawing), Amount of it, blended over the
      // drawing as it was.
      (tint > 0
        ? `<feFlood flood-color="${p.color}" result="${id}-fl"/>` +
          `<feComposite in="${id}-fl" in2="${last}" operator="out" result="${id}-fo"/>` +
          `<feComposite in="${id}-fo" in2="${input}" operator="in" result="${id}-fi"/>` +
          `<feComponentTransfer in="${id}-fi" result="${id}-ft"><feFuncA type="linear" slope="${n(tint)}"/></feComponentTransfer>` +
          `<feBlend in="${id}-ft" in2="${input}" mode="${p.blend || 'normal'}" result="${id}-bl"/>` +
          `<feComposite in="${id}-bl" in2="${input}" operator="in" result="${out}"/>`
        : '')
    );
  },
});

/** The inverse of the error function (Winitzki's approximation): how far out a blurred edge has a given value. */
function erfinv(x: number): number {
  const a = 0.147, l = Math.log(1 - x * x);
  const t = 2 / (Math.PI * a) + l / 2;
  return Math.sign(x) * Math.sqrt(Math.sqrt(t * t - l / a) - t);
}

/**
 * Halo: matter around the drawing, outside its outline. Its strength at each point comes from how far that point
 * is from the outline: Density at the edge, none from Reach on, along a curve (Falloff: 1 a straight ramp, more
 * and it thins out sooner). It ends at a finite distance, unlike Glow, and the drawing itself is left as it is
 * (nothing of the halo inside it). Reach variation and Density variation make it uneven along the outline, each by
 * a slow noise of its own (Scale across): it reaches up to twice as far here and not at all there, denser and
 * thinner. Matter (svertikGL only): Turbulence bends its masses and wears it away further out in finer structures
 * (Detail: how many sizes of them; Roughness: how strong the small ones); for pigment, nest a Grain in it.
 * Streaks (svertikGL only): threads straight out from the outline, each point with its own reach, Width across,
 * leaning by Lean. Filters nested in it (Grain, Ink, Blur…) apply to the halo alone, and Hide object leaves only the halo,
 * with the drawing's place empty. svertikGL measures the real distance to the outline, whatever the shape; as an
 * SVG filter it is told from a blur of the drawing, right along straight and gently curved edges and shorter at
 * thin parts and corners.
 */
export const halo = defineModifier({
  type: 'halo',
  holds: true,
  label: 'Halo',
  kind: 'filter',
  params: {
    side: { type: 'enum', options: ['outside', 'inside'], default: 'outside', label: 'Side' },
    color: { type: 'color', default: '#000000', label: 'Color' },
    reach: { type: 'number', default: 30, min: 0, max: 1000, step: 0.5, unit: 'px', label: 'Reach' },
    density: { type: 'number', display: 'percent', default: 0.8, min: 0, max: 1, step: 0.01, label: 'Density' },
    falloff: { type: 'number', default: 2, min: 0.2, max: 8, step: 0.05, label: 'Falloff' },
    offset: { type: 'point', default: [0, 0], unit: 'px', step: 0.5, label: 'Offset', handle: true },
    variation: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Reach variation', group: 'Variation' },
    densityVariation: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Density variation', group: 'Variation' },
    scale: { type: 'number', default: 120, min: 4, max: 1000, step: 1, unit: 'px', label: 'Scale', group: 'Variation' },
    seed: { type: 'seed', default: 1, group: 'Variation' },
    turbulence: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Turbulence', group: 'Matter' },
    detail: { type: 'number', default: 3, min: 1, max: 5, step: 0.1, label: 'Detail', group: 'Matter' },
    roughness: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Roughness', group: 'Matter' },
    evolution: { type: 'number', default: 0, step: 0.01, label: 'Evolution', group: 'Matter', rate: 0.3 },
    streaks: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Streaks', group: 'Streaks' },
    streakWidth: { type: 'number', default: 12, min: 2, max: 200, step: 0.5, unit: 'px', label: 'Width', group: 'Streaks' },
    lean: { type: 'number', default: 0, min: -80, max: 80, step: 1, unit: '°', label: 'Lean', group: 'Streaks' },
    hide: { type: 'boolean', default: false, label: 'Hide object', animatable: false },
    // How the halo is laid on the object's drawing (and the Halos before it) where they meet: Inside, over the
    // drawing; Outside, over the Halos before it. What is behind the object is the object's own Blend.
    blend: blendParam,
  },
  apply: same,
  filter: (p, { input, out, id, base }, _place, inner) => {
    // Several Halos on an object are layers: all measure from the drawing as it reached the first of them (`shape`),
    // and each adds itself to the picture so far (the drawing and the Halos before; nothing yet if it is hidden).
    const shape = base ?? input;
    const picture = base === undefined && p.hide ? '' : `<feMergeNode in="${input}"/>`;
    const reach = Math.max(0, p.reach), density = Math.max(0, Math.min(1, p.density)), falloff = Math.max(0.2, p.falloff);
    // (No halo: the drawing alone, or nothing at all when it is hidden.)
    if (!(reach > 0) || !(density > 0)) return picture ? `<feMerge result="${out}">${picture}</feMerge>` : `<feFlood flood-opacity="0" result="${out}"/>`;
    // A blur of the drawing's opacity is ½ at a straight edge and falls outwards as the error function does: read
    // backwards, each value says how far out it is, and that distance gives the halo's strength.
    const uneven = Math.max(0, Math.min(1, Math.max(p.variation, p.densityVariation)));
    const inside = p.side === 'inside', moved = p.offset[0] !== 0 || p.offset[1] !== 0;
    const sigma = reach / 2.5, STEPS = 64;
    const table = Array.from({ length: STEPS + 1 }, (_, k) => {
      const b = k / STEPS;
      // (Inside, the same from the other side: ½ at the edge, 1 deep in.)
      const e = inside ? 1 - b : b;
      const far = e >= 0.5 ? 0 : e <= 0 ? Infinity : (Math.SQRT2 * sigma * erfinv(1 - 2 * e)) / reach;
      return n(far >= 1 ? 0 : density * (1 - far) ** falloff);
    }).join(' ');
    return (
      `<feGaussianBlur in="${shape}" stdDeviation="${n(sigma)}" result="${id}-b"/>` +
      // Offset: measured from the drawing moved by it, so it is wider on that side.
      (moved ? `<feOffset in="${id}-b" dx="${n(p.offset[0])}" dy="${n(p.offset[1])}" result="${id}-m"/>` : '') +
      `<feComponentTransfer in="${moved ? `${id}-m` : `${id}-b`}" result="${id}-a"><feFuncA type="table" tableValues="${table}"/></feComponentTransfer>` +
      `<feFlood flood-color="${esc(p.color)}"/>` +
      `<feComposite in2="${id}-a" operator="in" result="${id}-c"/>` +
      // Variation: as an SVG filter, one slow noise that thins the halo out in patches (svertikGL makes it reach
      // further and less along the outline, and denser and thinner, each by its own noise).
      (uneven > 0
        ? `<feTurbulence type="fractalNoise" baseFrequency="${n(1 / Math.max(4, p.scale))}" numOctaves="3" seed="${Math.round(p.seed)}" result="${id}-n"/>` +
          `<feColorMatrix in="${id}-n" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0" result="${id}-r"/>` +
          `<feComponentTransfer in="${id}-r" result="${id}-v"><feFuncA type="linear" slope="${n(4 * uneven)}" intercept="${n(1 - 2 * uneven)}"/></feComponentTransfer>` +
          `<feComposite in="${id}-c" in2="${id}-v" operator="in" result="${id}-cv"/>`
        : '') +
      // Only outside the drawing, which goes over it untouched; or only inside it, and over it.
      `<feComposite in="${uneven > 0 ? `${id}-cv` : `${id}-c`}" in2="${shape}" operator="${inside ? 'in' : 'out'}" result="${id}-o"/>` +
      // The effects nested in it apply to the halo alone (inside, what they leave stays within the drawing).
      (inner ? inner(`${id}-o`, inside ? `${id}-y` : `${id}-x`) + (inside ? `<feComposite in="${id}-y" in2="${shape}" operator="in" result="${id}-x"/>` : '') : '') +
      (p.blend && p.blend !== 'normal' && picture
        ? `<feBlend in="${inner ? `${id}-x` : `${id}-o`}" in2="${input}" mode="${p.blend}" result="${out}"/>`
        : inside
        ? `<feMerge result="${out}">${picture}<feMergeNode in="${inner ? `${id}-x` : `${id}-o`}"/></feMerge>`
        : `<feMerge result="${out}"><feMergeNode in="${inner ? `${id}-x` : `${id}-o`}"/>${picture}</feMerge>`)
    );
  },
  filterPad: (p) => (p.side === 'inside' ? 2 : Math.max(0, p.reach) * (1 + Math.max(0, Math.min(1, p.variation))) * (1 + Math.max(0, Math.min(1, p.streaks))) + Math.max(Math.abs(p.offset[0]), Math.abs(p.offset[1])) + 2),
});

/** Stretch a line through Center along Angle. Beyond the stretch the rest of the picture slides intact. */
export const scrape = defineModifier({
  type: 'scrape',
  label: 'Scrape',
  kind: 'filter',
  params: {
    center: { type: 'point', default: [0.5, 0.5], unit: 'fraction', label: 'Center' },
    angle: { type: 'angle', default: 0, label: 'Angle' },
    offset: { type: 'number', default: 0, min: -2000, max: 2000, step: 0.5, unit: 'px', label: 'Offset' },
    amount: { type: 'number', default: 80, min: 0, max: 2000, step: 0.5, unit: 'px', label: 'Amount' },
    both: { type: 'boolean', default: false, label: 'Both sides' },
  },
  apply: same,
  filterPad: (p) => Math.max(0, p.amount) + 2,
  filter: (p, { input, out, id }, place) => {
    if (p.amount <= 0) return `<feOffset in="${input}" dx="0" dy="0" result="${out}"/>`;
    const [x, y, w, h] = place.region, [cx, cy] = place.point(...p.center);
    const turn = (p.angle + place.rotation) * Math.PI / 180;
    const dx = Math.cos(turn), dy = Math.sin(turn);
    // The gradient's padded ends translate the two halves. Inside it, every point reads the same line.
    const start = p.offset - (p.both ? p.amount : 0), end = p.offset + p.amount;
    const paint = (k: number) => `rgb(${n(50 - 50 * dx * k)}%,${n(50 - 50 * dy * k)}%,50%)`;
    const fit = Math.min(1, 2048 / Math.max(w, h, 1));
    const map = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(w * fit)}" height="${Math.ceil(h * fit)}" viewBox="0 0 ${n(w)} ${n(h)}" preserveAspectRatio="none">` +
      `<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="${n(cx - x + dx * start)}" y1="${n(cy - y + dy * start)}" x2="${n(cx - x + dx * end)}" y2="${n(cy - y + dy * end)}">` +
      `<stop offset="0" stop-color="${paint(p.both ? -1 : 0)}"/><stop offset="1" stop-color="${paint(1)}"/></linearGradient></defs>` +
      `<rect width="100%" height="100%" fill="url(#g)"/></svg>`;
    return `<feImage href="data:image/svg+xml;utf8,${encodeURIComponent(map)}" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" preserveAspectRatio="none" result="${id}-map"/>` +
      `<feDisplacementMap in="${input}" in2="${id}-map" scale="${n(2 * p.amount)}" xChannelSelector="R" yChannelSelector="G" result="${out}"/>`;
  },
});

/**
 * Edges: only the lines where the painted result changes, as light as the change is strong. What is between them goes
 * (Keep brings the drawing back under them). SVG retains the input.
 */
export const edges = defineModifier({
  type: 'edges',
  label: 'Edges',
  kind: 'filter',
  params: {
    width: { type: 'number', default: 2, min: 0.5, max: 40, step: 0.5, unit: 'px', label: 'Width' },
    strength: { type: 'number', default: 2, min: 0, max: 20, step: 0.1, label: 'Strength' },
    threshold: { type: 'number', display: 'percent', default: 0.02, min: 0, max: 1, step: 0.01, label: 'Threshold' },
    colors: { type: 'enum', options: ['difference', 'drawing', 'one'] as const, default: 'difference', label: 'Colors', animatable: false },
    color: { type: 'color', default: '#ffffff', label: 'Color', showIf: { colors: ['one'] } },
    outline: { type: 'boolean', default: true, label: 'Outline' },
    keep: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Keep drawing' },
    ...AREA,
  },
  apply: same,
  filter: (_p, { input, out }) => `<feOffset in="${input}" dx="0" dy="0" result="${out}"/>`,
  filterPad: (p) => p.width + 2,
});

/** Stable local ordering of pixels in the painted result. SVG retains the input. */
export const pixelSorting = defineModifier({
  type: 'pixelsorting',
  label: 'Pixel Sorting',
  kind: 'filter',
  params: {
    direction: { type: 'angle', default: 0, label: 'Direction' },
    channel: { type: 'enum', options: ['brightness', 'red', 'green', 'blue', 'alpha'] as const, default: 'brightness', label: 'Channel', animatable: false },
    low: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, display: 'percent', label: 'Low' },
    high: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, display: 'percent', label: 'High' },
    length: { type: 'number', default: 16, min: 2, max: 32, step: 1, label: 'Samples', ramp: false },
    stride: { type: 'number', default: 1, min: 1, max: 16, step: 1, label: 'Pixel step', ramp: false },
    offset: { type: 'number', default: 0, min: -2000, max: 2000, step: 1, label: 'Offset' },
    reverse: { type: 'boolean', default: false, label: 'Reverse' },
    ...AREA,
  },
  apply: same,
  filter: (_p, { input, out }) => `<feOffset in="${input}" dx="0" dy="0" result="${out}"/>`,
});

const periodicMaps = ['stripes', 'waves', 'grid'] as const;

// One repeat in drawing units. Translate the map with feOffset so animating Phase
// doesn't allocate another embedded SVG image on every frame.
function periodicImage(kind: string, period: number, degrees: number, phase: number, place: FilterPlace, id: string): string {
  const size = Math.max(2, period);
  const half = n(size / 2);
  const angle = degrees + place.rotation;
  const [x, y, w, h] = place.region;
  const margin = Math.ceil(size) + 1;
  const left = Math.floor(x) - margin, top = Math.floor(y) - margin;
  const width = Math.ceil(w) + 2 * margin, height = Math.ceil(h) + 2 * margin;
  const fit = Math.min(1, 2048 / Math.max(width, height));
  const wave = kind === 'waves';
  const stops = wave ? Array.from({ length: 33 }, (_, i) => {
    const v = Math.round(127.5 * (1 + Math.sin(i * Math.PI / 16)));
    return `<stop offset="${n(i / 32)}" stop-color="rgb(${v},${v},${v})"/>`;
  }).join('') : '';
  const tile = wave ? `<rect width="${n(size)}" height="${n(size)}" fill="url(#wave)"/>`
    : `<rect width="${n(size)}" height="${n(size)}" fill="black"/>` +
      (kind === 'grid'
        ? `<path fill="white" d="M0 0h${half}v${half}H0Z M${half} ${half}h${half}v${half}h-${half}Z"/>`
        : `<rect width="${half}" height="${n(size)}" fill="white"/>`);
  const map = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${left} ${top} ${width} ${height}" width="${Math.ceil(width * fit)}" height="${Math.ceil(height * fit)}" preserveAspectRatio="none"><defs>` +
    (wave ? `<linearGradient id="wave">${stops}</linearGradient>` : '') +
    `<pattern id="p" patternUnits="userSpaceOnUse" width="${n(size)}" height="${n(size)}" patternTransform="rotate(${n(angle)})">${tile}</pattern></defs>` +
    `<rect x="${left}" y="${top}" width="${width}" height="${height}" fill="url(#p)"/></svg>`;
  const slide = ((phase % 360) / 360) * size, turn = angle * Math.PI / 180;
  return `<feImage href="data:image/svg+xml;utf8,${encodeURIComponent(map)}" x="${left}" y="${top}" width="${width}" height="${height}" preserveAspectRatio="none" result="${id}-tile"/>` +
    `<feOffset in="${id}-tile" dx="${n(slide * Math.cos(turn))}" dy="${n(slide * Math.sin(turn))}" result="${id}-m"/>`;
}

/**
 * Displacement: the edges tremble or ripple with organic noise. Evolution makes that noise change smoothly in its place
 * (animate it: heat, water, smoke), and is back where it began at every whole number: 0 → 1 loops with no jump. On the
 * GPU each gradient of the noise turns on itself; SVG goes round between two noises (same look, not the same pixels).
 * Map › Object: another object (it may be hidden, move, be a photo or carry filters of its own) is the map instead:
 * the drawing moves Amount × (value − ½) where the map is, the value its brightness there, towards Direction
 * (Read › Brightness: white pushes it that way, black the other, mid grey leaves it), or its red and green apart for
 * x and y (Read › Red-green: red over ½ to the right, green over ½ down). Where the map draws nothing is mid grey:
 * nothing moves there.
 */
export const displace = defineModifier({
  type: 'displace',
  label: 'Displace',
  kind: 'filter',
  params: {
    from: { type: 'enum', default: 'noise', options: ['noise', 'object', ...periodicMaps] as const, label: 'Map', animatable: false },
    source: { type: 'node', default: '', label: 'Object', animatable: false, showIf: { from: ['object'] } },
    read: { type: 'enum', default: 'brightness', options: ['brightness', 'red-green'] as const, label: 'Read', animatable: false, showIf: { from: ['object'] } },
    direction: { type: 'angle', default: 0, label: 'Direction', showIf: { from: ['object', ...periodicMaps] } },
    patternAngle: { type: 'angle', default: 0, label: 'Pattern angle', showIf: { from: periodicMaps } },
    phase: { type: 'angle', default: 0, rate: 90, label: 'Phase', showIf: { from: periodicMaps } },
    amount: { type: 'number', default: 12, min: 0, max: 200, step: 0.5, unit: 'px', label: 'Amount', showIf: notPoints },
    scale: { type: 'number', default: 40, min: 2, max: 500, step: 1, unit: 'px', label: 'Scale', showIf: { from: ['noise', ...periodicMaps] } },
    detail: { type: 'number', default: 2, min: 1, max: 6, step: 1, label: 'Detail', ramp: false, showIf: { from: ['noise'] } },
    seed: { type: 'seed', default: 1, showIf: { from: ['noise'] } },
    evolution: { type: 'number', default: 0, step: 0.01, label: 'Evolution', rate: 0.25, showIf: { from: ['noise'] } },
    ...areaOf({ param: 'amount', unit: 'px', max: 200, step: 0.5, defaults: [0, 24] }),
  },
  apply: same,
  filter: (p, io, place) =>
    withArea(p, place, io, (out) => {
      if (p.from !== 'object' && !periodicMaps.some((kind) => kind === p.from)) {
        const turn = (p.evolution - Math.floor(p.evolution)) * Math.PI * 2;
        if (turn) {
          // cos × one noise + sin × another, each about ½ and opaque (their sum is always as strong as one alone).
          const half = (seed: number, by: number, name: string) =>
            `<feTurbulence type="fractalNoise" baseFrequency="${n(1 / Math.max(2, p.scale))}" numOctaves="${Math.round(p.detail)}" seed="${Math.round(seed)}" result="${io.id}-${name}"/>` +
            `<feColorMatrix in="${io.id}-${name}" type="matrix" values="${n(by)} 0 0 0 ${n(0.5 - by / 2)} 0 ${n(by)} 0 0 ${n(0.5 - by / 2)} 0 0 0 0 0.5 0 0 0 0 1" result="${io.id}-${name}"/>`;
          return half(p.seed, Math.cos(turn), 'n') + half(p.seed + 7919, Math.sin(turn), 'e') +
            `<feComposite in="${io.id}-n" in2="${io.id}-e" operator="arithmetic" k1="0" k2="1" k3="1" k4="-0.5" result="${io.id}-m"/>` +
            `<feDisplacementMap in="${io.input}" in2="${io.id}-m" scale="${n(p.amount)}" xChannelSelector="R" yChannelSelector="G" result="${out}"/>`;
        }
        return `<feTurbulence type="fractalNoise" baseFrequency="${n(1 / Math.max(2, p.scale))}" numOctaves="${Math.round(p.detail)}" seed="${Math.round(p.seed)}" result="${io.id}-n"/>` +
          `<feDisplacementMap in="${io.input}" in2="${io.id}-n" scale="${n(p.amount)}" xChannelSelector="R" yChannelSelector="G" result="${out}"/>`;
      }
      // The other object as a picture of the filter's area (the document puts it in: see mapHref).
      const [x, y, w, h] = place.region;
      const image = p.from !== 'object'
        ? periodicImage(p.from, p.scale, p.patternAngle, p.phase, place, io.id)
        : `<feImage href="${mapHref(p.source)}" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" preserveAspectRatio="none" result="${io.id}-m"/>`;
      // (A negative scale: each pixel is taken from behind, so the drawing goes the map's way.)
      if (p.from === 'object' && p.read === 'red-green') return image + `<feDisplacementMap in="${io.input}" in2="${io.id}-m" scale="${n(-p.amount)}" xChannelSelector="R" yChannelSelector="G" result="${out}"/>`;
      // Brightness towards Direction: red ½ + cos·(lum − ½), green ½ + sin·(lum − ½).
      const turn = ((p.direction + place.rotation) * Math.PI) / 180, c = Math.cos(turn), si = Math.sin(turn);
      const row = (k: number) => `${n(0.2126 * k)} ${n(0.7152 * k)} ${n(0.0722 * k)} 0 ${n(0.5 * (1 - k))}`;
      return image +
        `<feColorMatrix in="${io.id}-m" type="matrix" values="${row(c)} ${row(si)} 0 0 0 0 0.5 0 0 0 0 1" result="${io.id}-n"/>` +
        `<feDisplacementMap in="${io.input}" in2="${io.id}-n" scale="${n(-p.amount)}" xChannelSelector="R" yChannelSelector="G" result="${out}"/>`;
    }),
  filterPad: (p) => p.amount / 2 + 2,
});

/** Where a filter's markup asks for another object as a picture: the document replaces it with that picture. */
export const mapHref = (id: string) => `svertik-map:${encodeURIComponent(id)}`;

/**
 * Glass: fluted (reeded) glass in front of the drawing. Ribs `width` px wide, tilted by `angle` (plus the object's
 * rotation), each a lens: what is behind it is pulled across the rib by `refraction` (0 clear glass, 1 the whole
 * rib shows its middle line, above 1 mirrored) and pushed along it by `shift` px from one edge to the other (a
 * wedge). `offset` slides the glass across (animate it: the drawing stays, the glass moves). `frost` blurs along the
 * ribs. On the GPU also `dispersion` (red and blue refracted apart); `taper`: the ribs widest at `center` (a fraction
 * of the box), each one that much narrower than the one before it outwards (Offset then makes them flow out of it);
 * `bulge`: each rib also magnifies what is behind it along its length about `center`, most in its middle and less
 * towards its edges (negative: the other way), so a rib's part of the drawing has rounded ends; `layout: "rings"`:
 * the ribs are concentric rings around `center` (a round lens in the middle; Offset makes them flow out of it, Shift
 * turns what is behind each ring along it; Bulge does nothing there); `layout: "spokes"`: `spokes` ribs out of
 * `center` as wide as their share of the circle, turned by `angle` (Shift and Bulge along each spoke, outwards; no
 * Taper or Offset). SVG leaves those out (Rings and Spokes: straight ribs).
 */
export const glass = defineModifier({
  type: 'glass',
  label: 'Glass',
  kind: 'filter',
  params: {
    // Straight: parallel ribs; Rings: concentric rings around `center`, a round lens in the middle; Spokes: `spokes`
    // ribs out of `center`, wider outwards, turned by `angle`; Blocks: a grid of square lenses `width` px across, as
    // glass blocks, turned by `angle`, Bulge magnifying each about its own middle (GPU only, the three).
    layout: { type: 'enum', default: 'straight', options: ['straight', 'rings', 'spokes', 'blocks'] as const, label: 'Layout', animatable: false },
    width: { type: 'number', default: 40, min: 2, max: 400, step: 0.5, unit: 'px', label: 'Rib width', showIf: { layout: ['straight', 'rings', 'blocks'] } },
    spokes: { type: 'number', default: 24, min: 2, max: 360, step: 1, label: 'Spokes', showIf: { layout: ['spokes'] } },
    angle: { type: 'angle', default: 0, label: 'Angle', showIf: { layout: ['straight', 'spokes', 'blocks'] } },
    // Lens: each rib a half cylinder, bending little in its middle and more and more towards its edges (thin dark
    // seams, S-shaped edges); Wedge: the same bend all across (a prism).
    profile: { type: 'enum', default: 'lens', options: ['lens', 'wedge'] as const, label: 'Profile', animatable: false },
    refraction: { type: 'number', default: 1, min: -2, max: 2, step: 0.01, label: 'Refraction' },
    shift: { type: 'number', default: 0, min: -400, max: 400, step: 0.5, unit: 'px', label: 'Shift' },
    offset: { type: 'number', default: 0, min: -10000, max: 10000, step: 0.5, unit: 'px', label: 'Offset', showIf: { layout: ['straight', 'rings', 'blocks'] } },
    dispersion: { type: 'number', display: 'percent', default: 0.15, min: 0, max: 1, step: 0.01, label: 'Dispersion' },
    frost: { type: 'number', default: 0, min: 0, max: 100, step: 0.5, unit: 'px', label: 'Frost' },
    taper: { type: 'number', display: 'percent', default: 0, min: 0, max: 0.9, step: 0.01, label: 'Taper', showIf: { layout: ['straight', 'rings'] } },
    center: { type: 'point', default: [0.5, 0.5], unit: 'fraction', label: 'Center', showIf: { layout: ['straight', 'rings', 'spokes'] } },
    bulge: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Bulge' },
  },
  apply: same,
  filter: (p, { input, out, id }, place) => {
    const w = Math.max(2, p.width);
    const turn = ((p.angle + place.rotation) * Math.PI) / 180;
    const across: Vec2 = [Math.cos(turn), Math.sin(turn)], along: Vec2 = [-Math.sin(turn), Math.cos(turn)];
    // Where a point at f (−½ at a rib's start, ½ at its end) is taken from, from itself: across the rib (its
    // profile) and along it (Shift, a wedge).
    const fs = p.profile === 'wedge' ? [-0.5, 0.5] : Array.from({ length: 33 }, (_, i) => -0.5 + i / 32);
    const moves = fs.map((f) => {
      const a = -p.refraction * w * glassBend(f, p.profile), b = p.shift * f;
      return [a * across[0] + b * along[0], a * across[1] + b * along[1]] as const;
    });
    const scale = Math.max(1e-3, 2 * Math.max(...moves.map(([x, y]) => Math.max(Math.abs(x), Math.abs(y)))));
    // A displacement map: red and green ½ plus the move over the map's scale, across each rib.
    const ch = (v: number) => Math.round(255 * Math.max(0, Math.min(1, 0.5 + v / scale)));
    const stops = fs.map((f, i) => `<stop offset="${n(f + 0.5)}" stop-color="rgb(${ch(moves[i]![0])},${ch(moves[i]![1])},128)"/>`).join('');
    const [rx, ry, rw, rh] = place.region;
    const deg = (turn * 180) / Math.PI;
    // The map as one picture, the same while the glass slides or the object moves a little: the browser keeps
    // every picture it is given, so one that changed every frame (Offset in it, a region that follows the object)
    // filled the memory until the page died. Its box: the region plus one rib, snapped outwards to 256 px; Offset
    // moves it across the ribs (feOffset) by what is left of a whole rib. At most 2048 px on its longer side.
    const snap = (v: number, up: boolean) => (up ? Math.ceil(v / 256) : Math.floor(v / 256)) * 256;
    const mx = snap(rx - w, false), my = snap(ry - w, false), mw = snap(rx + rw + w, true) - mx, mh = snap(ry + rh + w, true) - my;
    const fit = Math.min(1, 2048 / Math.max(mw, mh, 1));
    const map =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${mx} ${my} ${mw} ${mh}" width="${Math.ceil(mw * fit)}" height="${Math.ceil(mh * fit)}" preserveAspectRatio="none">` +
      `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="0">${stops}</linearGradient>` +
      `<pattern id="p" patternUnits="userSpaceOnUse" width="${n(w)}" height="10" patternTransform="rotate(${n(deg)})"><rect width="${n(w)}" height="10" fill="url(#g)"/></pattern></defs>` +
      `<rect x="${mx}" y="${my}" width="${mw}" height="${mh}" fill="url(#p)"/></svg>`;
    const href = `data:image/svg+xml;utf8,${encodeURIComponent(map)}`;
    const slide = ((p.offset % w) + w) % w;
    return (
      `<feImage href="${href}" x="${mx}" y="${my}" width="${mw}" height="${mh}" preserveAspectRatio="none" result="${id}-i"/>` +
      `<feOffset in="${id}-i" dx="${n(slide * across[0])}" dy="${n(slide * across[1])}" result="${id}-m"/>` +
      `<feDisplacementMap in="${input}" in2="${id}-m" scale="${n(scale)}" xChannelSelector="R" yChannelSelector="G" result="${p.frost > 0 ? `${id}-d` : out}"/>` +
      // Frost: blurred along the ribs.
      (p.frost > 0 ? lineBlur(`${id}-d`, out, `${id}-f`, p.frost / 2, deg + 90) : '')
    );
  },
  // (Bulge magnifies along the ribs about the Center: the drawing reaches that much farther, up to its far side.)
  // (A spoke is as wide as its share of the circle: at most that of the box's far corner.)
  filterPad: (p, box) => Math.abs(p.refraction) * (p.layout === 'spokes' ? (box ? (Math.PI * Math.hypot(box.width, box.height)) / Math.max(2, p.spokes) : 0) : p.width) * Math.abs(glassBend(0.5, p.profile)) + Math.abs(p.shift) / 2 + 2 +
    (box && p.bulge > 0 ? p.bulge * Math.max(box.width, box.height) * Math.max(p.center[0], 1 - p.center[0], p.center[1], 1 - p.center[1]) : 0),
});

/**
 * How far a rib bends what is behind it at `f` (−½ at its start, ½ at its end), as a fraction of its width. Wedge: `f`
 * itself. Lens: a half cylinder's slope, ½ of it so its middle bends as the wedge does, growing towards the edges
 * (kept finite: 0.96 of the way out).
 */
export function glassBend(f: number, profile: string): number {
  if (profile === 'wedge') return f;
  const x = Math.max(-0.96, Math.min(0.96, 2 * f));
  return (0.5 * x) / Math.sqrt(1 - x * x);
}

/** A colour as [r, g, b] from 0 to 1 (black if not understood). */
const rgb01 = (c: string): [number, number, number] => {
  const p = parseColor(c);
  return p ? [p[0] / 255, p[1] / 255, p[2] / 255] : [0, 0, 0];
};

/**
 * Relief (emboss): light and shade on the edges, as if the drawing had volume. The light comes from `angle`
 * (0, the right; -135, top left) at its `elevation`; `depth`, how wide the edge is (px); `height`, how much it
 * stands out; `strength`, how visible it is; `shine`, the highlight and `shininess`, how concentrated.
 */
export const emboss = defineModifier({
  type: 'emboss',
  label: 'Emboss',
  kind: 'filter',
  params: {
    depth: { type: 'number', default: 4, min: 0.5, max: 60, step: 0.5, unit: 'px', label: 'Depth' },
    height: { type: 'number', default: 3, min: 0, max: 20, step: 0.1, label: 'Height' },
    angle: { type: 'angle', default: -135, label: 'Light', ramp: false },
    elevation: { type: 'number', default: 45, min: 5, max: 85, step: 1, unit: '°', label: 'Elevation', ramp: false },
    strength: { type: 'number', display: 'percent', default: 0.8, min: 0, max: 1, step: 0.01, label: 'Strength' },
    shine: { type: 'number', default: 0.5, min: 0, max: 2, step: 0.01, label: 'Shine' },
    shininess: { type: 'number', default: 20, min: 1, max: 128, step: 1, label: 'Shininess', ramp: false },
  },
  apply: same,
  filter: (p, { input, out, id }) => {
    const az = ((p.angle % 360) + 360) % 360;
    const light = `<feDistantLight azimuth="${n(az)}" elevation="${n(p.elevation)}"/>`;
    // Flat areas, with the light in front, would come out darker (sine of the elevation): compensated.
    const k = p.strength / Math.max(0.05, Math.sin((p.elevation * Math.PI) / 180));
    return (
      `<feGaussianBlur in="SourceAlpha" stdDeviation="${n(Math.max(0.25, p.depth) / 2)}" result="${id}-h"/>` +
      `<feDiffuseLighting in="${id}-h" surfaceScale="${n(p.height)}" diffuseConstant="1" lighting-color="#fff" result="${id}-d">${light}</feDiffuseLighting>` +
      `<feSpecularLighting in="${id}-h" surfaceScale="${n(p.height)}" specularConstant="1" specularExponent="${n(Math.max(1, Math.min(128, p.shininess)))}" lighting-color="#fff" result="${id}-s">${light}</feSpecularLighting>` +
      `<feComposite in="${input}" in2="${id}-d" operator="arithmetic" k1="${n(k)}" k2="${n(1 - p.strength)}" k3="0" k4="0" result="${id}-l"/>` +
      `<feComposite in="${id}-s" in2="SourceAlpha" operator="in" result="${id}-si"/>` +
      `<feComposite in="${id}-l" in2="${id}-si" operator="arithmetic" k1="0" k2="1" k3="${n(p.shine)}" k4="0" result="${id}-x"/>` +
      `<feComposite in="${id}-x" in2="${input}" operator="in" result="${out}"/>`
    );
  },
});

/**
 * Reaction: a reaction-diffusion (Gray–Scott, Turing's patterns) grown over the drawing, its stripes as close as
 * Spacing where the drawing is dark and Dense times that where it is light: the drawing's brightness is the map,
 * the pattern what is seen. Pattern picks the kind (a labyrinth, spots, holes, coral); Speed, how many steps a
 * frame; Draw, its outlines (Width px) or the stripes filled, in Color over Background. It grows from the frame
 * before, so it moves while the scene plays (Infinite time); svertikGL only: SVG shows the drawing as it is.
 */
export const reaction = defineModifier({
  type: 'reaction',
  label: 'Reaction',
  kind: 'filter',
  params: {
    pattern: { type: 'enum', default: 'labyrinth', options: ['labyrinth', 'spots', 'holes', 'coral'] as const, label: 'Pattern', animatable: false },
    spacing: { type: 'number', default: 18, min: 4, max: 120, step: 0.5, unit: 'px', label: 'Spacing' },
    dense: { type: 'number', display: 'percent', default: 0.45, min: 0.2, max: 1, step: 0.01, label: 'Dense' },
    speed: { type: 'number', default: 12, min: 1, max: 40, step: 1, label: 'Speed', ramp: false },
    draw: { type: 'enum', default: 'lines', options: ['lines', 'fill'] as const, label: 'Draw', animatable: false },
    width: { type: 'number', default: 1.5, min: 0.25, max: 12, step: 0.25, unit: 'px', label: 'Width' },
    color: { type: 'color', default: '#ffffff', label: 'Color' },
    background: { type: 'color', default: '#000000', label: 'Background' },
    seed: { type: 'seed', default: 1 },
    zones: { type: 'nodes', default: [], label: 'Objects', group: 'Zones', animatable: false, random: false },
    density: { type: 'number', display: 'percent', default: 0.5, min: -1, max: 1, step: 0.01, label: 'Density', group: 'Zones' },
    softness: { type: 'number', default: 8, min: 0, max: 200, step: 0.5, unit: 'px', label: 'Softness', group: 'Zones', sliderCurve: 'quadratic' },
  },
  apply: same,
  // (A simulation of the frames before: svertikGL's alone. SVG keeps the drawing.)
  filter: (_p, { input, out }) => `<feOffset in="${input}" dx="0" dy="0" result="${out}"/>`,
});

/**
 * Feedback: the picture keeps its history. Each frame what was there before is turned (Turn, degrees a second),
 * grown (Zoom, how much larger a second: 0.2 is 20 %) and moved (Drift, px a second) about Center (in the
 * document: its middle by default), and dimmed
 * (Persistence: seconds for it to fade to half), and the drawing as it is now goes over it: trails, tunnels, a
 * cloud that draws its own path. Over the whole document (the trails go anywhere); it runs on from the frame
 * before, so it shows while the scene plays (forwards or backwards; a jump clears it). svertikGL only: SVG shows the drawing as it is.
 */
export const feedback = defineModifier({
  type: 'feedback',
  label: 'Feedback',
  kind: 'filter',
  page: true,
  params: {
    persistence: { type: 'number', default: 0.6, min: 0.02, max: 5, step: 0.01, unit: 's', label: 'Persistence', sliderCurve: 'quadratic' },
    turn: { type: 'number', default: 30, min: -720, max: 720, step: 0.5, unit: '°/s', label: 'Turn' },
    zoom: { type: 'number', display: 'percent', default: 0.2, min: -0.9, max: 4, step: 0.01, label: 'Zoom' },
    drift: { type: 'point', default: [0, 0], unit: 'px', label: 'Drift' },
    center: { type: 'point', default: [0.5, 0.5], unit: 'fraction', label: 'Center' },
    time: { type: 'number', default: 0, defaultExpr: 'scene.time', min: 0, step: 0.01, unit: 's', label: 'Time', random: false, ramp: false },
  },
  apply: same,
  // (The frames before: svertikGL's alone. SVG keeps the drawing.)
  filter: (_p, { input, out }) => `<feOffset in="${input}" dx="0" dy="0" result="${out}"/>`,
});

/**
 * Makes the drawing thicker or thinner (`amount` px; negative, thinner), or a coloured outline around it, like
 * a sticker (`outline`). Done by the browser on what is painted: works for text, strokes and anything else.
 */
export const thicken = defineModifier({
  type: 'thicken',
  label: 'Thicken',
  kind: 'filter',
  params: {
    mode: { type: 'enum', default: 'grow', options: ['grow', 'outline'] as const, label: 'Mode', animatable: false },
    amount: { type: 'number', default: 3, min: -40, max: 40, step: 0.5, unit: 'px', label: 'Amount' },
    color: { type: 'color', default: '#ffffff', label: 'Color', showIf: { mode: ['outline'] } },
  },
  apply: same,
  filter: (p, { input, out, id }) => {
    const r = Math.abs(p.amount);
    if (p.mode === 'outline') {
      if (p.amount <= 0) return `<feMerge result="${out}"><feMergeNode in="${input}"/></feMerge>`;
      return (
        `<feMorphology in="SourceAlpha" operator="dilate" radius="${n(r)}" result="${id}-d"/>` +
        `<feFlood flood-color="${esc(p.color)}"/>` +
        `<feComposite in2="${id}-d" operator="in" result="${id}-o"/>` +
        `<feMerge result="${out}"><feMergeNode in="${id}-o"/><feMergeNode in="${input}"/></feMerge>`
      );
    }
    return `<feMorphology in="${input}" operator="${p.amount < 0 ? 'erode' : 'dilate'}" radius="${n(r)}" result="${out}"/>`;
  },
  filterPad: (p) => Math.max(0, p.amount) + 2,
});

/**
 * Neon: what is painted (a Texture, a picture, a gradient, a Marble, a whole group) seen through a glass lens, coloured
 * by its brightness, with lines of light where it changes, a lit rim and a glow. SVG retains the input.
 */
export const neon = defineModifier({
  type: 'neon',
  label: 'Neon',
  kind: 'filter',
  params: {
    coloring: { type: 'enum', default: 'palette', options: ['palette', 'drawing'] as const, label: 'Coloring', animatable: false },
    colors: { type: 'palette', default: ['#0a0714', '#3323a8', '#14c79a', '#160d33', '#ff2f86', '#ff9a3d'], label: 'Colors', animatable: false, showIf: { coloring: ['palette'] } },
    shift: { type: 'number', display: 'percent', default: 0, min: 0, max: 2, step: 0.01, label: 'Shift', showIf: { coloring: ['palette'] } },
    speed: { type: 'number', display: 'percent', default: 0.15, min: -2, max: 2, step: 0.01, unit: '/s', label: 'Speed', showIf: { coloring: ['palette'] } },
    time: { type: 'number', default: 0, defaultExpr: 'scene.time', idleWhen: { speed: 0 }, min: 0, step: 0.01, unit: 's', label: 'Time', random: false, ramp: false, showIf: { coloring: ['palette'] } },
    repeat: { type: 'number', default: 1.5, min: 1, max: 20, step: 0.1, label: 'Repeat', showIf: { coloring: ['palette'] } },
    body: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Body' },
    lens: { type: 'number', display: 'percent', default: 0.8, min: 0, max: 1, step: 0.01, label: 'Lens' },
    lines: { type: 'number', default: 3, min: 0, max: 20, step: 0.1, label: 'Strength', group: 'Lines' },
    width: { type: 'number', default: 5, min: 0.5, max: 40, step: 0.5, unit: 'px', label: 'Width', group: 'Lines' },
    split: { type: 'number', default: 3, min: 0, max: 40, step: 0.5, unit: 'px', label: 'RGB split', group: 'Lines' },
    rim: { type: 'number', default: 14, min: 0, max: 60, step: 0.5, unit: 'px', label: 'Width', group: 'Rim' },
    rimColor: { type: 'color', default: '#a9c4ff', solid: true, label: 'Color', group: 'Rim' },
    glow: { type: 'number', display: 'percent', default: 2.5, min: 0, max: 6, step: 0.01, label: 'Strength', group: 'Glow' },
    size: { type: 'number', default: 70, min: 0, max: 200, step: 0.5, unit: 'px', label: 'Size', group: 'Glow' },
  },
  apply: same,
  filter: (_p, { input, out }) => `<feOffset in="${input}" dx="0" dy="0" result="${out}"/>`,
  filterPad: (p) => (p.glow > 0 ? Math.max(0, p.size) * 1.5 : 0) + Math.max(0, p.split) + 2,
});

/**
 * Tone: posterize (few levels per channel, like a poster), duotone (shadows in one colour and lights in
 * another) or invert the colours. Whole or only in an area.
 */
export const tone = defineModifier({
  type: 'tone',
  label: 'Tone',
  kind: 'filter',
  params: {
    mode: { type: 'enum', default: 'posterize', options: ['posterize', 'duotone', 'invert'] as const, label: 'Mode', animatable: false },
    levels: { type: 'number', default: 4, min: 2, max: 16, step: 1, label: 'Levels', ramp: false, showIf: { mode: ['posterize'] } },
    dark: { type: 'color', default: '#1b1464', label: 'Shadows', showIf: { mode: ['duotone'] } },
    light: { type: 'color', default: '#ff4fa3', label: 'Lights', showIf: { mode: ['duotone'] } },
    ...AREA,
  },
  apply: same,
  filter: (p, io, place) =>
    withArea(p, place, io, (out) => {
      const { input, id } = io;
      if (p.mode === 'invert')
        return `<feComponentTransfer in="${input}" result="${out}"><feFuncR type="table" tableValues="1 0"/><feFuncG type="table" tableValues="1 0"/><feFuncB type="table" tableValues="1 0"/></feComponentTransfer>`;
      if (p.mode === 'duotone') {
        const [a, b] = [rgb01(p.dark), rgb01(p.light)];
        const f = (c: string, i: number) => `<feFunc${c} type="table" tableValues="${n(a[i]!)} ${n(b[i]!)}"/>`;
        return (
          `<feColorMatrix in="${input}" type="matrix" values="0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 1 0" result="${id}-g"/>` +
          `<feComponentTransfer in="${id}-g" result="${out}">${f('R', 0)}${f('G', 1)}${f('B', 2)}</feComponentTransfer>`
        );
      }
      const k = Math.max(2, Math.min(16, Math.round(p.levels)));
      const table = Array.from({ length: k }, (_, i) => n(i / (k - 1))).join(' ');
      return `<feComponentTransfer in="${input}" result="${out}"><feFuncR type="discrete" tableValues="${table}"/><feFuncG type="discrete" tableValues="${table}"/><feFuncB type="discrete" tableValues="${table}"/></feComponentTransfer>`;
    }),
});
