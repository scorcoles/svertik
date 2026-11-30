<script lang="ts">
  import { t } from '@svertik/ui';
  // Motion path on the canvas: the selected object's trajectory (one dot per frame, one square per key).
  // A key is dragged to change where the object is at that time; a click on it moves the playhead there.
  // The line itself takes no clicks: it runs through the object, which must stay draggable. On a position track each key has Bézier handles that
  // bend the path: dragged, they stay opposite (smooth); with Alt, each one goes its own way. Alt-click on a
  // key turns it into a corner, or back to automatic.
  import { apply, invert, pivotPoint, placementOf, type Mat, type NodeInfo, type SceneNode, type Vec2 } from '@svertik/engine';
  import type { Editor } from './editor.svelte';
  import { dragTangent, motionPath, positionAt } from './motion-path';

  let { editor, node, info, parent, stageMatrix, clientToDoc }: { editor: Editor; node: SceneNode; info: NodeInfo; parent: Mat; stageMatrix: Mat; clientToDoc: (x: number, y: number) => [number, number] | null } = $props();

  const path = $derived.by(() => {
    void editor.time;
    const p = placementOf(node);
    const origin = apply(info.matrix, pivotPoint(info.bounds, p.pivot));
    return motionPath(editor.animation, node.id, origin, parent, editor.time, { x: node.transform?.x ?? 0, y: node.transform?.y ?? 0 });
  });
  const screen = (q: Vec2) => apply(stageMatrix, q);
  const line = $derived(path ? path.frames.map((q) => screen(q).map((v) => v.toFixed(1)).join(',')).join(' ') : '');
  const locked = $derived(editor.isLocked(node.id) || editor.playing);
  /** Document → the parent's axes, where x and y live (a difference, without translation). */
  const inv = $derived(invert([parent[0], parent[1], parent[2], parent[3], 0, 0]));

  function dragHandle(e: PointerEvent, key: number, side: 'in' | 'out') {
    if (e.button !== 0 || !path || locked) return;
    e.preventDefault(); e.stopPropagation();
    const k = path.keys[key]!, el = e.currentTarget as SVGElement;
    if (!k.in && !k.out) return;
    el.setPointerCapture(e.pointerId);
    editor.flush();
    const local = (end: Vec2 | undefined): Vec2 => (end ? apply(inv, [end[0] - k.point[0], end[1] - k.point[1]]) : [0, 0]);
    const initial = { in: local(k.in), out: local(k.out) };
    const other = side === 'in' ? initial.out : initial.in;
    const move = (ev: PointerEvent) => {
      const q = clientToDoc(ev.clientX, ev.clientY);
      if (!q) return;
      const to = apply(inv, [q[0] - k.point[0], q[1] - k.point[1]]);
      editor.setPositionTangents(node.id, k.t, dragTangent(side, to, other, !ev.altKey));
    };
    const up = (ev: PointerEvent) => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      if (ev.type === 'pointercancel') editor.setPositionTangents(node.id, k.t, k.auto ? null : initial, true);
      else editor.flush();
    };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }

  function drag(e: PointerEvent, key: number) {
    if (e.button !== 0 || !path) return;
    e.preventDefault(); e.stopPropagation();
    const k = path.keys[key]!, el = e.currentTarget as SVGElement;
    if (locked) { editor.playing = false; editor.setTime(k.t); return; }
    if (e.altKey && path.position) { editor.flush(); editor.setPositionTangents(node.id, k.t, k.corner ? null : { in: [0, 0], out: [0, 0] }, true); return; }
    el.setPointerCapture(e.pointerId);
    editor.flush();
    const start = clientToDoc(e.clientX, e.clientY);
    const from = positionAt(path, k.t, [placementOf(node).x, placementOf(node).y]);
    let moved = false;
    const move = (ev: PointerEvent) => {
      const q = clientToDoc(ev.clientX, ev.clientY);
      if (!q || !start) return;
      let d: Vec2 = [q[0] - start[0], q[1] - start[1]];
      if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 3) return;
      moved = true;
      if (ev.shiftKey) d = Math.abs(d[0]) > Math.abs(d[1]) ? [d[0], 0] : [0, d[1]];
      const [dx, dy] = apply(inv, d);
      editor.setPositionKey(node.id, k.t, from[0] + dx, from[1] + dy);
    };
    const up = (ev: PointerEvent) => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      if (ev.type === 'pointercancel' && moved) { editor.setPositionKey(node.id, k.t, from[0], from[1], true); return; }
      if (moved) editor.flush();
      else { editor.playing = false; editor.setTime(k.t); }
    };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }

</script>

{#if path && path.frames.length > 1}
  <svg class="motion-path" data-playing={editor.playing || undefined} aria-hidden="true">
    <polyline class="under" points={line} />
    <polyline points={line} />
    {#each path.frames as q, i (i)}
      {@const [cx, cy] = screen(q)}
      <circle class="frame" {cx} {cy} r="1.6" />
    {/each}
    {#if path.position && !editor.playing}
      {#each path.keys as k, i (k.t)}
        {@const [x, y] = screen(k.point)}
        {#each [['in', k.in], ['out', k.out]] as const as [side, end] (side)}
          {#if end && !k.corner}
            {@const [hx, hy] = screen(end)}
            <line class="arm" x1={x} y1={y} x2={hx} y2={hy} />
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <circle class="handle" data-auto={k.auto || undefined} data-locked={locked || undefined} cx={hx} cy={hy} r="3.5" onpointerdown={(e) => dragHandle(e, i, side)}>
              <title>{t('Path handle: drag to bend the path (Alt moves it alone)')}</title>
            </circle>
          {/if}
        {/each}
      {/each}
    {/if}
    {#each path.keys as k, i (k.t)}
      {@const [x, y] = screen(k.point)}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <rect class="key" data-current={k.current || undefined} data-locked={locked || undefined} x={x - 4} y={y - 4} width="8" height="8" onpointerdown={(e) => drag(e, i)}>
        <title>{path.position
          ? t('Position key at {time} s: drag to move it (⇧ keeps one axis), click to go there, Alt-click for a corner or a smooth curve', { time: k.t.toFixed(2) })
          : t('Position key at {time} s: drag to move it (⇧ keeps one axis), click to go there', { time: k.t.toFixed(2) })}</title>
      </rect>
    {/each}
  </svg>
{/if}

<style>
  .motion-path { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; }
  polyline { fill: none; stroke: var(--sv-accent-fill); stroke-width: 1; stroke-linejoin: round; }
  polyline.under { stroke: var(--sv-overlay-ink-strong); stroke-width: 3; opacity: 0.6; }
  .frame { fill: var(--sv-accent-fill); stroke: var(--sv-overlay-ink-strong); stroke-width: 0.5; }
  .key { fill: var(--sv-overlay-ink-strong); stroke: var(--sv-accent-fill); stroke-width: 1.5; pointer-events: all; cursor: move; }
  .key[data-current] { fill: var(--sv-accent-fill); }
  .key[data-locked] { cursor: pointer; }
  .arm { stroke: var(--sv-accent-fill); stroke-width: 1; opacity: 0.7; }
  .handle { fill: var(--sv-accent-fill); stroke: var(--sv-overlay-ink-strong); stroke-width: 1; pointer-events: all; cursor: move; }
  .handle[data-auto] { fill: var(--sv-overlay-ink-strong); stroke: var(--sv-accent-fill); }
  .handle[data-locked] { pointer-events: none; }
  [data-playing] .key, [data-playing] .handle { pointer-events: none; }
</style>
