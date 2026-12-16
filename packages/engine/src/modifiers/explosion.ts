import { bounds, mapPoints, networkLinkShape, type Geometry, type Shape } from '../geometry';
import { defineModifier, fromFraction } from '../modifier';
import { rng } from '../random';

/** How far an explosion has got: along its way, falling, and shrinking. */
export const explosionTravel = (p: { motion: string; amount: number; time: number; start: number; drag: number; gravity: number }): { go: number; fall: number; shrunk: number } => {
  // How far along their way they are (times Force), how far they have fallen (times Gravity) and how much they have shrunk (0–1).
  if (p.motion !== 'inertia') { const t = Math.max(0, Math.min(1, p.amount)); return { go: t, fall: 0, shrunk: t }; }
  const t = Math.max(0, p.time - p.start), drag = Math.max(0, p.drag);
  const go = drag > 1e-6 ? -Math.expm1(-drag * t) / drag : t;
  return { go, fall: drag > 1e-6 ? (t - go) / drag : (t * t) / 2, shrunk: -Math.expm1(-t) };
};

/**
 * Explosion: each element (a piece of Damage or Crack, a Mosaic tile, a Glitch band, a Clone copy,
 * a letter of Text…) flies away from a centre: it moves out, turns and shrinks a little, each in its own way.
 * Without tagged elements, each shape is one. `amount` from 0 to 1 advances the explosion (to animate it).
 * `aim: "vector"`: they all fly the way of the vector from `center` to `to`, not away from the centre, and as far
 * as it is long times `force` (Chaos still opens them out and varies how far).
 * `motion: "inertia"`: Force is the speed they are thrown at when `time` reaches `start`, and they fly on by
 * themselves, braked by `drag` and pulled down by `gravity`, instead of stopping where `amount` ends.
 */
