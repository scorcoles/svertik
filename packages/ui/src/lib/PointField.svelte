<script lang="ts">
  import { t } from './i18n';
  import IconButton from './IconButton.svelte';
  import { proportionalAll } from './link';
  import NumberField from './NumberField.svelte';

  interface Props {
    /** Two values (X, Y) or three (X, Y, Z). */
    value: [number, number] | [number, number, number];
    step?: number;
    /** Accessible name of the point ("Center"): the fields become "Center X" and "Center Y". */
    label?: string;
    id?: string;
    width?: string;
    onchange?: (value: any) => void;
    /** With a lock: its values are linked and change in proportion. */
    linkable?: boolean;
    /** Con candado: empieza enlazado. */
    startLinked?: boolean;
    min?: number;
    /** Fractions of the box shown as percentages (0.5 reads 50 %); the value stays a fraction. */
    percent?: boolean;
    /** ƒx in each field: turns that axis into a formula. */
    onformula?: (axis: number) => void;
  }
  let { value = $bindable(), step = 0.01, label = 'Point', id, width = '64px', onchange, linkable = false, startLinked = false, min, percent = false, onformula }: Props = $props();
  // svelte-ignore state_referenced_locally
  let linked = $state(linkable && startLinked);

  const AXES = ['X', 'Y', 'Z'];
  const set = (i: number, v: number) => {
    const next = linked ? proportionalAll(value, i, v) : value.map((o, j) => (j === i ? v : o));
    value = next as typeof value;
    onchange?.(next);
  };

</script>

<div class="sv-point">
  {#each value as v, i (i)}
    <NumberField id={i === 0 ? id : undefined} prefix={AXES[i]} label={`${label} ${AXES[i]}`} value={v} {step} {min} {width} {percent} trailingAction={onformula && { label: t('Use an expression for {name}', { name: `${label} ${AXES[i]}` }), title: t('Use an expression with scene variables'), onclick: () => onformula(i) }} onchange={(next) => set(i, next)} />
  {/each}
  {#if linkable}
    <IconButton icon={linked ? 'link' : 'unlink'} label={value.length === 3 ? (linked ? t('Unlink {name} X, Y and Z', { name: label }) : t('Link {name} X, Y and Z (keep proportion)', { name: label })) : linked ? t('Unlink {name} X and Y', { name: label }) : t('Link {name} X and Y (keep proportion)', { name: label })} active={linked} onclick={() => (linked = !linked)} />
  {/if}
</div>

<style>
  /* X and Y one field: they share the border between them, which is the line that parts them. */
  .sv-point { display: flex; align-items: center; }
  .sv-point :global(.sv-field + .sv-field) { margin-left: -1px; }
  /* The one in use over its neighbour, or that one would cover its right edge. */
  .sv-point :global(.sv-field) { position: relative; }
  .sv-point :global(.sv-field:hover) { z-index: 1; }
  .sv-point :global(.sv-field:focus-within), .sv-point :global(.sv-field:not([data-state='idle'])) { z-index: 2; }
  .sv-point :global(.sv-icon-button) { width: 20px; height: 20px; margin-left: var(--sv-space-4); }
</style>
