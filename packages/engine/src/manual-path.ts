import { cubicAt, lerpGesture, type GestureSample, type SubPath, type Vec2 } from './geometry';

export type PathPointMode = 'corner' | 'free' | 'smooth' | 'symmetric';
/** Handles are offsets from the anchor, in local pixels. */
/** `gesture`: how it was drawn there, for a Pencil stroke (see `freehandContour`). */
export interface PathPoint { id?: string; point: Vec2; in: Vec2; out: Vec2; mode: PathPointMode; gesture?: GestureSample }
export interface PathContour { closed: boolean; points: PathPoint[] }
export const pathPoint = (x: number, y: number): PathPoint => ({ point: [x, y], in: [0, 0], out: [0, 0], mode: 'corner' });
const vector = (v: unknown): v is Vec2 => Array.isArray(v) && v.length === 2 && v.every(x => typeof x === 'number' && Number.isFinite(x));
export function isPathContours(value: unknown): value is PathContour[] {
  return Array.isArray(value) && value.every(c => c && typeof c.closed === 'boolean' && Array.isArray(c.points) && c.points.every((p: PathPoint) => p && (p.id === undefined || typeof p.id === 'string' && /^[^:]+$/.test(p.id)) && vector(p.point) && vector(p.in) && vector(p.out) && ['corner', 'free', 'smooth', 'symmetric'].includes(p.mode)));
}
const plus = (a: Vec2, b: Vec2): Vec2 => [a[0] + b[0], a[1] + b[1]];
const minus = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
const mix = (a: Vec2, b: Vec2, t: number): Vec2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export function manualPathParts(contours: PathContour[]): SubPath[] {
  if (!isPathContours(contours)) return [];
  return contours.filter(c => c.points.length >= 2).map(c => ({
    start: [...c.points[0]!.point] as Vec2,
    closed: c.closed,
    // A drawn stroke's gesture, one sample per anchor (a closed one ends with its start's again).
    ...(c.points.every(p => p.gesture) ? { gesture: [...c.points.map(p => p.gesture!), ...(c.closed ? [c.points[0]!.gesture!] : [])] } : {}),
    segs: Array.from({ length: c.closed ? c.points.length : c.points.length - 1 }, (_, i) => {
      const a = c.points[i]!, b = c.points[(i + 1) % c.points.length]!;
      return { c1: plus(a.point, a.mode === 'corner' ? [0, 0] : a.out), c2: plus(b.point, b.mode === 'corner' ? [0, 0] : b.in), p: [...b.point] as Vec2 };
    }),
  }));
}
/** Change a handle; smooth mirrors angle only, symmetric mirrors angle and length. */
export function movePathHandle(point: PathPoint, side: 'in' | 'out', offset: Vec2, independent = false): PathPoint {
  const other = side === 'in' ? 'out' : 'in';
  const mode = independent || point.mode === 'corner' ? 'free' : point.mode;
  const next = { ...point, mode, [side]: offset };
  const length = Math.hypot(...offset);
  if ((mode === 'smooth' || mode === 'symmetric') && length > 0) {
    const oppositeLength = mode === 'symmetric' ? length : Math.hypot(...point[other]);
    next[other] = [-offset[0] * oppositeLength / length, -offset[1] * oppositeLength / length];
  } else if (mode === 'symmetric') next[other] = [0, 0];
  return next;
}
export function setPathPointMode(contour: PathContour, index: number, mode: PathPointMode): PathPoint {
  const p = contour.points[index]!;
  if (mode === 'corner') return { ...p, mode, in: [0, 0], out: [0, 0] };
  if (mode === 'free') {
    if (p.mode === 'corner') return { ...setPathPointMode(contour, index, 'symmetric'), mode };
    return { ...p, mode };
  }
  const previous = index > 0 ? contour.points[index - 1] : contour.closed ? contour.points.at(-1) : undefined;
  const next = index + 1 < contour.points.length ? contour.points[index + 1] : contour.closed ? contour.points[0] : undefined;
  let direction: Vec2 = Math.hypot(...p.out) ? p.out : Math.hypot(...p.in) ? [-p.in[0], -p.in[1]] : minus(next?.point ?? p.point, previous?.point ?? p.point);
  const length = Math.hypot(...direction) || 1;
  direction = [direction[0] / length, direction[1] / length];
  const inLength = Math.hypot(...p.in) || (previous ? Math.hypot(...minus(previous.point, p.point)) / 3 : 30);
  const outLength = Math.hypot(...p.out) || (next ? Math.hypot(...minus(next.point, p.point)) / 3 : 30);
  const a = mode === 'symmetric' ? (inLength + outLength) / 2 : inLength;
  const b = mode === 'symmetric' ? a : outLength;
  return { ...p, mode, in: [-direction[0] * a, -direction[1] * a], out: [direction[0] * b, direction[1] * b] };
}
/** De Casteljau subdivision preserves the original cubic exactly. */
export function insertPathPoint(contour: PathContour, segment: number, t = 0.5): PathContour {
  if (segment < 0 || segment >= (contour.closed ? contour.points.length : contour.points.length - 1)) return contour;
  const points = structuredClone(contour.points);
  const a = points[segment]!, b = points[(segment + 1) % points.length]!;
  const c1 = plus(a.point, a.mode === 'corner' ? [0, 0] : a.out), c2 = plus(b.point, b.mode === 'corner' ? [0, 0] : b.in);
  const ab = mix(a.point, c1, t), bc = mix(c1, c2, t), cd = mix(c2, b.point, t);
  const abc = mix(ab, bc, t), bcd = mix(bc, cd, t), at = mix(abc, bcd, t);
  // Splitting can change lengths independently, so preserve geometry rather than symmetry metadata.
  a.mode = 'free'; a.out = minus(ab, a.point);
  b.mode = 'free'; b.in = minus(cd, b.point);
  // On a drawn stroke, the new point's gesture lies between its neighbours' (so the stroke keeps its gesture).
  const gesture = a.gesture && b.gesture ? lerpGesture(a.gesture, b.gesture, t) : undefined;
  points.splice(segment + 1, 0, { point: at, in: minus(abc, at), out: minus(bcd, at), mode: 'smooth', ...(gesture ? { gesture } : {}) });
  return { ...contour, points };
}

