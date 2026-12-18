<script lang="ts">
  import Icon from './Icon.svelte';
  import { app } from '../lib/state.svelte';
  import type { OpMeta } from '../lib/engine/types';

  const ORDER = ['Data format', 'Encryption / Encoding', 'Hashing', 'Compression', 'Text', 'Extractors', 'Networking', 'Forensics', 'Date / Time', 'Arithmetic / Logic', 'Utils', 'Flow control'];

  let query = $state('');
  let open = $state<Record<string, boolean>>({ Favourites: true });
  let searchEl: HTMLInputElement;
  let hover = $state<{ op: OpMeta; y: number } | null>(null);

  export function focusSearch() { searchEl?.focus(); searchEl?.select(); }

  const categories = $derived.by(() => {
    const byCat = new Map<string, OpMeta[]>();
    for (const o of app.ops) {
      if (!byCat.has(o.category)) byCat.set(o.category, []);
      byCat.get(o.category)!.push(o);
    }
    const cats = ORDER.filter((c) => byCat.has(c)).map((c) => ({ name: c, ops: byCat.get(c)! }));
    for (const [c, ops] of byCat) if (!ORDER.includes(c)) cats.push({ name: c, ops });
    const favs = app.favourites.map((f) => app.opMap.get(f)).filter(Boolean) as OpMeta[];
    return [{ name: 'Favourites', ops: favs }, ...cats];
  });

  function score(o: OpMeta, q: string): number {
    const n = o.name.toLowerCase();
    if (n === q) return 100;
    if (n.startsWith(q)) return 80;
    if (n.split(/\s+/).some((w) => w.startsWith(q))) return 60;
    if (n.includes(q)) return 50;
    if (o.tags?.some((t) => t.includes(q))) return 35;
    // fuzzy: all chars in order
    let i = 0;
    for (const ch of n) if (ch === q[i]) i++;
    if (i === q.length && q.length > 3 && n.split(/\s+/).some((w) => w[0] === q[0])) return 20;
    if (q.length > 3 && o.description.toLowerCase().includes(q)) return 10;
    return 0;
  }

  const results = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    return app.ops.map((o) => ({ o, s: score(o, q) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.o.name.localeCompare(b.o.name)).map((x) => x.o);
  });

  let active = $state(0);
  $effect(() => { query; active = 0; });

  function onSearchKey(e: KeyboardEvent) {
    if (!results) return;
    if (e.key === 'ArrowDown') { active = Math.min(results.length - 1, active + 1); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { active = Math.max(0, active - 1); e.preventDefault(); }
    else if (e.key === 'Enter' && results[active]) { add(results[active].name); e.preventDefault(); }
    else if (e.key === 'Escape') { query = ''; }
  }

  function add(name: string) {
    app.addOp(name);
    app.toast(`Added “${name}”`, 'ok');
  }

  function dragStart(e: DragEvent, name: string) {
    e.dataTransfer!.setData('application/x-dcs-op', name);
    e.dataTransfer!.setData('text/plain', name);
    e.dataTransfer!.effectAllowed = 'copy';
    hover = null;
  }

  // Dragging a recipe step back onto this pane removes it.
  let removeHover = $state(false);
  let removeDepth = 0;
  const isStep = (e: DragEvent) => !!e.dataTransfer?.types.includes('application/x-dcs-step');
  function onStepEnter(e: DragEvent) { if (!isStep(e)) return; e.preventDefault(); removeDepth++; removeHover = true; hover = null; }
  function onStepOver(e: DragEvent) { if (!isStep(e)) return; e.preventDefault(); e.dataTransfer!.dropEffect = 'move'; }
  function onStepLeave(e: DragEvent) { if (!isStep(e)) return; removeDepth = Math.max(0, removeDepth - 1); if (!removeDepth) removeHover = false; }
  function onStepDrop(e: DragEvent) {
    if (!isStep(e)) return;
    e.preventDefault();
    removeDepth = 0; removeHover = false;
    const i = Number(e.dataTransfer!.getData('application/x-dcs-step'));
    app.dragStep = null;
    if (Number.isInteger(i) && i >= 0 && i < app.recipe.length) app.removeStepWithUndo(i);
  }

  function showInfo(e: MouseEvent, op: OpMeta) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    hover = { op, y: r.top };
  }

  function highlight(name: string, q: string) {
    const i = name.toLowerCase().indexOf(q.toLowerCase());
    if (!q || i < 0) return [{ t: name, m: false }];
    return [{ t: name.slice(0, i), m: false }, { t: name.slice(i, i + q.length), m: true }, { t: name.slice(i + q.length), m: false }];
  }
