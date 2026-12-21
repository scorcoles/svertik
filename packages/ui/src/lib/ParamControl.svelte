<script lang="ts">
  import { t } from './i18n';
  // An engine schema parameter → its control. That way the schema draws the attributes panel.
  import { formatPercent, isNumericExpression, normalizeHex, parsePercent, validateExpression, type ParamSpec } from '@svertik/engine';
  import Button from './Button.svelte';
  import Checkbox from './Checkbox.svelte';
  import ColorField from './ColorField.svelte';
  import IconButton from './IconButton.svelte';
  import PointPad from './PointPad.svelte';
  import FormulaButton from './FormulaButton.svelte';
  import PaintField from './PaintField.svelte';
  import PivotSelect from './PivotSelect.svelte';
  import Icon from './Icon.svelte';
  import type { IconName } from './icons';
  import NumberField from './NumberField.svelte';
  import NodeTargets from './NodeTargets.svelte';
  import ParamRow from './ParamRow.svelte';
  import PointField from './PointField.svelte';
  import Segmented from './Segmented.svelte';
  import Select from './Select.svelte';
  import { usePalettes } from './palettes';
  import { groupOptions } from './types';
  import { formulaField } from './formula-target.svelte';
  import type { Joined } from './families';
  import Slider from './Slider.svelte';
  import AngleDial from './AngleDial.svelte';

  interface Props {
    name: string;
    spec: ParamSpec;
    value: unknown;
    onchange: (value: unknown) => void;
    /** For `node` parameters: the objects that can be chosen. */
    /** Objects to pick; `group` (their layer) shows them under a heading. */
    /** `kinds`: what each one is, for parameters that take only some (`accepts`). */
    nodes?: { id: string; label: string; group?: string; kinds?: string[] }[];
    onselectnode?: (id: string) => void;
    /** Document colours, for the colour picker's swatches. */
    swatches?: string[];
    /** For `font` parameters: the fonts that can be chosen. */
    fonts?: string[];
    /** In a family of rows: its place in it, and the label it shows (see families.ts). */
    joined?: Joined;
    short?: string;
    /** Width shared by linked numeric fields. */
    fieldWidth?: string;
    keyState?: 'none' | 'animated' | 'key';
    onkey?: (step?: -1 | 1) => void;
    /** Numbers that accept percentages: switch to the other unit, keeping the drawing as it is. */
    onunit?: (to: 'px' | '%') => void;
    /** Points with a colour each (`spec.colors`): those colours, and a change to them. */
    colors?: string[];
    oncolors?: (colors: string[]) => void;
    /** Points: the one picked (its handle is marked on the canvas), and picking another. */
    pickedPoint?: number | null;
    onpickpoint?: (index: number | null) => void;
  }
  let { name, spec, value: given, onchange, nodes = [], onselectnode, swatches, fonts = [], joined, short, fieldWidth, keyState, onkey, onunit, colors: pointColors, oncolors, pickedPoint = null, onpickpoint }: Props = $props();

  // Text with live values: buttons insert a ready-made token at the caret, so nobody has to learn the
  // {{…}} syntax to get a timer or a countdown.
  let textArea = $state<HTMLTextAreaElement>();
  const liveValues = [
    { label: t('Time'), token: '{{fixed(scene.time, 2)}}', title: t('Seconds since the start, two decimals') },
    { label: t('Countdown'), token: '{{scene.countDown(10)}}', title: t('Counts down from 10 seconds') },
    { label: t('Frame'), token: '{{scene.frame}}', title: t('The current frame number') },
  ];
  function insertLive(token: string) {
    const el = textArea;
    if (!el) return;
    const [a, b] = [el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length];
    const next = el.value.slice(0, a) + token + el.value.slice(b);
    el.value = next;
    onchange(next);
    el.focus();
    el.setSelectionRange(a + token.length, a + token.length);
  }
  // A missing parameter (a hand-written project, an older version…) shows its default.
  const value = $derived(given ?? spec.default);
  // A percentage ("50%") is edited as its number, with % as the unit; every change writes it back as text.
  const percent = $derived(spec.type === 'number' && spec.percentOf ? parsePercent(value) : null);
  const shown = $derived(percent ?? value);
  const emit = (v: number) => onchange(percent !== null ? formatPercent(v) : v);
  const unitAction = $derived(spec.type === 'number' && spec.percentOf && onunit
    ? { label: `${spec.label ?? name.charAt(0).toUpperCase() + name.slice(1)}: use ${percent !== null ? 'px' : '%'}`, onclick: () => onunit?.(percent !== null ? 'px' : '%') }
    : undefined);
  // Set when the user turns this field into a formula: its editor opens, ready to type.
  let openFormula = $state(false);
  $effect(() => { if (!isNumericExpression(value)) openFormula = false; });
  // Numbers, seeds and angles can be formulas (the engine resolves all three).
  const advanced = $derived((spec.type === 'number' || spec.type === 'seed' || spec.type === 'angle') && (spec as { expression?: boolean }).expression !== false);
  const expression = $derived(advanced && isNumericExpression(value) ? value : null);
  // A long unit (px/s) takes room from the number: the field grows by what it needs beyond a two-letter one.
  const unitExtra = $derived(Math.max(0, ((spec as { unit?: string }).unit?.length ?? 0) - 2) * 7);
  const numericFieldWidth = $derived(fieldWidth ?? (expression ? `${132 + unitExtra}px` : `${80 + unitExtra}px`));
  // How much it goes on in a second when it follows time: its own rate, or 1 for a time that is scene.time by default.
  const timeRate = $derived(spec.type === 'number' || spec.type === 'angle' ? (spec.rate ?? ('defaultExpr' in spec && spec.defaultExpr === 'scene.time' ? 1 : 0)) : 0);
  const expressionError = $derived(expression ? validateExpression(expression.$expr) : null);
  const NONE = '— none —';
  const id = $derived(`param-${name}`);
  const label = $derived(spec.label ?? name.charAt(0).toUpperCase() + name.slice(1));
  // Icons for known options; the rest show as text.
  const ICONS: Record<string, IconName> = {
    horizontal: 'axis-h',
    vertical: 'axis-v',
    union: 'bool-union',
    subtract: 'bool-subtract',
    intersect: 'bool-intersect',
    exclude: 'bool-exclude',
  };
  // Waveform icons only apply when every option of the enum is a waveform, so that
  // 'square' or 'random' in other enums (stroke cap, stagger order...) stay as text.
  const WAVE_ICONS: Record<string, IconName> = {
    sine: 'wave-sine',
    triangle: 'wave-triangle',
    square: 'wave-square',
    saw: 'wave-saw',
    sawtooth: 'wave-saw',
    random: 'wave-random',
  };
  const icons = $derived(spec.type === 'enum' && spec.options.every((o) => WAVE_ICONS[o]) ? WAVE_ICONS : ICONS);
  // Buttons instead of a dropdown: with few options, or if all of them have an icon.
  const segmented = $derived(spec.type === 'enum' && (spec.options.length <= 3 || spec.options.every((o) => icons[o])));
  const pivotSelector = $derived(spec.type === 'enum' && spec.options.length === 9 && spec.options.includes('center') && spec.options.includes('nw') && spec.options.includes('se'));
  // Rows of a list (points, palette colours) moved by their handle, or with Alt+↑/↓ from inside the row: the row
  // dragged and where it would go (before the row of that index; the list's length: at the end).
  let dragging = $state<number | null>(null), dropAt = $state<number | null>(null);
  const moved = <T,>(list: readonly T[], from: number, to: number): T[] => {
    const out = list.slice();
    const [item] = out.splice(from, 1);
    out.splice(to > from ? to - 1 : to, 0, item!);
    return out;
  };
  const grab = (e: DragEvent, i: number) => {
    dragging = i;
    e.dataTransfer?.setData('text/plain', String(i));
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    const row = (e.currentTarget as HTMLElement).closest('.palette-entry');
    if (row && e.dataTransfer) e.dataTransfer.setDragImage(row, 8, 10);
  };
  const over = (e: DragEvent, i: number) => {
    if (dragging === null) return;
    e.preventDefault();
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    dropAt = e.clientY < box.top + box.height / 2 ? i : i + 1;
  };
  const drop = (e: DragEvent, move: (from: number, to: number) => void) => {
    e.preventDefault();
    if (dragging !== null && dropAt !== null && dropAt !== dragging && dropAt !== dragging + 1) move(dragging, dropAt);
    dragging = dropAt = null;
  };
  const nudge = (e: KeyboardEvent, i: number, count: number, move: (from: number, to: number) => void) => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    const to = e.key === 'ArrowUp' ? i - 1 : i + 2;
    if (to < 0 || to > count) return;
    const row = (e.currentTarget as HTMLElement);
    move(i, to);
    // Keep the focus on the same field, now in the row it moved to.
    const field = document.activeElement as HTMLElement | null;
    const at = field ? [...row.querySelectorAll<HTMLElement>('input, button')].indexOf(field) : -1;
    if (at >= 0) requestAnimationFrame(() => {
      const rows = row.parentElement?.querySelectorAll<HTMLElement>(':scope > .palette-entry');
      rows?.[e.key === 'ArrowUp' ? i - 1 : i + 1]?.querySelectorAll<HTMLElement>('input, button')[at]?.focus();
    });
  };
  // A Sound patch in one line: its instrument and the effects after it ("MembraneSynth · Filter").
  const patchSummary = (text: string) => {
    const instrument = /instrument\s*:\s*['"]([A-Za-z]+)/.exec(text)?.[1];
    const effects = [...text.matchAll(/effect\s*:\s*['"]([A-Za-z0-9]+)/g)].map((m) => m[1]);
    return instrument ? [instrument, ...effects].join(' · ') : t('Patch');
  };
  // Palette parameters: any palette (the document's swatches, the libraries) can be loaded into them.
  const palettes = usePalettes();
  // The Load menu is an action: it starts empty again after each load.
  let loads = $state(0);
</script>

{#if spec.type === 'nodes'}
  <NodeTargets value={value as string[]} {nodes} {label} onselect={onselectnode} onadd={(id) => onchange([...new Set([...(value as string[]), id])])} onremove={(id) => onchange((value as string[]).filter((node) => node !== id))} />
{:else}
<ParamRow {label} {short} {joined} for={id} tall={spec.type === 'text' || spec.type === 'palette' || spec.type === 'points' || pivotSelector} keyState={expression ? undefined : keyState} onkey={expression || spec.animatable === false ? undefined : onkey} scrub={spec.type === 'number' && !expression ? { value: shown as number, step: spec.step ?? 0.01, min: spec.min, max: spec.max, onchange: emit } : spec.type === 'angle' && !expression ? { value: value as number, step: 1, onchange: (v) => onchange(v) } : spec.type === 'seed' && !expression ? { value: value as number, step: 1, min: 0, onchange: (v) => onchange(v) } : undefined}>
  {#if spec.type === 'number' || spec.type === 'seed' || spec.type === 'angle'}
    {#if expression}
      <div class="expression-control" style={`--sv-field-width: ${numericFieldWidth}`}>
        <div class="expression-field" data-invalid={expressionError || undefined}>
          <FormulaButton {label} value={expression.$expr} error={expressionError} open={openFormula} commit={(next) => onchange({ ...expression, $expr: next })} />
          {#if spec.type === 'number' && spec.unit && spec.unit !== 'fraction'}<span class="expression-unit">{spec.unit}</span>{:else if spec.type === 'angle'}<span class="expression-unit">°</span>{/if}
          <button
            class="expression-toggle"
            type="button"
            aria-label={t('Use a number for {name}', { name: label })}
            aria-pressed="true"
            title={t('Switch to a number')}
            onclick={() => onchange(expression.fallback)}
          >ƒx</button>
        </div>
        {#if expressionError}<span class="expression-error" role="status">{expressionError}</span>{/if}
      </div>
    {:else}
      <NumberField
        {id}
        value={shown as number}
        step={spec.type === 'seed' || spec.type === 'angle' ? 1 : spec.step ?? 0.01}
        min={spec.type === 'seed' ? 0 : spec.type === 'angle' ? undefined : spec.min}
        max={spec.type === 'seed' || spec.type === 'angle' ? undefined : spec.max}
        width={advanced ? numericFieldWidth : '72px'}
        unit={percent !== null ? '%' : spec.type === 'number' && spec.display === 'lens' ? 'mm' : spec.type === 'number' ? (spec.unit === 'fraction' ? '' : spec.unit) : spec.type === 'angle' ? '°' : ''}
        percent={spec.type === 'number' && spec.display === 'percent' && percent === null}
        factor={spec.type === 'number' && spec.display === 'lens' ? 36 : 1}
        {unitAction}
        trailingAction={advanced && percent === null ? {
          label: t('Use an expression for {name}', { name: label }),
          title: expression ? t('Expression enabled; switch to a number') : t('Use an expression with scene variables'),
          active: !!expression,
          onclick: () => { openFormula = true; onchange({ $expr: spec.type === 'seed' ? 'scene.seedGenerator' : spec.type === 'number' && spec.display === 'percent' ? `${Number((Number(value) * 100).toPrecision(12))}%` : String(value), fallback: Number(value) }); },
        } : undefined}
        onchange={spec.type === 'number' ? emit : onchange}
      />
      {#if spec.type === 'angle'}
        <AngleDial value={value as number} {label} {onchange} />
      {/if}
      {#if advanced && timeRate && (spec.type === 'number' || spec.type === 'angle')}
        <!-- It usually follows time: one click makes it go on by itself (a formula of scene.time, from where it is). -->
        <IconButton icon="frame" label={t('Follow time')} title={t('Make it go on with time ({rate} a second), as a formula', { rate: String(timeRate) })} onclick={() => { const from = Number(value) || 0; onchange({ $expr: `${from ? `${from} + ` : ''}scene.time${timeRate === 1 ? '' : ` * ${timeRate}`}`, fallback: from }); }} />
      {/if}
      {#if spec.type === 'number' && spec.min !== undefined && spec.max !== undefined && percent === null}
        <Slider value={value as number} min={spec.min} max={spec.max} step={spec.step ?? 0.01} curve={spec.sliderCurve} label={label} width={advanced ? '72px' : '100px'} {onchange} />
      {/if}
    {/if}
  {:else if spec.type === 'point'}
    <PointField {id} {label} value={value as [number, number] | [number, number, number]} step={spec.step ?? 0.01} min={spec.min} percent={spec.unit === 'fraction'} linkable={spec.linkable} startLinked={spec.linked} {onchange} />
    {#if spec.default.length === 2 && ((spec.unit === 'fraction' && spec.handle !== false) || spec.reset)}
      <!-- A place in the drawing (centre, pivot…), or a point that asks for it: a click puts it back where it was at
        the start; held and dragged, it moves X and Y at once. -->
      <span class="reset">
        <PointPad value={value as [number, number]} step={spec.step ?? 0.01} min={spec.min} percent={spec.unit === 'fraction'} label={t('Reset {name}', { name: label })} onclick={() => onchange([...spec.default])} {onchange} />
      </span>
    {/if}
  {:else if pivotSelector}
    <PivotSelect value={value as string} {label} onchange={(v) => onchange(v)} />
  {:else if spec.type === 'enum' && segmented}
    <Segmented value={value as string} {label} options={spec.options.map((o) => ({ value: o, label: o, icon: icons[o] }))} {onchange} />
  {:else if spec.type === 'enum'}
    <Select value={value as string} options={spec.options} {label} {onchange} />
  {:else if spec.type === 'points'}
    {@const points = Array.isArray(value) ? value as number[][] : spec.default as number[][]}
    {@const movePoint = (from: number, to: number) => {
        const hues = oncolors && pointColors ? points.map((_, j) => pointColors[j % Math.max(1, pointColors.length)] ?? '#ffffff') : null;
        onchange(moved(points, from, to));
        if (hues) oncolors!(moved(hues, from, to));
        // The one picked is still the same one, wherever it is now.
        if (pickedPoint !== null) onpickpoint?.(moved(points.map((_, j) => j), from, to).indexOf(pickedPoint));
      }}
    <!-- A list of places: each one its own row (and its own handle on the canvas); a new one goes in the middle.
         Its icon picks it (so does working in its row: its handle is the marked one) and, dragged, moves the row.
         With a weight, each also has its own amount (its third number, 0–1). -->
    <div class="palette-editor">
      {#each points as point, i (i)}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="palette-entry point-entry sv-remove-row" onfocusin={() => onpickpoint?.(i)} data-drop={dragging !== null && dropAt === i ? 'before' : dragging !== null && dropAt === i + 1 && i === points.length - 1 ? 'after' : undefined}
          ondragover={(e) => over(e, i)} ondrop={(e) => drop(e, movePoint)} onkeydown={(e) => nudge(e, i, points.length, movePoint)}>
          <!-- (A span: Firefox doesn't drag buttons. The canvas's arrow keys work from it.) -->
          <span class="point-pick" data-point-pick role="button" tabindex="0" aria-pressed={pickedPoint === i} aria-label={t('Select point {number}', { number: i + 1 })} title={points.length > 1 ? t('Click to select, drag to reorder (Alt+↑/↓)') : t('Select point {number}', { number: i + 1 })}
            draggable={points.length > 1} ondragstart={(e) => grab(e, i)} ondragend={() => (dragging = dropAt = null)}
            onclick={() => onpickpoint?.(i)} onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onpickpoint?.(i); } }}><Icon name={spec.item === 'pin' ? 'pin' : 'center'} size={12} /></span>
          {#if oncolors && pointColors}
            {@const hue = pointColors[i % Math.max(1, pointColors.length)] ?? '#ffffff'}
            <ColorField compact value={hue} alpha={false} label={t('Color of point {number}', { number: i + 1 })} {swatches} onchange={(v) => oncolors(points.map((_, j) => j === i ? normalizeHex(v) ?? hue : pointColors[j % Math.max(1, pointColors.length)] ?? '#ffffff'))} />
          {/if}
          <PointField value={[point[0] ?? 0, point[1] ?? 0]} label={t('Point {number}', { number: i + 1 })} width={spec.weight ? '54px' : '58px'} step={spec.step ?? 0.01} percent={spec.unit === 'fraction'} onchange={(v) => onchange(points.map((q, j) => j === i ? (spec.weight ? [v[0], v[1], q[2] ?? 1] : v) : q))} />
          {#if spec.weight}
            {@const px = spec.weightUnit === 'px'}
            {@const most = spec.weightMax ?? 1}
            <NumberField value={point[2] ?? spec.weightDefault ?? 1} min={0} max={most} step={spec.weightStep ?? 0.01} percent={!px} unit={px ? 'px' : '%'} width="54px" label={t('{name} of point {number}', { name: t(spec.weight), number: i + 1 })} onchange={(v) => onchange(points.map((q, j) => j === i ? [q[0] ?? 0, q[1] ?? 0, Math.min(most, Math.max(0, v))] : q))} />
          {/if}
          <span class="sv-row-remove"><IconButton icon="close" label={t('Remove point {number}', { number: i + 1 })} disabled={!!oncolors && points.length <= 1} onclick={() => { onchange(points.filter((_, j) => j !== i)); if (oncolors && pointColors) oncolors(points.map((_, j) => pointColors[j % Math.max(1, pointColors.length)] ?? '#ffffff').filter((_, j) => j !== i)); if (pickedPoint !== null && pickedPoint >= i) onpickpoint?.(pickedPoint === i ? null : pickedPoint - 1); }} /></span>
        </div>
      {/each}
      <Button class="point-add" label={spec.item === 'pin' ? t('Add pin') : t('Add point')} title={spec.item === 'pin' ? t('Or double-click on the canvas, where it goes') : undefined} disabled={!!oncolors && points.length >= 16} onclick={() => { onchange([...points, spec.unit === 'fraction' ? (spec.weight ? [0.5, 0.5, spec.weightDefault ?? 0.5] : [0.5, 0.5]) : (spec.weight ? [0, 0, spec.weightDefault ?? 0.5] : [0, 0])]); if (oncolors && pointColors) oncolors([...points.map((_, j) => pointColors[j % Math.max(1, pointColors.length)] ?? '#ffffff'), '#ffffff']); onpickpoint?.(points.length); }} />
    </div>
  {:else if spec.type === 'palette'}
    {@const colors = Array.isArray(value) ? value as string[] : spec.default}
    {@const moveColor = (from: number, to: number) => onchange(moved(colors, from, to))}
    <div class="palette-editor">
      {#if palettes?.list.length}
        {#key loads}<Select value="" options={[{ value: '', label: t('Load a palette…') }, ...palettes.list.map((p) => p.name)]} label={t('Load a palette into {name}', { name: label })} width="100%"
          onchange={(name) => { const p = palettes.list.find((x) => x.name === name); if (p?.colors.length) { onchange(p.colors.map((c) => normalizeHex(c) ?? c)); palettes.select(p.name); } loads++; }} />{/key}
      {/if}
      {#each colors as color, i (i)}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="palette-entry sv-remove-row" data-drop={dragging !== null && dropAt === i ? 'before' : dragging !== null && dropAt === i + 1 && i === colors.length - 1 ? 'after' : undefined}
          ondragover={(e) => over(e, i)} ondrop={(e) => drop(e, moveColor)} onkeydown={(e) => nudge(e, i, colors.length, moveColor)}>
          {#if colors.length > 1}<span class="row-handle" draggable="true" role="presentation" title={t('Drag to move (Alt+↑/↓)')} ondragstart={(e) => grab(e, i)} ondragend={() => (dragging = dropAt = null)}>⠿</span>{/if}
          <ColorField value={color} alpha={false} label={t('Palette color {number}', { number: i + 1 })} {swatches} onchange={(v) => onchange(colors.map((c, j) => j === i ? normalizeHex(v) ?? c : c))} />
          <span class="sv-row-remove"><IconButton icon="close" label={t('Remove palette color {number}', { number: i + 1 })} disabled={colors.length <= 1} onclick={() => onchange(colors.filter((_, j) => j !== i))} /></span>
        </div>
      {/each}
      <IconButton icon="plus" label={t('Add palette color')} onclick={() => onchange([...colors, '#ffffff'])} />
    </div>
  {:else if spec.type === 'color'}
    {#if spec.solid}
      <ColorField {id} value={value as string} {label} {swatches} {onchange} />
    {:else}
      <PaintField {id} value={value as any} {label} {swatches} onchange={(v) => onchange(v)} />
    {/if}
  {:else if spec.type === 'node'}
    <Select
      value={nodes.some((n) => n.id === value) ? (value as string) : ''}
      options={[{ value: '', label: NONE }, ...groupOptions(spec.accepts ? nodes.filter((n) => n.kinds?.includes(spec.accepts!) || n.id === value) : nodes)]}
      {label}
      onchange={(v) => onchange(v)}
    />
  {:else if spec.type === 'text' && spec.code === 'formula'}
    <!-- A formula kept as text (a Texture's Custom): one line here, written in the formula editor. -->
    <FormulaButton {label} value={value as string} commit={(next) => onchange(next)} />
  {:else if spec.type === 'text' && spec.code}
    <!-- A Sound patch: one line here (its instrument and effects), written in the formula editor, as a formula is. -->
    <FormulaButton {label} value={value as string} kind="patch" summary={patchSummary(value as string)} commit={(next) => onchange(next)} />
  {:else if spec.type === 'text'}
    <!-- Applied after a short pause in typing (every keystroke rebuilds the letters). -->
    <div class="text-control">
      <textarea
        bind:this={textArea}
        {id}
        class="sv-text"
        spellcheck="false"
        value={value as string}
        aria-label={label}
        oninput={(e) => onchange(e.currentTarget.value)}
        onkeydown={(e) => e.stopPropagation()}
        rows="2"
        use:formulaField={{ label, template: true, disabled: !spec.expression, commit: (next) => onchange(next) }}
      ></textarea>
      {#if spec.expression}
        <div class="text-live" role="group" aria-label={t('Insert a live value')}>
          <small class="text-expression-hint">{t('Insert live:')}</small>
          {#each liveValues as v (v.label)}
            <button type="button" class="text-live-button" title={v.title} onclick={() => insertLive(v.token)}>{v.label}</button>
          {/each}
        </div>
      {/if}
    </div>
  {:else if spec.type === 'font'}
    <input
      {id}
      class="sv-font"
      list={`${id}-list`}
      spellcheck="false"
      value={value as string}
      aria-label={label}
      onchange={(e) => onchange(e.currentTarget.value)}
      onkeydown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); }}
    />
    <datalist id={`${id}-list`}>
      {#each fonts as f (f)}<option value={f}></option>{/each}
    </datalist>
  {:else if spec.type === 'boolean'}
    <Checkbox {id} checked={value as boolean} {onchange} />
  {/if}
</ParamRow>
{/if}

<style>
  .palette-editor { display: grid; gap: var(--sv-space-4); padding-block: var(--sv-space-2); }
  /* (Wraps rather than clipping: a row with its own amount is wide, and its remove button must stay in sight.) */
  .palette-entry { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sv-space-4); }
  /* A point: its colour, its place and its amount on one line; the remove button small, and only while the row is
     pointed at or has the focus. */
  .point-entry { flex-wrap: nowrap; }
  /* A row's handle, to drag it to another place in the list; the line where it would go. */
  .palette-entry { position: relative; }
  .row-handle { flex: none; width: 10px; margin-right: calc(-1 * var(--sv-space-2)); color: var(--sv-text-muted); line-height: 20px; text-align: center; cursor: grab; opacity: 0.5; user-select: none; }
  .palette-entry:hover .row-handle { opacity: 1; }
  .row-handle:active { cursor: grabbing; }
  .palette-entry[data-drop]::before { content: ''; position: absolute; left: 0; right: 0; height: 1px; background: var(--sv-accent-text); pointer-events: none; }
  .palette-entry[data-drop='before']::before { top: calc(var(--sv-space-4) / -2 - 0.5px); }
  .palette-entry[data-drop='after']::before { bottom: calc(var(--sv-space-4) / -2 - 0.5px); }
  .point-pick { display: grid; flex: none; place-items: center; width: 18px; height: 20px; color: var(--sv-text-secondary); cursor: pointer; outline: none; }
  .point-pick:hover { color: var(--sv-text-primary); background: var(--sv-surface-hover); }
  .point-pick:focus-visible { box-shadow: inset 0 0 0 1px var(--sv-accent-fill); }
  .point-pick[aria-pressed='true'] { color: var(--sv-accent-on); background: var(--sv-accent-fill); }
  .palette-editor > :global(.point-add) { justify-self: start; margin-block: var(--sv-space-6) var(--sv-space-12); }
  .palette-editor > :global(.sv-icon-button) { width: 18px; height: 18px; flex-shrink: 0; }

  .reset { display: flex; }
  .reset :global(.sv-icon-button) { width: 18px; height: 18px; }
  .sv-text, .sv-font {
    flex: 1;
    min-width: 0;
    padding: var(--sv-space-2) var(--sv-space-6);
    font: inherit;
    color: var(--sv-text-primary);
    background: var(--sv-surface-field);
    border: var(--sv-border-1) solid var(--sv-rule-field);
    outline: none;
  }
  .sv-font { height: 20px; }
  .sv-text { resize: vertical; min-height: 36px; }
  .text-control { display: flex; flex: 1; flex-direction: column; min-width: 0; gap: var(--sv-space-2); }
  .text-expression-hint { color: var(--sv-text-muted); font-size: var(--sv-font-size-10); line-height: 1.3; }
  .text-live { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sv-space-4); }
  .text-live-button {
    height: 20px;
    padding: 0 var(--sv-space-6);
    font: inherit;
    font-size: var(--sv-font-size-11);
    color: var(--sv-text-secondary);
    background: none;
    border: var(--sv-border-1) solid var(--sv-rule-strong);
    cursor: pointer;
  }
  .text-live-button:hover { color: var(--sv-accent-text); border-color: var(--sv-accent-fill); }
  .expression-control { position: relative; display: flex; flex: 0 0 var(--sv-field-width, 132px); flex-direction: column; width: var(--sv-field-width, 132px); min-width: 0; }
  .expression-field {
    display: flex;
    align-items: center;
    gap: var(--sv-space-4);
    width: 100%;
    height: 20px;
    min-width: 0;
    padding: 0 var(--sv-space-6);
    box-sizing: border-box;
    background: var(--sv-surface-field);
    border: var(--sv-border-1) solid var(--sv-rule-field);
  }
  .expression-field:focus-within { outline: 1px solid var(--sv-accent-text); outline-offset: 1px; }
  .expression-field[data-invalid] { border-color: var(--sv-signal-error); }
  .expression-error {
    position: absolute;
    z-index: 4;
    top: calc(100% + var(--sv-space-4));
    left: 0;
    width: 100%;
    max-width: 100%;
    padding: var(--sv-space-4) var(--sv-space-6);
    box-sizing: border-box;
    color: var(--sv-signal-error);
    background: var(--sv-surface-panel);
    border: var(--sv-border-1) solid var(--sv-signal-error);
    font-size: var(--sv-font-size-11);
    line-height: 1.3;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .expression-toggle {
    flex: none;
    width: 12px;
    height: 16px;
    padding: 0;
    color: var(--sv-text-muted);
    background: none;
    border: 0;
    font: inherit;
    font-size: 9px;
    line-height: 1;
    cursor: pointer;
  }
  .expression-toggle:hover,
  .expression-toggle[aria-pressed='true'] { color: var(--sv-accent-text); }
  .expression-unit { flex: none; color: var(--sv-text-muted); font-size: var(--sv-font-size-10); }
  .sv-text:focus, .sv-font:focus { border-color: var(--sv-accent-fill); }
</style>
