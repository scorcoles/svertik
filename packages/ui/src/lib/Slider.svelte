<script lang="ts">
  import { Slider } from 'bits-ui';

  interface Props {
    value: number;
    min?: number;
    max?: number;
    step?: number;
    curve?: 'linear' | 'quadratic';
    label?: string;
    width?: string;
    onchange?: (value: number) => void;
  }
  let { value = $bindable(), min = 0, max = 1, step = 0.01, curve = 'linear', label, width = '100px', onchange }: Props = $props();
  const sliderValue = $derived(curve === 'quadratic'
    ? Math.sqrt(Math.max(0, Math.min(1, (value - min) / Math.max(1e-12, max - min))))
    : value);
</script>

<!-- Only reports user changes: if the value comes from outside (animation, another field) and the
     slider only rounds it to its step, that is not a change (otherwise the animation would record keys by itself). -->
<Slider.Root
  type="single"
  value={sliderValue}
  min={curve === 'quadratic' ? 0 : min}
  max={curve === 'quadratic' ? 1 : max}
  step={curve === 'quadratic' ? 0.001 : step}
  onValueChange={(v) => {
    // (On a curve the slider moves in thousandths of its own travel: a value it only rounds to one of them is not a change either.)
    // (Nor is the end it shows for a value beyond it, typed or from a scene.)
    if (curve === 'quadratic' ? Math.abs(v - sliderValue) <= 0.0005 + 1e-9 : Math.abs(v - Math.min(max, Math.max(min, value))) <= step / 2 + 1e-9) return;
    const next = curve === 'quadratic' ? min + (max - min) * v * v : v;
    value = next;
    onchange?.(next);
  }}
  class="sv-slider"
  style="width: {width}"
>
  <span class="track"><Slider.Range class="range" /></span>
  <Slider.Thumb index={0} class="thumb" aria-label={label} />
</Slider.Root>

<style>
  :global(.sv-slider) {
    position: relative;
    display: flex;
    align-items: center;
    height: 20px;
    touch-action: none;
    cursor: pointer;
  }
  .track {
    position: relative;
    flex: 1;
    height: 2px;
    background: var(--sv-rule-strong);
  }
  :global(.sv-slider .range) { position: absolute; height: 100%; background: var(--sv-text-secondary); }
  :global(.sv-slider .thumb) {
    display: block;
    width: 11px;
    height: 11px;
    border-radius: 2px;
    background: var(--sv-text-secondary);
    cursor: ew-resize;
  }
  :global(.sv-slider:hover .thumb), :global(.sv-slider .thumb[data-active]) { background: var(--sv-text-primary); }
  :global(.sv-slider .thumb:focus-visible) { outline: 1px solid var(--sv-accent-text); outline-offset: 1px; }
</style>
