import { ease, EASES, type Ease } from '../animation';
import { defineModifier } from '../modifier';
import { rng } from '../random';
import { applyWeighted, keyFor } from './weighted';

/**
 * Stagger: each element makes its own transition, with its curve, a little
 * after the previous one. Progress (0–1) is the whole animation: animate it with two keys.
 * - in: elements start with the nested effects applied and end at their place (entrances);
 * - out: they start at their place and end with the effects (exits).
 * Stagger: 0, all at once; 1, one after another without overlapping.
 * Jitter: each element's turn is pushed later by a random amount up to that many positions, so a row keeps its order
 * on the whole but neighbours may swap (the second can move before the first). The total length leaves room for the
 * largest push, so it does not depend on the draw.
 */
export const stagger = defineModifier({
  type: 'stagger',
  label: 'Stagger',
  kind: 'effector',
  params: {
    progress: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Progress', ramp: false },
    direction: { type: 'enum', default: 'in', options: ['in', 'out'] as const, animatable: false },
    stagger: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Stagger', ramp: false },
    ease: { type: 'enum', default: 'ease-out', options: EASES.filter((e) => e !== 'hold'), animatable: false },
    jitter: { type: 'number', default: 0, min: 0, max: 64, step: 0.1, label: 'Jitter', ramp: false },
    order: { type: 'enum', default: 'forward', options: ['forward', 'reverse', 'center', 'edges', 'random'] as const, animatable: false },
    unit: { type: 'enum', default: 'elements', options: ['elements', 'words', 'lines'] as const, animatable: false },
    seed: { type: 'seed', default: 1 },
  },
  apply(geo, p, ctx) {
    const keyOf = keyFor(geo, p.unit);
    const keys = [...new Set(geo.shapes.map(keyOf))].filter((k) => k >= 0).sort((a, b) => a - b);
    const n = keys.length;
    if (!n) return geo;
    // Each element's turn (0 = the first to move).
    const turn = new Map<number, number>();
    if (p.order === 'random') {
      const rand = rng(p.seed);
      const sh = [...keys];
      for (let i = sh.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [sh[i], sh[j]] = [sh[j]!, sh[i]!];
      }
      sh.forEach((k, i) => turn.set(k, i));
    } else {
      const mid = (n - 1) / 2;
      keys.forEach((k, i) => {
        const t = p.order === 'reverse' ? n - 1 - i : p.order === 'center' ? Math.abs(i - mid) * 2 : p.order === 'edges' ? (mid - Math.abs(i - mid)) * 2 : i;
        turn.set(k, t);
      });
    }
    // Jitter pushes turns later by up to `jitter` positions; the length below is sized for the largest push.
    const jitter = Math.max(0, Number.isFinite(p.jitter) ? p.jitter : 0);
    const ranks = Math.max(...turn.values());
    if (jitter > 0) { const jr = rng(p.seed * 7919 + 13); for (const k of keys) turn.set(k, turn.get(k)! + jr() * jitter); }
    const last = (ranks + jitter) || 1;
    // Each element lasts L; the next starts `stagger` × L later (no overlap with stagger 1).
    const s = Math.max(0, Math.min(1, p.stagger));
    const L = 1 / (1 + last * s);
    const e = p.ease as Ease;
    return applyWeighted(
      geo,
      ctx,
      keyOf,
      (key) => {
        const start = turn.get(key)! * s * L;
        const local = Math.max(0, Math.min(1, (p.progress - start) / L));
        const done = ease(e, local);
        // in: with the effect at the start (weight 1) and at its place at the end (0); out, the other way.
        return p.direction === 'out' ? done : 1 - done;
      },
      1,
      [-1, 2],
    );
  },
});
