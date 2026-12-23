<script lang="ts">
  import { t } from '@svertik/ui';
  import type { ModifierInstance, SceneNode } from '@svertik/engine';
  import { IconButton, StackItem, type IconName } from '@svertik/ui';
  import { onDestroy, tick } from 'svelte';
  import { locateModifier, locateNode, registry, selectors, signalEffectors, type Editor } from './editor.svelte';
  import PanelHeader from './PanelHeader.svelte';
  import { categoryOf, familyColor } from './command';
  /** A group made for an effect that works on a group's objects (Physics): drawn with that effect's icon. */
  const containerOf = (n: SceneNode): IconName | undefined => {
    const inst = n.stack.find((m) => m.enabled !== false && registry.get(m.type)?.group);
    return inst ? (inst.type as IconName) : undefined;
  };

  let { editor }: { editor: Editor } = $props();

  // Tree keyboard: ↑↓ move to the previous/next visible row and select it (as in a layers panel);
  // Home/End jump to the first/last. ⌥↑↓ is left to the editor (it reorders).
  // Type-ahead (ARIA tree pattern): typing letters jumps to the next visible row whose name starts with
  // them. While a row has focus, letters search the tree instead of reaching the editor's shortcuts.
  let typed = '';
  let typedTimer: ReturnType<typeof setTimeout> | undefined;
  function typeAhead(e: KeyboardEvent, row: HTMLElement, items: HTMLElement[]) {
    clearTimeout(typedTimer);
    typedTimer = setTimeout(() => (typed = ''), 600);
    typed += e.key.toLowerCase();
    const start = items.indexOf(row);
    // A single repeated letter cycles through the rows starting with it.
    const query = [...typed].every((c) => c === typed[0]) ? typed[0]! : typed;
    const from = query.length === 1 ? start + 1 : start;
    const order = [...items.slice(from), ...items.slice(0, from)];
    const next = order.find((el) => (el.dataset.label ?? '').toLowerCase().startsWith(query));
    if (next && next !== row) {
      next.click();
      next.focus();
    }
  }

  const i_isLast = (row: HTMLElement) => {
    const items = rows?.querySelectorAll<HTMLElement>('[role="treeitem"]');
    return !!items && items[items.length - 1] === row;
  };

  function treeKey(e: KeyboardEvent) {
    const row = (e.target as HTMLElement).closest<HTMLElement>('[role="treeitem"]');
    if (!rows || !row || e.target !== row || e.altKey || e.metaKey || e.ctrlKey) return;
    if (e.key.length === 1 && /\S/.test(e.key) && e.key !== '/') {
      e.preventDefault();
      e.stopPropagation();
      if (more) {
        // Draw the rest first, then search (rows are created on the next tick).
        showAll();
        void tick().then(() => rows && typeAhead(e, row, [...rows.querySelectorAll<HTMLElement>('[role="treeitem"]')]));
        return;
      }
      typeAhead(e, row, [...rows.querySelectorAll<HTMLElement>('[role="treeitem"]')]);
      return;
    }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
    if (e.key === 'End' && more) {
      e.preventDefault();
      showAll();
      void tick().then(() => {
        const last = [...(rows?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])].pop();
        last?.click();
        last?.focus();
      });
      return;
    }
    if (e.key === 'ArrowDown' && more && i_isLast(row)) shown += CHUNK;
    const items = [...rows.querySelectorAll<HTMLElement>('[role="treeitem"]')];
    const i = items.indexOf(row);
    const next = e.key === 'Home' ? items[0] : e.key === 'End' ? items[items.length - 1] : items[i + (e.key === 'ArrowUp' ? -1 : 1)];
    e.preventDefault();
    if (!next || next === row) return;
    next.click();
    next.focus();
  }

  // A row clicked with the mouse lets go of the focus, so the arrow keys move the selection on the canvas (as
  // in other design tools). Reached with the keyboard, the tree keeps them to walk its rows.
  function releaseFocus(e: PointerEvent) {
    const row = (e.target as Element).closest('[role="treeitem"]');
    if (!row || (e.target as Element).closest('input, textarea, select, [contenteditable="true"]')) return;
    requestAnimationFrame(() => {
      const active = document.activeElement as HTMLElement | null;
      if (active && row.contains(active) && !active.matches('input, textarea, select, [contenteditable="true"]')) active.blur();
    });
  }

  // Long scenes: the top-level objects are drawn in batches of CHUNK as the list scrolls near its end
  // (building a thousand rows up front cost about half a second). Selecting something further down, or
  // Home/End and type-ahead, first extend the batch to reach it.
  const CHUNK = 80;
  let shown = $state(CHUNK);
  let lastScene: unknown = null;
  $effect(() => {
    // A new document starts from the first batch again.
    if (editor.scene !== lastScene) (lastScene = editor.scene), (shown = CHUNK);
  });
  // With layers, the stack lists the active layer's objects.
  const top = $derived(editor.scene ? editor.root.slice(0, shown) : []);
  const more = $derived(editor.scene ? editor.root.length - top.length : 0);
  const holds = (n: SceneNode, id: string): boolean =>
    n.id === id || stackHolds(n.stack, id) || (n.children ?? []).some((c) => holds(c, id));
  const stackHolds = (list: ModifierInstance[], id: string): boolean => list.some((m) => m.id === id || stackHolds(m.children ?? [], id));
  $effect(() => {
    const id = editor.selected;
    const objects = editor.scene ? editor.root : undefined;
    if (!id || !objects || objects.length <= shown) return;
    const at = objects.findIndex((n) => holds(n, id));
    if (at >= shown) shown = at + CHUNK;
  });
  let sentinel = $state<HTMLElement>();
  $effect(() => {
    if (!sentinel || !rows) return;
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) shown += CHUNK; }, { root: rows, rootMargin: '200px' });
    io.observe(sentinel);
    return () => io.disconnect();
  });
  /** Draws every row (for Home/End and type-ahead, which must see the whole list). */
  const showAll = () => {
    if (editor.scene && shown < editor.root.length) shown = editor.root.length;
  };

  // Keep the selection (including what was just added) in view in the stack.
  let rows = $state<HTMLElement>();
  $effect(() => {
    void editor.selected;
    queueMicrotask(() => rows?.querySelector('[data-selected]')?.scrollIntoView({ block: 'nearest' }));
  });

  // While the command line is open: where the effect it would add lands (a line under the row it goes
  // after, or an outline round the container it goes into). Uses the same rule as editor.add.
  const lastVisible = (m: ModifierInstance): string => {
    while (m.children?.length && !editor.isCollapsed(m.id)) m = m.children[m.children.length - 1]!;
    return m.id;
  };
  const insert = $derived.by((): { id: string; where: 'after' | 'inside' } | null => {
    const type = editor.commandPreview;
    const spot = type ? editor.insertion(type) : null;
    if (!spot) return null;
    if (spot.where === 'inside') return { id: spot.at!.inst.id, where: 'inside' };
    if (spot.where === 'after') return { id: lastVisible(spot.at!.inst), where: 'after' };
    const last = spot.owner.stack[spot.owner.stack.length - 1];
    if (!last || spot.owner.locked || editor.isCollapsed(spot.owner.id)) return { id: spot.owner.id, where: spot.owner.stack.length ? 'inside' : 'after' };
    return { id: lastVisible(last), where: 'after' };
  });
  $effect(() => {
    if (!insert) return;
    queueMicrotask(() => rows?.querySelector('[data-insert]')?.scrollIntoView({ block: 'nearest' }));
  });

  // Dragging: before or after a row, inside (the middle half of a row that takes children: at the end), or first
  // (the lower part of an open container with children: the line sits under the row, where the effect will go).
  type Where = 'before' | 'after' | 'inside' | 'first';
  let drag = $state<{ id: string; kind: 'node' | 'modifier' } | null>(null);
  /** `out`: an "after" that lands further out than the row (moved left at the bottom of a last row): after a
   * container (`after`), or at the end of an object's stack (`end`); `depth` is the level its line is drawn at. */
  type Out = { kind: 'after'; id: string } | { kind: 'end'; node: string };
  let drop = $state<{ id: string; where: Where; out?: Out; depth?: number } | null>(null);
  let invalidDrop = $state<string | null>(null);

  /** Where in the row the pointer is: a row that can't take the dragged one inside only has a top and a bottom half. */
  // Measured on the row itself, not its wrapper: the gap opened for the drop is part of the wrapper, and must not
  // move the zones (in the gap above it stays "before", below it "after").
  const zone = (e: DragEvent, nestable = true): Where => {
    const target = e.currentTarget as HTMLElement;
    const r = (target.firstElementChild ?? target).getBoundingClientRect();
    if (e.clientY < r.top) return 'before';
    if (e.clientY > r.bottom) return 'after';
    const y = (e.clientY - r.top) / r.height;
    if (!nestable) return y < 0.5 ? 'before' : 'after';
    return y > 0.25 && y < 0.75 ? 'inside' : y < 0.5 ? 'before' : 'after';
  };
  const refuse = (e: DragEvent, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
    drop = null;
    invalidDrop = id;
  };

  /** Where the drag started across the panel: moving right from there nests (see `indentInto`). */
  let dragX = 0;
  /**
   * Moved right (an indent's worth from where the drag began) over a row right after a container that takes it, or
   * over its own row there: into that container, at its end, as an outliner indents. Null otherwise.
   */
  function indentInto(e: DragEvent, m: ModifierInstance, depth: number): { id: string; where: Where; depth: number } | null {
    if (!drag || !editor.scene || e.clientX - dragX < 24) return null;
    const to = locateModifier(editor.scene, m.id), from = locateModifier(editor.scene, drag.id);
    if (!to || !from || to.index === 0) return null;
    // Its own row, or the top half of the row below the container.
    if (m.id !== drag.id && zone(e, false) !== 'before') return null;
    const box = to.list[to.index - 1];
    if (!box || box.id === drag.id || !editor.holds(box, from.inst.type)) return null;
    const last = box.children?.at(-1);
    // An open container with children: the line goes under its last one; otherwise the container row lights up.
    return last && !editor.isCollapsed(box.id) ? { id: last.id, where: 'after', depth: depth + 1 } : { id: box.id, where: 'inside', depth };
  }

  function overModifier(e: DragEvent, m: ModifierInstance, depth: number) {
    if (!drag || drag.kind !== 'modifier' || !editor.scene) return;
    const into = indentInto(e, m, depth);
    if (into) {
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = e.shiftKey ? 'copy' : 'move';
      invalidDrop = null;
      drop = into;
      return;
    }
    // Over itself: nowhere to go (and no mark left over from the row before).
    if (drag.id === m.id) { e.preventDefault(); e.stopPropagation(); drop = null; invalidDrop = null; return; }
    // Effects move to any stack, also another object's; with ⇧, they are copied.
    const from = locateModifier(editor.scene, drag.id);
    const to = locateModifier(editor.scene, m.id);
    if (!from || !to) return;
    const nestable = editor.holds(m, from.inst.type);
    // Selector → time-signal nesting is the useful drop action across the whole row;
    // reserving a tiny central strip made the valid destination hard to discover.
    let where: Where = nestable && selectors.has(m.type) && signalEffectors.has(from.inst.type) ? 'inside' : zone(e, nestable);
    // Under an open container with children, "after" would land past its whole block, far from the line:
    // there it means first inside, right where the line is drawn.
    if (where === 'after' && nestable && (m.children?.length ?? 0) > 0 && !editor.isCollapsed(m.id)) where = 'first';
    // Beside a row inside a container that doesn't take it (an effector inside an effector…): refused.
    if ((where === 'before' || where === 'after') && to.parent && !editor.holds(to.parent, from.inst.type)) return refuse(e, m.id);
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = e.shiftKey ? 'copy' : 'move';
    invalidDrop = null;
    // A move that leaves it where it is (right before or after itself) draws no line.
    const same = !e.shiftKey && (where === 'before' || where === 'after') && from.parent?.id === to.parent?.id && from.owner.id === to.owner.id
      && [from.index, from.index + 1].includes(to.index + (where === 'after' ? 1 : 0));
    if (where === 'after') {
      const out = outdent(e, to, depth);
      if (out) {
        const outTo = out.out.kind === 'after' ? locateModifier(editor.scene, out.out.id) : null;
        if (out.out.kind === 'after' && outTo?.parent && !editor.holds(outTo.parent, from.inst.type)) return refuse(e, m.id);
        drop = { id: m.id, where, ...out };
        return;
      }
    }
    drop = same ? null : { id: m.id, where };
  }

  /**
   * Below the last row of a list, the pointer's x picks how far out it goes (like any outliner): each level to the
   * left takes it out of a container (after it), then out of an object that is the last in its group (to the
   * end of the group's stack, after the group's own effects). Over the row's own text it stays where it is.
   */
  function outdent(e: DragEvent, at: NonNullable<ReturnType<typeof locateModifier>>, depth: number): { out: Out; depth: number } | null {
    if (!editor.scene) return null;
    const levels: { out: Out; depth: number }[] = [];
    let here = at, d = depth;
    // Out of containers, while it is the last thing in each.
    while (here.parent && here.index === here.list.length - 1) {
      const parent = locateModifier(editor.scene, here.parent.id);
      if (!parent) break;
      d -= 1;
      levels.push({ out: { kind: 'after', id: parent.inst.id }, depth: d });
      here = parent;
    }
    // Out of objects: only from the very last row of the object (its stack's last effect, no children below).
    let owner = at.owner;
    if (!here.parent && here.index === here.list.length - 1 && !(owner.children?.length && !editor.isCollapsed(owner.id))) {
      let ownerAt = locateNode(editor.scene.objects, owner.id);
      d -= 1;
      while (ownerAt?.parent && ownerAt.index === ownerAt.list.length - 1 && !(ownerAt.parent.kind === 'group' && ownerAt.parent.composition) && !editor.isLocked(ownerAt.parent.id)) {
        // The parent's effects sit at the level of its children.
        levels.push({ out: { kind: 'end', node: ownerAt.parent.id }, depth: d });
        owner = ownerAt.parent;
        ownerAt = locateNode(editor.scene.objects, owner.id);
        d -= 1;
      }
    }
    if (!levels.length) return null;
    const x = e.clientX - (e.currentTarget as HTMLElement).getBoundingClientRect().left;
    const indent = (level: number) => 4 + level * 12;
    // Right of the row's own indent: it stays. Each 12 px further left: one level out.
    if (x >= indent(depth)) return null;
    return levels.find((level) => x >= indent(level.depth)) ?? levels.at(-1)!;
  }

  function overNode(e: DragEvent, n: SceneNode) {
    if (editor.isLocked(n.id)) {
      drop = null;
      invalidDrop = null;
      return;
    }
    // An effect dropped on an object goes to the end of its stack.
    if (drag?.kind === 'modifier') {
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = e.shiftKey ? 'copy' : 'move';
      invalidDrop = null;
      drop = { id: n.id, where: 'inside' };
      return;
    }
    if (!drag || drag.kind !== 'node' || drag.id === n.id) return;
    e.preventDefault();
    e.stopPropagation();
    const where = zone(e);
    if (where === 'inside' && (n.kind === 'effector' || (n.kind === 'group' && n.composition))) {
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
      drop = null;
      invalidDrop = n.id;
      return;
    }
    invalidDrop = null;
    drop = { id: n.id, where };
  }

  function dropHere(e?: DragEvent) {
    if (!editor.scene || !drag || !drop) return;
    const copy = !!e?.shiftKey;
    if (drag.kind === 'modifier' && drop.out) {
      const out = drop.out;
      if (out.kind === 'end') {
        const node = locateNode(editor.scene.objects, out.node)?.node;
        if (node) editor.moveTo(drag.id, null, node.stack.length, node.id, copy);
      } else {
        const container = locateModifier(editor.scene, out.id);
        if (container) editor.moveTo(drag.id, container.parent?.id ?? null, container.index + 1, container.owner.id, copy);
      }
    } else if (drag.kind === 'modifier') {
      const target = locateModifier(editor.scene, drop.id);
      if (target) {
        if (drop.where === 'inside') editor.moveTo(drag.id, target.inst.id, target.inst.children?.length ?? 0, target.owner.id, copy);
        else if (drop.where === 'first') editor.moveTo(drag.id, target.inst.id, 0, target.owner.id, copy);
        else editor.moveTo(drag.id, target.parent?.id ?? null, target.index + (drop.where === 'after' ? 1 : 0), target.owner.id, copy);
      } else {
        // On an object: at the end of its stack.
        const node = locateNode(editor.scene.objects, drop.id)?.node;
        if (node) editor.moveTo(drag.id, null, node.stack.length, node.id, copy);
      }
    } else {
      const target = locateNode(editor.scene.objects, drop.id);
      if (target) {
        if (drop.where === 'inside' && target.node.kind !== 'effector') editor.moveNode(drag.id, target.node.id, target.node.children?.length ?? 0);
        else editor.moveNode(drag.id, target.parent?.id ?? null, target.index + (drop.where === 'after' ? 1 : 0));
      }
    }
    drag = null;
    drop = null;
    invalidDrop = null;
    dropGhost();
  }

  const end = () => {
    drag = null;
    drop = null;
    invalidDrop = null;
    dropGhost();
  };

  // What is dragged goes along under the pointer, whole: the row and everything in it (an object with its effects
  // and children, an effector with its nested effects), opaque, held where it was grabbed. The browser's own drag
  // image (a faint copy of the row alone) is hidden.
  const blank = new Image();
  blank.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  let ghost: { el: HTMLElement; dx: number; dy: number } | null = null;
  let gap = $state(0);
  function follow(e: DragEvent) {
    // Some browsers send a last event at 0, 0 as the drag ends: not a place.
    if (!ghost || (e.clientX === 0 && e.clientY === 0)) return;
    ghost.el.style.transform = `translate(${e.clientX - ghost.dx}px, ${e.clientY - ghost.dy}px)`;
  }
  function dropGhost() {
    if (!ghost) return;
    ghost.el.remove();
    ghost = null;
    gap = 0;
    window.removeEventListener('dragover', follow, true);
    window.removeEventListener('drop', dropGhost, true);
    window.removeEventListener('dragend', dropGhost, true);
  }
  function startDrag(e: DragEvent, id: string, kind: 'node' | 'modifier') {
    drag = { id, kind };
    dragX = e.clientX;
    if (!e.dataTransfer) return;
    e.dataTransfer.setData('text/plain', id);
    e.dataTransfer.effectAllowed = kind === 'node' ? 'move' : 'copyMove';
    const branch = (e.target as Element | null)?.closest<HTMLElement>(kind === 'node' ? '.branch' : '.modifier-branch');
    if (!branch) return;
    dropGhost();
    const r = branch.getBoundingClientRect();
    const copy = branch.cloneNode(true) as HTMLElement;
    for (const el of [copy, ...copy.querySelectorAll<HTMLElement>('[id]')]) el.removeAttribute('id');
    const el = document.createElement('div');
    el.className = 'sv-stack-ghost';
    el.setAttribute('aria-hidden', 'true');
    el.style.width = `${r.width}px`;
    // What the panel gives its rows by inheritance (type, colour), which the body doesn't.
    const look = getComputedStyle(branch);
    el.style.font = look.font;
    el.style.color = look.color;
    el.style.transform = `translate(${r.left}px, ${r.top}px)`;
    el.append(copy);
    document.body.append(el);
    ghost = { el, dx: e.clientX - r.left, dy: e.clientY - r.top };
    // The rows open this much room where it would land, as tall as the copy shows.
    gap = Math.min(r.height, 240);
    e.dataTransfer.setDragImage(blank, 0, 0);
    window.addEventListener('dragover', follow, true);
    window.addEventListener('drop', dropGhost, true);
    window.addEventListener('dragend', dropGhost, true);
  }
  onDestroy(dropGhost);

  /** A shape's icon: a Polygon of 3 to 8 sides shows as that polygon (a formula or more sides: the generic one). */
  function shapeIcon(n: { shape: string; params?: Record<string, unknown> }): string {
    if (n.shape !== 'polygon') return n.shape;
    const sides = n.params?.sides ?? 6;
    return typeof sides === 'number' && Math.round(sides) >= 3 && Math.round(sides) <= 8 ? `polygon-${Math.round(sides)}` : 'polygon';
  }
