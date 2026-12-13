<script lang="ts">
  import { t } from './i18n';
  import IconButton from './IconButton.svelte';
  import { proportional } from './link';
  import NumberField from './NumberField.svelte';

  interface Props {
    value: [number, number];
    step?: number;
    /** Accessible name of the point ("Center"): the fields become "Center X" and "Center Y". */
    label?: string;
    id?: string;
    width?: string;
    onchange?: (value: [number, number]) => void;
    /** With a lock: X and Y are linked and change in proportion. */
    linkable?: boolean;
    /** Con candado: empieza enlazado. */
    startLinked?: boolean;
    min?: number;
    /** Fractions of the box shown as percentages (0.5 reads 50 %); the value stays a fraction. */
    percent?: boolean;
  }
  let { value = $bindable(), step = 0.01, label = 'Point', id, width = '64px', onchange, linkable = false, startLinked = false, min, percent = false }: Props = $props();
  // svelte-ignore state_referenced_locally
  let linked = $state(linkable && startLinked);

  const set = (i: 0 | 1, v: number) => {
    let next: [number, number] = i === 0 ? [v, value[1]] : [value[0], v];
    if (linked) next = proportional(value, i, v);
    value = next;
    onchange?.(next);
  };
</script>

<div class="sv-point">
  <NumberField {id} prefix="X" label={`${label} X`} value={value[0]} {step} {min} {width} {percent} onchange={(v) => set(0, v)} />
  <NumberField prefix="Y" label={`${label} Y`} value={value[1]} {step} {min} {width} {percent} onchange={(v) => set(1, v)} />
  {#if linkable}
    <IconButton icon={linked ? 'link' : 'unlink'} label={linked ? t('Unlink {name} X and Y', { name: label }) : t('Link {name} X and Y (keep proportion)', { name: label })} active={linked} onclick={() => (linked = !linked)} />
  {/if}
</div>

<style>
  /* X and Y one field: they share the border between them, which is the line that parts them. */
  .sv-point { display: flex; align-items: center; }
  .sv-point :global(.sv-field + .sv-field) { margin-left: -1px; }
  .sv-point :global(.sv-field:hover), .sv-point :global(.sv-field[data-state]) { position: relative; z-index: 1; }
  .sv-point :global(.sv-icon-button) { width: 20px; height: 20px; margin-left: var(--sv-space-4); }
</style>