/** Stable point targets use the normal shape track channel; array indices are never stored in tracks. */
export const pathPointParam = (id: string, field: 'point' | 'in' | 'out' = 'point') => `point:${id}:${field}`;
export function parsePathPointParam(param: string): { id: string; field: 'point' | 'in' | 'out' } | null {
  const match = /^point:([^:]+):(point|in|out)$/.exec(param);
  return match ? { id: match[1]!, field: match[2] as 'point' | 'in' | 'out' } : null;
}
export function readPathPointTarget(contours: unknown, param: string): Vec2 | undefined {
  const target = parsePathPointParam(param);
  if (!target || !isPathContours(contours)) return undefined;
  return contours.flatMap(c => c.points).find(p => p.id === target.id)?.[target.field];
}
export function writePathPointTarget(contours: unknown, param: string, value: unknown): boolean {
  const target = parsePathPointParam(param);
  if (!target || !isPathContours(contours) || !vector(value)) return false;
  const point = contours.flatMap(c => c.points).find(p => p.id === target.id);
  if (!point) return false;
  point[target.field] = [...value];
  return true;
}

/**
 * A freehand stroke (the pointer's points, in order) as an editable contour: the points thinned within
 * `tolerance` px (Ramer–Douglas–Peucker), then joined by smooth curves whose handles follow the stroke,
 * with a corner wherever it turns more sharply than `cornerAngle` degrees. `closed` joins its ends.
 * Points given as `[x, y, time, pressure]` (seconds, 0–1) leave each kept point its `gesture`: the speed and
 * pressure around it (averaged over the stretch it stands for) and its time.
 */
