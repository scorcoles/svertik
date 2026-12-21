<script lang="ts">
  import { clamp, formatNumber, nudge, parseNumber, scrub } from './scrub';

  interface Props {
    value: number;
    step?: number;
    min?: number;
    max?: number;
    unit?: string;
    /** Letter or symbol inside the field, on the left (X, Y, W…). */
    prefix?: string;
    /** Accessible name if there is no associated <label>. */
    label?: string;
    id?: string;
    width?: string;
    /** Fixed display precision; editing and scrubbing keep the original value. */
    decimals?: number;
    error?: boolean;
    disabled?: boolean;
    trailingAction?: { label: string; title: string; active?: boolean; onclick: () => void };
    /** Shown and typed as a percentage of a 0–1 value: 0.5 reads 50 (with % as the unit), and typing 50 or 50% stores 0.5. */
    percent?: boolean;
    /** Shown and typed this many times larger than it is stored (a lens in mm: 36), with `unit`; `value` stays stored. */
    factor?: number;
    /** The unit is a button (px ↔ %): clicking it switches the field to the other unit. */
    unitAction?: { label: string; onclick: () => void };
    onchange?: (value: number) => void;
  }
  let {
    value = $bindable(),
    step = 0.01,
    min,
    max,
    unit = '',
    prefix = '',
    label,
    id,
    width = '72px',
    decimals,
    error = false,
    disabled = false,
    trailingAction,
    unitAction,
    percent = false,
    factor = 1,
    onchange,
  }: Props = $props();

  // Everything the field shows, types and drags is in its own scale (×100 for a percentage); `value` stays stored.
  const k = $derived(percent ? 100 : factor);
  const view = $derived(value * k);
  // Rounded, so 0.05 × 100 is 5 and not 5.000000000000001 (the step sets the decimals shown).
  const viewStep = $derived(Number((step * k).toPrecision(12)));
  const viewMin = $derived(min === undefined ? undefined : min * k);
  const viewMax = $derived(max === undefined ? undefined : max * k);
  const viewUnit = $derived(percent ? '%' : unit);
  const read = (text: string) => parseNumber(percent ? text.replace(/%\s*$/, '') : text);

  const display = $derived(decimals === undefined ? formatNumber(view, viewStep) : view.toFixed(Math.max(0, Math.min(12, Math.round(decimals)))));
  let input: HTMLInputElement;
  let editing = $state(false);
  let scrubbing = $state(false);
  let draft = $state('');
  let invalid = $derived(editing && read(draft) === null);

  /** `v` in the field's scale. */
  const set = (v: number) => {
    const next = k === 1 ? clamp(v, viewMin, viewMax) : Number((clamp(v, viewMin, viewMax) / k).toPrecision(12));
    if (next === value) return;
    value = next;
    onchange?.(next);
  };

  // Dragging horizontally changes the value; a click without dragging enters editing.
  let startX = 0;
  let startValue = 0;
  let moved = $state(false);
  function pointerdown(e: PointerEvent) {
    if (editing || disabled || e.button !== 0) return;
    e.preventDefault();
    input.setPointerCapture(e.pointerId);
    startX = e.clientX;
    startValue = view;
    moved = false;
    scrubbing = true;
  }
  function pointermove(e: PointerEvent) {
    if (!scrubbing) return;
    const dx = e.clientX - startX;
    if (!moved && Math.abs(dx) < 3) return;
    moved = true;
    set(scrub(startValue, dx, { step: viewStep, min: viewMin, max: viewMax, coarse: e.shiftKey, fine: e.altKey }));
  }
  function pointerup(e: PointerEvent) {
    if (!scrubbing) return;
    scrubbing = false;
    input.releasePointerCapture(e.pointerId);
    if (!moved) startEditing();
  }

  /** `typed`: editing starts with that key, which replaces the value (the caret after it, so the next keys follow it). */
  function startEditing(typed?: string) {
    editing = true;
    draft = typed ?? formatNumber(view, viewStep);
    queueMicrotask(() => {
      input.focus();
      if (typed === undefined) input.select();
      else input.setSelectionRange(draft.length, draft.length);
    });
  }
  function commit() {
    const v = read(draft);
    if (v !== null) set(v);
    editing = false;
  }
  function keydown(e: KeyboardEvent) {
    if (editing) {
      if (e.key === 'Enter') { e.preventDefault(); commit(); input.blur(); }
      else if (e.key === 'Escape') { e.preventDefault(); editing = false; input.blur(); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const direction = e.key === 'ArrowUp' ? 1 : -1;
        const next = nudge(read(draft) ?? view, direction, { step: viewStep, min: viewMin, max: viewMax, coarse: e.shiftKey, fine: e.altKey });
        set(next);
        draft = formatNumber(next, viewStep);
      }
      return;
    }
    const o = { step: viewStep, min: viewMin, max: viewMax, coarse: e.shiftKey, fine: e.altKey };
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); set(nudge(view, 1, o)); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); set(nudge(view, -1, o)); }
    else if (e.key === 'Enter') startEditing();
    else if (/^[\d.,-]$/.test(e.key)) { e.preventDefault(); startEditing(e.key); }
  }
