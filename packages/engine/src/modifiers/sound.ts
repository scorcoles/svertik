import type { Geometry, Vec2 } from '../geometry';
import { defineModifier } from '../modifier';
import { apply } from '../matrix';
import { SOUND_PRESETS } from '../tone-patch';

/**
 * Sound: inside an Event, a note when it fires, from a Tone.js patch (a material, or Custom: the patch's text,
 * edited as data). Harder events play louder, larger elements lower (Size pitch), and the note sits left or right
 * where it happened (Pan). It changes nothing drawn: it leaves the note on the element for the player (the editor
 * and Play), which plays each one once, when its time comes.
 */
export const sound = defineModifier({
  type: 'sound',
  label: 'Sound',
  kind: 'style',
  params: {
    preset: { type: 'enum', default: 'wood', options: ['wood', 'metal', 'paper', 'glass', 'drum', 'custom'] as const, label: 'Material', animatable: false },
    patch: { type: 'text', default: SOUND_PRESETS.wood, label: 'Patch', animatable: false, code: 'patch', showIf: { preset: ['custom'] } },
    volume: { type: 'number', display: 'percent', default: 0.8, min: 0, max: 1, step: 0.01, label: 'Volume', ramp: false },
    pitch: { type: 'number', default: 0, min: -36, max: 36, step: 1, unit: 'st', label: 'Pitch', ramp: false },
    sizePitch: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Size pitch', ramp: false },
    pan: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Pan', ramp: false },
  },
  apply(geo, p, ctx): Geometry {
    const fired = ctx.event;
    if (!fired || !geo.shapes.length) return geo;
    // Where it happened across the document (−1 left … 1 right), for the pan.
    const world = ctx.scene?.world, frame = ctx.scene?.documentFrame ?? ctx.scene?.frame;
    const at = (world ? apply(world, fired.point) : fired.point) as Vec2;
    const x = frame && frame.width > 0 ? Math.max(-1, Math.min(1, ((at[0] - frame.x) / frame.width) * 2 - 1)) : 0;
    const cue = {
      key: `${ctx.id ?? 'sound'}|${fired.key}`, at: fired.at, strength: fired.strength, size: fired.size, x,
      patch: p.preset === 'custom' ? p.patch : SOUND_PRESETS[p.preset as keyof typeof SOUND_PRESETS] ?? SOUND_PRESETS.wood,
      volume: p.volume, pitch: p.pitch, sizePitch: p.sizePitch, pan: p.pan,
    };
    const [first, ...rest] = geo.shapes;
    return { ...geo, shapes: [{ ...first!, sounds: [...(first!.sounds ?? []), cue] }, ...rest] };
  },
});
