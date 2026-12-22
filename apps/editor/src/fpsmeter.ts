// Debug overlay for Play: performance metrics and the live scene expression context.
// It is shown with D or ?debug in the URL. ?debug=line shows one line instead (what paints, fps, ms per frame,
// objects): enough on a phone, where the panel covers the scene; a tap on it opens the panel.

import { takeSolidFaces } from '@svertik/engine';

export interface FpsMeter {
  /** A frame computed by the player, with how long it took. */
  frame(ms: number): void;
  variables(scene: Record<string, number>, custom: Record<string, number>): void;
  /** What painted the last frame, and the renderer chosen (shown, and selectable when `onRenderer` is given). */
  renderer(painted: 'svg' | 'gl', chosen: RendererChoice): void;
  /** Objects in the scene, and shapes drawn in the last frame. */
  counts(objects: number, shapes: number): void;
  /** svertikGL's last frame: how long painting took of the frame's time, draws that hold several copies, builds made. */
  gl(info: { ms: number; batches: number; built: number }): void;
  /** Whether Wire is on (underlines its button). */
  wire(on: boolean): void;
  toggle(on?: boolean): void;
  /** Is the panel showing? (a player only needs to track the pointer while it is) */
  visible(): boolean;
  stop(): void;
}

/** `gl`: svertikGL (the GPU). Switching to or from it starts the page again: its engine is another. */
export type RendererChoice = 'svg' | 'gl';

export interface FpsMeterOptions {
  /** Switch the player's renderer from the panel (GL / SVG buttons). */
  onRenderer?: (renderer: RendererChoice) => void;
  /** Toggle Wire (outlines only) from the panel, next to the renderer buttons. */
  onWire?: () => void;
  /** Show the one-line summary (the panel then opens with a tap on it, and closing it goes back to the line). */
  line?: boolean;
  /** What each effect cost since the last call (the engine's stack profile), asked once a second while the panel shows. */
  costs?: () => { node: string; effect: string; ms: number }[];
}

/** Frame time health, by average ms per computed frame: up to 16 (60 fps), up to 33 (30 fps), slower. */
const HEALTH = { good: '#7bea91', fair: '#ffbd59', bad: '#ff7066' };

