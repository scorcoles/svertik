import type { Geometry, Shape, SubPath, Vec2 } from '../geometry';
import { flatten } from '../geometry';
import { fieldValues } from '../inflate-field';
import { defineModifier } from '../modifier';
import { brightnessField } from './layers';

/** Field texels along the drawing's longer side (Inflate, Distance). */
const DETAIL = 320;
/** At most so many points along all the ribs together. */
/** px: a rib lower than this is flat ground, not drawn. */
const FLAT = 0.05;
const MAX_POINTS = 200_000;

/**
 * Ribs: the drawing as a body cut by parallel planes, Spacing px apart across Angle, each cut a rib standing up
 * (the ribs of a wing): its foot is the cut line inside the drawing, its top that line raised by Thickness plus
 * Lift × the body's height there (0–1). Source: the drawing blown up as Relief › Inflate's membrane (a hill on
 * every lobe), its distance from the outline (a ridge along its middle), or another object's brightness (Map:
 * white high, black flat; Smoothing px softens it). Seen a little from above, the nearer ribs hide the ones
 * behind: each is an element, the furthest first (element.index 0), so Color › Palette, Cast Shadow and the like
 * act per rib.
 */
export const ribs = defineModifier({
  type: 'ribs',
  label: 'Ribs',
  kind: 'generator',
  params: {
    source: { type: 'enum', default: 'inflate', options: ['inflate', 'distance', 'image'] as const, label: 'Source', animatable: false },
    map: { type: 'node', default: '', label: 'Map', animatable: false, showIf: { source: ['image'] } },
    smoothing: { type: 'number', default: 0, min: 0, max: 200, step: 1, unit: 'px', label: 'Smoothing', sliderCurve: 'quadratic', showIf: { source: ['image'] } },
    spacing: { type: 'number', default: 14, min: 2, max: 200, step: 0.5, unit: 'px', label: 'Spacing', sliderCurve: 'quadratic', random: [8, 30] },
    angle: { type: 'angle', default: 0, label: 'Angle', random: [-60, 60] },
    lift: { type: 'number', default: 120, min: 0, max: 1000, step: 1, unit: 'px', label: 'Lift', sliderCurve: 'quadratic', random: [40, 240] },
    thickness: { type: 'number', default: 2, min: 0, max: 100, step: 0.5, unit: 'px', label: 'Thickness', sliderCurve: 'quadratic', random: [1, 6] },
    tilt: { type: 'number', default: 0, min: -180, max: 180, step: 1, unit: '°', label: 'Tilt', group: 'Tilt', random: [-40, 40] },
    tiltStep: { type: 'number', default: 0, min: -90, max: 90, step: 0.5, unit: '°', label: 'Tilt step', group: 'Tilt', random: false },
    lean: { type: 'number', default: 0, min: -80, max: 80, step: 1, unit: '°', label: 'Lean', group: 'Tilt', random: false },
  },
  apply(geo, p, ctx): Geometry {
    const filled = geo.shapes.filter((s) => (s.style.fill ?? 'black') !== 'none' && s.subpaths.some((sp) => sp.closed));
    if (!filled.length || !(p.spacing > 0)) return geo;
    const subpaths: SubPath[] = filled.flatMap((s) => s.subpaths.filter((sp) => sp.closed));
    const polys: Vec2[][] = subpaths.map((sp) => flatten(sp)).filter((poly) => poly.length > 2);
    if (!polys.length) return geo;

    // The body's height (0–1) at a point, from a field over a grid.
    let field: { values: ArrayLike<number>; width: number; height: number; box: [number, number, number, number]; scale: number; root: boolean } | null = null;
    if (p.source === 'image') {
      const map = p.map ? ctx.target?.(p.map, true) : null;
      const made = map ? brightnessField(subpaths, map, p.smoothing) : null;
      if (made) field = { ...made, scale: 1, root: false };
    } else {
      const made = fieldValues(subpaths, DETAIL, p.source === 'inflate');
      if (made) field = p.source === 'inflate'
        ? { values: made.swell, width: made.width, height: made.height, box: made.box, scale: 1, root: true }
        : { values: made.distance, width: made.width, height: made.height, box: made.box, scale: 1 / Math.max(1e-6, made.depth), root: false };
    }
    if (!field) return geo;
    const f = field;
    // Bicubic (Catmull-Rom) between the texels: smooth across them, so the ribs' tops have no corners where a
    // bilinear read would bend at every texel.
    const at = (a: number, b: number) => f.values[Math.max(0, Math.min(f.height - 1, b)) * f.width + Math.max(0, Math.min(f.width - 1, a))]!;
    const cubic = (p0: number, p1: number, p2: number, p3: number, t: number) =>
      p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
    const heightAt = (x: number, y: number): number => {
      const fx = ((x - f.box[0]) / f.box[2]) * f.width - 0.5, fy = ((y - f.box[1]) / f.box[3]) * f.height - 0.5;
      const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
      const row = (b: number) => cubic(at(i - 1, b), at(i, b), at(i + 1, b), at(i + 2, b), u);
      const raw = cubic(row(j - 1), row(j), row(j + 1), row(j + 2), v);
      const h = Math.max(0, raw * f.scale);
      return Math.min(1, f.root ? Math.sqrt(h) : h);
    };

    // The cuts: lines along Angle, Spacing apart across it; "up" is the side across them that faces the top of the
    // page (where the ribs rise), and the ribs furthest that way are the furthest back.
    const a = (p.angle * Math.PI) / 180;
    const along: Vec2 = [Math.cos(a), Math.sin(a)];
    let across: Vec2 = [-along[1], along[0]];
    if (across[1] > 0 || (across[1] === 0 && across[0] > 0)) across = [-across[0], -across[1]];
    let lo = Infinity, hi = -Infinity, tlo = Infinity, thi = -Infinity;
    for (const poly of polys) for (const [x, y] of poly) {
      const s = x * across[0] + y * across[1], t = x * along[0] + y * along[1];
      lo = Math.min(lo, s); hi = Math.max(hi, s); tlo = Math.min(tlo, t); thi = Math.max(thi, t);
    }
    const count = Math.floor((hi - lo) / p.spacing);
    if (count < 1) return geo;
    const offset = lo + ((hi - lo) - count * p.spacing) / 2;
    const step = Math.max(2, Math.min(8, p.spacing / 2), ((thi - tlo) * (count + 1)) / MAX_POINTS);
    // A rib: its foot a straight line along the cut, its top a smooth curve through the risen points (Catmull-Rom
    // as Béziers), back to the start.
    // Tilted forwards or back about its foot, a rib is seen shorter (cos: lying flat at 90°, over to the other side
    // past it); leaning sideways, its top slides along the cut.
    const rib = (foot: Vec2[], rises: number[], stand: number, slide: number): SubPath => {
      const n = foot.length - 1;
      const top = foot.map(([x, y], m): Vec2 => {
        const r = rises[m]!;
        return [x + across[0] * r * stand + along[0] * r * slide, y + across[1] * r * stand + along[1] * r * slide];
      });
      const segs: SubPath['segs'] = [{ c1: foot[0]!, c2: foot[n]!, p: foot[n]! }, { c1: foot[n]!, c2: top[n]!, p: top[n]! }];
      for (let m = n; m > 0; m--) {
        const p0 = top[Math.min(n, m + 1)]!, p1 = top[m]!, p2 = top[m - 1]!, p3 = top[Math.max(0, m - 2)]!;
        segs.push({ c1: [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6], c2: [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6], p: p2 });
      }
      segs.push({ c1: top[0]!, c2: foot[0]!, p: foot[0]! });
      return { start: foot[0]!, closed: true, segs };
    };
    const base = filled[0]!;
    const out: Shape[] = [];
    // From the furthest (up) to the nearest.
    for (let k = count; k >= 0; k--) {
      const s = offset + k * p.spacing;
      // Where this cut is inside the drawing: crossings of the line with every outline, in pairs (even-odd).
      const hits: number[] = [];
      for (const poly of polys) for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [ax, ay] = poly[j]!, [bx, by] = poly[i]!;
        const sa = ax * across[0] + ay * across[1] - s, sb = bx * across[0] + by * across[1] - s;
        if ((sa > 0) === (sb > 0)) continue;
        const r = sa / (sa - sb);
        hits.push((ax + (bx - ax) * r) * along[0] + (ay + (by - ay) * r) * along[1]);
      }
      hits.sort((x, y) => x - y);
      const pieces: SubPath[] = [];
      const tilt = ((p.tilt + p.tiltStep * out.length) * Math.PI) / 180;
      const stand = Math.cos(tilt), slide = Math.tan((Math.max(-80, Math.min(80, p.lean)) * Math.PI) / 180);
      for (let h = 0; h + 1 < hits.length; h += 2) {
        const t0 = hits[h]!, t1 = hits[h + 1]!;
        if (t1 - t0 < 0.5) continue;
        const n = Math.max(2, Math.ceil((t1 - t0) / step));
        const at: Vec2[] = [], rises: number[] = [];
        for (let m = 0; m <= n; m++) {
          const t = t0 + ((t1 - t0) * m) / n;
          const x = across[0] * s + along[0] * t, y = across[1] * s + along[1] * t;
          at.push([x, y]);
          rises.push(p.thickness + p.lift * heightAt(x, y));
        }
        // Only where it stands up: a stretch with no height draws nothing (no flat line for a shadow to follow),
        // each raised stretch a rib of its own, starting from the ground just before it rises.
        for (let m = 0; m <= n; m++) {
          if (rises[m]! <= FLAT) continue;
          const from = Math.max(0, m - 1);
          let to = m;
          while (to < n && rises[to + 1]! > FLAT) to++;
          to = Math.min(n, to + 1);
          m = to;
          if (to - from < 1) continue;
          pieces.push(rib(at.slice(from, to + 1), rises.slice(from, to + 1).map((r) => (r > FLAT ? r : 0)), stand, slide));
        }
      }
      if (pieces.length) out.push({ ...base, subpaths: pieces, clone: out.length });
    }
    return { viewBox: geo.viewBox, shapes: out };
  },
});
