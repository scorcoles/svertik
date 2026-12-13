<script lang="ts">
  import { t } from '@svertik/ui';
  import { autonomousGenerators } from '@svertik/engine';
  import { DropdownMenu } from 'bits-ui';
  import { Icon, type IconName } from '@svertik/ui';
  import { registry, type Editor } from './editor.svelte';

  interface Props {
    editor: Editor;
    label: string;
    icon: IconName;
    types: string[];
    /** Icon only, for the vertical rail: the name goes in the tooltip and the menu opens to the right. */
    compact?: boolean;
  }
  let { editor, label, icon, types, compact = false }: Props = $props();
  // Image adjustments (Filters) go after the other effects, under their own heading: only for pictures.
  const adjusting = (type: string) => registry.get(type)?.family === 'adjust';
  const plain = $derived(types.filter((type) => !adjusting(type)));
  const adjustments = $derived(types.filter(adjusting));
</script>

<DropdownMenu.Root>
  <DropdownMenu.Trigger
    class="sv-group-trigger{compact ? ' is-compact' : ''}"
    disabled={!editor.scene}
    title={compact ? label : undefined}
    aria-label={compact ? label : undefined}
  >
    <Icon name={icon} />
    {#if !compact}{label} <span class="caret" aria-hidden="true">▾</span>{/if}
  </DropdownMenu.Trigger>
  <DropdownMenu.Portal>
    <DropdownMenu.Content
      class="sv-menu sv-effect-menu"
      align="start"
      side={compact ? 'right' : 'bottom'}
      sideOffset={compact ? 6 : 4}
      avoidCollisions={true}
      collisionPadding={8}
    >
      {#each plain as type (type)}
        {@const source = autonomousGenerators.find((item) => item.type === type)}
        <DropdownMenu.Item class="sv-menu-item" disabled={!source && !editor.canAdd(type)} title={!source && !editor.canAdd(type) ? t('Not available for raster images') : undefined} onSelect={() => source ? editor.addShape(type) : editor.add(type)}>
          <Icon name={type as IconName} />
          <span class="effect-name">{source?.label ?? registry.get(type)?.label}</span>
        </DropdownMenu.Item>
      {/each}
      {#if adjustments.length}
        <div class="sv-menu-rule" role="separator"></div>
        <div class="sv-menu-heading">{t('Image adjustments')}</div>
        {#each adjustments as type (type)}
          <DropdownMenu.Item class="sv-menu-item" disabled={!editor.canAdd(type)} title={!editor.canAdd(type) ? t('Only for images') : undefined} onSelect={() => editor.add(type)}>
            <Icon name={type as IconName} />
            <span class="effect-name">{registry.get(type)?.label}</span>
          </DropdownMenu.Item>
        {/each}
      {/if}
    </DropdownMenu.Content>
  </DropdownMenu.Portal>
</DropdownMenu.Root>

<style>
  /* The trigger (.sv-group-trigger) and the menus are styled in menu.css. */
  :global(.sv-effect-menu) {
    box-sizing: border-box;
    width: 240px;
    max-width: min(240px, calc(100vw - 16px));
    max-height: min(var(--bits-dropdown-menu-content-available-height, calc(100dvh - 16px)), calc(100dvh - 16px));
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  :global(.sv-effect-menu .sv-menu-item) { height: auto; min-height: 24px; padding-block: var(--sv-space-4); }
  :global(.sv-effect-menu .sv-menu-item[data-disabled]) { opacity: 0.38; cursor: default; }
  .effect-name { min-width: 0; overflow-wrap: anywhere; line-height: 1.25; }
  .caret { color: var(--sv-text-muted); font-size: var(--sv-font-size-10); }
</style>
