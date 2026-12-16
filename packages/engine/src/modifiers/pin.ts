import { centroid, flatten, type PinSpec } from '../geometry';
import { defineModifier, fromFraction } from '../modifier';

/**
 * Pin: holds points of the drawing while the next simulation (Gravity, or a Physics group) moves the rest.
 * Which points, all at once: those within Radius of each of Points (each one at least the nearest), those
 * inside the closed contours of the Regions (other objects, hidden or not) and the Path ends of open paths.
 * They are chosen when the element starts. Anchor: where they started, in the scene, or following another
 * object (To), which can be animated: they move as far as it moves (Physics). Strength 1 holds them still;
 * less, they hang from their anchor on a spring. Another Pin gives other points another strength or anchor.
 * It only adds metadata: without a simulation after it, nothing moves.
 */
export const pin = defineModifier({
  type: 'pin',
  label: 'Pin',
  kind: 'deformer',
  params: {
    points: { type: 'points', default: [[0.5, 0]], unit: 'fraction', label: 'Points', item: 'pin', animatable: false },
    radius: { type: 'number', default: 0.05, min: 0, max: 1, step: 0.005, unit: 'fraction', label: 'Radius', ramp: false },
    regions: { type: 'nodes', default: [], label: 'Regions', animatable: false, random: false },
    ends: { type: 'enum', default: 'none', options: ['none', 'start', 'end', 'both'] as const, label: 'Path ends', animatable: false },
    anchor: { type: 'enum', default: 'scene', options: ['scene', 'object'] as const, label: 'Anchor', animatable: false },
    to: { type: 'node', default: '', label: 'To', animatable: false, showIf: { anchor: ['object'] } },
    strength: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Strength', ramp: false },
  },
  apply(geo, p, ctx) {
    if (!geo.shapes.length || !(p.strength > 0)) return geo;
    const spec: PinSpec = { strength: Math.min(1, p.strength) };
    const size = Math.max(ctx.bounds.width, ctx.bounds.height) || 1;
    if (p.points.length) {
      spec.centres = p.points.map((q) => fromFraction(ctx.bounds, q));
      spec.radius = Math.max(0, p.radius) * size;
    }
    // Regions that aren't there (yet) hold nothing.
    const region = [...new Set(p.regions)].flatMap((id) => ctx.target?.(id)?.shapes ?? [])
      .map((s) => ({ polys: s.subpaths.filter((sp) => sp.closed).map((sp) => flatten(sp, 16)), evenodd: s.style['fill-rule'] === 'evenodd' }))
      .filter((a) => a.polys.length);
    if (region.length) spec.region = region;
    if (p.ends !== 'none') spec.ends = p.ends as PinSpec['ends'];
    if (!spec.centres && !spec.region && !spec.ends) return geo;
    if (p.anchor === 'object') {
      const target = p.to ? ctx.target?.(p.to) : null;
      const at = target ? centroid(target) : null;
      if (at) spec.follow = at;
    }
    return { ...geo, shapes: geo.shapes.map((shape) => ({ ...shape, pins: [...(shape.pins ?? []), spec] })) };
  },
});
