import { mixColor, parseColor, toHex } from '../color';
import { bounds, type Gradient, type Shape } from '../geometry';
import { defineModifier } from '../modifier';
import { blendParam, laid, paintOpacityParam } from './laid';

/** Lines alone (String Art, Wave Lines, Hatch…): open and unfilled. A gradient on the fill has nowhere to go but their stroke. */
const isLines = (s: Shape) => s.style.fill === 'none' && !!s.style.stroke && s.style.stroke !== 'none' && s.subpaths.length > 0 && s.subpaths.every((sp) => !sp.closed);

/**
 * Lines that follow one another with the same look, as one shape: with one opaque gradient across them all they look
 * the same, and svertikGL paints them in one draw instead of hundreds.
 */
function joined(shapes: Shape[]): Shape[] {
  const out: Shape[] = [];
  let last = '', into: Shape['subpaths'] = [];
  for (const s of shapes) {
    const one = isLines(s) && !s.batch && !s.instance && !s.gradients?.length && !s.style['mix-blend-mode'] && [s.style.opacity, s.style['stroke-opacity']].every((v) => v === undefined || Number(v) >= 1);
    const { subpaths, clone: _clone, ...look } = s;
    const key = one ? JSON.stringify(look) : '';
    if (key && key === last) into.push(...subpaths);
    else out.push(key ? { ...s, subpaths: (into = [...subpaths]) } : s);
    last = key;
  }
  return out;
}

/**
 * A gradient on the fill or the stroke of each shape: linear (with an angle) or radial (centre, radius and focus),
 * with an optional middle colour (`via`); or Points: colours placed anywhere (Points, each with its colour in
 * Colors), blended smoothly between them (Sharpness: from soft to almost cells), painted by svertikGL (SVG gets a
 * radial gradient through them, an approximation).
 * It spans the whole drawing it is given (a text's whole word, a Clone's whole set); inside an Each, every element
 * is a drawing of its own, so there each letter or copy gets it whole. It goes along with the shapes when they move.
 */
