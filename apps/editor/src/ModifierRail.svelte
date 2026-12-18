<script lang="ts">
  import { t } from '@svertik/ui';
  import { ColorField, IconButton, PaintField } from '@svertik/ui';
  import type { Editor } from './editor.svelte';
  import Tools from './Tools.svelte';
  import Solids from './Solids.svelte';

  let { editor, placeAtCenter }: { editor: Editor; placeAtCenter?: (type: string) => void } = $props();
  const canPick = typeof window !== 'undefined' && 'EyeDropper' in window;
  async function pickColor() {
    if (!canPick) return;
    try {
      const EyeDropperApi = (window as unknown as { EyeDropper: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper;
      editor.setFillColor((await new EyeDropperApi().open()).sRGBHex);
    } catch {
      // Escape cancels the native eyedropper without changing the selected color.
    }
  }
</script>

<nav class="rail" aria-label={t('Tools, modifiers and colors')}>
  <!-- The tools, and beside them (svertik → View → 3D primitives) the 3D primitives. -->
  <div class="columns">
    <Tools {editor} oncenter={placeAtCenter} />
    {#if editor.showSolids}<Solids {editor} />{/if}
  </div>
  <!-- Colours: fill and stroke, of the selection or of new primitives. -->
  <div class="colors" role="group" aria-label={t('Colors')}>
    <button class="color-tool" type="button" disabled={!canPick} aria-label={t('Pick fill color from screen')} title={canPick ? (editor.selectedNodes.length ? t('Eyedropper: apply the picked color to the selected object') : t('Eyedropper: pick a color for Fill')) : t('Screen color picker is not supported in this browser')} onclick={pickColor}>
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m10.9 1.8 3.3 3.3-2.1 2.1-3.3-3.3 2.1-2.1ZM9.5 3.2l3.3 3.3M10.7 7 5 12.7H3.3v-1.7L9 5.3M2.3 13.7l-1 1 2.4-.4 1-1" /></svg>
    </button>
    <span class="color-row" title={t('Fill color: selection, or new objects')}>
      <span class="color-label">{t('Fill')}</span>
      {#if editor.currentFillGradient && !editor.currentFillOff}
        <PaintField compact label={t('Fill color')} value={editor.currentFillGradient as never} swatches={editor.docColors} onchange={(v) => editor.setShapesPaint('fillColor', v)} />
      {:else}
        <ColorField compact label={t('Fill color')} value={editor.currentFill} none={editor.currentFillOff} onnone={() => editor.setFillNone()} swatches={editor.docColors} onchange={(v) => editor.setFillColor(v)} />
      {/if}
    </span>
    <span class="swap"><IconButton icon="swap" label={t('Swap fill and stroke (⇧X)')} onclick={() => editor.swapFillStroke()} /></span>
    <span class="color-row" title={t('Outline color: selection, or new objects')}>
      <span class="color-label">{t('Stroke')}</span>
      {#if editor.currentOutlineGradient && !editor.currentStrokeOff}
        <PaintField compact label={t('Outline color')} value={editor.currentOutlineGradient as never} swatches={editor.docColors} onchange={(v) => editor.setShapesPaint('strokeColor', v)} />
      {:else}
        <ColorField compact label={t('Outline color')} value={editor.currentOutline} none={editor.currentStrokeOff} onnone={() => editor.setStrokeNone()} swatches={editor.docColors} onchange={(v) => editor.setOutlineColor(v)} />
      {/if}
    </span>
  </div>
</nav>

<style>
  .rail {
    /* It is a column of App's grid (main): it places itself there. */
    grid-area: rail;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--sv-space-6);
    padding: var(--sv-space-8) var(--sv-space-4);
    background: var(--sv-surface-app);
    border-right: var(--sv-border-1) solid var(--sv-rule-default);
    min-height: 0;
    overflow-y: auto;
  }
  .columns { display: flex; align-items: flex-start; gap: var(--sv-space-4); }
  /* At the bottom of the rail: fill and stroke. */
  .colors {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--sv-space-6);
    /* As wide as the rail (two columns with the 3D primitives). */
    align-self: stretch;
    margin-top: auto;
    padding-top: var(--sv-space-6);
    border-top: var(--sv-border-1) solid var(--sv-rule-default);
  }
  .color-tool { display: grid; place-items: center; width: 28px; height: 24px; padding: 3px; color: var(--sv-text-secondary); background: none; border: 0; cursor: crosshair; }
  .color-tool:hover:not(:disabled) { color: var(--sv-accent-text); background: var(--sv-surface-hover); }
  .color-tool:disabled { display: none; }
  .color-tool svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.2; stroke-linecap: round; stroke-linejoin: round; }
  /* Pickers a bit smaller than the buttons, with their name above. */
  .swap :global(.sv-icon-button) { width: 20px; height: 16px; }
  .color-row { display: flex; flex-direction: column; align-items: center; gap: 2px; width: 100%; }
  .colors :global(.sv-color[data-compact]), .colors :global(.sv-paint[data-compact]) { width: 28px; height: 28px; padding: 3px; }
  .colors :global(.sv-color-swatch), .colors :global(.sv-paint .swatch) { width: 20px; height: 20px; }
  /* Tight, and clipped rather than overflowing: the rail is as wide as its icons, and some languages run longer. */
  .color-label { max-width: 100%; overflow: hidden; font-size: var(--sv-font-size-10); line-height: 1; letter-spacing: -0.06em; white-space: nowrap; color: var(--sv-text-muted); }
</style>
