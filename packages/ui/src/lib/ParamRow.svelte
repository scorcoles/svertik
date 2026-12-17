<script lang="ts">
  import { t } from './i18n';
  import type { Snippet } from 'svelte';
  import { scrub as scrubValue } from './scrub';
  import { placePopup } from './popup';
  import type { Joined } from './families';

  interface Props {
    label: string;
    /** What the row shows instead of its label, when the row above already says the rest ("Scale X", then "Y"). */
    short?: string;
    /** Its place in a family of rows whose fields are stuck together (see families.ts). */
    joined?: Joined;
    /** Control id, to associate the label. */
    for?: string;
    /** A row that grows with its control (text boxes), instead of a fixed one-line height. */
    tall?: boolean;
    /** Animation: a diamond on the left (not animated, animated, or with a key at this time). */
    keyState?: 'none' | 'animated' | 'key';
    /** The diamond (no argument), or one of its arrows: to the key before (−1) or after (1) the current time. */
    onkey?: (step?: -1 | 1) => void;
    scrub?: { value: number; step: number; min?: number; max?: number; onchange: (value: number) => void };
    /** Small help tooltip placed beside the row label. */
    info?: string;
    showInfo?: boolean;
    children?: Snippet;
  }
  let { label, short, joined, for: htmlFor, tall = false, keyState, onkey, scrub, info, showInfo = true, children }: Props = $props();
  let infoOpen = $state(false);
  let scrubStart: { x: number; value: number; pointerId: number } | null = null;
  let scrubMoved = false;
  function scrubDown(e: PointerEvent) {
    if (!scrub || e.button !== 0 || e.target instanceof HTMLElement && e.target.closest('button')) return;
    scrubStart = { x: e.clientX, value: scrub.value, pointerId: e.pointerId };
    scrubMoved = false;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function scrubMove(e: PointerEvent) {
    if (!scrubStart || !scrub) return;
    const dx = e.clientX - scrubStart.x;
    if (!scrubMoved && Math.abs(dx) < 3) return;
    scrubMoved = true;
    scrub.onchange(scrubValue(scrubStart.value, dx, { step: scrub.step, min: scrub.min, max: scrub.max, coarse: e.shiftKey, fine: e.altKey }));
  }
  function scrubUp(e: PointerEvent) {
    if (!scrubStart) return;
    if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    scrubStart = null;
  }
</script>

<div class="sv-param" data-tall={tall || undefined} data-joined={joined} data-keyed={onkey ? true : undefined}>
  <div class="label-cell">
    <label for={htmlFor} title={label} data-scrubbable={!!scrub || undefined} onpointerdown={scrubDown} onpointermove={scrubMove} onpointerup={scrubUp} onpointercancel={scrubUp} aria-label={short ? label : undefined}>{short ?? label}</label>
    {#if info && showInfo}
      <span class="row-info" role="group" aria-label={t('More information about {name}', { name: label })} onpointerenter={() => (infoOpen = true)} onpointerleave={() => (infoOpen = false)} onfocusin={() => (infoOpen = true)} onfocusout={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) infoOpen = false;
      }}>
        <button class="info-trigger" type="button" aria-label={t('More information about {name}', { name: label })} aria-expanded={infoOpen} onclick={() => (infoOpen = !infoOpen)}>i</button>
        {#if infoOpen}<span class="info-popup" role="tooltip" use:placePopup>{info}</span>{/if}
      </span>
    {/if}
    {#if onkey}
      {@const moving = keyState === 'animated' || keyState === 'key'}
      <span class="keys">
        <!-- (Its place is kept on every row, so the diamonds stay in one column.) -->
        <button type="button" class="key-step" data-hidden={!moving || undefined} tabindex={moving ? 0 : -1} title={t('Go to the previous keyframe')} aria-label={t('{name}: previous keyframe', { name: label })} onclick={() => onkey(-1)}>‹</button>
        <button
          type="button"
          class="key"
          data-state={keyState ?? 'none'}
          title={keyState === 'key' ? t('Remove keyframe here') : keyState === 'animated' ? t('Add keyframe here') : t('Animate: add a keyframe here')}
          aria-label={`${label}: ${keyState === 'key' ? 'remove keyframe' : 'add keyframe'}`}
          onclick={() => onkey()}
        ></button>
        {#if moving}<button type="button" class="key-step" title={t('Go to the next keyframe')} aria-label={t('{name}: next keyframe', { name: label })} onclick={() => onkey(1)}>›</button>{/if}
      </span>
    {/if}
  </div>
  <div class="control">{@render children?.()}</div>
</div>

<style>
  .sv-param { position: relative; }
  /* Animation, at the start of the label's column (the labels end beside their controls): the diamond (empty: not animated; turquoise outline: animated;
     filled: a key here) and, once animated, the arrows to the key before and after. */
  .keys { order: -2; flex: none; margin-left: -9px; display: inline-flex; align-items: center; }
  .key-step[data-hidden] { visibility: hidden; }
  .key-step { width: 9px; height: 16px; padding: 0; font: inherit; line-height: 1; color: var(--sv-text-secondary); background: none; border: 0; cursor: pointer; }
  .key-step:hover, .key-step:focus-visible { color: var(--sv-accent-text); outline: none; }
  .key {
    flex: none;
    width: 7px;
    height: 7px;
    margin: 0 2px;
    padding: 0;
    rotate: 45deg;
    background: none;
    border: 1px solid var(--sv-text-muted);
    cursor: pointer;
    opacity: 0;
  }
  .sv-param:hover .key,
  .key[data-state='animated'],
  .key[data-state='key'],
  .key:focus-visible { opacity: 1; }
  .key:hover { border-color: var(--sv-text-primary); }
  .key[data-state='animated'] { border-color: var(--sv-accent-fill); }
  .key[data-state='key'] { border-color: var(--sv-accent-fill); background: var(--sv-accent-fill); }
  .sv-param {
    display: flex;
    align-items: center;
    gap: var(--sv-space-8);
    min-height: var(--sv-size-row);
    padding: 0 var(--sv-space-12);
  }
  .sv-param[data-tall] { height: auto; align-items: flex-start; padding-top: var(--sv-space-4); padding-bottom: var(--sv-space-4); }
  /* A family: fields that share the border between them, with the usual room only around them all. */
  .sv-param[data-joined] { min-height: 20px; }
  .sv-param[data-joined='first'] { margin-top: 2px; }
  .sv-param[data-joined='middle'], .sv-param[data-joined='last'] { margin-top: -1px; }
  .sv-param[data-joined='last'] { margin-bottom: 2px; }
  .sv-param[data-joined] label { padding-block: 0; }
  .sv-param[data-joined] :global(.sv-field:hover), .sv-param[data-joined] :global(.sv-field:focus-within), .sv-param[data-joined] :global(.sv-field[data-state='scrub']) { position: relative; z-index: 1; }
  .sv-param[data-tall] label { padding-top: var(--sv-space-2); }
  /* The label column grows with the panel (about 100 px at the usual width, up to 150 px when it is widened), so long
     labels stay on one line. */
  .label-cell { flex: none; display: flex; align-items: center; justify-content: flex-start; gap: var(--sv-space-4); width: clamp(100px, 34%, 150px); min-width: 0; }
  .row-info { order: -1; position: relative; display: inline-flex; flex: none; }
  .info-trigger { display: inline-grid; place-items: center; width: 12px; height: 12px; padding: 0; color: var(--sv-text-secondary); opacity: .5; background: transparent; border: 1px solid currentColor; border-radius: 50%; font: inherit; font-size: 8px; font-weight: 600; line-height: 1; cursor: help; }
  .info-trigger:hover, .info-trigger:focus-visible { color: var(--sv-accent-text); opacity: 1; outline: none; }
  .info-popup { position: fixed; z-index: 1000; left: 0; top: 0; width: max-content; max-width: min(300px, calc(100vw - 16px)); padding: 8px 10px; color: var(--sv-text-primary); background: var(--sv-surface-panel); border: 1px solid var(--sv-rule-strong); box-shadow: 0 4px 14px rgb(0 0 0 / 28%); font-size: var(--sv-font-size-11); font-weight: 400; line-height: 1.45; white-space: normal; text-align: left; }
  label {
    flex: none;
    width: auto;
    min-width: 0;
    flex: 1;
    text-align: right;
    color: var(--sv-text-secondary);
    /* Long labels wrap to a second line instead of being cut; beyond two lines they end in an ellipsis. */
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    overflow-wrap: anywhere;
    line-height: 1.15;
    padding-block: 2px;
  }
  label[data-scrubbable] { cursor: ew-resize; user-select: none; }
  .control { flex: 1; display: flex; align-items: center; gap: var(--sv-space-8); min-width: 0; }
  /* In a widened panel, sliders, dropdowns and formulas take the room (each up to a limit); fields keep their size. */
  .sv-param .control > :global(.sv-slider) { flex: 1 1 auto; min-width: 48px; max-width: 240px; }
  .sv-param .control > :global(.sv-select) { flex: 1 1 auto; max-width: 260px; }
  .sv-param .control > :global(.expression-control) { flex: 1 1 auto; max-width: 320px; }
</style>