export function freehandContour(stroke: readonly (readonly number[])[], tolerance = 2, closed = false, cornerAngle = 70): PathContour {
  const raw: Vec2[] = [], times: number[] = [], pressures: number[] = [];
  for (const p of stroke) {
    const last = raw[raw.length - 1];
    if (!last || Math.hypot(p[0]! - last[0], p[1]! - last[1]) > tolerance / 4) { raw.push([p[0]!, p[1]!]); times.push(p[2] ?? NaN); pressures.push(p[3] ?? 0.5); }
  }
  if (closed && raw.length > 2 && Math.hypot(raw[0]![0] - raw.at(-1)![0], raw[0]![1] - raw.at(-1)![1]) < tolerance * 2) { raw.pop(); times.pop(); pressures.pop(); }
  const timed = times.every(Number.isFinite) && raw.length > 1;
  // The pointer's speed at each raw point: over its neighbours a few samples away (the pointer's jitter evened out).
  const speeds = timed ? raw.map((_, i) => {
    const a = Math.max(0, i - 3), b = Math.min(raw.length - 1, i + 3), dt = times[b]! - times[a]!;
    let d = 0;
    for (let k = a + 1; k <= b; k++) d += Math.hypot(raw[k]![0] - raw[k - 1]![0], raw[k]![1] - raw[k - 1]![1]);
    return dt > 0 ? d / dt : 0;
  }) : [];
  // A drawn stroke keeps a point wherever its gesture changes, not only its shape: 150 px/s of speed or 0.08 of
  // pressure count as much as Tolerance px.
  const extra = timed ? raw.map((_, i) => [speeds[i]! / 150 * tolerance, pressures[i]! / 0.08 * tolerance]) : undefined;
  const keptAt = raw.length > 2 ? simplify(raw, tolerance, extra) : raw.map((_, i) => i);
  const kept = keptAt.map((i) => raw[i]!);
  const gestureOf = (k: number): GestureSample | undefined => {
    if (!timed) return undefined;
    const from = k > 0 ? Math.ceil((keptAt[k - 1]! + keptAt[k]!) / 2) : 0;
    const to = k < keptAt.length - 1 ? Math.floor((keptAt[k]! + keptAt[k + 1]!) / 2) : raw.length - 1;
    let speed = 0, pressure = 0, m = 0;
    for (let i = from; i <= to; i++) { speed += speeds[i]!; pressure += pressures[i]!; m++; }
    const r = (x: number, d = 1000) => Math.round(x * d) / d;
    return { speed: r(speed / (m || 1), 10), pressure: r(pressure / (m || 1)), time: r(times[keptAt[k]!]! - times[0]!) };
  };
  const n = kept.length;
  const points = kept.map((p, i): PathPoint => {
    const prev = kept[i - 1] ?? (closed && n > 2 ? kept[n - 1] : undefined);
    const next = kept[i + 1] ?? (closed && n > 2 ? kept[0] : undefined);
    // (An open end: its handle is set below, once its neighbour's is known.)
    if (!prev || !next) return pathPoint(p[0], p[1]);
    const a: Vec2 = [p[0] - prev[0], p[1] - prev[1]], b: Vec2 = [next[0] - p[0], next[1] - p[1]];
    const la = Math.hypot(...a), lb = Math.hypot(...b);
    const turn = Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1]) / (la * lb || 1)))) * 180 / Math.PI;
    if (turn > cornerAngle) return pathPoint(p[0], p[1]);
    const t: Vec2 = [next[0] - prev[0], next[1] - prev[1]], lt = Math.hypot(...t) || 1;
    return { point: [p[0], p[1]], in: [-t[0] / lt * la / 3, -t[1] / lt * la / 3], out: [t[0] / lt * lb / 3, t[1] / lt * lb / 3], mode: 'smooth' };
  });
  if (timed) points.forEach((p, k) => { p.gesture = gestureOf(k); });
  // Open ends: the handle of the end points towards the next point's curve, so the stroke leaves smoothly.
  if (!closed && n > 2) {
    for (const [end, near] of [[0, 1], [n - 1, n - 2]] as const) {
      const e = points[end]!, m = points[near]!;
      if (m.mode === 'corner') continue;
      const toward = end === 0 ? m.in : m.out;
      const target: Vec2 = [m.point[0] + toward[0], m.point[1] + toward[1]];
      const d: Vec2 = [(target[0] - e.point[0]) / 2, (target[1] - e.point[1]) / 2];
      if (end === 0) e.out = d; else e.in = d;
      e.mode = 'free';
    }
  }
  return { closed: closed && n > 2, points };
}

