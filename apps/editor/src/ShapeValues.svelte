<script lang="ts">
  import { t } from '@svertik/ui';
  // Shape, inside Each, Field, Range or Stagger: other values for the shape's own parameters, each with the control
  // it has on the object (its field, slider and limits). A formula (ƒx) reads element.*, the copy being built.
  import { IconButton, ParamControl, Section, Select } from '@svertik/ui';
  import { isNumericExpression, type ParamSchema } from '@svertik/engine';
  import { shapeValueParams, shapeValueStart } from './shape-values';
  import InfoTip from './InfoTip.svelte';

  interface Props {
    each: Record<string, unknown>;
    /** The shape's parameters (the numeric ones are offered). */
    schema: ParamSchema;
    values: Record<string, unknown>;
    /** Why it would not apply here (outside what holds it, or not on a shape object); nothing when it does. */
    problem?: string;
    showInfo?: boolean;
    onchange: (each: Record<string, unknown>) => void;
  }
  let { each, schema, values, problem, showInfo = true, onchange }: Props = $props();

  const numeric = $derived(shapeValueParams(schema));
  const free = $derived(numeric.filter((o) => !Object.hasOwn(each, o.value)));
  // The Add menu is an action: it starts empty again after each one.
  let adds = $state(0);

  function add(key: string) {
    if (key) onchange({ ...each, [key]: shapeValueStart(schema[key], values[key]) });
    adds++;
  }
  function remove(key: string) {
    const next = { ...each };
    delete next[key];
    onchange(next);
  }
</script>

<Section title={t('Per copy')}>
  {#snippet action()}{#if showInfo}<InfoTip text="Values for this shape's own parameters, copy by copy. In Field, Range and Stagger each copy goes as far towards them as its weight. Formulas (ƒx) read element.index, element.count, element.row, element.column, element.u and element.v (0–1 across the grid), element.distance (0 at the centre, 1 at the furthest copy) and element.random." />{/if}{/snippet}
  {#if problem}<p class="note">{problem}</p>{/if}
  {#each Object.entries(each) as [key, value] (key)}
    {@const spec = schema[key]}
    <div class="row">
      {#if spec}
        <ParamControl name={key} {spec} value={typeof value === 'number' || isNumericExpression(value) ? value : shapeValueStart(spec, values[key])} onchange={(next) => onchange({ ...each, [key]: next })} />
      {:else}
        <p class="note">{key}</p>
      {/if}
      <span class="remove"><IconButton icon="trash" label={t('Remove {name} per copy', { name: spec?.label ?? key })} onclick={() => remove(key)} /></span>
    </div>
  {/each}
  {#if free.length}
    <div class="add">
      {#key adds}<Select value="" options={[{ value: '', label: t('Add a parameter…') }, ...free]} label={t('Add a per-copy value')} width="100%" onchange={add} />{/key}
    </div>
  {/if}
</Section>

<style>
  .note { margin: 0; padding: var(--sv-space-4) var(--sv-space-12); color: var(--sv-text-secondary); }
  /* The control as on the object, with room for the bin at its right. */
  .row { position: relative; }
  .row > :global(.sv-param .control) { margin-right: 24px; }
  .remove { position: absolute; top: 50%; right: 8px; translate: 0 -50%; display: flex; }
  .add { padding: var(--sv-space-4) var(--sv-space-12) var(--sv-space-6); }
</style>
