import { parseColor } from './color';
import type { Shape } from './geometry';

/** Lines alone (String Art, Wave Lines, Hatch…): open and unfilled. A gradient on the fill has nowhere to go but their stroke. */
export const isLines = (s: Shape) => s.style.fill === 'none' && !!s.style.stroke && s.style.stroke !== 'none' && s.subpaths.length > 0 && s.subpaths.every((sp) => !sp.closed);

/**
 * Lines that follow one another with the same look, as one shape: opaque, they look the same, and svertikGL paints them in one draw instead of hundreds.
 */
export function joined(shapes: Shape[]): Shape[] {
  const out: Shape[] = [];
  let last = '', into: Shape['subpaths'] = [];
  for (const s of shapes) {
    const one = isLines(s) && !s.batch && !s.instance && !s.gradients?.length && !s.style['mix-blend-mode'] && [s.style.opacity, s.style['stroke-opacity']].every((v) => v === undefined || Number(v) >= 1) && (s.style.stroke!.startsWith('url(') || parseColor(s.style.stroke)?.[3] === 1);
    const { subpaths, clone: _clone, ...look } = s;
    const key = one ? JSON.stringify(look) : '';
    if (key && key === last) into.push(...subpaths);
    else out.push(key ? { ...s, subpaths: (into = [...subpaths]) } : s);
    last = key;
  }
  return out;
}
