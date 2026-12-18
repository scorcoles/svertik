<script lang="ts">
  import { t } from '@svertik/ui';
  import { DropdownMenu } from 'bits-ui';
  import type { Editor } from './editor.svelte';

  // Canvas view options (never exported), the content of svertik → View: checkboxes that stay open as they
  // are ticked. Inside a DropdownMenu (its submenu).
  let { editor }: { editor: Editor } = $props();

  type Key = 'lightTheme' | 'showOriginal' | 'showWire' | 'onionSkin' | 'motionPath' | 'showBounds' | 'hideOutside' | 'showGrid' | 'showRulers' | 'showGuides' | 'smartGuides' | 'animationDisabled' | 'showInfo' | 'showPresets' | 'showLayers';
  const groups: { heading: string; options: { key: Key; label: string; hint?: string }[] }[] = [
    { heading: t('Document'), options: [
      { key: 'showBounds', label: t('Bounds'), hint: t('Document edge: what exports and plays') },
      { key: 'hideOutside', label: t('Hide outside'), hint: t('Clip artwork to the document bounds') },
    ] },
    { heading: t('Animation'), options: [
      { key: 'onionSkin', label: t('Onion skin'), hint: t('Frames before (blue) and after (green)') },
      { key: 'motionPath', label: t('Motion path'), hint: t('The selected object’s trajectory; drag its keys') },
      { key: 'animationDisabled', label: t('Disable animation'), hint: t('Freeze scene time and hide the timeline') },
    ] },
    { heading: t('Workspace'), options: [
      { key: 'lightTheme', label: t('Light theme'), hint: t('Use a light interface; remembered in this browser') },
      { key: 'showGrid', label: t('Grid'), hint: t('Square grid; its step follows the zoom') },
      { key: 'showRulers', label: t('Rulers'), hint: t('Drag out of them to add a guide') },
      { key: 'showGuides', label: t('Guides'), hint: t('Lines from the rulers, saved in the scene') },
      { key: 'smartGuides', label: t('Smart guides'), hint: t('Snap to edges, centers and the document') },
      { key: 'showInfo', label: t('Show info'), hint: t('Show help and descriptions in the panels') },
      { key: 'showPresets', label: t('Show presets'), hint: t('Preset thumbnails above an effect’s parameters') },
      { key: 'showLayers', label: t('Layers panel'), hint: t('Below the properties; its × closes it') },
    ] },
  ];
