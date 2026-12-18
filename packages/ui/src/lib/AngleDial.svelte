<script lang="ts">
  // An angle at a glance, beside its number: a dial pointing where the angle points (0° up, clockwise, as
  // rotations go in svertik), and how many whole turns it has made. Drag it round to turn: passing 0° goes on
  // counting turns instead of jumping back; with Shift it snaps to 15°. Arrows step 1° (Shift: 15°).
  import { t } from './i18n';

  interface Props {
    value: number;
    label?: string;
    onchange?: (value: number) => void;
  }
  let { value, label, onchange }: Props = $props();

  const turns = $derived(Math.trunc(value / 360));
  const shown = $derived(Number.isFinite(value) ? value : 0);
  let dial: SVGSVGElement | undefined = $state();
  let last = 0, total = 0;

  /** Degrees of the pointer around the dial's centre: 0 up, clockwise. */
  function at(e: PointerEvent): number {
    const box = dial!.getBoundingClientRect();
    return (Math.atan2(e.clientX - (box.left + box.width / 2), -(e.clientY - (box.top + box.height / 2))) * 180) / Math.PI;
  }
  function down(e: PointerEvent) {
    if (e.button !== 0 || !onchange) return;
    e.preventDefault();
    dial!.setPointerCapture(e.pointerId);
    // The angle jumps to where the dial was pressed, in the turn it is in (the nearest way round).
    const raw = at(e);
    total = shown + ((((raw - shown) % 360) + 540) % 360 - 180);
    last = raw;
    emit(e.shiftKey);
  }
  function move(e: PointerEvent) {
    if (!dial?.hasPointerCapture(e.pointerId)) return;
    const raw = at(e);
    total += (((raw - last) % 360) + 540) % 360 - 180;
    last = raw;
    emit(e.shiftKey);
  }
  function emit(snap: boolean) {
    const next = snap ? Math.round(total / 15) * 15 : Math.round(total);
    if (next !== value) onchange?.(next);
  }
  // (A double click puts it back to 0°.)
  function key(e: KeyboardEvent) {
    const step = e.shiftKey ? 15 : 1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') onchange?.(shown + step);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') onchange?.(shown - step);
    else return;
    e.preventDefault();
  }
  const rad = $derived((shown * Math.PI) / 180);
</script>

<span class="angle-dial" title={turns ? t('Turns: {count}', { count: String(turns) }) : undefined}>
  <svg
    bind:this={dial}
    viewBox="0 0 20 20"
    role="slider"
    tabindex={onchange ? 0 : -1}
    aria-label={label}
    aria-valuenow={shown}
    aria-valuetext={`${shown}°`}
    onpointerdown={down}
    onpointermove={move}
    ondblclick={() => onchange?.(0)}
    onkeydown={key}
  >
    <circle cx="10" cy="10" r="8.5" />
    <line x1="10" y1="10" x2={10 + 7 * Math.sin(rad)} y2={10 - 7 * Math.cos(rad)} />
    <circle class="hub" cx="10" cy="10" r="1.25" />
  </svg>
  {#if turns}<span class="turns">{turns}×</span>{/if}
</span>

<style>
  .angle-dial { display: inline-flex; align-items: center; gap: var(--sv-space-2); flex: none; }
  svg { width: 20px; height: 20px; flex: none; cursor: grab; touch-action: none; overflow: visible; }
  svg:active { cursor: grabbing; }
  svg:focus-visible { outline: 1px solid var(--sv-accent-text); outline-offset: 2px; }
  circle { fill: none; stroke: var(--sv-rule-strong); stroke-width: 1; }
  line { stroke: var(--sv-text-primary); stroke-width: 1.5; stroke-linecap: round; }
  .hub { fill: var(--sv-text-primary); stroke: none; }
  .turns { font-family: var(--sv-font-mono); font-size: var(--sv-font-size-10); color: var(--sv-text-secondary); font-variant-numeric: tabular-nums; }
</style>
