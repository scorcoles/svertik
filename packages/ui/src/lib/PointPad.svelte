<script lang="ts">
  import { t } from './i18n';
  import IconButton from './IconButton.svelte';
  import { scrubPoint } from './scrub';

  interface Props {
    value: [number, number];
    step?: number;
    min?: number;
    /** Fractions shown as percentages: dragged at the pace of the fields beside it. */
    percent?: boolean;
    /** What a click does ("Reset Offset"). */
    label: string;
    disabled?: boolean;
    onclick: () => void;
    onchange?: (value: [number, number]) => void;
  }
  let { value, step = 0.01, min, percent = false, label, disabled = false, onclick, onchange }: Props = $props();

  // Held and dragged, the cross moves X and Y at once, as the pointer goes; a click without dragging is the button's own.
  let from: { x: number; y: number; value: [number, number] } | null = null;
  let moved = $state(false);
  function pointerdown(e: PointerEvent) {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    from = { x: e.clientX, y: e.clientY, value: [...value] };
    moved = false;
  }
  function pointermove(e: PointerEvent) {
    if (!from) return;
    const dx = e.clientX - from.x, dy = e.clientY - from.y;
    if (!moved && Math.hypot(dx, dy) < 3) return;
    moved = true;
    const next = scrubPoint(from.value, dx, dy, { step, min, coarse: e.shiftKey, fine: e.altKey }, percent);
    if (next[0] !== value[0] || next[1] !== value[1]) onchange?.(next);
  }
  const release = () => { from = null; };
  function click(e: MouseEvent) {
    // (The click that ends a drag is not one; one from the keyboard always is.)
    if (moved && e.detail > 0) moved = false;
    else onclick();
  }
</script>

<span class="sv-point-pad">
  <IconButton icon="center" label={`${label} · ${t('Drag to move X and Y')}`} {disabled} onpointerdown={pointerdown} onpointermove={pointermove} onpointerup={release} onpointercancel={release} onlostpointercapture={release} onclick={click} />
</span>

<style>
  .sv-point-pad { display: flex; }
  .sv-point-pad :global(.sv-icon-button) { touch-action: none; }
  .sv-point-pad :global(.sv-icon-button:not(:disabled)) { cursor: move; }
</style>
