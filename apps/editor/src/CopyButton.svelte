<script lang="ts">
  // Copy, as an icon in a panel's bar (beside text size and the window buttons), not over the text. After a copy it
  // stays lit for two seconds and says Copied.
  import { IconButton, t } from '@svertik/ui';
  import { onDestroy } from 'svelte';

  interface Props { label: string; onclick: () => void | boolean | Promise<void | boolean>; disabled?: boolean }
  let { label, onclick, disabled = false }: Props = $props();
  let copied = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function copy() {
    if (disabled) return;
    if (await onclick() === false) return;
    copied = true;
    clearTimeout(timer);
    timer = setTimeout(() => (copied = false), 2000);
  }

  onDestroy(() => clearTimeout(timer));
</script>

<IconButton icon="copy" label={copied ? t('Copied') : label} active={copied} {disabled} onclick={copy} />
