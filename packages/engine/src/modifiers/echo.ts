import { mapPoints, placeInstance, type Geometry, type Shape } from '../geometry';
import { IDENTITY, invert, multiply, type Mat } from '../matrix';
import { defineModifier, type HistoryLookup } from '../modifier';

/**
 * Echo: copies of the drawing as it was earlier in the animation, `delay` seconds apart (negative: as it will be),
 * behind the drawing (or in front). Each echo is an element (element.index 0 the drawing itself, 1 the nearest
 * echo…), so an Each, Color by index, Field or Stagger after it styles them. `follow`: the echoes stay where the
 * object was then (its animated position, scale and turn); off, only the drawing's own changes echo. `fade`: each
 * echo keeps that much of the previous one's opacity. Before time 0 there is nothing to echo, unless `loop` takes
 * those times from the end of the timeline (a seamless loop).
 */
export const echo = defineModifier({
  type: 'echo',
  label: 'Echo',
  kind: 'generator',
  reframe: true,
  history: true,
  params: {
    count: { type: 'number', default: 8, min: 1, max: 64, step: 1, label: 'Echoes', ramp: false, random: [3, 16] },
    delay: { type: 'number', default: 0.1, min: -5, max: 5, step: 0.01, unit: 's', label: 'Delay', random: [0.03, 0.4] },
    fade: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Fade' },
    order: { type: 'enum', default: 'back', options: ['back', 'front'] as const, label: 'Order', animatable: false },
    follow: { type: 'boolean', default: true, label: 'Follow placement' },
    loop: { type: 'boolean', default: false, label: 'Loop' },
  },
  apply(geo, p, ctx) {
    const { echoes, front } = echoesOf(p, ctx.history);
    return tag(geo, echoes.map((echo) => placed(echo.geo, echo.matrix, echo.alpha)), front);
  },
});

/**
 * Echo's echoes, nearest first: the drawing as it was at each earlier time (its stack cut where Echo is), the
 * matrix that brings it from where the object was then to where it is now (`follow`), and its opacity. For a
 * renderer that places them itself (svertikGL).
 */
export function echoesOf(p: { count: number; delay: number; fade: number; order: string; follow: boolean; loop: boolean }, history: HistoryLookup | undefined): { echoes: { geo: Geometry; matrix: Mat; alpha: number }[]; front: boolean } {
  const front = p.order === 'front';
  const count = Math.max(0, Math.min(64, Math.round(p.count)));
  if (!history || !count || Math.abs(p.delay) < 1e-6) return { echoes: [], front };
  const fps = history.fps > 0 ? history.fps : 30;
  const duration = history.duration;
  const now = history.now;
  // Where the object is now (with the stack cut where Echo is, as in the past): echoes are brought from where
  // it was then into its coordinates now.
  const toNow = p.follow ? history.at(now)?.matrix : undefined;
  const back = toNow ? invert(toNow) : IDENTITY;
  const echoes: { geo: Geometry; matrix: Mat; alpha: number }[] = [];
  for (let k = 1; k <= count; k++) {
    let t = now - k * p.delay;
    if (t < 0) {
      if (!p.loop || duration <= 0) break;
      t = ((t % duration) + duration) % duration;
    }
    // On the frame grid: while playing, each frame asks the past for one new time at most.
    t = Math.round(t * fps) / fps;
    const then = history.at(t);
    if (!then) break;
    echoes.push({ geo: then.geo, matrix: toNow && then.matrix ? multiply(back, then.matrix) : IDENTITY, alpha: Math.pow(Math.max(0, Math.min(1, p.fade)), k) });
  }
  return { echoes, front };
}

/** An echo, moved by `m` and with its opacity times `alpha`. */
function placed(geo: Geometry, m: Mat, alpha: number): Geometry {
  const still = m.every((v, i) => Math.abs(v - IDENTITY[i]!) < 1e-9);
  const moved = still ? geo : mapPoints(geo, ([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
  // A stroke scales with the drawing, as its placement would scale it.
  const k = still ? 1 : Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
  const shapes = moved.shapes.map((shape, i) => {
    const source = geo.shapes[i]!;
    let out: Shape = still ? { ...shape } : { ...placeInstance(shape, m), patternTransform: multiply(m, source.patternTransform ?? IDENTITY) };
    const style = { ...out.style };
    if (alpha < 1) style.opacity = String(Number(style.opacity ?? 1) * alpha);
    if (k !== 1 && style['stroke-width'] !== undefined) style['stroke-width'] = String(Number(style['stroke-width']) * k);
    out = { ...out, style };
    return out;
  });
  return { ...moved, shapes };
}

/**
 * The drawing and its echoes as elements: the drawing copy 0, echo k copy k; an earlier copy number becomes its
 * part, as Clone does. Back: the farthest echo first (behind everything); front: the farthest last (on top).
 */
function tag(geo: Geometry, echoes: Geometry[], front: boolean): Geometry {
  const mark = (g: Geometry, index: number): Shape[] => g.shapes.map((s) => ({ ...s, clone: index, ...(s.clone !== undefined ? { part: s.clone } : {}) }));
  const own = mark(geo, 0);
  const marked = echoes.map((g, i) => mark(g, i + 1));
  const shapes = front ? [...own, ...marked.flat()] : [...marked.reverse().flat(), ...own];
  return { ...geo, shapes };
}