export const explosion = defineModifier({
  type: 'explosion',
  label: 'Explosion',
  kind: 'effector',
  params: {
    motion: { type: 'enum', default: 'offset', options: ['offset', 'inertia', 'impulse'], label: 'Motion', animatable: false },
    amount: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Amount', showIf: { motion: ['offset', 'impulse'] } },
    start: { type: 'number', default: 0, min: 0, max: 60, step: 0.05, unit: 's', label: 'Start', ramp: false, showIf: { motion: ['inertia'] } },
    force: { type: 'number', default: 0.5, min: 0, max: 10, step: 0.01, unit: 'fraction', label: 'Force' },
    spin: { type: 'angle', default: 90, label: 'Spin', ramp: false },
    shrink: { type: 'number', display: 'percent', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Shrink', ramp: false },
    chaos: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Chaos', ramp: false },
    center: { type: 'point', default: [0.5, 0.5], unit: 'fraction', label: 'Center', whole: true },
    aim: { type: 'enum', default: 'outward', options: ['outward', 'vector'] as const, label: 'Aim', animatable: false },
    to: { type: 'point', default: [0.9, 0.3], unit: 'fraction', label: 'Towards', from: 'center', whole: true, showIf: { aim: ['vector'] } },
    drag: { type: 'number', default: 0.3, min: 0, max: 20, step: 0.05, label: 'Drag', ramp: false, showIf: { motion: ['inertia'] } },
    gravity: { type: 'number', default: 0, min: -5, max: 5, step: 0.01, unit: 'fraction', label: 'Gravity', ramp: false, showIf: { motion: ['inertia'] } },
    time: { type: 'number', default: 0, defaultExpr: 'scene.time', min: 0, step: 0.01, label: 'Time (s)', ramp: false, showIf: { motion: ['inertia'] } },
    seed: { type: 'seed', default: 1 },
  },
  apply(geo, p, ctx) {
    // Inside a Range, a Field or a Stagger each piece comes on its own: the centre, the vector and the force are
    // still those of the whole drawing.
    const b = ctx.whole ?? ctx.bounds;
    const size = Math.max(b.width, b.height) || 1;
    const c = fromFraction(b, p.center);
    const { go, fall, shrunk } = explosionTravel(p), inertia = p.motion === 'inertia';
    if (go === 0) return geo;
    const down = fall * p.gravity * size;
    // With a vector: one direction for all, and its length is what Force measures in.
    const to = fromFraction(b, p.to);
    const reach = Math.hypot(to[0] - c[0], to[1] - c[1]);
    const aimed = p.aim === 'vector' && reach > 1e-6;
    // Group by element.
    const movingShapes = geo.shapes.filter((shape) => !shape.networkLink);
    const tagged = movingShapes.some((s) => s.clone !== undefined);
    const groups = new Map<number, Shape[]>();
    movingShapes.forEach((s, i) => {
      const k = tagged ? (s.clone ?? -1) : i;
      groups.set(k, [...(groups.get(k) ?? []), s]);
    });
    // (Element by element inside an effector, each has its own draw: otherwise they would all get the same.)
    const rand = rng(p.seed + (ctx.element ? (ctx.element.index + 1) * 7919 : 0));
    const out: Shape[] = [];
    const networkMotions = new Map<string, Map<number, (point: readonly [number, number]) => [number, number]>>();
    for (const [, shapes] of groups) {
      const part: Geometry = { viewBox: geo.viewBox, shapes };
      const pb = bounds(part);
      const pc: [number, number] = [pb.x + pb.width / 2, pb.y + pb.height / 2];
      let dx = pc[0] - c[0], dy = pc[1] - c[1];
      const d = Math.hypot(dx, dy);
      if (aimed) [dx, dy] = [(to[0] - c[0]) / reach, (to[1] - c[1]) / reach];
      // What is right at the centre flies off in a random direction.
      else if (d < 1e-6) {
        const a = rand() * Math.PI * 2;
        [dx, dy] = [Math.cos(a), Math.sin(a)];
      } else [dx, dy] = [dx / d, dy / d];
      // Some deviation in direction and force, by the chaos.
      const dev = (rand() - 0.5) * p.chaos * 1.2;
      const [ux, uy] = [dx * Math.cos(dev) - dy * Math.sin(dev), dx * Math.sin(dev) + dy * Math.cos(dev)];
      const dist = p.force * (aimed ? reach : size) * go * (1 - p.chaos * 0.5 + rand() * p.chaos);
      const rot = ((rand() * 2 - 1) * p.spin * go * Math.PI) / 180;
      const k = 1 - p.shrink * shrunk * (0.5 + rand() * 0.5);
      const physical = p.motion === 'impulse';
      const [cs, sn] = [Math.cos(physical ? 0 : rot) * k, Math.sin(physical ? 0 : rot) * k];
      const move = (point: readonly [number, number]): [number, number] => {
        const [x, y] = point;
        const [lx, ly] = [x - pc[0], y - pc[1]];
        return [pc[0] + lx * cs - ly * sn + (physical ? 0 : ux * dist), pc[1] + lx * sn + ly * cs + (physical ? 0 : uy * dist + down)];
      };
      for (const shape of shapes) for (const ref of shape.networkNodes ?? []) {
        const nodes = networkMotions.get(ref.networkId) ?? new Map();
        nodes.set(ref.node, physical ? (point: readonly [number, number]) => [point[0], point[1]] : move);
        networkMotions.set(ref.networkId, nodes);
      }
      const moved = mapPoints(part, move);
      out.push(...moved.shapes.map((shape) => ({
        ...shape,
        // (Inertia moves them itself: a Physics after it is given no push.)
        ...(inertia ? {} : { impulse: {
          velocity: [(shape.impulse?.velocity[0] ?? 0) + ux * dist, (shape.impulse?.velocity[1] ?? 0) + uy * dist] as [number, number],
          spin: (shape.impulse?.spin ?? 0) + rot,
        } }),
      })));
    }
    const links = geo.shapes.flatMap((shape) => {
      const link = shape.networkLink;
      if (!link) return [];
      const path = shape.subpaths[0];
      const nodes = networkMotions.get(link.networkId);
      const from = nodes?.get(link.from), to = nodes?.get(link.to);
      if (!path || !from || !to) return [shape];
      const end = path.segs.at(-1)?.p ?? path.start;
      const updated = networkLinkShape(shape, from(path.start), to(end));
      return updated ? [updated] : [];
    });
    return { viewBox: geo.viewBox, shapes: [...links, ...out] };
  },
});
