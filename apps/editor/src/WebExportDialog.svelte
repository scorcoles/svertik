<script lang="ts">
  import { t } from '@svertik/ui';
  // Before exporting the web folder: where it will be served. Chat apps and social sites want the preview image's
  // full address, which only the person knows; it can stay empty (then the image goes in with a relative address).
  import { AlertDialog } from 'bits-ui';
  import { Button } from '@svertik/ui';
  import { pageAddress } from './web-export';

  interface Props {
    address: string;
    onexport: (address: string) => void;
    oncancel: () => void;
  }
  let { address, onexport, oncancel }: Props = $props();
  let text = $state<string | null>(null);
  $effect.pre(() => { if (text === null) text = address; });
  const invalid = $derived(!!text?.trim() && !pageAddress(text));
  const go = () => { if (!invalid) onexport(text?.trim() ?? ''); };
</script>

<AlertDialog.Root open onOpenChange={(o) => !o && oncancel()}>
  <AlertDialog.Portal>
    <AlertDialog.Overlay class="sv-dialog-overlay" />
    <AlertDialog.Content class="sv-dialog">
      <AlertDialog.Title class="sv-dialog-title">{t('Export web (.zip)')}</AlertDialog.Title>
      <AlertDialog.Description class="sv-dialog-text">{t('A folder for any web server, with a preview image of the current frame for shared links. Chat apps and social sites need the page’s full address to show it.')}</AlertDialog.Description>
      <label class="field">
        <span class="sv-dialog-text label">{t('Page address (optional)')}</span>
        <input type="url" bind:value={text} placeholder="https://example.com/demos/scene/" spellcheck="false" autocomplete="url"
          aria-invalid={invalid} onkeydown={(e) => e.key === 'Enter' && go()} />
      </label>
      {#if invalid}<p class="sv-dialog-text error">{t('That is not a web address.')}</p>{/if}
      <div class="actions">
        <span class="spacer"></span>
        <AlertDialog.Cancel>
          {#snippet child({ props })}<Button {...props} label={t('Cancel')} />{/snippet}
        </AlertDialog.Cancel>
        <Button kind="primary" label={t('Export')} disabled={invalid} onclick={go} />
      </div>
    </AlertDialog.Content>
  </AlertDialog.Portal>
</AlertDialog.Root>

<style>
  .field { display: flex; flex-direction: column; gap: var(--sv-space-4); margin-bottom: var(--sv-space-8); }
  .label { margin: 0; }
  input { height: 24px; padding: 0 var(--sv-space-6); color: var(--sv-text-primary); background: var(--sv-surface-field); border: var(--sv-border-1) solid var(--sv-rule-default); font: inherit; }
  input:hover { border-color: var(--sv-rule-strong); }
  input:focus { border-color: var(--sv-accent-fill); outline: none; }
  input[aria-invalid='true'] { border-color: var(--sv-signal-error); }
  .error { margin: 0 0 var(--sv-space-8); color: var(--sv-signal-error); }
  .actions { display: flex; flex-wrap: wrap; gap: var(--sv-space-8); }
  .spacer { flex: 1; }
</style>
