<script lang="ts">
  import { t } from '@svertik/ui';
  // Before exporting a PNG: at what scale. 1× keeps one pixel per document pixel (grain, stipple and pixel art
  // stay as drawn); 2× and 4× for sharp prints and screens.
  import { AlertDialog } from 'bits-ui';
  import { Button, Checkbox, Segmented } from '@svertik/ui';

  interface Props {
    /** The document's size in px, to show what each scale gives. */
    width: number;
    height: number;
    scale: number;
    /** Whether the scene has a background colour: only then is Transparent offered. */
    background: boolean;
    transparent: boolean;
    onexport: (scale: number, transparent: boolean) => void;
    oncancel: () => void;
  }
  let { width, height, scale, background, transparent, onexport, oncancel }: Props = $props();
  let chosen = $state(0);
  let clear = $state<boolean | null>(null);
  $effect.pre(() => { if (!chosen) chosen = scale; if (clear === null) clear = transparent; });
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
      {#if background}
        <div class="scale"><Checkbox id="png-transparent" checked={!!clear} label={t('Transparent background')} onchange={(v) => (clear = v)} /><label class="sv-dialog-text size" for="png-transparent">{t('Transparent background')}</label></div>
      {/if}
      <div class="actions">
        <span class="spacer"></span>
        <AlertDialog.Cancel>
          {#snippet child({ props })}<Button {...props} label={t('Cancel')} />{/snippet}
        </AlertDialog.Cancel>
        <Button kind="primary" label={t('Export PNG')} onclick={() => onexport(chosen, !!clear)} />
      </div>
    </AlertDialog.Content>
  </AlertDialog.Portal>
</AlertDialog.Root>

<style>
  .scale { display: flex; align-items: center; gap: var(--sv-space-8); margin-bottom: var(--sv-space-8); }
  .size { margin: 0; }
  .actions { display: flex; flex-wrap: wrap; gap: var(--sv-space-8); }
  .spacer { flex: 1; }
</style>
