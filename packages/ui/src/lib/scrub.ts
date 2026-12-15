// Logic for dragging numeric values, without the DOM.

export interface ScrubOptions {
  step: number;
  min?: number;
  max?: number;
  /** Drag pixels per `step`. */
  pixelsPerStep?: number;
  /** Shift: steps ×10. */
  coarse?: boolean;
  /** Alt: pasos ×0,1. */
  fine?: boolean;
}

export const clamp = (v: number, min = -Infinity, max = Infinity) => Math.min(max, Math.max(min, v));

/** Decimals `step` has (0.01 → 2), to avoid dragging floating-point noise. */
export const decimalsOf = (step: number) => {
  if (!Number.isFinite(step) || Number.isInteger(step)) return 0;
  const s = String(step);
  const e = s.indexOf('e-');
  if (e >= 0) return Number(s.slice(e + 2));
  return s.split('.')[1]?.length ?? 0;
};

/** Starting value + horizontal offset in pixels → new value rounded to the step. */
export function scrub(start: number, dx: number, o: ScrubOptions): number {
  const mult = o.coarse ? 10 : o.fine ? 0.1 : 1;
  const step = o.step * mult;
  const steps = Math.round(dx / (o.pixelsPerStep ?? 2));
  const v = clamp(start + steps * step, o.min, o.max);
  return Number(v.toFixed(decimalsOf(step)));
}

/**
 * A point dragged in both axes at once: each as `scrub` would (`percent`: at the pace of a percentage field, in
 * hundredths). An axis the pointer hasn't moved along keeps its value as it was, not rounded to the step.
 */
export function scrubPoint(start: readonly [number, number], dx: number, dy: number, o: ScrubOptions, percent = false): [number, number] {
  const k = percent ? 100 : 1;
  const at = { ...o, step: Number((o.step * k).toPrecision(12)), min: o.min === undefined ? undefined : o.min * k, max: o.max === undefined ? undefined : o.max * k };
  const axis = (v: number, d: number) => (Math.round(d / (o.pixelsPerStep ?? 2)) === 0 ? v : Number((scrub(v * k, d, at) / k).toPrecision(12)));
  return [axis(start[0], dx), axis(start[1], dy)];
}

/** Text typed by the user → a valid number, or null. Accepts a decimal comma. */
export function parseNumber(text: string): number | null {
  const src = text.trim().replace(/,/g, '.');
  if (!src) return null;
  const v = Number(src);
  if (Number.isFinite(v)) return v;
  // Or a sum to work out, as in a calculator: 360*2, 100/3, (20+5)*4, -90+15.
  const worked = arithmetic(src);
  return worked !== null && Number.isFinite(worked) ? worked : null;
}

/** + − × ÷ and brackets over plain numbers (no names, nothing else), or null if it isn't one. */
function arithmetic(src: string): number | null {
  const tokens = src.match(/\d*\.?\d+(?:e[+-]?\d+)?|[-+*/()×÷x]|\S/gi) ?? [];
  let i = 0;
  const peek = () => tokens[i];
  const sum = (): number | null => {
    let a = product();
    while (a !== null && (peek() === '+' || peek() === '-')) {
      const op = tokens[i++], b = product();
      a = b === null ? null : op === '+' ? a + b : a - b;
    }
    return a;
  };
  const product = (): number | null => {
    let a = unary();
    while (a !== null && peek() !== undefined && /^[*/×÷x]$/i.test(peek()!)) {
      const op = tokens[i++]!, b = unary();
      a = b === null ? null : op === '/' || op === '÷' ? a / b : a * b;
    }
    return a;
  };
  const unary = (): number | null => {
    if (peek() === '-') { i++; const v = unary(); return v === null ? null : -v; }
    if (peek() === '+') { i++; return unary(); }
    if (peek() === '(') { i++; const v = sum(); if (tokens[i++] !== ')') return null; return v; }
    const v = Number(tokens[i++]);
    return tokens[i - 1] !== undefined && /^[\d.]/.test(tokens[i - 1]!) && Number.isFinite(v) ? v : null;
  };
  const v = sum();
  return i === tokens.length ? v : null;
}

// A value that is not a number (not arrived yet) shows empty instead of breaking the panel.
export const formatNumber = (v: number, step: number) => (Number.isFinite(v) ? v.toFixed(decimalsOf(step)) : "");

/** One step up or down (keyboard arrows), rounded to the step. */
export function nudge(value: number, direction: 1 | -1, o: ScrubOptions): number {
  const step = o.step * (o.coarse ? 10 : o.fine ? 0.1 : 1);
  const v = clamp(value + direction * step, o.min, o.max);
  return Number(v.toFixed(Math.max(decimalsOf(step), decimalsOf(o.step))));
}