/** Ramer–Douglas–Peucker: the indices of the points that keep a polyline within `tolerance` of the original. */
function simplify(points: Vec2[], tolerance: number, extra?: number[][]): number[] {
  // (The extra values are read along the path's length, as what is made of them reads them.)
  const cum = [0];
  for (let k = 1; k < points.length; k++) cum.push(cum[k - 1]! + Math.hypot(points[k]![0] - points[k - 1]![0], points[k]![1] - points[k - 1]![1]));
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    const a = points[i]!, b = points[j]!, dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
    let worst = -1, far = 0;
    for (let k = i + 1; k < j; k++) {
      const p = points[k]!;
      let d = len ? Math.abs(dy * (p[0] - a[0]) - dx * (p[1] - a[1])) / len : Math.hypot(p[0] - a[0], p[1] - a[1]);
      // Other values carried along (in px): how far each is from the straight line between the ends' values.
      if (extra) {
        const f = cum[j]! > cum[i]! ? (cum[k]! - cum[i]!) / (cum[j]! - cum[i]!) : (k - i) / (j - i);
        for (let c = 0; c < extra[k]!.length; c++) d = Math.max(d, Math.abs(extra[k]![c]! - (extra[i]![c]! + (extra[j]![c]! - extra[i]![c]!) * f)));
      }
      if (d > far) { far = d; worst = k; }
    }
    if (worst >= 0 && far > tolerance) { keep[worst] = 1; stack.push([i, worst], [worst, j]); }
  }
  return points.flatMap((_, k) => keep[k] ? [k] : []);
}

/**
 * A subpath redrawn with fewer points (Simplify): sampled along its curves, then fitted again as the Pencil
 * does (`freehandContour`) within `tolerance` px, with corners where it turns more than `cornerAngle`
 * degrees. A drawn stroke keeps its gesture. Null when there is nothing to draw.
 */
export function simplifySubPath(sp: SubPath, tolerance: number, cornerAngle = 70): PathContour | null {
  const g = sp.gesture && sp.gesture.length === sp.segs.length + 1 ? sp.gesture : null;
  const sample = (p: Vec2, k: number, t: number): number[] => {
    if (!g) return [p[0], p[1]];
    const s = lerpGesture(g[k]!, g[k + 1]!, t);
    return [p[0], p[1], s.time, s.pressure];
  };
  const stroke: number[][] = [sample(sp.start, 0, 0)];
  let from = sp.start;
  sp.segs.forEach((seg, k) => {
    // As many samples as its length needs at this tolerance (a straight one: its end).
    const straight = isLine(from, seg);
    const length = Math.hypot(seg.c1[0] - from[0], seg.c1[1] - from[1]) + Math.hypot(seg.c2[0] - seg.c1[0], seg.c2[1] - seg.c1[1]) + Math.hypot(seg.p[0] - seg.c2[0], seg.p[1] - seg.c2[1]);
    const steps = straight ? 1 : Math.max(2, Math.min(64, Math.ceil(length / Math.max(0.5, tolerance))));
    for (let i = 1; i <= steps; i++) stroke.push(sample(cubicAt(from, seg, i / steps), k, i / steps));
    from = seg.p;
  });
  if (stroke.length < 2) return null;
  const contour = freehandContour(stroke, Math.max(0.01, tolerance), sp.closed, cornerAngle);
  return contour.points.length >= 2 ? contour : null;
}

/** A segment whose handles lie on the line between its ends (drawn straight). */
function isLine(a: Vec2, seg: { c1: Vec2; c2: Vec2; p: Vec2 }): boolean {
  const dx = seg.p[0] - a[0], dy = seg.p[1] - a[1], len = Math.hypot(dx, dy) || 1;
  const off = (q: Vec2) => Math.abs(dy * (q[0] - a[0]) - dx * (q[1] - a[1])) / len;
  return off(seg.c1) < 1e-6 && off(seg.c2) < 1e-6;
}

/** A Path's contours with fewer points (see `simplifySubPath`): what Simplify's Apply writes into the Path. */
export function simplifyContours(contours: PathContour[], tolerance: number, cornerAngle = 70): PathContour[] {
  return contours.flatMap((c) => {
    const sp = manualPathParts([c])[0];
    if (!sp) return [c];
    const out = simplifySubPath(sp, tolerance, cornerAngle);
    return out ? [out] : [c];
  });
}
