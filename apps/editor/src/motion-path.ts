// Motion path: where an object's position takes it over the timeline, drawn on the canvas as in After
// Effects: a point per frame (close together = slow, far apart = fast), a square per key and, on a
// `position` track, each key's Bézier handles. Everything in document coordinates. The path lives in the
// parent's space: it is the object's transform centre now, moved by how far its position differs at each
// time, through the parent's rotation and scale. Older scenes animate x and y as separate tracks: their path
// is drawn too, with no handles (each axis interpolates on its own).
import { isNumericExpression, positionTangents, trackValue, type Animation, type Mat, type Track, type Vec2 } from '@svertik/engine';

export interface MotionPathKey {
  t: number;
  point: Vec2;
  /** The playhead is on this key. */
  current: boolean;
  /** Position track only: its handles' ends, in the document, and whether they are automatic or a corner. */
  in?: Vec2;
  out?: Vec2;
  auto?: boolean;
  corner?: boolean;
}
export interface PositionTracks {
  position?: Track;
  x?: Track;
  y?: Track;
}
export interface MotionPath extends PositionTracks {
  frames: Vec2[];
  keys: MotionPathKey[];
}

/** The node's position tracks (null if its position isn't animated). */
export function positionTracks(anim: Animation | null | undefined, node: string): PositionTracks | null {
  const find = (param: 'position' | 'x' | 'y') => anim?.tracks.find((tr) => tr.node === node && tr.on === 'node' && tr.param === param && tr.keys.length > 0);
  const position = find('position'), x = find('x'), y = find('y');
  return position || x || y ? { position, x, y } : null;
}

/** Key times of the position, sorted (with separate x/y tracks, both axes together; less than half a frame apart, one). */
export function positionKeyTimes(tracks: PositionTracks, fps: number): number[] {
  const times = (tracks.position ? tracks.position.keys : [...(tracks.x?.keys ?? []), ...(tracks.y?.keys ?? [])]).map((k) => k.t).sort((a, b) => a - b);
  return times.filter((t, i) => i === 0 || t - times[i - 1]! > 0.5 / fps);
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The node's (x, y) at a time; what isn't animated keeps `fallback`. */
export function positionAt(tracks: PositionTracks, t: number, fallback: Vec2): Vec2 {
  if (tracks.position) {
    const v = trackValue(tracks.position, t);
    if (Array.isArray(v)) return [num(v[0]) ?? fallback[0], num(v[1]) ?? fallback[1]];
  }
  return [num(tracks.x && trackValue(tracks.x, t)) ?? fallback[0], num(tracks.y && trackValue(tracks.y, t)) ?? fallback[1]];
}

const isZero = (v: unknown) => Array.isArray(v) && v[0] === 0 && v[1] === 0;

/**
 * The path of a node's position.
 * - `origin`: its transform centre in the document now (at `time`);
 * - `parent`: its parent's matrix (only the linear part is used), identity at the top level.
 * Null if the position isn't animated, or x/y are formulas (the path would be whatever the formula says).
 */
export function motionPath(anim: Animation | null | undefined, node: string, origin: Vec2, parent: Mat, time: number, current: { x: unknown; y: unknown }): MotionPath | null {
  const tracks = positionTracks(anim, node);
  if (!anim || !tracks || isNumericExpression(current.x) || isNumericExpression(current.y)) return null;
  const fps = anim.fps ?? 30;
  const clamp = (t: number) => (anim.infinite ? Math.min(t, anim.duration) : t);
  const base: Vec2 = [num(current.x) ?? 0, num(current.y) ?? 0];
  const now = positionAt(tracks, clamp(time), base);
  /** From the parent's axes (a difference of x/y) to the document. */
  const toDoc = (dx: number, dy: number): Vec2 => [parent[0] * dx + parent[2] * dy, parent[1] * dx + parent[3] * dy];
  const at = ([x, y]: Vec2): Vec2 => {
    const d = toDoc(x - now[0], y - now[1]);
    return [origin[0] + d[0], origin[1] + d[1]];
  };
  const last = Math.floor(anim.duration * fps + 1e-6);
  const frames: Vec2[] = [];
  for (let f = 0; f <= last; f++) frames.push(at(positionAt(tracks, clamp(f / fps), base)));
  const eps = 0.5 / fps;
  const isCurrent = (t: number) => Math.abs(t - time) <= eps;
  let keys: MotionPathKey[];
  if (tracks.position) {
    const sorted = [...tracks.position.keys].sort((a, b) => a.t - b.t);
    const tangents = positionTangents(sorted);
    keys = sorted.map((k, i) => {
      const p: Vec2 = Array.isArray(k.value) ? [num(k.value[0]) ?? 0, num(k.value[1]) ?? 0] : base;
      const point = at(p), tan = tangents[i]!;
      const tin = toDoc(...tan.in), tout = toDoc(...tan.out);
      return {
        t: k.t, point, current: isCurrent(k.t),
        in: i > 0 ? [point[0] + tin[0], point[1] + tin[1]] : undefined,
        out: i < sorted.length - 1 ? [point[0] + tout[0], point[1] + tout[1]] : undefined,
        auto: !k.in && !k.out,
        corner: isZero(k.in) && isZero(k.out),
      };
    });
  } else keys = positionKeyTimes(tracks, fps).map((t) => ({ t, point: at(positionAt(tracks, t, base)), current: isCurrent(t) }));
  return { frames, keys, ...tracks };
}

/**
 * A handle dragged to `to` (in the parent's axes, from its key). With `linked`, the other handle turns to stay
 * opposite (a smooth key), keeping its own length; otherwise it stays as it is (a broken corner).
 */
export function dragTangent(side: 'in' | 'out', to: Vec2, other: Vec2, linked: boolean): { in: Vec2; out: Vec2 } {
  let opposite = other;
  if (linked) {
    const len = Math.hypot(to[0], to[1]), keep = Math.hypot(other[0], other[1]) || len;
    opposite = len > 1e-9 ? [(-to[0] / len) * keep, (-to[1] / len) * keep] : other;
  }
  return side === 'out' ? { out: to, in: opposite } : { in: to, out: opposite };
}
