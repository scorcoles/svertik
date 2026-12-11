// Animated SVG: a single .svg file that animates by itself (CSS inside the SVG), without JavaScript.
// Built on the same analysis as Lottie (motion.ts): what only moves, turns, scales or fades uses
// `transform` and `opacity` animations (smooth; the browser accelerates them); what changes shape, in
// segments that switch on and off. Filters do go (they are SVG); interactions don't.

import type { SceneV1 } from './document';
import type { Engine } from './engine';
import type { Geometry, Shape } from './geometry';
import type { Mat } from './matrix';
import { analyzeMotion, type MotionLayer } from './motion';
import { backgroundRect, filterDefs, gradientDefs, styleAttrs, toPathData, wrapAttr } from './render';

export interface AnimatedSVGExport {
  svg: string;
  /** What wasn't exported or is worth knowing (shown by the editor). */
  warnings: string[];
  frames: number;
}

const n2 = (v: number) => String(Math.round(v * 100) / 100);
const n4 = (v: number) => String(Math.round(v * 10000) / 10000);
const matrixCSS = (m: Mat) => `matrix(${n4(m[0])},${n4(m[1])},${n4(m[2])},${n4(m[3])},${n2(m[4])},${n2(m[5])})`;

export function toAnimatedSVG(engine: Engine, scene: SceneV1): AnimatedSVGExport {
  const a = analyzeMotion(engine, scene, { colours: true });
  const { frames, fps } = a;
  const duration = frames / fps;
  const pct = (f: number) => `${Math.round((f / frames) * 100000) / 1000}%`;
  const css: string[] = [];
  let count = 0;

  /**
   * A transform, opacity and colour animation, frame by frame from `from`, as what the browser goes straight
   * between: a move of the drawing's centre (`centre`, its transform-origin), a turn and a scale, each on its own.
   * Only the keys it cannot get from the ones around them, within what the eye sees (`size`: how large the drawing
   * is, in px, so a turn is judged by how far it moves its edge); each of the three (motion, opacity, colour) keeps
   * its own keys. null if nothing changes (then it goes as attributes).
   */
  function motion(ms: Mat[], opacity: number[], from: number, centre: readonly [number, number], size: number, fill?: string[], stroke?: string[]): string | null {
    const rgb = (c: string | undefined) => (c && /^#[0-9a-f]{6}$/i.test(c) ? [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16)) : [0, 0, 0]);
    const [cx, cy] = centre;
    let angle = 0;
    const vals = ms.map((m, i) => {
      const sx = Math.hypot(m[0], m[1]), sy = sx > 1e-9 ? (m[0] * m[3] - m[1] * m[2]) / sx : 0;
      // The turn, without jumps from one frame to the next (and the last one while there is no size to read it from).
      if (sx > 1e-9) { const now = Math.atan2(m[1], m[0]); angle += Math.atan2(Math.sin(now - angle), Math.cos(now - angle)); }
      return [m[0] * cx + m[2] * cy + m[4] - cx, m[1] * cx + m[3] * cy + m[5] - cy, angle, sx, sy, opacity[i] ?? 1, ...rgb(fill?.[i]), ...rgb(stroke?.[i])];
    });
    const first = vals[0]!;
    const moves = (k: number) => vals.some((v) => Math.abs(v[k]! - first[k]!) > 1e-4);
    // How far each value may be off: a quarter of a px where it is drawn, 1 % of opacity, a step and a half of colour.
    const turn = 0.25 / Math.max(size, 1);
    const tol = [0.25, 0.25, turn, turn, turn, 0.01, 1.5, 1.5, 1.5, 1.5, 1.5, 1.5];
    const deg = (v: number) => n2((v * 180) / Math.PI);
    const ink = (v: number[], k: number) => '#' + [0, 1, 2].map((c) => Math.round(v[k + c]!).toString(16).padStart(2, '0')).join('');
    const all: { of: number[]; css: (v: number[]) => string }[] = [
      {
        of: [0, 1, 2, 3, 4],
        // (Only what is not at rest: a piece that only moves carries no turn or scale.)
        css: (v) => {
          const sx = n4(v[3]!), sy = n4(v[4]!);
          return `transform:translate(${n2(v[0]!)}px,${n2(v[1]!)}px)` + (moves(2) ? ` rotate(${deg(v[2]!)}deg)` : '') + (moves(3) || moves(4) ? ` scale(${sx === sy ? sx : `${sx},${sy}`})` : '');
        },
      },
      { of: [5], css: (v) => `opacity:${n4(v[5]!)}` },
      { of: fill ? [6, 7, 8] : [], css: (v) => `fill:${ink(v, 6)}` },
      { of: stroke ? [9, 10, 11] : [], css: (v) => `stroke:${ink(v, 9)}` },
    ];
    const groups = all.filter((g) => g.of.some(moves));
    if (!groups.length) return null;
    // What each key frame declares (a property a key leaves out goes straight between the keys that give it).
    const at = new Map<number, string[]>();
    for (const g of groups) {
      const straight = (i: number, j: number) => {
        const p = vals[i]!, q = vals[j]!;
        for (let k = i + 1; k < j; k++) {
          const t = (k - i) / (j - i), v = vals[k]!;
          for (const c of g.of) if (Math.abs(v[c]! - (p[c]! + (q[c]! - p[c]!) * t)) > tol[c]!) return false;
        }
        return true;
      };
      // From each key kept, the farthest frame it can go straight to.
      const keys = [0];
      for (let i = 0; i < vals.length - 1; ) {
        let j = i + 1;
        while (j + 1 < vals.length && straight(i, j + 1)) j++;
        keys.push(j);
        i = j;
      }
      // Before and after the segment, still at its first and last value.
      const put = (f: number, i: number) => { const list = at.get(f) ?? []; if (!list.length) at.set(f, list); list.push(g.css(vals[i]!)); };
      if (from > 0) put(0, 0);
      for (const i of keys) put(from + i, i);
      if (from + vals.length - 1 < frames) put(frames, vals.length - 1);
    }
    const name = `m${++count}`;
    css.push(`@keyframes ${name}{${[...at].sort((a, b) => a[0] - b[0]).map(([f, list]) => `${pct(f)}{${list.join(';')}}`).join('')}}`);
    return name;
  }
  /** Only visible during its frames [ip, op). null if always visible. */
  function span(ip: number, op: number): string | null {
    if (ip <= 0 && op >= frames) return null;
    const name = `v${++count}`;
    const steps = [`0%{visibility:${ip <= 0 ? 'visible' : 'hidden'}}`];
    if (ip > 0) steps.push(`${pct(ip)}{visibility:visible}`);
    if (op < frames) steps.push(`${pct(op)}{visibility:hidden}`);
    css.push(`@keyframes ${name}{${steps.join('')}}`);
    return name;
  }
  /** The centre and the longest side of some shapes' box. */
  const boxOf = (shapes: Shape[]): { centre: [number, number]; size: number } => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of shapes) for (const sp of s.subpaths) for (const [x, y] of [sp.start, ...sp.segs.map((g) => g.p)]) {
      if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y;
    }
    return x1 >= x0 ? { centre: [(x0 + x1) / 2, (y0 + y1) / 2], size: Math.max(x1 - x0, y1 - y0, 1) } : { centre: [0, 0], size: 1 };
  };
  const path = (s: Shape) => `<path d="${toPathData(s, 2)}"${styleAttrs(s.style)}/>`;
  const anim = (name: string | null, cls: string, origin?: readonly [number, number]) =>
    name ? ` class="${cls}" style="animation-name:${name}${origin ? `;transform-origin:${n2(origin[0])}px ${n2(origin[1])}px` : ''}"` : '';
  // Without animation: placement and opacity, as attributes.
  const attr = (m: Mat, o: number) => ` transform="${matrixCSS(m)}"${o < 1 ? ` opacity="${n4(o)}"` : ''}`;

  function layerSVG(l: MotionLayer): string {
    const vis = span(l.ip, l.op);
    let body: string;
    if (l.kind === 'object') {
      const box = boxOf(l.shapes);
      const name = motion(l.matrices, l.opacity, 0, box.centre, box.size);
      body = `<g${name ? anim(name, 'm', box.centre) : attr(l.matrices[0]!, l.opacity[0] ?? 1)}${name && l.opacity[0]! < 1 ? ` opacity="${n4(l.opacity[0]!)}"` : ''}>${l.shapes.map(path).join('')}</g>`;
    } else if (l.kind === 'pieces') {
      body = l.shapes
        .map((s, i) => {
          const p = l.pieces[i]!;
          const box = boxOf([s]);
          const name = motion(p.matrices, p.opacity, l.ip, box.centre, box.size, p.fill, p.stroke);
          return `<g${name ? anim(name, 'm', box.centre) : attr(p.matrices[0]!, p.opacity[0] ?? 1)}>${path(s)}</g>`;
        })
        .join('');
    } else body = l.shapes.map(path).join('');
    return vis ? `<g${anim(vis, 'v')}>${body}</g>` : l.kind === 'frame' && l.shapes.length > 1 ? `<g>${body}</g>` : body;
  }

  // The layers, back to front; those of an object with filters, inside its <g filter> (nested).
  const lines: string[] = [];
  let open: string[] = [];
  for (const l of a.layers) {
    const wrap = l.wrap ?? [];
    let same = 0;
    while (same < open.length && same < wrap.length && open[same] === wrap[same]) same++;
    for (let i = open.length - 1; i >= same; i--) lines.push('</g>');
    for (let i = same; i < wrap.length; i++) {
      const [k, v] = wrapAttr({ viewBox: a.viewBox, shapes: [], filters: a.filters }, wrap[i]!);
      lines.push(`<g ${k}="${v}">`);
    }
    open = wrap;
    lines.push(layerSVG(l));
  }
  for (let i = open.length - 1; i >= 0; i--) lines.push('</g>');

  const all: Geometry = { viewBox: a.viewBox, shapes: a.layers.flatMap((l) => l.shapes), filters: a.filters };
  const defs = gradientDefs(all) + filterDefs(all);
  const loop = a.loop ? 'infinite' : '1';
  const style =
    css.length === 0
      ? ''
      : `<style>` +
        // Transforms in the viewBox system (from its origin), like the rest of the SVG.
        `.m,.v{animation-duration:${n4(duration)}s;animation-iteration-count:${loop};animation-fill-mode:both}` +
        `.m{transform-box:view-box;animation-timing-function:linear}` +
        `.v{animation-timing-function:step-end}` +
        css.join('') +
        // With "reduced motion", still.
        `@media (prefers-reduced-motion:reduce){.m,.v{animation-play-state:paused}}` +
        `</style>`;
  const [x, y, w, h] = a.viewBox;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}">${style}${defs ? `<defs>${defs}</defs>` : ''}\n${backgroundRect(a.viewBox, scene.background)}${lines.join('\n')}\n</svg>\n`;

  const warnings: string[] = [];
  if (scene.interactions?.length) warnings.push('Interactions (hover, click, enter) are not exported: the animated SVG plays on its own. For them, use the exported code.');
  if (all.shapes.some((shape) => shape.texture || shape.relief || shape.world)) warnings.push('Textures, Relief and World are painted on the GPU only: here their shapes keep the fill colour (or plain picture). Use PNG or MP4 export with svertikGL.');
  if (a.filtersChange) warnings.push('Filters that change during the animation (animated values, or an Area on a moving object) keep their first frame.');
  if (a.heavy.length) warnings.push(`Partly exported frame by frame (their shape changes, so the file is heavier): ${a.heavy.join(', ')}.`);
  if (!a.autoplay) warnings.push('Autoplay is off here, but the animated SVG always plays on its own.');
  return { svg, warnings, frames };
}
