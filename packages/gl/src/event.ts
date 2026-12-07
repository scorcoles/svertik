// svertikGL's Event after an Each left to the GPU (each.ts): the copies aren't shapes, so the engine's Event can't
// look at them. This one reads what it watches (each copy's colour) from the batch, finds the changes as the
// engine's does (the same store of looks), and runs Sound on the copies that fired: the notes go on the shape
// that stands for them all. Nested effects that draw would need the copies as shapes: then they are made
// (`expand`) and the engine's Event does it all.
import { builtins, eventChanges, fireEvent, type Geometry, type Look, type ModifierDef } from '@svertik/engine';
import { eachBatchOf, paintOf, shapeOf, opacityOf } from './each';

const realEvent = builtins.find((d) => d.type === 'event')!;

export const deferredEvent: ModifierDef<any> = {
  ...realEvent,
  batches: true,
  apply(geo, p, ctx): Geometry {
    const standing = geo.shapes.length === 1 ? geo.shapes[0] : undefined;
    const batch = eachBatchOf(standing);
    // Several batches (an Each over copies of several drawings): on the engine's copies.
    const first = eachBatchOf(geo.shapes[0]);
    if (first && geo.shapes.length > 1 && geo.shapes.every((shape) => eachBatchOf(shape))) return realEvent.apply(first.expand(), p, ctx);
    if (!standing || !batch) return realEvent.apply(geo, p, ctx);
    // A Clone's own batch has no elements to look at: on its copies.
    if (batch.plain) return realEvent.apply(batch.expand(), p, ctx);
    const children = ctx.children.filter((c) => c.enabled);
    // Nothing nested, or an Impact (a batch has no bodies): as it is.
    if (!children.length || p.trigger === 'impact' || !ctx.history) return geo;
    if (children.some((c) => c.def.type !== 'sound')) return realEvent.apply(batch.expand(), p, ctx);

    const { layout } = batch.binding;
    const style = layout.drawing.style;
    const own = Number(style.opacity ?? 1) * Number(style[layout.fill ? 'fill-opacity' : 'stroke-opacity'] ?? 1);
    const looks = new Map<number, Look>();
    for (let i = 0; i < layout.count; i++) looks.set(layout.keys[i]!, { visible: own * opacityOf(batch, i) >= 0.5, fill: paintOf(batch, i) });
    const window = Math.max(p.decay, 1 / 60);
    const changes = eventChanges(looks, ctx.history, p.trigger, p.time, window, (ctx.expressions as { fps?: number } | undefined)?.fps);
    const sounds = [...(standing.sounds ?? [])];
    for (let i = 0; i < layout.count; i++) {
      const key = layout.keys[i]!, at = changes(key);
      if (at === null) continue;
      const shape = shapeOf(batch, i), box = layout.boxes[i]!;
      const part = fireEvent({ viewBox: geo.viewBox, shapes: [shape] }, layout.elements[i]!, key, { at, speed: 0, point: centreOf(shape, box) }, p as { trigger: string; full: number; time: number }, ctx, children);
      for (const s of part.shapes) if (s.sounds) sounds.push(...s.sounds);
    }
    return sounds.length ? { ...geo, shapes: [{ ...standing, sounds }] } : geo;
  },
};

/** The middle of a copy's box where it is now. */
function centreOf(shape: { subpaths: { start: readonly number[]; segs: { p: readonly number[] }[] }[] }, fallback: { x: number; y: number; width: number; height: number }): [number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (p: readonly number[]) => { x0 = Math.min(x0, p[0]!); x1 = Math.max(x1, p[0]!); y0 = Math.min(y0, p[1]!); y1 = Math.max(y1, p[1]!); };
  for (const sp of shape.subpaths) { add(sp.start); for (const s of sp.segs) add(s.p); }
  return Number.isFinite(x0) ? [(x0 + x1) / 2, (y0 + y1) / 2] : [fallback.x + fallback.width / 2, fallback.y + fallback.height / 2];
}
