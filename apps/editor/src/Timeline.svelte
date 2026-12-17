<script lang="ts">
  import { t } from '@svertik/ui';
  // Timeline: playback, a ruler with the playhead and one track per animated parameter with its keys.
  // Keys are dragged (they snap to frames); the selected one is deleted with Delete.
  // Between two keys, the segment's curve is drawn (the first key's easing); clicking it picks another.
  import { parsePathPointParam, isPathContours, DEFAULT_DURATION } from '@svertik/engine';
  import { Popover } from 'bits-ui';
  import { tick } from 'svelte';
  import { EASES, bezierEase, bezierOf, ease, parseBezier, compositionParams, shapeRegistry, walkNodes, type Ease, type Track } from '@svertik/engine';
  import BezierField from './BezierField.svelte';
  import { Checkbox, IconButton, NumberField, Select } from '@svertik/ui';
  import { locateNode, locateModifier, registry, type Editor } from './editor.svelte';

  let { editor }: { editor: Editor } = $props();

  const anim = $derived(editor.animation);
  const duration = $derived(anim?.duration ?? DEFAULT_DURATION);
  const fps = $derived(anim?.fps ?? 30);
  /** How far the tracks reach: the duration, or the last key when there are keys after it (a shortened scene). */
  const reach = $derived(Math.max(duration, ...(anim?.tracks ?? []).flatMap((tr) => tr.keys.map((k) => k.t))));
  // Still while keys are dragged: the ruler must not stretch under the pointer.
  let heldReach = $state<number | null>(null);
  const extent = $derived(heldReach ?? reach);
  const lastFrame = $derived(Math.floor(duration * fps + 1e-6));
  let area = $state<HTMLDivElement>();
  let inner = $state<HTMLDivElement>();
  /** Visible width of the tracks (without the side margins). */
  let visible = $state(400);
  const SIDE = 12;
  $effect(() => {
    if (!area) return;
    const ro = new ResizeObserver(([e]) => (visible = Math.max(50, e!.contentRect.width - 2 * SIDE)));
    ro.observe(area);
    return () => ro.disconnect();
  });
  // ── Zoom: 1 = everything in view; at most, one frame = 48 px.
  let zoom = $state(1);
  const maxZoom = $derived(Math.max(1, (48 * extent * fps) / visible));
  const width = $derived(visible * zoom);
  const x = (t: number) => (t / extent) * width;
  /** Changes the zoom keeping still the time under `px` (px from the tracks' visible edge). */
  async function zoomTo(next: number, px = visible / 2) {
    if (!area) return;
    const z = Math.min(maxZoom, Math.max(1, next));
    const t = ((area.scrollLeft + px) / width) * extent;
    zoom = z;
    await tick();
    area.scrollLeft = (t / extent) * visible * z - px;
  }
  function wheel(e: WheelEvent) {
    // ⌘ or Ctrl + wheel, or a trackpad pinch (it arrives the same): zoom towards the pointer.
    if (!(e.metaKey || e.ctrlKey) || !area) return;
    e.preventDefault();
    const r = area.getBoundingClientRect();
    void zoomTo(zoom * Math.exp(-e.deltaY * 0.01), e.clientX - r.left - SIDE);
  }
  // Playing while zoomed: if the playhead leaves the view, the view follows it.
  $effect(() => {
    const t = editor.time;
    if (!editor.playing || !area || zoom === 1) return;
    const hx = x(Math.min(t, duration));
    if (hx < area.scrollLeft || hx > area.scrollLeft + visible) area.scrollLeft = hx - visible * 0.1;
  });
  const snap = (t: number) => Math.round(t * fps) / fps;

  // ── Playhead: drag on the ruler
  function scrub(e: PointerEvent) {
    const el = e.currentTarget as HTMLElement;
    e.stopPropagation();
    // Without this, dragging over the ruler/lanes selects their numbers and labels as text.
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    const at = (ev: PointerEvent) => {
      const r = el.getBoundingClientRect();
      editor.setTime(snap(Math.max(0, Math.min(duration, ((ev.clientX - r.left) / r.width) * extent))));
    };
    at(e);
    const up = () => { el.removeEventListener('pointermove', at); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
    el.addEventListener('pointermove', at);
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }

  // ── Claves
  let selected = $state<{ track: string; t: number } | null>(null);
  let selectedKeys = $state<{ track: string; t: number }[]>([]);
  let marquee = $state<{ left: number; top: number; width: number; height: number } | null>(null);
  const selectedBounds = $derived.by(() => {
    const times = selectedKeys.map((key) => key.t);
    const min = times.length ? Math.min(...times) : 0;
    const max = times.length ? Math.max(...times) : 0;
    return { min, max, scalable: selectedKeys.length > 1 && max > min };
  });
  const sameKey = (a: { track: string; t: number }, b: { track: string; t: number }) => a.track === b.track && a.t === b.t;
  function setSelectedKeys(keys: { track: string; t: number }[], primary = keys.at(-1) ?? null) {
    selectedKeys = keys;
    selected = primary;
  }
  function toggleKeySelection(key: { track: string; t: number }) {
    const exists = selectedKeys.some((item) => sameKey(item, key));
    const next = exists ? selectedKeys.filter((item) => !sameKey(item, key)) : [...selectedKeys, key];
    setSelectedKeys(next, exists ? (next.at(-1) ?? null) : key);
  }

  function lanePointerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    const fromCurve = (e.target as HTMLElement).closest('.segment') !== null;
    if (fromCurve && !e.shiftKey) return;
    e.preventDefault();
    const surface = e.currentTarget as HTMLElement;
    const startX = e.clientX, startY = e.clientY;
    const additive = e.shiftKey;
    const base = additive ? [...selectedKeys] : [];
    let moved = false;
    surface.setPointerCapture(e.pointerId);
    const update = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 4) return;
      moved = true;
      if (!inner) return;
      const left = Math.min(startX, ev.clientX), right = Math.max(startX, ev.clientX);
      const top = Math.min(startY, ev.clientY), bottom = Math.max(startY, ev.clientY);
      const bounds = inner.getBoundingClientRect();
      marquee = { left: left - bounds.left, top: top - bounds.top, width: right - left, height: bottom - top };
      const found = [...inner.querySelectorAll<HTMLElement>('.key[data-track][data-time]')].filter((key) => {
        const r = key.getBoundingClientRect();
        return r.right >= left && r.left <= right && r.bottom >= top && r.top <= bottom;
      }).map((key) => ({ track: key.dataset.track!, t: Number(key.dataset.time) }));
      const merged = additive ? [...base] : [];
      for (const key of found) if (!merged.some((item) => sameKey(item, key))) merged.push(key);
      setSelectedKeys(merged, found.at(-1) ?? merged.at(-1) ?? null);
    };
    const finish = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      update(ev);
      surface.removeEventListener('pointermove', update);
      surface.removeEventListener('pointerup', finish);
      surface.removeEventListener('pointercancel', finish);
      marquee = null;
      if (!moved) {
        if (fromCurve) return;
        if (!additive) setSelectedKeys([]);
        const r = inner?.getBoundingClientRect() ?? surface.getBoundingClientRect();
        editor.setTime(snap(Math.max(0, Math.min(duration, ((ev.clientX - r.left) / r.width) * extent))));
      }
    };
    surface.addEventListener('pointermove', update);
    surface.addEventListener('pointerup', finish);
    surface.addEventListener('pointercancel', finish);
  }

  /** The object's bar: selects the object and all its keys; dragged, they move together (a layer in time). */
  function dragLayer(e: PointerEvent, g: { id: string; tracks: Track[]; times: number[] }) {
    if (e.button !== 0) return;
    editor.selected = g.id;
    const keys = g.tracks.flatMap((tr) => tr.keys.map((k) => ({ track: tr.id, t: k.t })));
    const first = keys.reduce((a, b) => (b.t < a.t ? b : a), keys[0]!);
    setSelectedKeys(keys, first);
    dragKey(e, first.track, first.t);
  }

  function dragKey(e: PointerEvent, track: string, t0: number) {
    e.stopPropagation();
    e.preventDefault();
    // preventDefault stops the browser from focusing the diamond: focus it ourselves so ←→ work next.
    (e.currentTarget as HTMLElement).focus({ preventScroll: true });
    // On the window and not on the diamond: when the time changes, the diamond is created again (it goes by its time).
    const key = { track, t: t0 };
    if (e.shiftKey) { toggleKeySelection(key); return; }
    if (!selectedKeys.some((item) => sameKey(item, key))) setSelectedKeys([key], key);
    else selected = key;
    const x0 = e.clientX;
    heldReach = reach;
    let applied = 0;
    let appliedScale = 1;
    const scale = selectedBounds.scalable && t0 === selectedBounds.max;
    const anchor = selectedBounds.min;
    const originalEnd = selectedBounds.max;
    const move = (ev: PointerEvent) => {
      if (scale) {
        const end = snap(Math.max(anchor, Math.min(Math.max(duration, t0), t0 + ((ev.clientX - x0) / width) * extent)));
        const desired = Math.max(0.001, (end - anchor) / (originalEnd - anchor));
        const factor = desired / appliedScale;
        if (Math.abs(factor - 1) < 1e-6) return;
        const refs = selectedKeys.map((item) => ({ ...item }));
        if (!editor.scaleKeys(refs, anchor, factor)) return;
        appliedScale = desired;
        const updated = refs.map((item) => ({ track: item.track, t: Math.round((anchor + (item.t - anchor) * factor) * 1000) / 1000 }));
        const primaryTime = Math.round((anchor + (t0 - anchor) * appliedScale) * 1000) / 1000;
        setSelectedKeys(updated, { track, t: primaryTime });
        editor.setTime(primaryTime);
        return;
      }
      const desired = snap(Math.max(0, Math.min(Math.max(duration, t0), t0 + ((ev.clientX - x0) / width) * extent))) - t0;
      const delta = desired - applied;
      if (Math.abs(delta) < 1e-9) return;
      const refs = selectedKeys.map((item) => ({ ...item }));
      const actual = editor.moveKeys(refs, delta);
      if (!actual) return;
      applied += actual;
      const updated = refs.map((item) => ({ track: item.track, t: Math.round((item.t + actual) * 1000) / 1000 }));
      const primaryTime = Math.round((t0 + applied) * 1000) / 1000;
      setSelectedKeys(updated, { track, t: primaryTime });
      editor.setTime(primaryTime);
    };
    const up = () => {
      heldReach = null;
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      // A dragged diamond is recreated at its new time: give focus back to it.
      if (applied !== 0 || appliedScale !== 1) {
        const at = scale ? Math.round((anchor + (t0 - anchor) * appliedScale) * 1000) / 1000 : Math.round((t0 + applied) * 1000) / 1000;
        void tick().then(() => document.querySelector<HTMLElement>(`[data-key="${CSS.escape(`${track}@${at}`)}"]`)?.focus({ preventScroll: true }));
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  }

  // Keyframes from the keyboard: Enter/Space select it and move the playhead there; ←→ move it one frame
  // (⇧: one second); Delete removes it (see keydown). The button is recreated at its new time, so focus
  // follows it by its data-key attribute.
  /**
   * Double click on a key: the playhead to it, its object (and effect) selected, and its value's field in the
   * inspector focused, to type the key's value.
   */
  async function editKey(tr: Track, time: number) {
    selectKey(tr.id, time);
    editor.selected = tr.on === 'modifier' && tr.modifier ? tr.modifier : tr.node;
    await tick();
    await new Promise((r) => requestAnimationFrame(r));
    const byId = (id: string, which = 0) => {
      const first = document.getElementById(id) as HTMLInputElement | null;
      if (!first || which === 0) return first;
      // The Y of a pair of fields (X has the id).
      const inputs = [...(first.closest('.point, fieldset, [role="group"]') ?? first.parentElement?.parentElement ?? document).querySelectorAll('input')];
      return (inputs[inputs.indexOf(first) + which] as HTMLInputElement | undefined) ?? first;
    };
    let field: HTMLInputElement | null = null;
    if (tr.on === 'node') {
      const NODE_FIELDS: Record<string, [string, number]> = { position: ['node-x', 0], x: ['node-x', 0], y: ['node-x', 1], scale: ['node-scale', 0], rotation: ['node-rot', 0], opacity: ['node-op', 0], pivot: ['node-pivot', 0] };
      const [id, which] = NODE_FIELDS[tr.param] ?? [`node-${tr.param}`, 0];
      field = (tr.param === 'y' ? document.getElementById('node-y') as HTMLInputElement | null : null) ?? byId(id, which) ?? (tr.param === 'scale' ? byId('node-zoom') : null);
    } else {
      // An effect's or the shape's own parameter: the last such field (the effect's panel goes below the object's).
      const all = document.querySelectorAll<HTMLInputElement>(`[id="param-${tr.param}"]`);
      field = (tr.on === 'modifier' ? all[all.length - 1] : all[0]) ?? null;
    }
    if (!field) return;
    field.scrollIntoView({ block: 'center' });
    field.focus();
    field.select?.();
  }
  function selectKey(track: string, t: number) {
    editor.playing = false;
    setSelectedKeys([{ track, t }], { track, t });
    editor.setTime(t);
  }
  async function nudgeKey(e: KeyboardEvent, track: string, t0: number) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    e.stopPropagation();
    const step = (e.shiftKey ? 1 : 1 / fps) * (e.key === 'ArrowLeft' ? -1 : 1);
    const t = snap(Math.max(0, Math.min(Math.max(duration, t0), t0 + step)));
    if (t === t0) return;
    const moved = editor.moveKey(track, t0, t);
    selectKey(track, moved);
    await tick();
    document.querySelector<HTMLElement>(`[data-key="${CSS.escape(`${track}@${moved}`)}"]`)?.focus();
  }

  function adjacentKey(tr: Track, direction: -1 | 1) {
    const t = editor.time;
    const keys = [...tr.keys].sort((a, b) => a.t - b.t);
    const key = direction < 0
      ? [...keys].reverse().find((k) => k.t < t - 1e-6)
      : keys.find((k) => k.t > t + 1e-6);
    if (key) {
      editor.playing = false;
      setSelectedKeys([{ track: tr.id, t: key.t }], { track: tr.id, t: key.t });
      editor.setTime(key.t);
    }
  }

  // ── From key to key: those of the selected objects; with none selected, or none of them animated, everyone's.
  const jumpTracks = $derived.by(() => {
    const tracks = anim?.tracks ?? [];
    const ids = new Set([editor.activeNode?.id, ...editor.selectedNodes.map((n) => n.id)]);
    const own = tracks.filter((tr) => ids.has(tr.node));
    return own.length ? own : tracks;
  });
  const jumps = $derived.by(() => {
    const eps = 0.5 / fps;
    const times = jumpTracks.flatMap((tr) => tr.keys.map((k) => k.t));
    return { before: times.some((at) => at < editor.time - eps), after: times.some((at) => at > editor.time + eps && (anim?.infinite || at <= duration + eps)) };
  });
  function jumpKey(direction: -1 | 1) {
    editor.playing = false;
    editor.stepKey(jumpTracks, direction);
    // Zoomed in, the view goes to it.
    const hx = x(editor.time);
    if (area && (hx < area.scrollLeft || hx > area.scrollLeft + visible)) area.scrollLeft = hx - visible / 2;
  }
  // The playhead's time, on the ruler: centred on it, and held inside the view at both ends.
  const HEAD = 40;
  const headAt = $derived(x(Math.min(editor.time, duration)));
  const headShift = $derived(Math.max(-SIDE - headAt, Math.min(width + SIDE - HEAD - headAt, -HEAD / 2)));

  // ── Segment curves
  /** An easing's curve in a w × h box (with room for overshooting 0 to 1). */
  function curve(name: Ease | undefined, w: number, h: number, pad = 4) {
    if (name === 'hold') return `M0 ${h - pad} H${w} V${pad}`;
    const n = Math.max(8, Math.min(64, Math.round(w / 3)));
    let d = '';
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      d += `${i ? 'L' : 'M'}${(u * w).toFixed(1)} ${(h - pad - ease(name, u) * (h - pad * 2)).toFixed(1)}`;
    }
    return d;
  }
  let easeOpen = $state<string | null>(null);
  const selectedKey = $derived.by(() => {
    if (!selected || !anim) return null;
    const tr = anim.tracks.find((x) => x.id === selected!.track);
    return tr?.keys.find((k) => k.t === selected!.t) ? { tr, key: tr.keys.find((k) => k.t === selected!.t)! } : null;
  });
  function keydown(e: KeyboardEvent) {
    if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && selectedKeys.length) {
      e.preventDefault();
      e.stopPropagation();
      editor.removeKeys(selectedKeys);
      setSelectedKeys([]);
    }
  }

  // ── Repeats: how long a track's keys last and where their copies fall (faint diamonds).
  const span = (tr: Track) => (tr.keys.length ? Math.max(...tr.keys.map((k) => k.t)) - Math.min(...tr.keys.map((k) => k.t)) : 0);
  const lastKey = (tr: Track) => Math.max(...tr.keys.map((k) => k.t));
  function ghosts(tr: Track): number[] {
    const repeat = tr.repeat ?? 1;
    const s = span(tr);
    if (repeat === 1 || !(s > 0)) return [];
    const period = Math.max(s, tr.every ?? s, 1e-3);
    const first = Math.min(...tr.keys.map((k) => k.t));
    const out: number[] = [];
    for (let n = 1; (repeat === 0 || n < repeat) && first + n * period <= duration && out.length < 500; n++) {
      for (const k of tr.keys) {
        const t = k.t + n * period;
        if (t <= duration) out.push(t);
      }
    }
    return out;
  }

  // ── Track names: "Object · Effect · parameter"
  /** Placement values by their inspector names. */
  const NODE_PARAMS: Record<string, string> = { position: t('Position'), x: 'X', y: 'Y', scale: t('Scale'), rotation: t('Rotation'), opacity: t('Opacity'), pivot: t('Pivot') };
  function labelOf(tr: { node: string; on: string; modifier?: string; param: string }) {
    const n = editor.scene ? locateNode(editor.scene.objects, tr.node)?.node : undefined;
    const node = n?.name ?? '?';
    if (tr.on === 'composition') return { node, what: 'Time Remap', param: compositionParams[tr.param as keyof typeof compositionParams]?.label ?? tr.param };
    if (tr.on === 'node') return { node, what: '', param: NODE_PARAMS[tr.param] ?? tr.param };
    if (tr.on === 'shape') {
      const target = parsePathPointParam(tr.param);
      if (target && n?.kind === 'shape' && isPathContours(n.params.contours)) {
        const index = n.params.contours.flatMap(c => c.points).findIndex(p => p.id === target.id);
        return { node, what: t('Point {number}', { number: index + 1 }), param: target.field === 'point' ? t('Position') : target.field === 'in' ? t('In handle') : t('Out handle') };
      }
      const spec = n && n.kind === 'shape' ? shapeRegistry.get(n.shape)?.params[tr.param] : undefined;
      return { node, what: '', param: spec?.label ?? tr.param };
    }
    const m = editor.scene && tr.modifier ? locateModifier(editor.scene, tr.modifier)?.inst : undefined;
    const def = m ? registry.get(m.type) : undefined;
    return { node, what: m?.name || (def?.label ?? '?'), param: tr.param === 'enabled' ? 'On' : (def?.params[tr.param]?.label ?? tr.param) };
  }
  // ── Tracks grouped by object, in Stack panel order; each group collapses.
  /** Each object's colour in the timeline (its keys, their line, its bar), repeating every five objects. */
  const LAYER_COLORS = ['var(--tl-layer-1)', 'var(--tl-layer-2)', 'var(--tl-layer-3)', 'var(--tl-layer-4)', 'var(--tl-layer-5)'];
  let folded = $state<string[]>([]);
  const groups = $derived.by(() => {
    const tracks = anim?.tracks ?? [];
    if (!editor.scene || !tracks.length) return [];
    const order = [...walkNodes(editor.scene.objects)].map(({ node }) => node);
    const byNode = new Map<string, Track[]>();
    for (const tr of tracks) byNode.set(tr.node, [...(byNode.get(tr.node) ?? []), tr]);
    return order
      .filter((n) => byNode.has(n.id))
      .map((n, index) => {
        const list = byNode.get(n.id)!;
        // Times with any key of the object: its summary diamonds.
        const times = [...new Set(list.flatMap((tr) => tr.keys.map((k) => k.t)))].sort((a, b) => a - b);
        return { id: n.id, name: n.name, tracks: list, times, open: !folded.includes(n.id), color: LAYER_COLORS[index % LAYER_COLORS.length]! };
      });
  });
  const toggleFold = (id: string) => (folded = folded.includes(id) ? folded.filter((x) => x !== id) : [...folded, id]);

  // Ruler ticks: as many as fit (one every 56 px or more), with their label.
  const tickStep = $derived([1 / fps, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30].find((s) => (s / extent) * width >= 56) ?? 60);
  const ticks = $derived(Array.from({ length: Math.floor(extent / tickStep + 1e-6) + 1 }, (_, i) => Math.round(i * tickStep * 1000) / 1000));
  const tickLabel = (t: number) => (tickStep >= 1 ? `${t}s` : tickStep >= 0.1 ? `${t.toFixed(tickStep >= 0.25 ? 2 : 1).replace(/0$/, '')}s` : `${t.toFixed(2)}s`);
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section class="timeline" aria-label={t('Timeline')} onkeydown={keydown}>
  <header>
    <div class="transport" role="group" aria-label={t('Playback controls')}>
      <IconButton icon="to-start" label={t('Go to start')} onclick={() => editor.setTime(0)} />
      <IconButton icon="step-back" label={t('Previous frame')} disabled={editor.time <= 0} onclick={() => editor.stepFrame(-1)} />
      <IconButton icon="key-previous" label={t('Previous keyframe of the selection, or of any object')} disabled={!jumps.before} onclick={() => jumpKey(-1)} />
      <IconButton icon={editor.playing ? 'pause' : 'play'} label={editor.playing ? t('Pause animation (Space)') : t('Play animation (Space)')} active={editor.playing} onclick={() => editor.togglePlayback()} />
      <IconButton icon="key-next" label={t('Next keyframe of the selection, or of any object')} disabled={!jumps.after} onclick={() => jumpKey(1)} />
      <IconButton icon="step-forward" label={t('Next frame')} disabled={!anim?.infinite && editor.time >= lastFrame / fps - 1e-6} onclick={() => editor.stepFrame(1)} />
    </div>
    <div class="clock">
      <NumberField decimals={2} label={t('Current time')} value={editor.time} min={0} max={anim?.infinite ? undefined : duration} step={1 / fps} unit="s" width="72px" onchange={(v) => { editor.playing = false; editor.setTime(v); }} />
      <NumberField decimals={2} prefix="/" label={t('Animation duration')} value={duration} min={0.1} step={0.1} unit="s" width="72px" onchange={(v) => editor.setDuration(v)} />
    </div>
    <!-- Set once per scene: folded away in a menu. -->
    <Popover.Root>
      <Popover.Trigger class="playback-trigger" title={t('What playing does: infinite time, loop, autoplay')}>{t('Playback')} ▾</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content class="sv-menu playback-menu" align="start" sideOffset={4}>
          <label title={t('Keep procedural time running after the timeline ends')}><Checkbox checked={anim?.infinite === true} label={t('Infinite time')} onchange={(v) => editor.setInfiniteTime(v)} /> {t('Infinite')}</label>
          <label><Checkbox disabled={anim?.infinite === true} checked={!anim?.infinite && anim?.loop !== false} label={t('Loop')} onchange={(v) => editor.setLoop(v)} /> {t('Loop')}</label>
          <label title={t('Off: the timeline only moves with “Play the timeline” interactions')}><Checkbox checked={anim?.autoplay !== false} label={t('Autoplay')} onchange={(v) => editor.setAutoplay(v)} /> {t('Autoplay')}</label>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
    {#if selectedKey}
      <span class="rule" aria-hidden="true"></span>
      <span class="field">{t('Ease')}
        <Select value={selectedKey.key.ease ?? 'ease-in-out'} options={parseBezier(selectedKey.key.ease) ? [...EASES, selectedKey.key.ease!] : EASES} label={t('Ease')} width="104px" onchange={(v) => editor.setEase(selectedKey.tr.id, selectedKey.key.t, v as Ease)} />
      </span>
      <IconButton icon="trash" label={selectedKeys.length > 1 ? t('Delete {count} keyframes (Del)', { count: selectedKeys.length }) : t('Delete keyframe (Del)')} onclick={() => { editor.removeKeys(selectedKeys); setSelectedKeys([]); }} />
      <span class="rule" aria-hidden="true"></span>
      <!-- Repeat the whole track: how many times (0, forever) and how often (empty: back to back). -->
      <label class="field" title={t('How many times this track plays its keys. 0: until the end')}>{t('Repeat')}
        <NumberField value={selectedKey.tr.repeat ?? 1} min={0} step={1} unit="×" width="52px" onchange={(v) => editor.setRepeat(selectedKey.tr.id, v, selectedKey.tr.every)} />
      </label>
      {#if (selectedKey.tr.repeat ?? 1) !== 1}
        <label class="field" title={t('Seconds from the start of one repeat to the next. Shorter than the keys: back to back')}>{t('every')}
          <NumberField value={selectedKey.tr.every ?? span(selectedKey.tr)} min={0} step={0.1} unit="s" width="60px" onchange={(v) => editor.setRepeat(selectedKey.tr.id, selectedKey.tr.repeat ?? 1, v)} />
        </label>
      {/if}
    {/if}
    <IconButton icon="key-here" label={t('Key here (K): a keyframe at the playhead on what is animated in the selection')} disabled={!editor.selected} onclick={() => editor.keySelectionHere()} />
    <IconButton icon="marker" label={t('Add marker at current time')} onclick={() => editor.addMarker()} />
    <span class="spacer"></span>
    <!-- Timeline zoom (also ⌘ + wheel, or pinch, over the tracks). -->
    <span class="zoom">
      <IconButton icon="minus" label={t('Zoom out (⌘ + wheel)')} disabled={zoom <= 1} onclick={() => zoomTo(zoom / 1.5)} />
      <span class="pct">{Math.round(zoom * 100)}%</span>
      <IconButton icon="plus" label={t('Zoom in (⌘ + wheel)')} disabled={zoom >= maxZoom} onclick={() => zoomTo(zoom * 1.5)} />
      <IconButton icon="fit-width" label={t('Fit the whole duration')} disabled={zoom === 1} onclick={() => zoomTo(1)} />
    </span>
    <IconButton icon="down" label={t('Close timeline')} onclick={() => (editor.timelineOpen = false)} />
  </header>
  {#if anim?.markers?.length}
    <details class="markers">
      <summary>{t('Markers ({count})', { count: anim.markers.length })}</summary>
      {#each anim.markers as marker (marker.id)}
        <div class="marker-editor">
          <input value={marker.name} aria-label={t('Marker name')} onchange={(e) => editor.setMarker(marker.id, 'name', e.currentTarget.value)} onkeydown={(e) => e.stopPropagation()} />
          <NumberField value={marker.t} min={0} max={duration} step={1 / fps} unit="s" label={t('{name} time', { name: marker.name })} onchange={(t) => editor.setMarker(marker.id, 't', t)} />
          <IconButton icon="play" label={t('Go to {name}', { name: marker.name })} onclick={() => { editor.playing = false; editor.setTime(marker.t); }} />
          <IconButton icon="trash" label={t('Remove marker {name}', { name: marker.name })} onclick={() => editor.removeMarker(marker.id)} />
        </div>
      {/each}
    </details>
  {/if}
  <div class="body">
    <div class="labels">
      <!-- Above the layers: expand and collapse all. -->
      <div class="ruler-gap">
        {#if groups.length}
          <IconButton icon="expand-all" label={t('Expand all tracks')} onclick={() => (folded = [])} />
          <IconButton icon="collapse-all" label={t('Collapse all tracks')} onclick={() => (folded = groups.map((g) => g.id))} />
        {/if}
      </div>
      {#each groups as g (g.id)}
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions: the name button inside is the keyboard target. -->
        <div class="label group" style:--layer={g.color} data-first={g === groups[0] || undefined} data-selected={editor.activeNode?.id === g.id || undefined} onclick={() => (editor.selected = g.id)}>
          <button type="button" class="fold" aria-expanded={g.open} aria-label={g.open ? t('Fold {name}', { name: g.name }) : t('Unfold {name}', { name: g.name })} onclick={(e) => { e.stopPropagation(); toggleFold(g.id); }}>{g.open ? '▾' : '▸'}</button>
          <button type="button" class="name" title={t('Select {name}', { name: g.name })} onclick={() => (editor.selected = g.id)}>{g.name}</button>
          <span class="dim count">{g.tracks.length}</span>
        </div>
        {#if g.open}
          {#each g.tracks as tr (tr.id)}
            {@const l = labelOf(tr)}
            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions: a shortcut to select the object; the keys are the keyboard targets. -->
            <div class="label track" style:--layer={g.color} data-selected={editor.activeNode?.id === g.id || undefined} onclick={() => (editor.selected = g.id)} title={`${l.node}${l.what ? ` · ${l.what}` : ''} · ${l.param}`}>
              {#if l.what}<span class="dim">{l.what} · </span>{/if}<span class="param">{l.param}</span>{#if (tr.repeat ?? 1) !== 1}<span class="dim" title={t('Repeats')}>&nbsp;↻{tr.repeat === 0 ? '' : tr.repeat}</span>{/if}
              <span class="key-nav" aria-label={t('Navigate keyframes')}>
                <button type="button" title={t('Previous keyframe')} aria-label={t('Previous keyframe on {track}', { track: `${l.node} · ${l.param}` })} disabled={!tr.keys.some((k) => k.t < editor.time - 1e-6)} onclick={() => adjacentKey(tr, -1)}>‹</button>
                <button type="button" title={t('Next keyframe')} aria-label={t('Next keyframe on {track}', { track: `${l.node} · ${l.param}` })} disabled={!tr.keys.some((k) => k.t > editor.time + 1e-6)} onclick={() => adjacentKey(tr, 1)}>›</button>
              </span>
              <button type="button" class="x" title={t('Stop animating this')} aria-label={t('Remove track')} onclick={() => editor.removeTrack(tr.id)}>×</button>
            </div>
          {/each}
        {/if}
      {/each}
    </div>
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="lanes" bind:this={area} onwheel={wheel} onpointerdown={lanePointerDown}>
      <div class="inner" bind:this={inner} style:width="{width}px">
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="ruler" onpointerdown={scrub}>
        {#each ticks as t (t)}
          <span class="tick" style:left="{x(t)}px">{tickLabel(t)}</span>
        {/each}
        {#each anim?.markers ?? [] as marker (marker.id)}
          <button type="button" class="marker" style:left="{x(marker.t)}px" title={`${marker.name} · ${marker.t.toFixed(2)} s`} aria-label={t('Go to marker {name}', { name: marker.name })} onpointerdown={(e) => e.stopPropagation()} onclick={() => { editor.playing = false; editor.setTime(marker.t); }}></button>
        {/each}
      </div>
      {#each groups as g (g.id)}
        <!-- Object row: a small diamond wherever it has a key (takes the playhead to that time). -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="lane group" style:--layer={g.color} data-first={g === groups[0] || undefined} data-selected={editor.activeNode?.id === g.id || undefined}>
          {#if g.times.length > 1}
            <button type="button" class="span" style:left="{x(g.times[0]!)}px" style:width="{x(g.times.at(-1)!) - x(g.times[0]!)}px"
              title={t('{name}: drag to move all its keys', { name: g.name })} aria-label={t('Select {name} and all its keys', { name: g.name })}
              onpointerdown={(e) => dragLayer(e, g)}></button>
          {/if}
          {#each g.times as time (time)}
            <button
              type="button"
              class="key summary"
              style:left="{x(time)}px"
              title={`${time.toFixed(2)} s`}
              aria-label={t('{name}: keyframes at {time} seconds', { name: g.name, time: time.toFixed(2) })}
              onpointerdown={(e) => { e.stopPropagation(); editor.setTime(time); }}
              onclick={(e) => { if (e.detail === 0) { editor.playing = false; editor.setTime(time); } }}
            ></button>
          {/each}
        </div>
        {#if g.open}
          {#each g.tracks as tr (tr.id)}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="lane" style:--layer={g.color} data-selected={editor.activeNode?.id === g.id || undefined}>
          {#each tr.keys.slice(0, -1) as a, i (a.t)}
            {@const b = tr.keys[i + 1]!}
            {@const w = Math.max(1, x(b.t) - x(a.t))}
            {@const id = `${tr.id}@${a.t}`}
            <Popover.Root open={easeOpen === id} onOpenChange={(o) => (easeOpen = o ? id : null)}>
              <Popover.Trigger
                class="segment"
                style="left: {x(a.t)}px; width: {w}px"
                title={t('{ease} — click to change the ease', { ease: a.ease ?? 'ease-in-out' })}
                aria-label={t('Ease from {from} to {to} s: {ease}', { from: a.t.toFixed(2), to: b.t.toFixed(2), ease: a.ease ?? 'ease-in-out' })}
                data-on={easeOpen === id || (selected?.track === tr.id && selected.t === a.t) || undefined}
                data-hold={a.ease === 'hold' || undefined}
                onpointerdown={(e: PointerEvent) => { if (!e.shiftKey) e.stopPropagation(); }}
              >
                <span class="band" aria-hidden="true"></span>
                <svg width={w} height="24" aria-hidden="true"><path d={curve(a.ease, w, 24, 5)} /></svg>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content class="sv-menu ease-menu" sideOffset={4}>
                  <!-- A curve drawn by hand: starts from the named one (its closest Bézier) and becomes Custom. -->
                  <BezierField value={bezierOf(a.ease) ?? [0.65, 0, 0.35, 1]} custom={!!parseBezier(a.ease)}
                    onchange={(points, final) => { editor.setEase(tr.id, a.t, bezierEase(points), final); selected = { track: tr.id, t: a.t }; }} />
                  <div class="ease-list">
                  {#each EASES as e (e)}
                    <button
                      type="button"
                      class="sv-menu-item ease-item"
                      data-current={(a.ease ?? 'ease-in-out') === e || undefined}
                      onclick={() => { editor.setEase(tr.id, a.t, e); selected = { track: tr.id, t: a.t }; easeOpen = null; }}
                    >
                      <svg width="28" height="18" aria-hidden="true"><path d={curve(e, 28, 18, 3)} /></svg>
                      {e}
                    </button>
                  {/each}
                  </div>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          {/each}
          <!-- After the last key the value stays: a faint line to the end. -->
          {#if (tr.repeat ?? 1) === 1 && lastKey(tr) < duration}<span class="rest" style:left="{x(lastKey(tr))}px" style:width="{x(duration) - x(lastKey(tr))}px" aria-hidden="true"></span>{/if}
          {#each ghosts(tr) as t, i (i)}
            <span class="key ghost" style:left="{x(t)}px" aria-hidden="true"></span>
          {/each}
          {#each tr.keys as k (k.t)}
            {@const selectedHere = selectedKeys.some((item) => item.track === tr.id && item.t === k.t)}
            {@const scaleHandle = selectedHere && selectedBounds.scalable && k.t === selectedBounds.max}
            <button
              type="button"
              class="key"
              data-selected={selectedHere || undefined}
              data-hold={k.ease === 'hold' || undefined}
              style:left="{x(k.t)}px"
              title={`${k.t.toFixed(2)} s · ${k.ease ?? 'ease-in-out'} · ${scaleHandle ? t('drag to scale selected keys') : t('drag to move')} · ${t('double click to edit its value')} · ${t('Del remove')}`}
              aria-label={(({ node, what, param }) => t('{track}: keyframe at {time} seconds', { track: [node, what, param].filter(Boolean).join(' · '), time: k.t.toFixed(2) }))(labelOf(tr))}
              aria-keyshortcuts="ArrowLeft ArrowRight Delete"
              data-key={`${tr.id}@${k.t}`}
              data-track={tr.id}
              data-time={k.t}
              data-scale-handle={scaleHandle || undefined}
              onpointerdown={(e) => dragKey(e, tr.id, k.t)}
              onclick={(e) => { if (e.detail === 0) selectKey(tr.id, k.t); }}
              ondblclick={(e) => { e.stopPropagation(); void editKey(tr, k.t); }}
              onkeydown={(e) => nudgeKey(e, tr.id, k.t)}
            ></button>
          {/each}
        </div>
      {/each}
        {/if}
      {/each}
      <!-- Each of the ruler's times, down through the rows. -->
      <div class="grid" aria-hidden="true">{#each ticks as t (t)}<span style:left="{x(t)}px"></span>{/each}</div>
      {#if extent > duration}
        <span class="past" style:left="{x(duration)}px" aria-hidden="true"></span>
      {/if}
      {#if marquee}
        <span class="marquee" aria-hidden="true" style:left="{marquee.left}px" style:top="{marquee.top}px" style:width="{marquee.width}px" style:height="{marquee.height}px"></span>
      {/if}
      {#if !anim?.tracks.length && editor.showInfo}<p class="empty">{t('Click the ◇ next to any value to animate it: it becomes a keyframe here. Move the playhead, change the value, and another keyframe is added.')}</p>{/if}
      <span class="head" style:left="{headAt}px" aria-hidden="true"><span class="head-time" style:left="{headShift}px" style:width="{HEAD}px">{editor.time.toFixed(2)}</span></span>
      </div>
    </div>
  </div>
</section>

<style>
  .timeline { display: flex; flex-direction: column; min-height: 0; min-width: 0; background: var(--sv-surface-panel); border-top: var(--sv-border-1) solid var(--sv-rule-default); }
  /* In a narrow column (a widened side panel) the bar scrolls sideways instead of pushing the timeline out. */
  header { display: flex; align-items: center; gap: var(--sv-space-4); height: 32px; padding: 0 var(--sv-space-8); flex: none; overflow-x: auto; overflow-y: hidden; scrollbar-width: thin; border-bottom: var(--sv-border-1) solid var(--sv-rule-default); }
  /* One block: the buttons share the border between them, as the clock's two fields do. */
  .transport { display: flex; flex: none; border: var(--sv-border-1) solid var(--sv-rule-field); background: var(--sv-surface-field); }
  .transport :global(.sv-icon-button) { width: 26px; height: 20px; }
  .transport :global(.sv-icon-button + .sv-icon-button) { border-left: var(--sv-border-1) solid var(--sv-rule-field); }
  .clock { display: flex; flex: none; margin: 0 var(--sv-space-4); font-variant-numeric: tabular-nums; }
  .clock :global(.sv-field + .sv-field) { margin-left: -1px; }
  .clock :global(.sv-field:hover), .clock :global(.sv-field:focus-within) { position: relative; z-index: 1; }
  :global(.playback-trigger) { flex: none; height: 22px; padding: 0 var(--sv-space-8); font: inherit; color: var(--sv-text-secondary); white-space: nowrap; background: none; border: 0; cursor: pointer; }
  :global(.playback-trigger:hover), :global(.playback-trigger[data-state='open']) { color: var(--sv-text-primary); background: var(--sv-surface-hover); }
  :global(.playback-menu label) { display: flex; align-items: center; gap: var(--sv-space-8); height: 26px; padding: 0 var(--sv-space-8); color: var(--sv-text-primary); white-space: nowrap; cursor: pointer; }
  .dim { color: var(--sv-text-muted); }
  .rule { width: 1px; height: 16px; margin: 0 var(--sv-space-6); background: var(--sv-rule-default); }
  .field { display: flex; align-items: center; gap: var(--sv-space-6); color: var(--sv-text-secondary); }
  .spacer { flex: 1; }
  .markers { padding: 4px 8px; border-bottom: 1px solid var(--sv-rule-default); color: var(--sv-text-secondary); flex: none; max-height: 150px; overflow-y: auto; }
  .markers summary { cursor: pointer; }
  .marker-editor { display: flex; align-items: center; gap: 6px; padding-top: 4px; }
  .marker-editor input { width: 140px; min-width: 0; font: inherit; color: var(--sv-text-primary); background: var(--sv-surface-field); border: 1px solid var(--sv-rule-field); }
  .marker { position: absolute; bottom: 0; z-index: 2; width: 8px; height: 9px; padding: 0; translate: -50% 0; background: var(--sv-accent-fill); border: 0; clip-path: polygon(0 0, 100% 0, 100% 60%, 50% 100%, 0 60%); cursor: pointer; }
  .marker:focus-visible { outline: 2px solid var(--sv-text-primary); clip-path: none; }
  .body { display: grid; grid-template-columns: 220px 1fr; flex: 1; min-height: 0; overflow-y: auto; }
  .labels { border-right: var(--sv-border-1) solid var(--sv-rule-default); }
  .ruler-gap, .ruler { height: 20px; border-bottom: var(--sv-border-1) solid var(--sv-rule-default); }
  .ruler-gap { display: flex; align-items: center; justify-content: flex-end; gap: 2px; padding: 0 var(--sv-space-4); }
  .ruler-gap :global(.sv-icon-button) { width: 16px; height: 16px; }
  .ruler-gap :global(.sv-icon) { width: 12px; height: 12px; }
  /* Layer colours: a palette that repeats every five objects (mid tones, readable on light and dark). */
  .timeline { --tl-layer-1: #22b394; --tl-layer-2: #4a86e8; --tl-layer-3: #e0962a; --tl-layer-4: #d2559c; --tl-layer-5: #8c6ce0; }
  /* An object is a header band with its colour on the left; its tracks hang under it, separated by a hairline. */
  .label, .lane { height: 24px; border-bottom: var(--sv-border-1) solid color-mix(in srgb, var(--sv-rule-default) 55%, transparent); }
  .label.group, .lane.group { background: color-mix(in srgb, var(--layer) 10%, var(--sv-surface-raised)); border-bottom-color: var(--sv-rule-default); }
  .label.group { cursor: pointer; box-shadow: inset 3px 0 0 var(--layer); }
  /* The selected object: its band and tracks take more of its colour. */
  .label.group[data-selected], .lane.group[data-selected] { background: color-mix(in srgb, var(--layer) 26%, var(--sv-surface-raised)); }
  .label.track[data-selected], .lane[data-selected]:not(.group) { background: color-mix(in srgb, var(--layer) 7%, transparent); }
  .label.track { box-shadow: inset 3px 0 0 color-mix(in srgb, var(--layer) 35%, transparent); }
  .label { position: relative; display: flex; align-items: center; padding: 0 var(--sv-space-8); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: var(--sv-font-size-11); }
  .label.group { gap: var(--sv-space-4); padding-left: var(--sv-space-8); }
  .label.group button { padding: 0; font: inherit; color: var(--sv-text-primary); background: none; border: 0; cursor: pointer; }
  .label.group .fold { width: 14px; color: var(--sv-text-muted); }
  .label.group .name { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-weight: var(--sv-font-weight-bold); }
  .label.group .count { margin-left: auto; font-size: var(--sv-font-size-10); }
  .label.track { padding-left: 26px; padding-right: 48px; color: var(--sv-text-secondary); cursor: pointer; }
  .label.track .param { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .key-nav { position: absolute; right: 22px; display: flex; align-items: center; opacity: 0.55; }
  .key-nav button { width: 13px; height: 16px; padding: 0; color: var(--sv-text-secondary); background: none; border: 0; font: 14px/1 var(--sv-font-mono, monospace); cursor: pointer; }
  .key-nav button:hover:not(:disabled), .key-nav button:focus-visible { color: var(--sv-accent-text); opacity: 1; }
  .key-nav button:disabled { opacity: 0.25; cursor: default; }
  .label.track:hover .key-nav { opacity: 1; }
  /* The object's span: from its first key to its last, like a layer bar. */
  .lane.group .span { position: absolute; top: 9px; height: 6px; padding: 0; background: color-mix(in srgb, var(--layer) 30%, transparent); border: 0; cursor: grab; }
  .lane.group .span:hover, .lane.group[data-selected] .span { background: color-mix(in srgb, var(--layer) 50%, transparent); }
  .key.summary { z-index: 1; }
  .key.summary { width: 7px; height: 7px; background: var(--layer); border-color: transparent; cursor: pointer; }
  .label .param { color: var(--sv-text-secondary); }
  .label.track:hover .param { color: var(--sv-text-primary); }
  .label .x { position: absolute; right: 4px; padding: 0 4px; font: inherit; color: var(--sv-text-muted); background: var(--sv-surface-panel); border: 0; cursor: pointer; visibility: hidden; }
  .label:hover .x { visibility: visible; }
  .key.ghost { opacity: 0.3; pointer-events: none; }
  .rest { position: absolute; top: 11px; height: 0; border-top: 1px dashed color-mix(in srgb, var(--layer) 45%, transparent); pointer-events: none; }
  .label .x:hover { color: var(--sv-signal-error); }
  .lanes { position: relative; min-width: 0; overflow-x: auto; overflow-y: hidden; scrollbar-width: thin; user-select: none; }
  .inner { position: relative; min-height: 100%; margin: 0 12px; }
  /* Over the rows' bands and under the keys. */
  .grid { position: absolute; inset: 21px 0 0; z-index: 0; pointer-events: none; }
  .grid span { position: absolute; top: 0; bottom: 0; width: 1px; background: color-mix(in srgb, var(--sv-text-primary) 9%, transparent); }
  .marquee { position: absolute; z-index: 5; border: 1px solid var(--sv-accent-fill); background: color-mix(in srgb, var(--sv-accent-fill) 12%, transparent); pointer-events: none; }
  .zoom { display: flex; align-items: center; gap: 2px; }
  .zoom .pct { min-width: 38px; text-align: center; font-variant-numeric: tabular-nums; color: var(--sv-text-muted); font-size: var(--sv-font-size-10); }
  .ruler { position: relative; cursor: ew-resize; }
  /* Ticks: a short mark at the bottom of the ruler and its time beside it. */
  .tick { position: absolute; top: 0; bottom: 0; padding-left: 4px; font-size: var(--sv-font-size-10); color: var(--sv-text-muted); line-height: 18px; }
  .tick::before { content: ''; position: absolute; left: 0; bottom: 0; width: 1px; height: 5px; background: var(--sv-rule-strong); }
  .lane { position: relative; cursor: ew-resize; }
  .key {
    position: absolute;
    top: 50%;
    z-index: 1;
    width: 9px;
    height: 9px;
    padding: 0;
    translate: -50% -50%;
    rotate: 45deg;
    /* In its object's colour; the selected keyframe is marked with an outline. */
    background: var(--layer, var(--sv-text-secondary));
    border: 1px solid color-mix(in srgb, var(--sv-overlay-ink) 60%, transparent);
    cursor: grab;
  }
  .key:hover { background: color-mix(in srgb, var(--layer, var(--sv-text-secondary)) 70%, var(--sv-text-primary)); }
  :global(.segment) { position: absolute; top: 0; height: 100%; padding: 0; background: none; border: 0; cursor: pointer; overflow: visible; }
  /* Between two keys: a 2 px line on whole pixels (centred in the 23 px row it fell on half a pixel and
     blurred differently from row to row); its easing curve shows on hover or when the segment is chosen. */
  :global(.segment .band) { position: absolute; left: 0; right: 0; top: 11px; height: 2px; background: var(--layer); opacity: 0.75; }
  :global(.segment svg) { position: absolute; inset: 0; display: block; overflow: visible; opacity: 0; }
  :global(.segment path) { fill: none; stroke: var(--layer); stroke-width: 1.5; }
  :global(.segment:hover svg), :global(.segment[data-on] svg) { opacity: 1; }
  :global(.segment:hover .band), :global(.segment[data-on] .band) { opacity: 0.25; }
  /* Hold: the value doesn't travel, it jumps at the next key. */
  :global(.segment[data-hold] .band) { height: 0; background: none; border-top: 2px dotted var(--layer); }
  /* The hand-drawn curve on the left, the named ones on the right. */
  :global(.sv-menu.ease-menu) { display: flex; align-items: flex-start; width: max-content; max-width: calc(100vw - 16px); }
  :global(.ease-menu .ease-list) { flex: none; width: 160px; }
  :global(.ease-menu .bezier) { flex: none; }
  :global(.ease-item) { width: 100%; font: inherit; background: none; border: 0; text-align: left; }
  :global(.ease-item:hover), :global(.ease-item:focus-visible) { background: var(--sv-surface-hover); }
  :global(.ease-item svg) { flex: none; overflow: visible; }
  :global(.ease-item path) { fill: none; stroke: var(--sv-text-secondary); stroke-width: 1.25; }
  :global(.ease-item[data-current]) { color: var(--sv-accent-text); }
  :global(.ease-item[data-current] path) { stroke: var(--sv-accent-text); }
  .key[data-hold] { border-radius: 0; background: var(--sv-surface-panel); border-color: var(--layer, var(--sv-text-secondary)); }
  .key[data-hold]:hover { border-color: var(--sv-text-primary); }
  .key[data-selected] { background: var(--sv-text-primary); border-color: var(--layer, var(--sv-accent-fill)); outline: 1.5px solid var(--layer, var(--sv-accent-fill)); outline-offset: 1.5px; }
  .key[data-scale-handle] { cursor: ew-resize; box-shadow: 0 0 0 2px var(--sv-text-primary); }
  /* After the scene's end: its keys are still there to be dragged back, veiled. */
  .past { position: absolute; top: 0; right: calc(-1 * 12px); bottom: 0; z-index: 2; pointer-events: none; background: color-mix(in srgb, var(--sv-surface-panel) 62%, transparent); border-left: var(--sv-border-1) solid var(--sv-text-muted); }
  .head { position: absolute; z-index: 3; top: 0; bottom: 0; width: 1px; background: var(--sv-timeline-playhead); pointer-events: none; }
  .head-time { position: absolute; top: 2px; height: 15px; font-size: var(--sv-font-size-10); line-height: 15px; text-align: center; font-variant-numeric: tabular-nums; color: var(--sv-surface-panel); background: var(--sv-timeline-playhead); }
  .empty { margin: var(--sv-space-12) 0; color: var(--sv-text-muted); font-size: var(--sv-font-size-11); max-width: 520px; }
</style>
