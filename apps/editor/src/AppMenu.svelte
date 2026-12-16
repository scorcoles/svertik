<script lang="ts">
  // The «svertik» menu: new, open, save, fork, export, share, the demos, the view options and the language. The only place to export from.
  import { DropdownMenu } from 'bits-ui';
  import DemoItems from './DemoItems.svelte';
  import ViewItems from './ViewItems.svelte';
  import ExportItems from './ExportItems.svelte';
  import { Icon, t, type IconName } from '@svertik/ui';
  import { chooseLocale, locale, LOCALES } from './i18n';
  import { ago, type Recent } from './recents';
  import { effectCount, type Editor } from './editor.svelte';
  import { version } from '../package.json';
  import { build } from './build-info';
  import type { DemoName } from './demo-catalog';

  interface Props {
    editor: Editor;
    onnew: () => void;
    onopen: () => void;
    onsave: () => void;
    onsaveas?: () => void;
    onshare: () => void;
    ontour: () => void;
    ondemo: (which: DemoName) => void;
    /** Opens a recent scene (after asking about unsaved changes). */
    onrecent: (recent: Recent) => void;
    onexportsvg: () => void;
    onexportpng: () => void;
    onexportmp4: () => void;
    onexportanimsvg: () => void;
    onexportlottie: () => void;
    onexportweb: () => void;
    oncopyjson: () => void;
  }
  let { editor, onnew, onopen, onsave, onsaveas, onshare, ontour, ondemo, onrecent, onexportsvg, onexportpng, onexportmp4, onexportanimsvg, onexportlottie, onexportweb, oncopyjson }: Props = $props();
  // The recent scenes, read when the menu opens (other tabs may have written since); not the one open here.
  let recents = $state<Recent[]>([]);
  async function refresh(open: boolean) {
    if (!open) return;
    try {
      recents = (await editor.recents.list()).filter((r) => r.id !== editor.recentId || !editor.scene).slice(0, 8);
    } catch {
      recents = [];
    }
  }
  /** The scene with a ready prompt, for any AI agent; pasting its answer back into the editor applies it. */
  async function copyForAgent() {
    const text = editor.agentPrompt();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      editor.notice = t('Copied for an AI agent: paste it there, write your request at the end, and paste its answer back here.');
    } catch {
      editor.notice = t('Could not copy to the clipboard.');
    }
  }
  type Item = { label: string; icon: IconName; key?: string; run: () => void; needs?: boolean } | 'sep' | 'export';
  const items: Item[] = $derived([
    { label: t('New scene'), icon: 'plus', run: onnew, needs: true },
    { label: t('Open project or import SVG…'), icon: 'import', key: '⌘O', run: onopen },
    { label: t('Save project'), icon: 'save', key: '⌘S', run: onsave, needs: true },
    ...(onsaveas ? [{ label: t('Save as…'), icon: 'save' as const, key: '⇧⌘S', run: onsaveas, needs: true }] : []),
    { label: t('Fork in a new tab'), icon: 'copy', run: () => void editor.forkInNewTab(), needs: true },
    'export',
    { label: t('Share link'), icon: 'share', run: onshare, needs: true },
    { label: t('Copy for AI agent'), icon: 'copy', run: copyForAgent, needs: true },
    'sep',
    { label: t('Take the tour'), icon: 'marker', run: ontour },
    { label: t('Keyboard shortcuts'), icon: 'settings', key: '?', run: () => (editor.showShortcuts = true) },
  ]);
</script>