</script>

{#snippet modifiers(list: ModifierInstance[], depth: number)}
  {#each list as m (m.id)}
    {@const open = !editor.isCollapsed(m.id)}
    <!-- The effect and its nested effects, together: dragged (and dimmed while dragged) as one. -->
    <div class="modifier-branch" role="none" data-dragging={drag?.id === m.id ? true : undefined}>
    <div
      class="drag"
      style:--depth={depth}
      style:--drop-depth={drop?.id === m.id ? drop.depth : undefined}
      data-drop={drop?.id === m.id ? drop.where : undefined}
      data-drop-invalid={invalidDrop === m.id ? true : undefined}
      data-insert={insert?.id === m.id ? insert.where : undefined}
      ondragover={(e) => overModifier(e, m, depth)}
      ondrop={(e) => { e.stopPropagation(); dropHere(e); }}
      ondragend={end}
      role="none"
    >
      <StackItem
        label={m.name || (registry.get(m.type)?.label ?? m.type)}
        kind={registry.get(m.type)?.kind}
        icon={m.type as IconName}
        tone={familyColor(categoryOf(registry.get(m.type) ?? { type: m.type }))}
        {depth}
        expanded={m.children ? open : undefined}
        onexpand={(v) => editor.toggleCollapsed(m.id, v)}
        selected={editor.selected === m.id}
        enabled={m.enabled !== false}
        onselect={() => (editor.selected = m.id)}
        ontoggle={(v) => editor.setEnabled(m.id, v)}
        onremove={() => editor.remove(m.id)}
        onrename={(name) => editor.renameModifier(m.id, name)}
        warning={editor.effectWarnings[m.id]}
        ondragstart={(e) => startDrag(e, m.id, 'modifier')}
      />
    </div>
    {#if m.children && open}
      {@render modifiers(m.children, depth + 1)}
      {#if m.children.length === 0 && editor.showInfo}
        <p class="empty" style:--depth={depth + 1}>{t('Drop or add a modifier here')}</p>
      {/if}
    {/if}
    </div>
  {/each}
{/snippet}

{#snippet nodes(list: SceneNode[], depth: number, lockedAbove = false)}
  {#each list as n (n.id)}
    {@const open = !n.locked && !editor.isCollapsed(n.id)}
    <!-- Locked here or by an ancestor, passed down the tree (asking the editor per row walked the whole scene each time). -->
    {@const locked = lockedAbove || !!n.locked}
    <!-- A branch holds an object and everything under it, so the object's row can stick to the top while
         its modifiers scroll (the context isn't lost in a long stack). Nested objects stick below. -->
    <div class="branch" role="none" style:--depth={depth} data-dragging={drag?.id === n.id ? true : undefined}>
    <div
      class="drag node"
      class:hidden-node={n.visible === false}
      data-drop={drop?.id === n.id ? drop.where : undefined}
      data-drop-invalid={invalidDrop === n.id ? true : undefined}
      data-insert={insert?.id === n.id ? insert.where : undefined}
      ondragover={(e) => overNode(e, n)}
      ondrop={(e) => { e.stopPropagation(); dropHere(e); }}
      ondragend={end}
      oncontextmenu={(e) => editor.openObjectMenu(e, n.id)}
      role="none"
    >
      <StackItem
        label={n.name}
        kind="object"
        icon={(n.kind === 'group' ? n.composition ? 'composition' : n.pack ? 'pack' : (containerOf(n) ?? 'group') : n.kind === 'shape' ? shapeIcon(n) : n.kind === 'instance' ? n.mouse ? 'mouse-instance' : 'instance' : n.kind === 'effector' ? 'effector' : n.kind === 'camera' ? 'camera' : /<image\b/i.test(n.source) ? 'image' : 'object') as IconName}
        oniconactivate={n.locked ? undefined : n.kind === 'group' && n.composition ? () => editor.openComposition(n.id) : n.kind === 'shape' && n.shape === 'text' ? () => editor.editText(n.id) : undefined}
        iconAction={n.kind === 'shape' && n.shape === 'text' ? t('Edit the text of {name}', { name: n.name }) : undefined}
        {depth}
        expanded={!n.locked && (n.kind === 'group' && n.pack ? n.stack.length > n.pack.hidden.length : n.stack.length || n.kind === 'group' || n.children?.length) ? open : undefined}
        selected={editor.isSelected(n.id)}
        onselect={(e) => { if (!editor.isLocked(n.id)) e.metaKey || e.ctrlKey ? editor.toggleSelect(n.id) : e.shiftKey ? editor.selectRange(n.id) : (editor.selected = n.id); }}
        onexpand={(v) => editor.toggleCollapsed(n.id, v)}
        onremove={n.locked ? undefined : () => editor.remove(n.id)}
        visible={n.visible !== false}
        onvisible={n.locked ? undefined : (v) => editor.setNode(n.id, 'visible', v, true)}
        onungroup={!n.locked && n.kind === 'group' && !n.composition ? () => (n.pack ? editor.unpack(n.id) : editor.ungroup(n.id)) : undefined}
        unpack={n.kind === 'group' && !!n.pack}
        onrename={n.locked ? undefined : (name) => editor.setNode(n.id, 'name', name, true)}
        locked={!!n.locked}
        onlock={() => editor.toggleLock(n.id)}
        tabbable={editor.isSelected(n.id) || (!editor.selected && n.id === editor.root[0]?.id)}
        ondragstart={locked || n.kind === 'camera' ? undefined : (e) => startDrag(e, n.id, 'node')}
      />
    </div>
    {#if open}
      <!-- A pack: only the effects added to it, not what it holds. -->
      {@render modifiers(n.kind === 'group' && n.pack ? n.stack.filter((m) => !n.pack!.hidden.includes(m.id)) : n.stack, depth + 1)}
      {#if n.children?.length && !(n.kind === 'group' && (n.composition || n.pack))}{@render nodes(n.children, depth + 1, locked)}{/if}
    {/if}
    </div>
  {/each}
{/snippet}

<section class="stack" aria-label={t('Stack')} class:folded={!editor.stackOpen}>
  <PanelHeader title={editor.activeLayer?.name || t('Stack')} open={editor.stackOpen} ontoggle={(v) => (editor.stackOpen = v)} controls="stack-rows" detail={editor.scene ? editor.objectCount === 1 ? t('1 object') : t('{count} objects', { count: editor.objectCount }) : undefined}>
    <IconButton icon="expand-all" label={t('Expand all')} disabled={!editor.scene} onclick={() => editor.setAllCollapsed(false)} />
    <IconButton icon="collapse-all" label={t('Collapse all')} disabled={!editor.scene} onclick={() => editor.setAllCollapsed(true)} />
    <IconButton icon="group" label={t('Group (⌘G)')} disabled={!editor.activeNode} onclick={() => editor.group()} />
    <!-- Add: opens the command line with "add " typed (every effect is there, searchable). -->
    <IconButton icon="plus" label={t('Add modifier (/)')} disabled={!editor.scene} onclick={() => editor.openCommand('add ')} />
  </PanelHeader>
  {#if !editor.stackOpen}
    <!-- Folded: only the header. -->
  {:else if editor.scene}
    <div id="stack-rows" class="rows" role="tree" aria-label={t('Objects and modifiers')} tabindex="-1" bind:this={rows} onkeydown={treeKey} onpointerup={releaseFocus} style:--drop-gap="{gap}px">
      {@render nodes(top, 0)}
      {#if more}
        <p class="more" bind:this={sentinel}>{more === 1 ? t('1 more object…') : t('{count} more objects…', { count: more })}</p>
      {/if}
    </div>
  {:else}
    {#if editor.showInfo}<div class="hint">
      <p>{t('No source yet.')}</p>
      <p class="dim">{t('Draw or import something to start stacking modifiers.')}</p>
    </div>{/if}
  {/if}
</section>

<style>
  /* Max height comes from the inspector's divider (--stack-share); a short stack takes only what it needs. */
  .stack { display: flex; flex-direction: column; min-height: 0; max-height: var(--stack-share, 50%); padding-bottom: var(--sv-space-4); }
  .stack.folded { padding-bottom: 0; }
  .more { margin: 0; padding: var(--sv-space-6) var(--sv-space-8); color: var(--sv-text-muted); font-size: var(--sv-font-size-11); }
  .rows { overflow-y: auto; scroll-padding-top: var(--sv-size-row); }
  .drag { position: relative; }
  .drag.node { position: sticky; top: calc(var(--depth) * var(--sv-size-row)); z-index: calc(10 - var(--depth)); background: var(--sv-surface-panel); }
  /* Dim what the row shows, not the row: it sticks to the top, and a translucent background would let
     the rows scrolling under it show through. The eye stays clear, to turn it back on. */
  .hidden-node :global(.sv-stack-item > :not(.eye)) { opacity: 0.45; }
  /* Where a dragged row will land: the rows open room for it there (as tall as what is dragged), and the room
     shows as a tinted place at the level it will have (indented like that row's content), so it reads whether it
     goes into a container or stays out. The room is padding of the target row, so the pointer stays over it. */
  .drag { transition: padding 120ms ease-out; }
  .drag[data-drop='before'] { padding-top: var(--drop-gap, 0px); }
  .drag[data-drop='after'], .drag[data-drop='first'] { padding-bottom: var(--drop-gap, 0px); }
  .drag[data-drop='before']::after,
  .drag[data-drop='after']::after,
  .drag[data-drop='first']::after {
    --line-depth: var(--drop-depth, var(--depth));
    content: ''; position: absolute; z-index: 2; pointer-events: none;
    left: calc(var(--sv-space-4) + var(--line-depth) * var(--sv-space-12)); right: var(--sv-space-4);
    height: max(2px, calc(var(--drop-gap, 0px) - 4px));
    box-sizing: border-box;
    background: color-mix(in srgb, var(--sv-accent-fill) 12%, transparent);
    border: 1px dashed var(--sv-accent-fill);
  }
  .drag[data-drop='before']::after { top: 2px; }
  .drag[data-drop='after']::after, .drag[data-drop='first']::after { bottom: 2px; }
  .drag[data-drop='first']::after { --line-depth: calc(var(--depth) + 1); }
  /* What is being dragged stays in place, dimmed, so the line reads against where it was; its copy follows the
     pointer. */
  .branch[data-dragging], .modifier-branch[data-dragging] { opacity: 0.4; }
  /* The copy under the pointer: on the body, outside this panel (its rows keep their own styles, which travel with
     the elements). Opaque, lifted, clipped when it is very long. */
  :global(.sv-stack-ghost) {
    position: fixed; z-index: 10000; left: 0; top: 0; max-height: 240px; overflow: hidden; pointer-events: none;
    background: var(--sv-surface-panel); outline: 1px solid var(--sv-accent-fill);
    box-shadow: 0 6px 18px rgb(0 0 0 / 35%);
    mask-image: linear-gradient(to bottom, black 200px, transparent 240px);
  }
  :global(.sv-stack-ghost .drag.node) { position: relative; top: 0; }
  /* Command line preview: same marks as a drop, on ::before so a drag in progress still shows its own. */
  .drag[data-insert='after']::before { content: ''; position: absolute; left: 0; right: 0; bottom: -1px; height: 2px; background: var(--sv-accent-fill); z-index: 1; pointer-events: none; }
  .drag[data-insert='inside'] { outline: 1px dashed var(--sv-accent-text); outline-offset: -1px; }
  .drag[data-drop='inside'] { outline: 2px solid var(--sv-accent-text); outline-offset: -2px; }
  .drag[data-drop-invalid] { outline: 1px dashed var(--sv-signal-error); outline-offset: -1px; }
  .empty {
    margin: 0;
    height: 22px;
    display: flex;
    align-items: center;
    padding-left: calc(var(--sv-space-4) + var(--depth) * var(--sv-space-12) + 16px);
    color: var(--sv-text-muted);
    font-size: var(--sv-font-size-10);
  }
  .hint { margin: 0; padding: var(--sv-space-4) var(--sv-space-8); color: var(--sv-text-muted); }
  .hint p { margin: 0 0 var(--sv-space-4); }
  .dim { color: var(--sv-text-muted); font-size: var(--sv-font-size-11); }
</style>