export const gradient = defineModifier({
  type: 'gradient',
  label: 'Gradient',
  kind: 'style',
  params: {
    kind: { type: 'enum', default: 'linear', options: ['linear', 'radial', 'points'] as const, animatable: false },
    from: { type: 'color', default: '#09fdd1', label: 'From', showIf: { kind: ['linear', 'radial'] } },
    to: { type: 'color', default: '#5c3cff', label: 'To', showIf: { kind: ['linear', 'radial'] } },
    fromOpacity: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'From opacity', ramp: false, showIf: { kind: ['linear', 'radial'] } },
    toOpacity: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'To opacity', ramp: false, showIf: { kind: ['linear', 'radial'] } },
    via: { type: 'boolean', default: false, label: 'Via', animatable: false, showIf: { kind: ['linear', 'radial'] } },
    viaColor: { type: 'color', default: '#ffffff', label: 'Via color', showIf: { via: ['true'], kind: ['linear', 'radial'] } },
    viaOpacity: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Via opacity', ramp: false, showIf: { via: ['true'], kind: ['linear', 'radial'] } },
    midpoint: { type: 'number', default: 0.5, min: 0.05, max: 0.95, step: 0.01, label: 'Midpoint', ramp: false, showIf: { kind: ['linear', 'radial'] } },
    // Points: where each colour sits (fractions of the box), each one's colour in Colors (in the same order).
    points: { type: 'points', default: [[0.15, 0.2], [0.85, 0.3], [0.3, 0.85], [0.8, 0.8]], unit: 'fraction', label: 'Points', colors: 'colors', showIf: { kind: ['points'] } },
    colors: { type: 'palette', default: ['#09fdd1', '#5c3cff', '#ff4fa3', '#ffd23f'], label: 'Colors', showIf: { kind: ['points'] } },
    sharpness: { type: 'number', display: 'percent', default: 0.2, min: 0, max: 1, step: 0.01, label: 'Sharpness', showIf: { kind: ['points'] } },
    angle: { type: 'angle', default: 90, group: 'Linear', showIf: { kind: ['linear'] } },
    center: { type: 'point', default: [0.5, 0.5], unit: 'fraction', group: 'Radial', label: 'Center', showIf: { kind: ['radial'] } },
    radius: { type: 'number', default: 0.5, min: 0.05, max: 2, step: 0.01, unit: 'fraction', group: 'Radial', label: 'Radius', ramp: false, showIf: { kind: ['radial'] } },
    focus: { type: 'point', default: [0.5, 0.5], unit: 'fraction', group: 'Radial', label: 'Focus', showIf: { kind: ['radial'] } },
    focalRadius: { type: 'number', default: 0, min: 0, max: 2, step: 0.01, unit: 'fraction', group: 'Radial', label: 'Focal radius', ramp: false, showIf: { kind: ['radial'] } },
    spread: { type: 'enum', default: 'pad', options: ['pad', 'reflect', 'repeat'] as const, label: 'Spread', animatable: false, showIf: { kind: ['linear', 'radial'] } },
    transform: { type: 'text', default: '', label: 'Transform', showIf: { kind: ['linear', 'radial'] } },
    apply: { type: 'enum', default: 'fill', options: ['fill', 'stroke'] as const, label: 'Apply to', animatable: false },
    blend: blendParam,
    opacity: paintOpacityParam,
  },
  apply(geo, p, ctx) {
    // From angle to end points in the unit box: the line goes through the centre and reaches the edges.
    const a = (p.angle * Math.PI) / 180;
    const [dx, dy] = [Math.cos(a), Math.sin(a)];
    const k = 0.5 / Math.max(Math.abs(dx), Math.abs(dy), 1e-9);
    const r = (n: number) => Math.round(n * 10000) / 10000;
    const spread = p.spread === 'reflect' || p.spread === 'repeat' ? p.spread : undefined;
    const g: Omit<Gradient, 'id'> = p.kind === 'points' ? pointsGradient(p.points as number[][], p.colors as string[], p.sharpness) : {
      kind: p.kind === 'radial' ? 'radial' : 'linear',
      stops: [
        { offset: 0, color: p.from, opacity: p.fromOpacity },
        // Middle point (where `midpoint` says): the middle colour (`via`, with its own opacity: a band denser or
        // fainter than both ends) or, without it, the mix of both.
        { offset: r(p.midpoint), color: p.via ? p.viaColor : mid(p.from, p.to), opacity: r(p.via ? p.viaOpacity : (p.fromOpacity + p.toOpacity) / 2) },
        { offset: 1, color: p.to, opacity: p.toOpacity },
      ],
      ...(spread ? { spreadMethod: spread } : {}),
      ...(p.transform ? { gradientTransform: p.transform } : {}),
      ...(p.kind === 'linear'
        ? { x1: r(0.5 - dx * k), y1: r(0.5 - dy * k), x2: r(0.5 + dx * k), y2: r(0.5 + dy * k) }
        : { cx: r(p.center[0]), cy: r(p.center[1]), r: r(p.radius), fx: r(p.focus[0]), fy: r(p.focus[1]), ...(p.focalRadius ? { fr: r(p.focalRadius) } : {}) }),
    };
    // Across the whole drawing: each shape's own box coordinates are mapped from the whole one's (none needed when
    // they are the same box).
    const whole = geo.shapes.length > 1 ? bounds(geo) : null;
    // (Only when nothing after it works on them one by one, and overlapping lines don't show through.)
    const opaque = p.opacity >= 1 && (!p.blend || p.blend === 'normal') && g.stops.every((stop) => (stop.opacity ?? 1) >= 1);
    const shapes = ctx.final && !ctx.following?.length && opaque ? joined(geo.shapes) : geo.shapes;
    return {
      viewBox: geo.viewBox,
      shapes: shapes.flatMap((s) => {
        const on = p.apply === 'stroke' || isLines(s) ? 'stroke' : 'fill';
        let own: Omit<Gradient, 'id'> = g;
        if (whole && whole.width > 0 && whole.height > 0) {
          const b = bounds({ viewBox: geo.viewBox, shapes: [s] });
          if (b.width > 0 && b.height > 0 && (b.x !== whole.x || b.y !== whole.y || b.width !== whole.width || b.height !== whole.height)) {
            const m: [number, number, number, number, number, number] = [r(whole.width / b.width), 0, 0, r(whole.height / b.height), r((whole.x - b.x) / b.width), r((whole.y - b.y) / b.height)];
            own = { ...g, matrix: m, gradientTransform: `matrix(${m.join(' ')})${p.transform ? ` ${p.transform}` : ''}` };
          }
        }
        // Same gradient, same id: so the SVG doesn't repeat definitions.
        const id = `svk-${hash(JSON.stringify(own))}`;
        return laid(s, {
          ...s,
          style: { ...s.style, [on]: `url(#${id})` },
          gradients: [...(s.gradients ?? []).filter((x) => x.id !== id), { id, ...own }],
        }, p.blend, 'gradient', on, p.opacity);
      }),
    };
  },
});

/** At most this many points (svertikGL's shader holds them all). */
export const GRADIENT_POINTS = 16;

/**
 * Points: each colour where it sits; for SVG (which has no such gradient) a radial one from their middle, each
 * colour as far out as its point is. svertikGL reads `points` and `power` instead.
 */
function pointsGradient(raw: number[][], colors: string[], sharpness: number): Omit<Gradient, 'id'> {
  const r = (n: number) => Math.round(n * 10000) / 10000;
  const list = (Array.isArray(raw) ? raw : []).filter((q) => Array.isArray(q) && Number.isFinite(q[0]) && Number.isFinite(q[1])).slice(0, GRADIENT_POINTS);
  const palette = Array.isArray(colors) && colors.length ? colors : ['#ffffff'];
  const points = list.map((q, i) => ({ x: r(q[0]!), y: r(q[1]!), color: palette[i % palette.length]!, opacity: 1 }));
  if (!points.length) points.push({ x: 0.5, y: 0.5, color: palette[0]!, opacity: 1 });
  const cx = points.reduce((s, q) => s + q.x, 0) / points.length, cy = points.reduce((s, q) => s + q.y, 0) / points.length;
  const far = Math.max(1e-3, ...points.map((q) => Math.hypot(q.x - cx, q.y - cy)));
  const stops = points.map((q) => ({ offset: r(Math.hypot(q.x - cx, q.y - cy) / far), color: q.color, opacity: 1 })).sort((a, b) => a.offset - b.offset);
  return {
    kind: 'radial', cx: r(cx), cy: r(cy), r: r(Math.min(2, far)), fx: r(cx), fy: r(cy), stops,
    points, power: r(1.5 + 8.5 * Math.max(0, Math.min(1, Number(sharpness) || 0))),
  };
}

function mid(a: string, b: string): string {
  const pa = parseColor(a), pb = parseColor(b);
  return pa && pb ? toHex(mixColor(pa, pb, 0.5)) : a;
}

function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}
