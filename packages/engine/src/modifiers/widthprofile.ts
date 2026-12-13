import type { Shape, SubPath, Vec2 } from '../geometry';
import { manualPathParts, simplifySubPath } from '../manual-path';
import { defineModifier } from '../modifier';
import { pointAt, polylines, type Polyline } from '../paths';

/**
 * Width Profile: the stroke becomes a filled band whose width changes along the path: by the pen's pressure
 * or the hand's speed where it was drawn (a Pencil stroke's gesture; faster, thinner), or by its direction (a
 * broad nib held at Nib angle: widest across it, thinnest along it), narrowing over Taper
 * start and Taper end px at its ends, with round or flat ends. In the stroke's colour; a fill stays behind it.
 */
export const widthprofile = defineModifier({
  type: 'widthprofile',
  label: 'Width Profile',
  kind: 'generator',
  params: {
    width: { type: 'number', default: 12, min: 0, max: 400, step: 0.5, unit: 'px', label: 'Width', sliderCurve: 'quadratic', random: [4, 40] },
    by: { type: 'enum', default: 'speed', options: ['constant', 'pressure', 'speed', 'angle'] as const, label: 'By', animatable: false },
    nib: { type: 'number', default: 45, min: -180, max: 180, step: 1, unit: '°', label: 'Nib angle', ramp: false, showIf: { by: ['angle'] } },
    thinnest: { type: 'number', display: 'percent', default: 0.2, min: 0, max: 1, step: 0.01, label: 'Thinnest', showIf: { by: ['pressure', 'speed', 'angle'] } },
    fast: { type: 'number', default: 2000, min: 10, max: 20000, step: 10, unit: 'px/s', label: 'Fast', ramp: false, showIf: { by: ['speed'] } },
    taperStart: { type: 'number', default: 0, min: 0, max: 2000, step: 1, unit: 'px', label: 'Taper start', ramp: false },
    taperEnd: { type: 'number', default: 0, min: 0, max: 2000, step: 1, unit: 'px', label: 'Taper end', ramp: false },
    cap: { type: 'enum', default: 'round', options: ['round', 'butt'] as const, label: 'Ends', animatable: false },
  },
  apply(geo, p) {
    const half = Math.max(0, p.width) / 2;
    if (!half) return geo;
    const shapes: Shape[] = [];
    let any = false;
    for (const shape of geo.shapes) {
      const paint = shape.style.stroke;
      if (!paint || paint === 'none') { shapes.push(shape); continue; }
      const bands = shape.subpaths.flatMap((sp) => band(sp, half, p));
      if (!bands.length) { shapes.push(shape); continue; }
      any = true;
      const { stroke: _s, 'stroke-width': _w, 'stroke-opacity': strokeOpacity, 'stroke-dasharray': _d, 'stroke-dashoffset': _o, 'stroke-linecap': _c, 'stroke-linejoin': _j, 'paint-order': _po, ...rest } = shape.style;
      // A filled drawing stays, without its stroke, behind its band.
      if (shape.style.fill && shape.style.fill !== 'none') shapes.push({ ...shape, style: rest });
      const style: Shape['style'] = { fill: paint, 'fill-rule': 'nonzero' };
      if (strokeOpacity !== undefined) style['fill-opacity'] = strokeOpacity;
      if (shape.style.opacity !== undefined) style.opacity = shape.style.opacity;
      const { subpaths: _sp, style: _st, ...tags } = shape;
      shapes.push({ ...tags, subpaths: bands, style });
    }
    return any ? { ...geo, shapes } : geo;
  },
});

interface Profile { by: string; thinnest: number; fast: number; nib: number; taperStart: number; taperEnd: number; cap: string }

