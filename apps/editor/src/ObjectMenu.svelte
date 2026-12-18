<script lang="ts">
  import { BRUSH_TOOL } from './tool-keys';
  import { tick } from 'svelte';
  import { Icon, t, type IconName } from '@svertik/ui';
  import type { Editor } from './editor.svelte';

  /**
   * The objects' menu: a right click on an object (a row of the stack, or the canvas) opens it where it was
   * clicked. Its effects copied and pasted on others (the whole stack, with its keys), and the usual actions.
   * Arrows move through it, Enter picks, Escape or a click elsewhere closes it.
   */
  let { editor }: { editor: Editor } = $props();
  let menu = $state<HTMLDivElement | null>(null);
  let place = $state({ x: 0, y: 0 });

  const node = $derived(editor.activeNode);
  const many = $derived(editor.selectedNodes.length);
  const copied = $derived(editor.copiedEffects);
  /** `danger`: it destroys (Delete), shown in the error colour. */
  interface Entry { label: string; icon: IconName; key?: string; disabled?: boolean; danger?: boolean; run: () => void }
  const entries = $derived<(Entry | 'rule')[]>([
    { label: t('Copy effects'), icon: 'copy', disabled: !node?.stack.length, run: () => editor.copyEffects() },
    { label: copied ? t('Paste effects of {name}', { name: copied.from }) : t('Paste effects'), icon: 'paste', disabled: !copied, run: () => editor.pasteEffects() },
    { label: t('Replace effects'), icon: 'paste', disabled: !copied, run: () => editor.pasteEffects(true) },
    ...(BRUSH_TOOL ? [{ label: t('Use as brush'), icon: 'brush' as const, disabled: !node, run: () => editor.useAsBrush() }] : []),
    'rule',
    { label: t('Duplicate'), icon: 'copy', key: '⌘D', run: () => editor.duplicate() },
    { label: t('Group'), icon: 'group', key: '⌘G', disabled: many < 1, run: () => editor.group() },
    node?.kind === 'group' && node.pack
      ? { label: t('Unpack'), icon: 'pack', run: () => editor.unpack(node.id) }
      : { label: t('Pack'), icon: 'pack', disabled: many < 1 || node?.kind === 'camera' || node?.kind === 'effector' || (node?.kind === 'group' && (node.layer || !!node.composition)), run: () => editor.pack() },
    { label: many > 1 ? t('Delete {count} objects', { count: many }) : t('Delete'), icon: 'trash', key: '⌫', danger: true, run: () => editor.removeSelection() },
  ]);

  const items = () => [...(menu?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
  const close = () => (editor.objectMenu = null);

  // Opened: kept inside the window, the first item focused.
  $effect(() => {
    const at = editor.objectMenu;
    if (!at) return;
    place = { x: at.x, y: at.y };
    tick().then(() => {
      if (!menu) return;
      const r = menu.getBoundingClientRect();
      place = { x: Math.max(4, Math.min(at.x, innerWidth - r.width - 4)), y: Math.max(4, Math.min(at.y, innerHeight - r.height - 4)) };
      items()[0]?.focus();
    });
  });

  function keydown(e: KeyboardEvent) {
    const list = items(), i = list.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      list[(i + step + list.length) % list.length]?.focus();
    } else if (e.key === 'Tab') { e.preventDefault(); close(); }
  }
</script>

<svelte:window onpointerdown={(e) => { if (editor.objectMenu && !menu?.contains(e.target as Node)) close(); }} onblur={close} onresize={close} />

{#if editor.objectMenu}
  <!-- svelte-ignore a11y_interactive_supports_focus -->
  <div class="sv-menu object-menu" role="menu" tabindex="-1" aria-label={t('Object')} bind:this={menu} style:left="{place.x}px" style:top="{place.y}px" onkeydown={keydown} oncontextmenu={(e) => e.preventDefault()}>
    {#each entries as entry, i (i)}
      {#if entry === 'rule'}
        <div class="sv-menu-rule" role="separator"></div>
      {:else}
        <button type="button" class="sv-menu-item" role="menuitem" disabled={entry.disabled} data-disabled={entry.disabled || undefined} data-danger={entry.danger || undefined}
          onclick={() => { close(); entry.run(); }}>
          <Icon name={entry.icon} />
          <span class="label">{entry.label}</span>
          {#if entry.key}<span class="key">{entry.key}</span>{/if}
        </button>
      {/if}
    {/each}
  </div>
{/if}

<style>
  .object-menu { position: fixed; --sv-menu-width: 240px; }
  .object-menu button { width: 100%; border: 0; border-radius: 0; background: none; font: inherit; text-align: left; }
  .object-menu button:not(:disabled):hover, .object-menu button:focus-visible, .object-menu button:focus { background: var(--sv-surface-hover); }
  .object-menu button:not(:disabled):hover :global(.sv-icon), .object-menu button:focus :global(.sv-icon) { color: var(--sv-accent-text); }
  .label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .key { flex: none; color: var(--sv-text-muted); font-size: var(--sv-font-size-10); }
  /* What destroys reads apart at a glance. */
  .object-menu button[data-danger], .object-menu button[data-danger] :global(.sv-icon) { color: var(--sv-signal-error); }
  .object-menu button[data-danger]:not(:disabled):hover :global(.sv-icon), .object-menu button[data-danger]:focus :global(.sv-icon) { color: var(--sv-signal-error); }
</style>