</script>

<div
  class="sv-field"
  style={`width: ${width}; flex: 0 0 ${width}`}
  data-state={scrubbing && moved ? 'scrub' : error || invalid ? 'error' : editing ? 'edit' : 'idle'}
  data-disabled={disabled || undefined}
>
  {#if prefix}<span class="prefix" aria-hidden="true">{prefix}</span>{/if}
  <input
    bind:this={input}
    {id}
    type="text"
    inputmode="decimal"
    role="spinbutton"
    aria-label={label}
    aria-valuenow={view}
    aria-valuemin={viewMin}
    aria-valuemax={viewMax}
    aria-invalid={error || invalid || undefined}
    {disabled}
    readonly={!editing}
    value={editing ? draft : display}
    oninput={(e) => (draft = e.currentTarget.value)}
    onpointerdown={pointerdown}
    onpointermove={pointermove}
    onpointerup={pointerup}
    onpointercancel={pointerup}
    onkeydown={keydown}
    onblur={() => editing && commit()}
  />
  {#if viewUnit && unitAction}
    <button class="unit unit-action" type="button" aria-label={unitAction.label} title={unitAction.label} onclick={unitAction.onclick}>{viewUnit}</button>
  {:else if viewUnit}<span class="unit" aria-hidden="true">{viewUnit}</span>{/if}
  {#if trailingAction}
    <button
      class="trailing-action"
      type="button"
      aria-label={trailingAction.label}
      aria-pressed={trailingAction.active || undefined}
      title={trailingAction.title}
      onclick={trailingAction.onclick}
    >ƒx</button>
  {/if}
</div>

<style>
  .sv-field {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--sv-space-4);
    height: 20px;
    padding: 0 var(--sv-space-6);
    background: var(--sv-surface-field);
    border: var(--sv-border-1) solid var(--sv-rule-field);
  }
  .sv-field:hover { border-color: var(--sv-rule-strong); }
  .sv-field[data-state='scrub'] { border-color: var(--sv-accent-fill); }
  .sv-field[data-state='edit'] { border-color: var(--sv-text-secondary); }
  .sv-field[data-state='error'] { border-color: var(--sv-signal-error); }
  .sv-field[data-disabled] { opacity: 0.4; }
  .sv-field:has(input:focus-visible) { outline: 1px solid var(--sv-accent-text); outline-offset: 1px; }
  input {
    flex: 1;
    min-width: 0;
    padding: 0;
    border: 0;
    background: none;
    color: var(--sv-text-primary);
    font: inherit;
    outline: none;
    cursor: ew-resize;
  }
  input:not([readonly]) { cursor: text; }
  .unit,
  .prefix { color: var(--sv-text-muted); font-size: var(--sv-font-size-10); }
  /* A switchable unit reads as the plain unit until hovered: a quiet control, not a second label. */
  .unit-action { flex: none; padding: 0; font: inherit; font-size: var(--sv-font-size-10); color: var(--sv-text-secondary); background: none; border: 0; cursor: pointer; }
  .unit-action:hover { color: var(--sv-accent-text); }
  .trailing-action {
    flex: none;
    width: 12px;
    height: 16px;
    padding: 0;
    color: var(--sv-text-secondary);
    background: none;
    border: 0;
    font: inherit;
    font-size: 9px;
    line-height: 1;
    cursor: pointer;
  }
  .trailing-action:hover,
  .trailing-action[aria-pressed='true'] { color: var(--sv-accent-text); }
</style>