/** The band around one path: its outline (two for a closed one, outer and inner, wound opposite ways). */
function band(sp: SubPath, half: number, p: Profile): SubPath[] {
  const line = polylines({ viewBox: [0, 0, 0, 0], shapes: [{ subpaths: [sp], style: {} }] }, 24)[0];
  if (!line || line.length <= 0) return [];
  // Evenly along it, finely enough for the width (and the curves): each sample's place, normal and half-width.
  const step = Math.max(0.5, Math.min(half / 2, line.length / 600));
  const n = Math.max(2, Math.ceil(line.length / step) + (line.closed ? 0 : 1));
  const left: Vec2[] = [], right: Vec2[] = [];
  let lastT: Vec2 = [1, 0];
  for (let i = 0; i < n; i++) {
    const s = line.closed ? (i / n) * line.length : (i / (n - 1)) * line.length;
    const { p: q, t, g } = pointAt(line, s);
    if (Number.isFinite(t[0]) && (t[0] || t[1])) lastT = t;
    const w = half * widthAt(p, s, line, g, lastT);
    left.push([q[0] - lastT[1] * w, q[1] + lastT[0] * w]);
    right.push([q[0] + lastT[1] * w, q[1] - lastT[0] * w]);
  }
  const fit = (pts: Vec2[], closed: boolean): SubPath | null => {
    const raw: SubPath = { start: pts[0]!, segs: pts.slice(1).map((q) => ({ c1: q, c2: q, p: q })), closed };
    if (closed) raw.segs.push({ c1: pts[0]!, c2: pts[0]!, p: pts[0]! });
    // Fewer points: smooth curves within a quarter px (a lighter drawing, the same band).
    const c = simplifySubPath(raw, Math.min(0.25, half / 8), 60);
    return (c && manualPathParts([c])[0]) ?? raw;
  };
  if (line.closed) {
    const outer = fit(left, true), inner = fit([...right].reverse(), true);
    return [outer, inner].filter((x): x is SubPath => !!x);
  }
  // Open: down one side, round the end, back up the other, round the start.
  const capPoints = (from: Vec2, to: Vec2): Vec2[] => {
    if (p.cap !== 'round') return [];
    const cx = (from[0] + to[0]) / 2, cy = (from[1] + to[1]) / 2, r = Math.hypot(to[0] - from[0], to[1] - from[1]) / 2;
    if (r < 0.01) return [];
    const a0 = Math.atan2(from[1] - cy, from[0] - cx), k = Math.max(4, Math.ceil(r));
    // The half circle that goes round the outside: from `from` to `to`, turning away from the path.
    return Array.from({ length: k - 1 }, (_, i) => { const a = a0 - ((i + 1) / k) * Math.PI; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r] as Vec2; });
  };
  const outline = [...left, ...capPoints(left[left.length - 1]!, right[right.length - 1]!), ...[...right].reverse(), ...capPoints(right[0]!, left[0]!)];
  const one = fit(outline, true);
  return one ? [one] : [];
}

/** How wide (0–1 of Width) the band is at distance `s` along the path. */
function widthAt(p: Profile, s: number, line: Polyline, g: { speed: number; pressure: number } | undefined, tangent: Vec2): number {
  let k = 1;
  // A broad nib: as wide as it is across the stroke's direction.
  if (p.by === 'angle') { const a = (p.nib * Math.PI) / 180; k = p.thinnest + (1 - p.thinnest) * Math.abs(tangent[0] * Math.sin(a) - tangent[1] * Math.cos(a)); }
  if (g && p.by === 'pressure') k = p.thinnest + (1 - p.thinnest) * Math.min(1, Math.max(0, g.pressure));
  else if (g && p.by === 'speed') k = 1 - (1 - p.thinnest) * Math.min(1, Math.max(0, g.speed / Math.max(1, p.fast)));
  if (!line.closed) {
    // Tapered ends: easing out of a point, rounded rather than straight-sided.
    const ease = (x: number) => Math.sqrt(Math.min(1, Math.max(0, x)) * (2 - Math.min(1, Math.max(0, x))));
    if (p.taperStart > 0) k *= ease(s / p.taperStart);
    if (p.taperEnd > 0) k *= ease((line.length - s) / p.taperEnd);
  }
  return k;
}
