<script lang="ts">
  import { t } from '@svertik/ui';
  // Before exporting an Infinite scene as MP4: how many seconds of it (at least its duration).
  import { AlertDialog } from 'bits-ui';
  import { Button, NumberField, Slider } from '@svertik/ui';

  interface Props {
    /** The scene's duration: the shortest video. */
    min: number;
    fps: number;
    onexport: (seconds: number) => void;
    oncancel: () => void;
  }
  let { min, fps, onexport, oncancel }: Props = $props();
  // The longest the slider offers: ten cycles, and at least two minutes (the field takes more).
  const max = $derived(Math.max(min * 10, 120));
  let seconds = $state(0);
  $effect.pre(() => { if (!seconds) seconds = min; });
  const set = (value: number) => { seconds = Math.max(min, Math.round(value * 10) / 10); };
  const frames = $derived(Math.ceil(seconds * fps));
</script>

<AlertDialog.Root open onOpenChange={(o) => !o && oncancel()}>
  <AlertDialog.Portal>
    <AlertDialog.Overlay class="sv-dialog-overlay" />
    <AlertDialog.Content class="sv-dialog">
      <AlertDialog.Title class="sv-dialog-title">{t('Video length')}</AlertDialog.Title>
      <AlertDialog.Description class="sv-dialog-text">{t('This scene runs for ever. How many seconds of it should the video have? At least its duration ({seconds} s).', { seconds: min })}</AlertDialog.Description>
      <div class="length">
        <Slider value={seconds} {min} {max} step={0.1} curve="quadratic" label={t('Video length')} width="100%" onchange={set} />
        <NumberField value={seconds} {min} step={1} unit="s" label={t('Video length in seconds')} width="80px" onchange={set} />
      </div>
      <p class="sv-dialog-text">{t('{frames} frames at {fps} fps', { frames, fps })}</p>
      <div class="actions">
        <span class="spacer"></span>
        <AlertDialog.Cancel>
          {#snippet child({ props })}<Button {...props} label={t('Cancel')} />{/snippet}
        </AlertDialog.Cancel>
        <Button kind="primary" label={t('Export MP4')} onclick={() => onexport(seconds)} />
      </div>
    </AlertDialog.Content>
  </AlertDialog.Portal>
</AlertDialog.Root>

<style>
  .length { display: flex; align-items: center; gap: var(--sv-space-8); margin-bottom: var(--sv-space-8); }
  .length :global(:first-child) { flex: 1; }
  .actions { display: flex; flex-wrap: wrap; gap: var(--sv-space-8); }
  .spacer { flex: 1; }
</style>
