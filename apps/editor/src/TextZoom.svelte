<script lang="ts">
  import { IconButton, t } from '@svertik/ui';
  interface Props { value: number; onchange: (value: number) => void }
  let { value, onchange }: Props = $props();
</script>

<!-- As the timeline's zoom: minus, the figure (a click puts it back at 100 %) and plus. -->
<div class="zoom" role="group" aria-label={t('Text size')}>
  <IconButton icon="minus" label={t('Decrease text size')} disabled={value <= 80} onclick={() => onchange(value - 10)} />
  <button class="value" type="button" aria-label={t('Reset text size to 100 percent')} title={t('Reset text size')} onclick={() => onchange(100)}>{value}%</button>
  <IconButton icon="plus" label={t('Increase text size')} disabled={value >= 180} onclick={() => onchange(value + 10)} />
</div>

<style>
  .zoom { display: inline-flex; flex: none; align-items: center; gap: 2px; }
  .value { min-width: 38px; height: 24px; padding: 0; font: inherit; font-size: var(--sv-font-size-10); font-variant-numeric: tabular-nums; text-align: center; color: var(--sv-text-muted); background: none; border: 0; cursor: pointer; }
  .value:hover { color: var(--sv-text-primary); }
</style>