</script>

{#snippet item(op: OpMeta, i: number = -1)}
  <li>
    <div class="op" class:active={i === active && results !== null} draggable="true"
      ondragstart={(e) => dragStart(e, op.name)}
      ondblclick={() => add(op.name)}
      onmouseenter={(e) => showInfo(e, op)} onmouseleave={() => (hover = null)}
      role="button" tabindex="0" onkeydown={(e) => e.key === 'Enter' && add(op.name)}>
      <span class="op-name">
        {#each highlight(op.name, query.trim()) as part}{#if part.m}<mark>{part.t}</mark>{:else}{part.t}{/if}{/each}
      </span>
      {#if op.streamable}<span class="stream" title="Streams large files with constant memory"><Icon name="stream" size={12} /></span>{/if}
      <button class="fav" class:on={app.favourites.includes(op.name)} title="Favourite"
        onclick={(e) => { e.stopPropagation(); app.toggleFav(op.name); }}>
        <Icon name="star" size={13} />
      </button>
      <button class="add" title="Add to recipe" onclick={(e) => { e.stopPropagation(); add(op.name); }}>
        <Icon name="plus" size={14} />
      </button>
    </div>
  </li>
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<section class="panel ops" class:remove-target={app.dragStep !== null}
  ondragenter={onStepEnter} ondragover={onStepOver} ondragleave={onStepLeave} ondrop={onStepDrop}>
  {#if app.dragStep !== null}
    <div class="remove-zone" class:hot={removeHover}>
      <div class="rz-icon"><Icon name="trash" size={26} /></div>
      <strong>{removeHover ? 'Release to remove' : 'Drop here to remove'}</strong>
      <span>“{app.recipe[app.dragStep]?.op}”</span>
    </div>
  {/if}
  <div class="panel-head">
    <span class="panel-title">Operations</span>
    <span class="panel-meta">{app.ops.length}</span>
  </div>
  <div class="search">
    <Icon name="search" size={15} />
    <input bind:this={searchEl} bind:value={query} onkeydown={onSearchKey} placeholder="Search operations…" spellcheck="false" aria-label="Search operations" />
    {#if query}<button class="icon-btn" style="width:24px;height:24px" onclick={() => (query = '')} aria-label="Clear search"><Icon name="x" size={13} /></button>
    {:else}<kbd>Ctrl K</kbd>{/if}
  </div>

  <div class="list">
    {#if results}
      {#if results.length === 0}
        <div class="empty"><span>No operations match “{query}”.</span></div>
      {:else}
        <ul>{#each results as op, i (op.name)}{@render item(op, i)}{/each}</ul>
      {/if}
    {:else}
      {#each categories as cat (cat.name)}
        <div class="cat">
          <button class="cat-head" class:open={open[cat.name]} onclick={() => (open[cat.name] = !open[cat.name])}>
            <span class="chev"><Icon name="chevron" size={13} /></span>
            <span class="cat-name">{cat.name}</span>
            <span class="count">{cat.ops.length}</span>
          </button>
          {#if open[cat.name]}
            {#if cat.ops.length === 0}
              <p class="hint">Star an operation to pin it here.</p>
            {:else}
              <ul>{#each cat.ops as op (op.name)}{@render item(op)}{/each}</ul>
            {/if}
          {/if}
        </div>
      {/each}
    {/if}
  </div>
  <p class="foot">Drag into the recipe, or double-click to add.</p>
</section>

{#if hover}
  <div class="tip" style="top:{Math.min(hover.y, innerHeight - 160)}px">
    <strong>{hover.op.name}</strong>
    <span class="tip-cat">{hover.op.category}</span>
    <p>{hover.op.description}</p>
    {#if hover.op.streamable}<span class="badge">Streams large files</span>{/if}
  </div>
{/if}

<style>
  .ops { height: 100%; position: relative; }
  .remove-zone {
    position: absolute; inset: 0; z-index: 10; border-radius: var(--radius);
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; text-align: center; padding: 20px;
    background: color-mix(in srgb, var(--panel) 88%, transparent); backdrop-filter: blur(2px);
    border: 2px dashed var(--border-strong); color: var(--text-2);
    pointer-events: none; animation: rise .15s var(--ease); transition: background .15s, border-color .15s, color .15s;
  }
  .remove-zone span { font-size: 12.5px; color: var(--muted); max-width: 90%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rz-icon { width: 56px; height: 56px; border-radius: 16px; display: grid; place-items: center; background: var(--panel-3); color: var(--muted); transition: all .15s; }
  .remove-zone.hot { border-color: var(--danger); background: color-mix(in srgb, var(--danger) 10%, var(--panel)); color: var(--danger); }
  .remove-zone.hot .rz-icon { background: var(--danger); color: #fff; transform: scale(1.08); box-shadow: 0 8px 24px -8px var(--danger); }
  .remove-zone.hot span { color: var(--text-2); }
  .search {
    display: flex; align-items: center; gap: 8px; margin: 10px; padding: 0 8px 0 10px; height: 34px;
    border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--input-bg); color: var(--muted);
    transition: border-color .15s, box-shadow .15s;
  }
  .search:focus-within { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
  .search input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--text); }
  .list { flex: 1; overflow-y: auto; padding: 0 6px 8px; }
  ul { list-style: none; margin: 0; padding: 0; }
  .cat-head {
    display: flex; align-items: center; gap: 6px; width: 100%; height: 32px; padding: 0 8px;
    border: 0; background: transparent; color: var(--text-2); font-weight: 600; font-size: 12.5px; border-radius: 6px; text-align: left;
  }
  .cat-head:hover { background: var(--panel-2); color: var(--text); }
  .chev { display: grid; transition: transform .2s var(--ease); color: var(--muted); }
  .cat-head.open .chev { transform: rotate(90deg); color: var(--accent); }
  .cat-name { flex: 1; }
  .count { font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .hint { margin: 2px 12px 8px 30px; color: var(--muted); font-size: 12px; }

  .op {
    display: flex; align-items: center; gap: 6px; height: 30px; padding: 0 6px 0 30px;
    border-radius: 6px; cursor: grab; user-select: none; position: relative; outline: none;
  }
  .op:hover, .op.active, .op:focus-visible { background: var(--accent-soft); }
  .op:hover .op-name, .op.active .op-name { color: var(--accent-ink); }
  .op::before { content: ''; position: absolute; left: 16px; width: 4px; height: 4px; border-radius: 50%; background: var(--border-strong); }
  .op:hover::before { background: var(--accent); }
  .op-name { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--text); }
  .op-name :global(mark) { background: none; color: var(--accent); font-weight: 700; }
  .stream { color: var(--muted); display: grid; }
  .fav, .add { display: grid; place-items: center; width: 22px; height: 22px; border: 0; border-radius: 5px; background: transparent; color: var(--muted); opacity: 0; }
  .op:hover .fav, .op:hover .add, .fav.on { opacity: 1; }
  .fav.on { color: #f5b947; }
  .fav.on :global(path) { fill: currentColor; }
  .fav:hover, .add:hover { background: var(--panel-3); color: var(--accent); }
  .foot { margin: 0; padding: 8px 14px; font-size: 11.5px; color: var(--muted); border-top: 1px solid var(--border); }

  .tip {
    position: fixed; left: calc(var(--ops-w, 280px) + 22px); z-index: 50; width: 280px;
    background: var(--panel); border: 1px solid var(--border-strong); border-radius: var(--radius);
    padding: 12px 14px; box-shadow: var(--shadow); pointer-events: none; animation: rise .15s var(--ease);
  }
  .tip strong { display: block; font-size: 13.5px; }
  .tip-cat { font-size: 11px; color: var(--accent-ink); text-transform: uppercase; letter-spacing: .06em; }
  .tip p { margin: 6px 0 8px; color: var(--text-2); line-height: 1.5; font-size: 12.5px; }
  @media (max-width: 960px) { .tip { display: none; } }
</style>
