import { mixColor, parseColor, toHex } from '../color';
import { bounds, type Gradient } from '../geometry';
import { defineModifier } from '../modifier';

/**
 * A gradient on the fill or the stroke of each shape: linear (with an angle) or radial (centre, radius and focus),
 * with an optional middle colour (`via`).
 * It spans the whole drawing it is given (a text's whole word, a Clone's whole set); inside an Each, every element
 * is a drawing of its own, so there each letter or copy gets it whole. It goes along with the shapes when they move.
 */
export const gradient = defineModifier({
  type: 'gradient',
  label: 'Gradient',
  kind: 'style',
  params: {
    kind: { type: 'enum', default: 'linear', options: ['linear', 'radial'] as const, animatable: false },
    from: { type: 'color', default: '#09fdd1', label: 'From' },
    to: { type: 'color', default: '#5c3cff', label: 'To' },
    fromOpacity: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'From opacity', ramp: false },
    toOpacity: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'To opacity', ramp: false },
    via: { type: 'boolean', default: false, label: 'Via', animatable: false },
    viaColor: { type: 'color', default: '#ffffff', label: 'Via color', showIf: { via: ['true'] } },
    viaOpacity: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Via opacity', ramp: false, showIf: { via: ['true'] } },
    midpoint: { type: 'number', default: 0.5, min: 0.05, max: 0.95, step: 0.01, label: 'Midpoint', ramp: false },
    angle: { type: 'angle', default: 90, group: 'Linear' },
    center: { type: 'point', default: [0.5, 0.5], unit: 'fraction', group: 'Radial', label: 'Center' },
    radius: { type: 'number', default: 0.5, min: 0.05, max: 2, step: 0.01, unit: 'fraction', group: 'Radial', label: 'Radius', ramp: false },
    focus: { type: 'point', default: [0.5, 0.5], unit: 'fraction', group: 'Radial', label: 'Focus' },
    focalRadius: { type: 'number', default: 0, min: 0, max: 2, step: 0.01, unit: 'fraction', group: 'Radial', label: 'Focal radius', ramp: false },
    spread: { type: 'enum', default: 'pad', options: ['pad', 'reflect', 'repeat'] as const, label: 'Spread', animatable: false },
    transform: { type: 'text', default: '', label: 'Transform' },
    apply: { type: 'enum', default: 'fill', options: ['fill', 'stroke'] as const, label: 'Apply to', animatable: false },
  },
  apply(geo, p) {
    // From angle to end points in the unit box: the line goes through the centre and reaches the edges.
    const a = (p.angle * Math.PI) / 180;
    const [dx, dy] = [Math.cos(a), Math.sin(a)];
    const k = 0.5 / Math.max(Math.abs(dx), Math.abs(dy), 1e-9);
    const r = (n: number) => Math.round(n * 10000) / 10000;
    const spread = p.spread === 'reflect' || p.spread === 'repeat' ? p.spread : undefined;
    const g: Omit<Gradient, 'id'> = {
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
    return {
      viewBox: geo.viewBox,
      shapes: geo.shapes.map((s) => {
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
        return {
          ...s,
          style: { ...s.style, [p.apply]: `url(#${id})` },
          gradients: [...(s.gradients ?? []).filter((x) => x.id !== id), { id, ...own }],
        };
      }),
    };
  },
});

function mid(a: string, b: string): string {
  const pa = parseColor(a), pb = parseColor(b);
  return pa && pb ? toHex(mixColor(pa, pb, 0.5)) : a;
}

function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}
