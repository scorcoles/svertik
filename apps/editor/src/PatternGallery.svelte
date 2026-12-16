<script lang="ts">
  // Texture's patterns as a gallery instead of a list of names: each painted by the GPU in the effect's own colours.
  // Hover one to see it move; click to choose it (the rest of the effect stays as it is).
  import { t } from '@svertik/ui';
  import { TEXTURE_PATTERNS, createEngine } from '@svertik/engine';
  import { builtins } from './effects';
  import type { Editor } from './editor.svelte';
  import { shareGLFrames, type GLFrames } from './gl-painter';
  import { PATTERN_SIDE, PATTERN_VALUES, patternScene, type TexturePattern } from './pattern-thumb';

  let { editor, value, values, onchange }: { editor: Editor; value: string; values: Record<string, unknown>; onchange: (pattern: TexturePattern) => void } = $props();

  const engine = createEngine(builtins);
  /** Pixels a side: a tile is about 50 px wide, on a dense screen too. */
  const THUMB = 112;
  /** Evolution a second while hovered. */
  const PACE = 0.6;
  const nameOf = (pattern: string) => pattern.charAt(0).toUpperCase() + pattern.slice(1);

  let pictures = $state<HTMLCanvasElement[]>([]);
  let gl = $state.raw<GLFrames | null>(null);
  $effect(() => {
    const shared = shareGLFrames(builtins);
    let here = true;
    void shared.frames.then((made) => { if (here) gl = made; });
    return () => { here = false; gl = null; shared.release(); };
  });

  function draw(i: number, evolution = 0) {
    const picture = pictures[i]?.getContext('2d');
    if (!gl || !picture) return;
    try {
      const geometry = engine.evaluateDocument(patternScene(TEXTURE_PATTERNS[i]!, values, evolution)).geometry;
      const half = PATTERN_SIDE / 2;
      gl.paint({ ...geometry, viewBox: [-half, -half, PATTERN_SIDE, PATTERN_SIDE] }, THUMB, THUMB);
      picture.clearRect(0, 0, THUMB, THUMB);
      picture.drawImage(gl.canvas, 0, 0, THUMB, THUMB);
    } catch { /* that one stays as it was */ }
  }

  // Drawn again when what they show changes, a moment after the last change, and not while a value is dragged.
  const looks = $derived(JSON.stringify(PATTERN_VALUES.map((name) => values[name])));
  $effect(() => {
    void looks;
    if (!gl || editor.adjusting) return;
    const timer = setTimeout(() => TEXTURE_PATTERNS.forEach((_, i) => { if (i !== hovered) draw(i); }), 150);
    return () => clearTimeout(timer);
  });

  let hovered = -1, frame = 0;
  function enter(i: number) {
    hovered = i;
    cancelAnimationFrame(frame);
    const start = performance.now();
    const tick = () => {
      if (hovered !== i) return;
      draw(i, ((performance.now() - start) / 1000) * PACE);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  }
  function leave(i: number) {
    if (hovered !== i) return;
    hovered = -1;
    cancelAnimationFrame(frame);
    draw(i);
  }
  $effect(() => () => { hovered = -1; cancelAnimationFrame(frame); });
</script>

<div class="gallery">
  <div class="title"><span>{t('Pattern')}</span><span class="current">{nameOf(value)}</span></div>
  <div class="patterns" role="group" aria-label={t('Pattern')}>
    {#each TEXTURE_PATTERNS as pattern, i (pattern)}
      <button type="button" class="pattern" data-active={pattern === value || undefined} aria-pressed={pattern === value} title={nameOf(pattern)}
        onclick={() => onchange(pattern)} onpointerenter={() => enter(i)} onpointerleave={() => leave(i)}>
        <canvas bind:this={pictures[i]} width={THUMB} height={THUMB} aria-hidden="true"></canvas>
        <span class="name">{nameOf(pattern)}</span>
      </button>
    {/each}
  </div>
</div>

<style>
  .gallery { padding: 0 var(--sv-space-8) var(--sv-space-12); }
  .title { display: flex; justify-content: space-between; gap: var(--sv-space-8); padding: 0 var(--sv-space-4) var(--sv-space-6); color: var(--sv-text-secondary); }
  .current { color: var(--sv-text-primary); }
  .patterns { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: var(--sv-space-4); }
  .pattern {
    display: flex;
    flex-direction: column;
    gap: var(--sv-space-2);
    min-width: 0;
    padding: var(--sv-space-2);
    font: inherit;
    color: var(--sv-text-secondary);
    background: none;
    border: var(--sv-border-1) solid var(--sv-rule-default);
    border-radius: 0;
    cursor: pointer;
  }
  .pattern:hover { color: var(--sv-text-primary); border-color: var(--sv-text-muted); }
  .pattern[data-active] { color: var(--sv-accent-text); border-color: var(--sv-accent-fill); }
  .pattern:focus-visible { outline: 1px solid var(--sv-accent-text); outline-offset: 1px; }
  canvas { display: block; width: 100%; aspect-ratio: 1; pointer-events: none; }
  .name { overflow: hidden; font-size: var(--sv-font-size-9); text-align: left; text-overflow: ellipsis; white-space: nowrap; }
</style>
