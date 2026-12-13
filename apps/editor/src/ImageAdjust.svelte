<script lang="ts">
  // Apply for an image's adjustments (Filters › Image adjustments in its stack): first a warning (it can't be
  // changed afterwards), then the pictures baked and those effects taken away. Shown only while it has some on.
  import type { ObjectNode } from '@svertik/engine';
  import { Button, Section, t } from '@svertik/ui';
  import InfoTip from './InfoTip.svelte';
  import type { Editor } from './editor.svelte';

  let { editor, node }: { editor: Editor; node: ObjectNode } = $props();

  const count = $derived(editor.adjustmentsOf(node).length);
  let confirming = $state(false), working = $state(false), problem = $state('');
  async function apply() {
    working = true;
    problem = (await editor.applyAdjust(node.id)) ?? '';
    working = false;
    confirming = false;
  }
</script>

{#if count}
<Section title={t('Adjust')}>
  {#snippet action()}<div class="section-actions">{#if editor.showInfo}<InfoTip text={t('Writes the image adjustments of the stack (Brightness, Saturation…) into the picture and takes them away.')} />{/if}</div>{/snippet}
  {#if confirming}
    <p class="notice">{t('Apply writes these adjustments into the picture\'s pixels and removes them: they can no longer be changed (only Undo brings them back). Formulas count with their value now.')}</p>
    <div class="choices">
      <Button label={working ? t('Applying…') : t('Apply')} disabled={working} onclick={apply} />
      <Button label={t('Cancel')} disabled={working} onclick={() => (confirming = false)} />
    </div>
  {:else}
    <div class="choices"><Button label={t('Apply')} title={t('Write the adjustments into the picture')} onclick={() => { problem = ''; confirming = true; }} /></div>
  {/if}
  {#if problem}<p class="notice">{problem}</p>{/if}
</Section>
{/if}

<style>
  .section-actions { display: flex; align-items: center; gap: var(--sv-space-2); }
  .choices { display: flex; flex-wrap: wrap; gap: var(--sv-space-4); padding: 0 var(--sv-space-8) var(--sv-space-8); }
  .notice { margin: 0; padding: 0 var(--sv-space-8) var(--sv-space-8); font-size: var(--sv-font-size-10); color: var(--sv-text-secondary); }
</style>
