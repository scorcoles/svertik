<script lang="ts">
  // The brushes the Brush tool can paint with, in a bar along the bottom of the canvas while it is on: the basic
  // ones, then the scene's objects used as brushes (those with a small × to take them out of the list; the object
  // stays). Each is a square that paints a sample stroke with it, on a backdrop it reads on. Click one to use it;
  // hovered, it zooms into the stroke's middle; held down, it shows large over the canvas until released, and
  // moving over the others while held shows each of them.
  import { untrack } from 'svelte';
  import { t, Slider } from '@svertik/ui';
  import { bounds, createEngine, freehandContour, renderInto, type Geometry, type SceneNode, type ShapeNode } from '@svertik/engine';
  import { builtins } from './effects';
  import { brushStroke, stageBackground, type Editor } from './editor.svelte';
  import { BASIC_BRUSHES } from './basic-brushes';
  import { backdropFor } from './thumb-backdrop';

  let { editor }: { editor: Editor } = $props();

  // An engine of its own: thumbnails must not disturb the canvas's caches or live worlds.
  const engine = createEngine(builtins);

  /** The sample stroke: an S drawn slowly at its ends and fast in the middle, pressing harder in the middle. */
  const SAMPLE = freehandContour(Array.from({ length: 160 }, (_, i) => {
    const u = i / 159, x = -120 + 240 * u, y = Math.sin(u * Math.PI * 2) * 50;
    const time = 1.2 * (u - Math.sin(u * Math.PI * 2) / (Math.PI * 2) * 0.9);
    return [x, y, time, 0.25 + 0.75 * Math.sin(u * Math.PI)];
  }), 0.5);

  const own = $derived(editor.brushes);
  const tiles = $derived<{ brush: SceneNode; basic: boolean }[]>([...BASIC_BRUSHES.map((brush) => ({ brush, basic: true })), ...own.map((brush) => ({ brush, basic: false }))]);
  let svgs = $state<SVGSVGElement[]>([]);
  let backdrops = $state<(string | undefined)[]>([]);
  /** What each square drew and its whole view (x, y, side), for the zoom and the large view. */
  const drawn: { geometry: Geometry; view: [number, number, number] }[] = [];
  /** How much closer a hovered square looks. */
  const ZOOM = 2.5;
  let hovered = $state<number | null>(null);
  /** The square held down, shown large. */
  let big = $state<number | null>(null);
  let bigSvg = $state<SVGSVGElement | null>(null);
  let holding: ReturnType<typeof setTimeout> | undefined;

  /** A square's view: the whole stroke, or (hovered) a close-up of its middle. */
  function viewOf(i: number, close: boolean): string {
    const v = drawn[i]?.view;
    if (!v) return '0 0 1 1';
    const [x, y, side] = v, s = close ? side / ZOOM : side;
    return `${x + side / 2 - s / 2} ${y + side / 2 - s / 2} ${s} ${s}`;
  }
  function hold(i: number) {
    clearTimeout(holding);
    holding = setTimeout(() => (big = i), 300);
  }
  /** Held and moved: the large view follows the square under the pointer (a finger's too, which stays captured). */
  function follow(e: PointerEvent) {
    if (big === null) return;
    const under = document.elementFromPoint?.(e.clientX, e.clientY)?.closest?.('button.brush');
    const i = Number(under?.getAttribute('data-index'));
    if (Number.isInteger(i) && i !== big && tiles[i]) big = i;
  }
  function release() {
    clearTimeout(holding);
    big = null;
  }
  // The large view: the same drawing as its square, whole.
  $effect(() => {
    const i = big, el = bigSvg;
    const d = i === null ? undefined : drawn[i];
    if (!el || !d) return;
    renderInto(el, d.geometry);
    el.setAttribute('viewBox', viewOf(i!, false));
  });

  /** The sample stroke painted with a brush, as the Brush tool would: its look and effects, or its stamps. */
  function draw(i: number, el: SVGSVGElement, brush: SceneNode) {
    const stroke: ShapeNode = { kind: 'shape', id: 'brush-sample', name: 'Sample', shape: 'path', params: { contours: [structuredClone(SAMPLE)], fill: false, stroke: true, strokeColor: editor.strokeOn ? editor.strokeColor : editor.fillColor, strokeWidth: 2 }, stack: [] };
    try {
      const stamp = brushStroke(editor.scene?.objects ?? [], stroke, brush);
      // (A stroke hidden like its brush's sample: shown here, it is what the stamps follow.)
      const geometry = engine.evaluateDocument({ version: 1, objects: stamp ? [stamp, { ...stroke, visible: false }] : [stroke] }).geometry;
      renderInto(el, geometry);
      const b = bounds(geometry), side = Math.max(b.width, b.height, 1) * 1.12;
      drawn[i] = { geometry, view: [b.x + b.width / 2 - side / 2, b.y + b.height / 2 - side / 2, side] };
      el.setAttribute('viewBox', viewOf(i, untrack(() => hovered) === i));
      backdrops[i] = backdropFor(geometry, editor.background);
      el.removeAttribute('data-failed');
    } catch {
      el.replaceChildren();
      el.setAttribute('data-failed', '');
    }
  }

  // Redrawn when a brush, the colours or the canvas change: what each square shows follows its object.
  $effect(() => {
    const key = JSON.stringify([editor.strokeOn, editor.strokeColor, editor.fillColor, editor.background, own.map((b) => $state.snapshot(b))]);
    void key;
    tiles.forEach(({ brush }, i) => { const el = svgs[i]; if (el) draw(i, el, brush); });
  });

  const active = $derived(editor.brushNode.id);
