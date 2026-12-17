<script lang="ts">
  import { Switch } from 'bits-ui';

  /**
   * An on/off control, drawn as a switch: a square track with the fields' border (the accent when on, grey when off) and a square, white when off and
   * dark on the accent, that slides to the right when it is on. (Named Checkbox for the places that use it.)
   */
  interface Props {
    checked: boolean;
    label?: string;
    id?: string;
    disabled?: boolean;
    onchange?: (checked: boolean) => void;
    /** -1 keeps it out of the tab order (e.g. inside a tree row that has its own keyboard shortcut). */
    tabindex?: number;
  }
  let { checked = $bindable(), label, id, disabled = false, onchange, tabindex }: Props = $props();
</script>

<Switch.Root
  bind:checked
  {id}
  {disabled}
  aria-label={label}
  {tabindex}
  onCheckedChange={(v) => onchange?.(v)}
  class="sv-checkbox"
>
  <Switch.Thumb class="sv-checkbox-thumb" />
</Switch.Root>

<style>
  :global(.sv-checkbox) {
    position: relative;
    flex: none;
    /* (Its border the fields' own, inside its size: the track within is 22 × 12.) */
    box-sizing: border-box;
    width: 24px;
    height: 14px;
    padding: 0;
    border: var(--sv-border-1) solid var(--sv-rule-field);
    border-radius: var(--sv-radius-none);
    /* (Off must still read as a control on the panel: a step brighter than the rules.) */
    background: var(--sv-text-disabled);
    cursor: pointer;
    transition: background 0.12s;
  }
  :global(.sv-checkbox:hover) { background: var(--sv-text-muted); border-color: var(--sv-rule-strong); }
  :global(.sv-checkbox[data-state='checked']) { background: var(--sv-accent-fill); }
  :global(.sv-checkbox-thumb) {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 8px;
    height: 8px;
    background: #fff;
    border-radius: var(--sv-radius-none);
    transition: transform 0.12s, background 0.12s;
  }
  :global(.sv-checkbox-thumb[data-state='checked']) { transform: translateX(10px); background: var(--sv-accent-on); }
  /* (On the light theme: the same accent as every control, and the square white, with a thin edge so it stands out.) */
  :global([data-sv-theme='light'] .sv-checkbox-thumb[data-state='checked']) { background: #fff; box-shadow: 0 0 0 1px color-mix(in srgb, var(--sv-text-muted) 60%, transparent); }
  :global(.sv-checkbox:focus-visible) { outline: 1px solid var(--sv-accent-text); outline-offset: 1px; }
  :global(.sv-checkbox:disabled) { opacity: 0.4; cursor: default; }
  @media (prefers-reduced-motion: reduce) {
    :global(.sv-checkbox), :global(.sv-checkbox-thumb) { transition: none; }
  }
</style>
