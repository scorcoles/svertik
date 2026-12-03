<script lang="ts">
  import { t } from '@svertik/ui';
  // Before exporting a PNG: at what scale. 1× keeps one pixel per document pixel (grain, stipple and pixel art
  // stay as drawn); 2× and 4× for sharp prints and screens.
  import { AlertDialog } from 'bits-ui';
  import { Button, Segmented } from '@svertik/ui';

  interface Props {
    /** The document's size in px, to show what each scale gives. */
    width: number;
    height: number;
    scale: number;
    onexport: (scale: number) => void;
    oncancel: () => void;
  }
  let { width, height, scale, onexport, oncancel }: Props = $props();
  let chosen = $state(0);
  $effect.pre(() => { if (!chosen) chosen = scale; });
  const size = $derived(`${Math.max(1, Math.round(width * chosen))} × ${Math.max(1, Math.round(height * chosen))} px`);
</script>

<AlertDialog.Root open onOpenChange={(o) => !o && oncancel()}>
  <AlertDialog.Portal>
    <AlertDialog.Overlay class="sv-dialog-overlay" />
    <AlertDialog.Content class="sv-dialog">
      <AlertDialog.Title class="sv-dialog-title">{t('Export PNG')}</AlertDialog.Title>
      <AlertDialog.Description class="sv-dialog-text">{t('The current frame. 1× keeps one pixel per document pixel, as grain and pixel art are drawn; 2× and 4× give sharper, larger images.')}</AlertDialog.Description>
      <div class="scale">
        <Segmented value={String(chosen)} label={t('Scale')} options={[{ value: '1', label: '1×' }, { value: '2', label: '2×' }, { value: '4', label: '4×' }]} onchange={(v) => (chosen = Number(v))} />
        <span class="sv-dialog-text size">{size}</span>
      </div>
      <div class="actions">
        <span class="spacer"></span>
        <AlertDialog.Cancel>
          {#snippet child({ props })}<Button {...props} label={t('Cancel')} />{/snippet}
        </AlertDialog.Cancel>
        <Button kind="primary" label={t('Export PNG')} onclick={() => onexport(chosen)} />
      </div>
    </AlertDialog.Content>
  </AlertDialog.Portal>
</AlertDialog.Root>

<style>
  .scale { display: flex; align-items: center; gap: var(--sv-space-8); margin-bottom: var(--sv-space-8); }
  .size { margin: 0; }
  .actions { display: flex; gap: var(--sv-space-8); }
  .spacer { flex: 1; }
</style>