</script>

<svelte:window onpointermove={follow} onpointerup={release} onpointercancel={release} onblur={release} />

{#if big !== null && tiles[big]}
  <!-- Held down: the brush large over the canvas, until the button is released. -->
  <div class="big" aria-hidden="true">
    <svg bind:this={bigSvg} style:background={backdrops[big] ?? stageBackground(editor.background)} preserveAspectRatio="xMidYMid meet"></svg>
    <span class="big-name">{tiles[big]!.basic ? t(tiles[big]!.brush.name) : tiles[big]!.brush.name}</span>
  </div>
{/if}

<!-- (The canvas leaves presses on the bar alone; they still bubble, as the Size slider listens on the document.) -->
<div class="brushes" role="group" aria-label={t('Brushes')} ondblclick={(e) => e.stopPropagation()}>
  <!-- How big it paints, before drawing: × the brush's own widths ([ and ] too). -->
  <span class="size" title={t('Brush size: × the brush\'s own widths ([ and ] change it)')}>
    <span class="label">{t('Size')}</span>
    <Slider value={editor.brushSize} min={0.25} max={4} step={0.05} curve="quadratic" width="80px" label={t('Brush size')} onchange={(v) => (editor.brushSize = v)} />
    <span class="value">{Math.round(editor.brushSize * 100)}%</span>
  </span>
  {#each tiles as { brush, basic }, i (brush.id)}
    <span class="tile">
      <button type="button" class="brush" data-index={i} data-active={brush.id === active || undefined} aria-pressed={brush.id === active}
        title={basic ? t(brush.name) : brush.name} onclick={() => (editor.brush = brush.id)}
        onpointerenter={() => { hovered = i; svgs[i]?.setAttribute('viewBox', viewOf(i, true)); }}
        onpointerleave={() => { hovered = null; svgs[i]?.setAttribute('viewBox', viewOf(i, false)); }}
        onpointerdown={(e) => { if (e.button === 0) hold(i); }}>
        <svg bind:this={svgs[i]} class="thumb" style:background={backdrops[i] ?? stageBackground(editor.background)} aria-hidden="true" preserveAspectRatio="xMidYMid meet"></svg>
      </button>
      {#if !basic}
        <button type="button" class="remove" aria-label={t('Take {name} out of the brushes', { name: brush.name })} title={t('Take {name} out of the brushes', { name: brush.name })} onclick={() => editor.removeBrush(brush.id)}>×</button>
      {/if}
    </span>
  {/each}
  {#if editor.showInfo && !own.length}
    <p class="hint">{t('Right click an object › Use as brush to add it here.')}</p>
  {/if}
</div>

<style>
  /* A bar the canvas's whole width along its bottom; squares a little smaller than the presets', scrolling sideways. */
  .brushes { position: absolute; z-index: 12; left: 0; right: 0; bottom: 0; display: flex; align-items: center; gap: var(--sv-space-4); overflow-x: auto; padding: var(--sv-space-6) var(--sv-space-8); background: color-mix(in srgb, var(--sv-surface-panel) 92%, transparent); border-top: var(--sv-border-1) solid var(--sv-rule-strong); backdrop-filter: blur(8px); }
  .tile { position: relative; display: flex; flex: none; }
  .brush { display: block; width: 52px; height: 52px; padding: var(--sv-space-2); background: none; border: var(--sv-border-1) solid var(--sv-rule-default); border-radius: 0; cursor: pointer; }
  .brush:hover { border-color: var(--sv-text-muted); }
  .brush[data-active] { border-color: var(--sv-accent-fill); }
  .brush:focus-visible { outline: 1px solid var(--sv-accent-text); outline-offset: 1px; }
  /* (The drawing lets the pointer through to its button.) */
  .thumb { pointer-events: none; display: block; width: 100%; height: 100%; padding: 4px; box-sizing: border-box; overflow: hidden; }
  .thumb:global([data-failed]) { opacity: 0.3; }
  /* A small ×, in the corner of the brushes that can go. */
  .remove { position: absolute; top: 1px; right: 1px; display: none; width: 12px; height: 12px; padding: 0; color: var(--sv-text-primary); font: inherit; font-size: 10px; line-height: 10px; background: var(--sv-surface-panel); border: var(--sv-border-1) solid var(--sv-rule-strong); border-radius: 0; cursor: pointer; }
  .remove:hover { color: var(--sv-signal-error); border-color: var(--sv-signal-error); }
  .tile:hover .remove, .tile:focus-within .remove { display: block; }
  /* The large view: a square over the middle of the canvas, above the bar. */
  .big { position: absolute; z-index: 13; left: 50%; top: 50%; transform: translate(-50%, -50%); display: flex; flex-direction: column; gap: var(--sv-space-4); width: min(480px, 70%); padding: var(--sv-space-6); background: var(--sv-surface-panel); border: var(--sv-border-1) solid var(--sv-rule-strong); pointer-events: none; }
  .big svg { display: block; width: 100%; aspect-ratio: 1; padding: 16px; box-sizing: border-box; }
  .big-name { color: var(--sv-text-secondary); font-size: var(--sv-font-size-11); }
  .size { flex: none; display: flex; align-items: center; gap: var(--sv-space-6); margin-right: var(--sv-space-8); color: var(--sv-text-secondary); font-size: var(--sv-font-size-11); }
  .size .value { min-width: 4ch; color: var(--sv-text-primary); text-align: right; }
  .hint { flex: none; margin: 0 var(--sv-space-6); color: var(--sv-text-muted); font-size: var(--sv-font-size-11); white-space: nowrap; }
</style>