export function createFpsMeter(parent: HTMLElement, on = false, options: FpsMeterOptions = {}): FpsMeter {
  const panel = document.createElement('div');
  const header = document.createElement('div');
  const copy = document.createElement('button');
  const close = document.createElement('button');
  const choices = document.createElement('div');
  const el = document.createElement('pre');
  el.setAttribute('aria-hidden', 'true');
  Object.assign(panel.style, {
    position: 'fixed',
    top: '0',
    left: '0',
    zIndex: '200',
    height: '100vh',
    maxHeight: '100vh',
    width: '300px',
    maxWidth: '100vw',
    boxSizing: 'border-box',
    paddingRight: '12px',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    pointerEvents: 'none',
    background: 'rgb(0 0 0 / 0.72)', // overlay.ink (literal: the player page has no tokens)
  });
  Object.assign(header.style, {
    display: 'flex',
    justifyContent: 'flex-end',
    padding: '10px 8px 7px',
    flex: '0 0 auto',
    order: '1',
    background: 'rgb(0 0 0 / 0.72)',
  });
  copy.type = 'button';
  copy.textContent = 'Copy';
  copy.title = 'Copy debug output';
  copy.setAttribute('aria-label', 'Copy debug output');
  Object.assign(copy.style, {
    border: '0',
    borderRadius: '0',
    padding: '0',
    color: '#f2f2f2',
    background: 'transparent',
    font: '11px/1.5 "Commit Mono", ui-monospace, monospace',
    pointerEvents: 'auto',
    cursor: 'pointer',
  });
  close.type = 'button';
  close.textContent = 'Close';
  close.title = 'Close debug output (D)';
  close.setAttribute('aria-label', 'Close debug output');
  Object.assign(close.style, {
    border: '0',
    borderRadius: '0',
    padding: '0 0 0 12px',
    color: '#f2f2f2',
    background: 'transparent',
    font: '11px/1.5 "Commit Mono", ui-monospace, monospace',
    pointerEvents: 'auto',
    cursor: 'pointer',
  });
  close.addEventListener('click', () => { panel.style.display = 'none'; });
  Object.assign(el.style, {
    flex: '1 1 auto',
    minHeight: '0',
    minWidth: '0',
    margin: '0',
    padding: '8px 8px 0',
    font: '11px/1.5 "Commit Mono", ui-monospace, monospace',
    color: '#f2f2f2',
    background: 'transparent',
    whiteSpace: 'pre',
    overflow: 'auto',
  });
  panel.style.display = on ? 'flex' : 'none';
  // The one-line summary: under the panel when both are asked for, so only one shows.
  const line = document.createElement('button');
  line.type = 'button';
  line.title = 'Open debug output';
  line.textContent = '…';
  Object.assign(line.style, {
    position: 'fixed', top: '0', left: '0', zIndex: '199', display: options.line ? 'block' : 'none', border: '0', borderRadius: '0',
    padding: '6px 8px', font: '11px/1.5 "Commit Mono", ui-monospace, monospace', color: '#f2f2f2', background: 'rgb(0 0 0 / 0.72)',
    whiteSpace: 'nowrap', cursor: 'pointer',
  });
  line.addEventListener('click', () => { panel.style.display = 'flex'; });
  parent.append(line);
  // Renderer switch: the chosen one is underlined; the line in the text says what actually painted.
  const choiceButtons = new Map<RendererChoice, HTMLButtonElement>();
  Object.assign(choices.style, { display: 'flex', gap: '10px', marginRight: 'auto' });
  if (options.onRenderer) {
    for (const [value, label] of [['gl', 'GL'], ['svg', 'SVG']] as const) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.title = value === 'gl' ? 'Renderer: svertikGL, on the GPU (starts the page again)' : 'Renderer: always SVG';
      Object.assign(b.style, { border: '0', borderRadius: '0', padding: '0', color: '#ededed', background: 'transparent', font: '11px/1.5 "Commit Mono", ui-monospace, monospace', pointerEvents: 'auto', cursor: 'pointer', opacity: '0.6' });
      b.addEventListener('click', () => options.onRenderer?.(value));
      choiceButtons.set(value, b);
      choices.append(b);
    }
  }
  // Wire: a toggle of its own (on svertikGL's canvas when it paints, else SVG), set apart by a rule.
  const wireButton = document.createElement('button');
  if (options.onWire) {
    wireButton.type = 'button';
    wireButton.textContent = 'Wire';
    wireButton.title = 'Wire: outlines only (W)';
    wireButton.setAttribute('aria-pressed', 'false');
    Object.assign(wireButton.style, { border: '0', borderLeft: '1px solid rgba(237, 237, 237, 0.3)', borderRadius: '0', padding: '0 0 0 10px', color: '#ededed', background: 'transparent', font: '11px/1.5 "Commit Mono", ui-monospace, monospace', pointerEvents: 'auto', cursor: 'pointer', opacity: '0.6' });
    wireButton.addEventListener('click', () => options.onWire?.());
    choices.append(wireButton);
  }
  header.append(choices, copy, close);
  panel.append(el, header);
  parent.append(panel);

  let screen = 0, computed = 0, sum = 0, worst = 0, last = performance.now();
  let performanceText = '', variablesText = '';
  let painted: 'svg' | 'gl' | null = null, chosen: RendererChoice | null = null;
  let objects: number | null = null, shapes = 0;
  let lastVariablesKey = '';
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  const render = () => { el.textContent = [performanceText, variablesText].filter(Boolean).join('\n\n'); };
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText([performanceText, variablesText].filter(Boolean).join('\n\n'));
      copy.textContent = 'Copied';
    } catch {
      copy.textContent = 'Failed';
    }
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => { copy.textContent = 'Copy'; }, 1200);
  });
  // svertikGL's share of the last second: painting time, and builds made in it.
  let glSum = 0, glFrames = 0, glBatches = 0, glBuilt = 0;
  // Where the engine's time went in the last second: each effect's part of a frame, the most expensive first
  // (what the GPU does is not in it: only what is computed here).
  // Solids taken apart into faces for an effect (on the GPU they are drawn whole): what makes a scene slow.
  const facesLines = (): string[] => {
    const faces = takeSolidFaces();
    if (!faces.size) return [];
    return ['', 'solids taken apart (faces per second)', ...[...faces].sort((a, b) => b[1] - a[1]).map(([type, n]) => `  ${String(n).padStart(7)}  ${type}`)];
  };
  const effectLines = (): string[] => {
    if (!options.costs || panel.style.display === 'none') return [];
    const rows = options.costs().filter((c) => c.ms / Math.max(1, computed) >= 0.05).slice(0, 6);
    if (!rows.length || !computed) return [];
    return ['', 'effects (ms per frame)', ...rows.map((c) => `  ${(c.ms / computed).toFixed(2).padStart(6)}  ${sum > 0 ? `${Math.round((c.ms / sum) * 100)}%`.padStart(4) : ''}  ${c.node}${c.node ? ' › ' : ''}${c.effect}`)];
  };
  let raf = requestAnimationFrame(function tick(now) {
    screen++;
    if (now - last >= 1000) {
      const s = (now - last) / 1000;
      const avg = computed ? sum / computed : 0;
      // What it could reach if it depended only on computing (not counting the browser's painting time).
      const budget = avg ? Math.min(999, Math.round(1000 / avg)) : 0;
      performanceText = [
        `screen   ${Math.round(screen / s)} fps`,
        `computed ${Math.round(computed / s)} fps`,
        `frame    ${avg.toFixed(1)} ms avg · ${worst.toFixed(1)} ms worst`,
        `engine   could do ~${budget} fps`,
        ...(painted ? [`renderer ${painted}`] : []),
        ...(objects !== null ? [`objects  ${objects} · ${shapes} shapes drawn`] : []),
        ...(glFrames ? [`gl       ${(glSum / glFrames).toFixed(1)} ms paint · ${glBatches} batches · ${glBuilt} built`] : []),
        ...effectLines(),
        ...facesLines(),
      ].join('\n');
      render();
      if (options.line) {
        line.textContent = [painted, `${Math.round(screen / s)} fps`, `${avg.toFixed(1)} ms`, ...(objects !== null ? [`${objects} obj`] : [])].filter(Boolean).join(' · ');
        line.style.color = avg > 33 ? HEALTH.bad : avg > 16 ? HEALTH.fair : '#f2f2f2';
      }
      el.style.color = avg > 33 ? HEALTH.bad : avg > 16 ? HEALTH.fair : '#f2f2f2';
      // The renderer painting now, coloured by how it keeps up: green fine, orange so-so, red slow.
      // A second without computed frames (a still scene) keeps the last verdict.
      if (computed) {
        const health = avg > 33 ? HEALTH.bad : avg > 16 ? HEALTH.fair : HEALTH.good;
        for (const [value, b] of choiceButtons) {
          b.style.color = value === painted ? health : '#ededed';
          b.style.opacity = value === painted || value === chosen ? '1' : '0.6';
        }
      }
      screen = computed = sum = worst = glSum = glFrames = glBuilt = 0;
      last = now;
    }
    raf = requestAnimationFrame(tick);
  });

  return {
    frame(ms) {
      computed++;
      sum += ms;
      worst = Math.max(worst, ms);
    },
    variables(scene, custom) {
      // Only redraw the text when something changed (the pointer moves between frames too).
      const key = JSON.stringify(scene) + JSON.stringify(custom);
      if (key === lastVariablesKey) return;
      lastVariablesKey = key;
      const format = (value: number) => Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));
      const sceneLines = Object.entries(scene).map(([key, value]) => `scene.${key.padEnd(18)} ${format(value)}`);
      const customLines = Object.entries(custom).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `scene.custom.${key} ${format(value)}`);
      variablesText = ['Scene', ...sceneLines, ...(customLines.length ? ['', 'Custom', ...customLines] : [])].join('\n');
      render();
    },
    renderer(now, choice) {
      painted = now;
      if (choice === chosen) return;
      chosen = choice;
      for (const [value, b] of choiceButtons) {
        const on = value === choice;
        b.style.opacity = on ? '1' : '0.6';
        b.style.textDecoration = on ? 'underline' : 'none';
        b.setAttribute('aria-pressed', String(on));
      }
    },
    gl(info) {
      glSum += info.ms;
      glFrames++;
      glBatches = info.batches;
      glBuilt += info.built;
    },
    counts(o, n) {
      objects = o;
      shapes = n;
    },
    wire(on) {
      wireButton.style.opacity = on ? '1' : '0.6';
      wireButton.style.textDecoration = on ? 'underline' : 'none';
      wireButton.setAttribute('aria-pressed', String(on));
    },
    toggle(v = panel.style.display === 'none') {
      panel.style.display = v ? 'flex' : 'none';
    },
    visible: () => panel.style.display !== 'none',
    stop() {
      cancelAnimationFrame(raf);
      clearTimeout(copyTimer);
      panel.remove();
      line.remove();
    },
  };
}