</script>
{#each groups as group, i (group.heading)}
  {#if i > 0}<DropdownMenu.Separator class="sv-menu-rule" />{/if}
  <DropdownMenu.Group>
    <DropdownMenu.GroupHeading class="sv-menu-heading">{group.heading}</DropdownMenu.GroupHeading>
    {#each group.options as o (o.key)}
      <DropdownMenu.CheckboxItem class="sv-menu-item" closeOnSelect={false} checked={editor[o.key]} onCheckedChange={(v) => (editor[o.key] = v)}>
        {#snippet children({ checked })}
          <span class="box" data-checked={checked || undefined} aria-hidden="true">
            {#if checked}<svg viewBox="0 0 10 10"><path d="M2 5.2 4.2 7.4 8 2.8" /></svg>{/if}
          </span>
          <span class="text">{o.label}{#if editor.showInfo && o.hint}<span class="hint">{o.hint}</span>{/if}</span>
        {/snippet}
      </DropdownMenu.CheckboxItem>
    {/each}
  </DropdownMenu.Group>
{/each}
<DropdownMenu.Separator class="sv-menu-rule" />
<DropdownMenu.Group>
  <DropdownMenu.GroupHeading class="sv-menu-heading">{t('Effects')}</DropdownMenu.GroupHeading>
  <DropdownMenu.CheckboxItem class="sv-menu-item" closeOnSelect={false} disabled={editor.commandInEffectsSlot} checked={editor.showEffectMenus && !editor.commandInEffectsSlot} onCheckedChange={(v) => (editor.showEffectMenus = v)}>
    {#snippet children({ checked })}
      <span class="box" data-checked={checked || undefined} aria-hidden="true">
        {#if checked}<svg viewBox="0 0 10 10"><path d="M2 5.2 4.2 7.4 8 2.8" /></svg>{/if}
      </span>
      <span class="text">{t('Effect menus')}{#if editor.showInfo}<span class="hint">{t('Top bar menus; all are also in /')}</span>{/if}</span>
    {/snippet}
  </DropdownMenu.CheckboxItem>
  <DropdownMenu.CheckboxItem class="sv-menu-item" closeOnSelect={false} checked={editor.showGL} onCheckedChange={(v) => (editor.showGL = v)}>
    {#snippet children({ checked })}
      <span class="box" data-checked={checked || undefined} aria-hidden="true">
        {#if checked}<svg viewBox="0 0 10 10"><path d="M2 5.2 4.2 7.4 8 2.8" /></svg>{/if}
      </span>
      <span class="text">{t('GL effects')}{#if editor.showInfo}<span class="hint">{t('Texture, Relief, Marble, Sand, Cloth, Flow, Pixel Sorting, Feedback: painted only by the GPU (svertikGL)')}</span>{/if}</span>
    {/snippet}
  </DropdownMenu.CheckboxItem>
  <DropdownMenu.CheckboxItem class="sv-menu-item" closeOnSelect={false} checked={editor.show3D} onCheckedChange={(v) => (editor.show3D = v)}>
    {#snippet children({ checked })}
      <span class="box" data-checked={checked || undefined} aria-hidden="true">
        {#if checked}<svg viewBox="0 0 10 10"><path d="M2 5.2 4.2 7.4 8 2.8" /></svg>{/if}
      </span>
      <span class="text">{t('3D effects')}{#if editor.showInfo}<span class="hint">{t('Extrude, Revolve and Polyhedron: solids of any drawing, lit by the document light')}</span>{/if}</span>
    {/snippet}
  </DropdownMenu.CheckboxItem>
  <DropdownMenu.CheckboxItem class="sv-menu-item" closeOnSelect={false} checked={editor.showSolids} onCheckedChange={(v) => (editor.showSolids = v)}>
    {#snippet children({ checked })}
      <span class="box" data-checked={checked || undefined} aria-hidden="true">
        {#if checked}<svg viewBox="0 0 10 10"><path d="M2 5.2 4.2 7.4 8 2.8" /></svg>{/if}
      </span>
      <span class="text">{t('3D primitives')}{#if editor.showInfo}<span class="hint">{t('A column beside the tools: sphere, cube, cylinder… each a shape with its 3D effect, all editable')}</span>{/if}</span>
    {/snippet}
  </DropdownMenu.CheckboxItem>
  <DropdownMenu.CheckboxItem class="sv-menu-item" closeOnSelect={false} checked={editor.showExperimental} onCheckedChange={(v) => (editor.showExperimental = v)}>
    {#snippet children({ checked })}
      <span class="box" data-checked={checked || undefined} aria-hidden="true">
        {#if checked}<svg viewBox="0 0 10 10"><path d="M2 5.2 4.2 7.4 8 2.8" /></svg>{/if}
      </span>
      <span class="text">{t('Experimental effects')}{#if editor.showInfo}<span class="hint">{t('Rope, Bones, Reaction, Spirograph: still being tried, they can be slow or odd')}</span>{/if}</span>
    {/snippet}
  </DropdownMenu.CheckboxItem>
</DropdownMenu.Group>

<style>
  /* Each option says what it does in a second line (tooltips were not enough). */
  :global(.sv-view-menu .sv-menu-item) { height: auto; min-height: 24px; padding-block: var(--sv-space-4); }
  .text { display: flex; flex-direction: column; }
  .hint { color: var(--sv-text-secondary); font-size: var(--sv-font-size-10); }
  .box {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 12px;
    height: 12px;
    border: var(--sv-border-1) solid var(--sv-rule-strong);
  }
  .box[data-checked] { border-color: var(--sv-accent-fill); }
  :global([data-sv-theme='light']) .box[data-checked] { background: var(--sv-accent-fill); border-color: #256f60; }
  :global([data-sv-theme='light']) .box[data-checked] svg { stroke: #000; }
  .box svg { width: 10px; height: 10px; fill: none; stroke: var(--sv-accent-text); stroke-width: 1.5; stroke-linecap: square; }
</style>