<DropdownMenu.Root onOpenChange={refresh}>
  <DropdownMenu.Trigger class="sv-app-trigger" aria-label={t('svertik menu')}>
    <span>svertik<span class="wordmark-suffix" aria-hidden="true">_</span></span><span class="caret" aria-hidden="true">▾</span>
  </DropdownMenu.Trigger>
  <DropdownMenu.Portal>
    <DropdownMenu.Content class="sv-menu" align="start" sideOffset={6}>
      {#each items as it, i (i)}
        {#if it === 'sep'}
          <DropdownMenu.Separator class="sv-menu-sep" />
        {:else if it === 'export'}
          <!-- Export, right after saving: every format, and the JSON. -->
          <DropdownMenu.Sub>
            <DropdownMenu.SubTrigger class="sv-menu-item sv-export-trigger" disabled={!editor.scene}>
              <Icon name="export" />
              <span class="label">{t('Export')}</span>
              <span class="key" aria-hidden="true">▸</span>
            </DropdownMenu.SubTrigger>
            <DropdownMenu.SubContent class="sv-menu sv-export-menu" side="right" align="start" sideOffset={4} collisionPadding={8}>
              <ExportItems {editor} {onexportsvg} {onexportpng} {onexportmp4} {onexportanimsvg} {onexportlottie} {onexportweb} {oncopyjson} />
            </DropdownMenu.SubContent>
          </DropdownMenu.Sub>
        {:else}
          <DropdownMenu.Item class="sv-menu-item" disabled={it.needs && !editor.scene} onSelect={it.run}>
            <Icon name={it.icon} />
            <span class="label">{it.label}</span>
            {#if it.key}<span class="key">{it.key}</span>{/if}
          </DropdownMenu.Item>
        {/if}
      {/each}
      <DropdownMenu.Separator class="sv-menu-sep" />
      <DropdownMenu.Sub>
        <DropdownMenu.SubTrigger class="sv-menu-item" disabled={!recents.length}>
          <Icon name="stopwatch" />
          <span class="label">{t('Open recent')}</span>
          <span class="key" aria-hidden="true">▸</span>
        </DropdownMenu.SubTrigger>
        <DropdownMenu.SubContent class="sv-menu sv-recent-menu" side="right" align="start" sideOffset={4} collisionPadding={8}>
          {#each recents as recent (recent.id)}
            <!-- One line each: the name ends in "…" if it doesn't fit; when and whether it is saved, in a column. -->
            <DropdownMenu.Item class="sv-menu-item sv-recent-item" title={recent.name} onSelect={() => onrecent(recent)}>
              <span class="recent-name">{recent.name}</span>
              <span class="recent-when">{ago(recent.updated)}</span>
              <span class="recent-saved">{recent.saved ? '' : t('unsaved')}</span>
            </DropdownMenu.Item>
          {/each}
        </DropdownMenu.SubContent>
      </DropdownMenu.Sub>
      <DropdownMenu.Sub>
        <DropdownMenu.SubTrigger class="sv-menu-item">
          <Icon name="play" />
          <span class="label">{t('Demos')}</span>
          <span class="key" aria-hidden="true">▸</span>
        </DropdownMenu.SubTrigger>
        <DropdownMenu.SubContent class="sv-menu sv-demos" side="right" align="start" sideOffset={4}>
          <DemoItems {ondemo} />
        </DropdownMenu.SubContent>
      </DropdownMenu.Sub>
      <!-- Workspace and canvas view options (never exported), ticked without closing the menu. -->
      <DropdownMenu.Sub>
        <DropdownMenu.SubTrigger class="sv-menu-item">
          <Icon name="eye" />
          <span class="label">{t('View')}</span>
          <span class="key" aria-hidden="true">▸</span>
        </DropdownMenu.SubTrigger>
        <DropdownMenu.SubContent class="sv-menu sv-view-menu" style="--sv-menu-width: 280px" side="right" align="start" sideOffset={4} collisionPadding={8}>
          <ViewItems {editor} />
        </DropdownMenu.SubContent>
      </DropdownMenu.Sub>
      <!-- Each language by its own name, so anyone can find theirs. Choosing one reloads in it. -->
      <DropdownMenu.Sub>
        <DropdownMenu.SubTrigger class="sv-menu-item">
          <Icon name="text" />
          <span class="label">{t('Language')}</span>
          <span class="key">{LOCALES.find((l) => l.value === locale)?.label} ▸</span>
        </DropdownMenu.SubTrigger>
        <DropdownMenu.SubContent class="sv-menu" side="right" align="start" sideOffset={4}>
          {#each LOCALES as option (option.value)}
            <DropdownMenu.Item class="sv-menu-item" lang={option.value} onSelect={() => chooseLocale(option.value)}>
              <span class="label">{option.label}</span>
              {#if option.value === locale}<span class="key" aria-label={t('Current')}>✓</span>{/if}
            </DropdownMenu.Item>
          {/each}
        </DropdownMenu.SubContent>
      </DropdownMenu.Sub>
      <DropdownMenu.Separator class="sv-menu-sep" />
      <!-- The source of this very build (the commit it was built from), with its licence (GPL-3.0-only). -->
      <DropdownMenu.Item class="sv-menu-item" onSelect={() => window.open(build.source, '_blank', 'noopener')}>
        <Icon name="link" />
        <span class="label">{t('Source code and licence')}</span>
      </DropdownMenu.Item>
      <DropdownMenu.Separator class="sv-menu-sep" />
      <!-- Information, not an action: the version and how many modifiers there are (not counting Experimental ones),
           and the legal notice the GPL asks of an interactive program (copyright, licence, no warranty). -->
      <div class="about">{t('svertik {version} alpha · {count} modifiers', { version, count: effectCount })}</div>
      <div class="about">{t('© 2026 VERTIK · GPL-3.0-only, without warranty')}</div>
    </DropdownMenu.Content>
  </DropdownMenu.Portal>
</DropdownMenu.Root>

<style>
  :global(.sv-app-trigger) {
    display: flex;
    align-items: center;
    gap: var(--sv-space-4);
    height: 24px;
    padding: 0 var(--sv-space-4);
    font: inherit;
    font-size: var(--sv-font-size-12);
    font-weight: var(--sv-font-weight-bold);
    color: var(--sv-text-primary);
    background: none;
    border: 0;
    cursor: pointer;
  }
  :global(.sv-app-trigger:hover) { background: var(--sv-surface-hover); }
  :global(.sv-app-trigger[data-state='open']) { background: var(--sv-accent-selection); color: var(--sv-accent-text); }
  :global([data-sv-theme='light'] .sv-app-trigger[data-state='open']) { color: #000; }
  :global([data-sv-theme='light'] .sv-app-trigger[data-state='open']) .wordmark-suffix { color: #000; }
  /* The same turquoise as the buttons (accent-text is darker in the light theme). */
  .wordmark-suffix { color: var(--sv-accent-fill); }
  .caret { color: var(--sv-text-muted); font-size: var(--sv-font-size-10); font-weight: normal; }
  .label { flex: 1; }
  .key { margin-left: var(--sv-space-16); color: var(--sv-text-secondary); font-size: var(--sv-font-size-10); }
  :global(.sv-app-trigger + * .sv-menu), :global(.sv-menu:has(.key)) { min-width: 300px; }
  :global(.sv-menu-sep) { height: 1px; margin: var(--sv-space-4) 0; background: var(--sv-rule-default); }
  :global(.sv-menu-item[data-disabled]) { opacity: 0.35; }
  /* Recent scenes: the name, when, and "unsaved", in three aligned columns. */
  :global(.sv-recent-menu) { width: 400px; max-width: calc(100vw - 16px); }
  :global(.sv-recent-item.sv-menu-item) { display: grid; grid-template-columns: minmax(0, 1fr) 12ch 11ch; gap: var(--sv-space-12); align-items: center; }
  .recent-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .recent-when, .recent-saved { color: var(--sv-text-secondary); font-size: var(--sv-font-size-10); white-space: nowrap; }
  .recent-when { text-align: right; }
  .about { padding: var(--sv-space-4) var(--sv-space-8); color: var(--sv-text-muted); font-size: var(--sv-font-size-10); white-space: nowrap; cursor: default; user-select: text; }
</style>
