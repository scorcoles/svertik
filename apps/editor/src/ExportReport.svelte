<script lang="ts">
  import { t } from '@svertik/ui';
  // What an export reports: what was saved, how much it weighs and what could not be included.
  import { AlertDialog } from 'bits-ui';
  import { Button } from '@svertik/ui';

  interface Props {
    title: string;
    summary: string;
    warnings: string[];
    onclose: () => void;
  }
  let { title, summary, warnings, onclose }: Props = $props();
  // The engine reports in English: each warning in the interface's language (the frame-by-frame one names objects).
  const HEAVY = /^Partly exported frame by frame \(their shape changes, so the file is heavier\): (.*)\.$/;
  const translate = (w: string) => {
    const heavy = w.match(HEAVY);
    return heavy ? t('Partly exported frame by frame (their shape changes, so the file is heavier): {names}.', { names: heavy[1]! }) : t(w);
  };
</script>

<AlertDialog.Root open onOpenChange={(o) => !o && onclose()}>
  <AlertDialog.Portal>
    <AlertDialog.Overlay class="sv-dialog-overlay" />
    <AlertDialog.Content class="sv-dialog">
      <AlertDialog.Title class="sv-dialog-title">{title}</AlertDialog.Title>
      <AlertDialog.Description class="sv-dialog-text">{summary}</AlertDialog.Description>
      {#if warnings.length}
        <ul class="warnings">
          {#each warnings as w (w)}<li>{translate(w)}</li>{/each}
        </ul>
      {/if}
      <div class="actions">
        <AlertDialog.Action>
          {#snippet child({ props })}<Button {...props} kind="primary" label={t('OK')} onclick={onclose} />{/snippet}
        </AlertDialog.Action>
      </div>
    </AlertDialog.Content>
  </AlertDialog.Portal>
</AlertDialog.Root>

<style>
  .warnings { margin: 0 0 var(--sv-space-16); padding-left: var(--sv-space-16); color: var(--sv-signal-warning); font-size: var(--sv-font-size-11); line-height: 1.5; }
  .warnings li + li { margin-top: var(--sv-space-4); }
  .actions { display: flex; justify-content: flex-end; }
</style>
