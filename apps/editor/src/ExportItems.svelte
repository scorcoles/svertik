<script lang="ts">
  // The export formats, as items of the svertik menu's Export submenu (the only place to export from). Each one
  // says what it keeps; Share link stays in the menu itself.
  import { t } from '@svertik/ui';
  import { DropdownMenu } from 'bits-ui';
  import { Icon, type IconName } from '@svertik/ui';
  import type { Editor } from './editor.svelte';

  interface Props {
    editor: Editor;
    onexportsvg: () => void;
    onexportpng: () => void;
    onexportmp4: () => void;
    onexportanimsvg: () => void;
    onexportlottie: () => void;
    onexportweb: () => void;
    oncopyjson: () => void;
  }
  let { editor, onexportsvg, onexportpng, onexportmp4, onexportanimsvg, onexportlottie, onexportweb, oncopyjson }: Props = $props();
  const hidden = $derived(editor.layers.filter((l) => l.visible === false).map((l) => l.name));

  type Item = { label: string; icon: IconName; hint: string; run: () => void } | 'sep';
  const items: Item[] = $derived([
    { label: t('SVG'), icon: 'export', hint: t('Vector, the current frame'), run: onexportsvg },
    { label: t('PNG…'), icon: 'image', hint: t('Pixels at 1×, 2× or 4×, the current frame'), run: onexportpng },
    { label: t('MP4'), icon: 'play', hint: editor.animation?.infinite ? t('Video of the length you choose, on the canvas colour') : t('Video of one cycle, on the canvas colour'), run: onexportmp4 },
    { label: t('Animated SVG'), icon: 'wave', hint: t('One .svg that plays by itself, no JavaScript'), run: onexportanimsvg },
    { label: t('Lottie (.json)'), icon: 'timeline', hint: t('For Lottie players; lists what does not fit'), run: onexportlottie },
    { label: t('Web (.zip)'), icon: 'pack', hint: t('A folder for any web server: the scene plays in a page, with sound'), run: onexportweb },
    'sep',
    { label: t('Copy JSON'), icon: 'object', hint: t('The scene, to paste into code or a file'), run: oncopyjson },
  ]);
</script>

{#if hidden.length}
  <!-- Hidden layers stay in the project file but are left out of every export. -->
  <p class="layers-note">{hidden.length === 1 ? t('Layer “{name}” is hidden: it is left out of SVG, PNG, video and Lottie (the JSON keeps it).', { name: hidden[0]! }) : t('{count} hidden layers are left out of SVG, PNG, video and Lottie (the JSON keeps them).', { count: hidden.length })}</p>
{/if}
{#each items as it, i (i)}
  {#if it === 'sep'}
    <DropdownMenu.Separator class="sv-menu-sep" />
  {:else}
    <DropdownMenu.Item class="sv-menu-item sv-export-item" onSelect={it.run}>
      <Icon name={it.icon} />
      <span class="label">{it.label}{#if editor.showInfo}<span class="hint">{it.hint}</span>{/if}</span>
    </DropdownMenu.Item>
  {/if}
{/each}

<style>
  .label { flex: 1; display: flex; flex-direction: column; }
  .layers-note { margin: 0; padding: var(--sv-space-6) var(--sv-space-8); color: var(--sv-text-secondary); font-size: var(--sv-font-size-10); }
  :global(.sv-export-menu) { min-width: 280px; }
  :global(.sv-export-item.sv-menu-item) { height: auto; min-height: 24px; padding-block: var(--sv-space-4); }
  .hint { color: var(--sv-text-secondary); font-size: var(--sv-font-size-10); }
</style>
