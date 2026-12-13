<script lang="ts">
  // An image's own adjustments (Brightness, Contrast, Saturation…), added from Filters › Image adjustments: one row
  // each, which can be taken away, and Apply. Shown only while it has some. They apply in the order they were added.
  import { ADJUSTMENTS, ADJUSTMENT_EXTRAS, ADJUSTMENT_NAMES, type ObjectNode, type ParamSpec } from '@svertik/engine';
  import { Button, IconButton, ParamList, Section, t } from '@svertik/ui';
  import InfoTip from './InfoTip.svelte';
  import type { Editor } from './editor.svelte';

  let { editor, node }: { editor: Editor; node: ObjectNode } = $props();

  const specs = ADJUSTMENTS as Record<string, ParamSpec>;
  const values = $derived((node.adjust ?? {}) as Record<string, unknown>);
  const present = $derived(Object.keys(values).filter((name) => name in specs));
  // Apply: first a warning (it can't be changed afterwards), then the pictures baked.
  let confirming = $state(false), working = $state(false), problem = $state('');
  async function apply() {
    working = true;
    problem = (await editor.applyAdjust(node.id)) ?? '';
    working = false;
    confirming = false;
  }

  const set = (next: Record<string, unknown>) => editor.setAdjust(node.id, next);
  // An adjustment with its companions (Colorize and its colour): added, shown and removed together.
  const nameOf = (name: string) => ADJUSTMENT_NAMES[name] ?? specs[name]!.label ?? name;
  const extras = (name: string) => Object.entries(ADJUSTMENT_EXTRAS[name] ?? {});
  function remove(name: string) {
    const gone = new Set([name, ...extras(name).map(([key]) => key)]);
    set(Object.fromEntries(Object.entries(values).filter(([key]) => !gone.has(key))));
  }
</script>

{#if present.length}
<Section title={t('Adjust')}>
  {#snippet action()}<div class="section-actions">{#if editor.showInfo}<InfoTip text={t('Colour corrections of the picture itself, before its effects, in the order they were added. Cheap on the GPU and in SVG.')} />{/if}</div>{/snippet}
  {#each present as name (name)}
    <div class="row">
      <div class="param"><ParamList params={[[name, specs[name]!], ...extras(name)]} {values} swatches={editor.docColors} onchange={(key, value) => set({ ...values, [key]: value })} /></div>
      <IconButton icon="close" label={t('Remove {name}', { name: t(nameOf(name)) })} onclick={() => remove(name)} />
    </div>
  {/each}
  {#if present.length}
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
  {/if}
</Section>
{/if}

<style>
  .section-actions { display: flex; align-items: center; gap: var(--sv-space-2); }
  .choices { display: flex; flex-wrap: wrap; gap: var(--sv-space-4); padding: 0 var(--sv-space-8) var(--sv-space-8); }
  .row { display: flex; align-items: center; gap: var(--sv-space-2); padding-right: var(--sv-space-4); }
  .param { flex: 1 1 auto; min-width: 0; }
  .choices:not(:first-child) { padding-top: var(--sv-space-8); }
  .notice { margin: 0; padding: var(--sv-space-8) var(--sv-space-8) 0; font-size: var(--sv-font-size-10); color: var(--sv-text-secondary); }
</style>
