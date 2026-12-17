<script lang="ts">
  /**
   * DCS-themed dropdown (replaces the native <select>).
   * - Renders its list in a portal on <body> so panels with overflow never clip it
   * - Flips upward when there's no room below
   * - Keyboard: ↑ ↓ Home End Enter Space Esc Tab, plus type-to-jump
   */
  import { tick } from 'svelte';
  import Icon from './Icon.svelte';

  let {
    value = $bindable(),
    options,
    id,
    label,
    compact = false,
  }: { value: string; options: string[]; id?: string; label?: string; compact?: boolean } = $props();

  const uid = `sel-${Math.random().toString(36).slice(2, 9)}`;
  let open = $state(false);
  let active = $state(0);
  let btn: HTMLButtonElement;
  let listEl = $state<HTMLUListElement>();
  let pos = $state({ left: 0, top: 0, width: 0, maxH: 280, up: false });
  let typed = '';
  let typedTimer: ReturnType<typeof setTimeout>;

  function portal(node: HTMLElement) {
    document.body.appendChild(node);
    return { destroy: () => node.remove() };
  }

  function place() {
    const r = btn.getBoundingClientRect();
    const below = innerHeight - r.bottom - 8;
    const above = r.top - 8;
    const want = Math.min(280, options.length * 34 + 10);
    const up = below < want && above > below;
    pos = {
      left: Math.min(r.left, innerWidth - Math.max(r.width, 160) - 8),
      top: up ? r.top - 4 : r.bottom + 4,
      width: r.width,
      maxH: Math.max(120, Math.min(280, up ? above : below)),
      up,
    };
  }

  async function show() {
    if (open) return;
    place();
    active = Math.max(0, options.indexOf(value));
    open = true;
    await tick();
    scrollActive();
  }

  function hide(focus = true) {
    open = false;
    if (focus) btn?.focus();
  }

  function choose(i: number) {
    value = options[i];
    hide();
  }

  function scrollActive() {
    listEl?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }

  function onKey(e: KeyboardEvent) {
    const k = e.key;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(k)) { e.preventDefault(); show(); }
      else if (k.length === 1) { jump(k); }
      return;
    }
    if (k === 'ArrowDown') { active = Math.min(options.length - 1, active + 1); scrollActive(); e.preventDefault(); }
    else if (k === 'ArrowUp') { active = Math.max(0, active - 1); scrollActive(); e.preventDefault(); }
    else if (k === 'Home') { active = 0; scrollActive(); e.preventDefault(); }
    else if (k === 'End') { active = options.length - 1; scrollActive(); e.preventDefault(); }
    else if (k === 'Enter' || k === ' ') { choose(active); e.preventDefault(); }
    else if (k === 'Escape') { hide(); e.preventDefault(); e.stopPropagation(); }
    else if (k === 'Tab') { hide(false); }
    else if (k.length === 1) { jump(k); }
  }

  // Type-ahead: jump to the first option starting with the typed letters
  function jump(ch: string) {
    clearTimeout(typedTimer);
    typed += ch.toLowerCase();
    typedTimer = setTimeout(() => (typed = ''), 600);
    const i = options.findIndex((o) => o.toLowerCase().startsWith(typed));
    if (i < 0) return;
    if (open) { active = i; scrollActive(); } else value = options[i];
  }

  function onWindowPointer(e: PointerEvent) {
    if (!open) return;
    const t = e.target as Node;
    if (btn.contains(t) || listEl?.contains(t)) return;
    hide(false);
  }

  function onWindowScroll(e: Event) {
    if (open && !listEl?.contains(e.target as Node)) place();
  }
</script>

<svelte:window onpointerdown={onWindowPointer} onresize={() => open && place()} onscrollcapture={onWindowScroll} />

<button
  bind:this={btn}
  {id}
  type="button"
  class="sel"
  class:open
  class:compact
  role="combobox"
  aria-haspopup="listbox"
  aria-expanded={open}
  aria-controls={uid}
  aria-label={label}
  aria-activedescendant={open ? `${uid}-${active}` : undefined}
  onclick={() => (open ? hide() : show())}
  onkeydown={onKey}
>
  <span class="val">{value}</span>
  <span class="chev"><Icon name="chevronDown" size={14} /></span>
</button>

{#if open}
  <ul
    use:portal
    bind:this={listEl}
    id={uid}
    class="sel-list"
    class:up={pos.up}
    role="listbox"
    aria-label={label}
    style="left:{pos.left}px; {pos.up ? `bottom:${innerHeight - pos.top}px` : `top:${pos.top}px`}; min-width:{pos.width}px; max-height:{pos.maxH}px"
  >
    {#each options as o, i}
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <li
        id="{uid}-{i}"
        data-i={i}
        role="option"
        aria-selected={o === value}
        class:active={i === active}
        class:selected={o === value}
        onpointermove={() => (active = i)}
        onclick={() => choose(i)}
      >
        <span class="opt">{o}</span>
        {#if o === value}<span class="tick"><Icon name="check" size={14} stroke={2.4} /></span>{/if}
      </li>
    {/each}
  </ul>
{/if}

<style>
  .sel {
    width: 100%; height: 30px; padding: 0 8px 0 10px;
    display: flex; align-items: center; gap: 8px;
    border-radius: var(--radius-sm); border: 1px solid var(--border);
    background: var(--input-bg); color: var(--text);
    text-align: left; font-size: 13px; cursor: pointer;
    transition: border-color .15s, box-shadow .15s, background .15s;
  }
  .sel:hover { border-color: var(--border-strong); background: var(--panel-2); }
  .sel:focus-visible, .sel.open { outline: none; border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
  .sel.compact { font-size: 12px; }
  .val { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .chev { display: grid; color: var(--muted); transition: transform .2s var(--ease), color .15s; }
  .sel.open .chev { transform: rotate(180deg); color: var(--accent); }

  :global(.sel-list) {
    position: fixed; z-index: 1000; margin: 0; padding: 4px; list-style: none;
    max-width: min(360px, calc(100vw - 16px)); overflow-y: auto;
    background: var(--panel); border: 1px solid var(--border-strong); border-radius: var(--radius);
    box-shadow: var(--shadow), 0 0 0 1px var(--accent-soft);
    font-family: var(--font-ui); font-size: 13px; color: var(--text);
    animation: sel-in .14s var(--ease);
    transform-origin: top center;
  }
  :global(.sel-list.up) { transform-origin: bottom center; }
  @keyframes sel-in { from { opacity: 0; transform: translateY(-4px) scale(.98); } to { opacity: 1; transform: none; } }
  :global(.sel-list.up) { animation-name: sel-in-up; }
  @keyframes sel-in-up { from { opacity: 0; transform: translateY(4px) scale(.98); } to { opacity: 1; transform: none; } }

  :global(.sel-list li) {
    display: flex; align-items: center; gap: 10px;
    min-height: 32px; padding: 6px 10px 6px 12px; border-radius: 6px;
    cursor: pointer; user-select: none; position: relative; white-space: nowrap;
  }
  :global(.sel-list li.active) { background: var(--accent-soft); color: var(--accent-ink); }
  :global(.sel-list li.selected) { font-weight: 600; color: var(--accent-ink); }
  :global(.sel-list li.selected::before) {
    content: ''; position: absolute; left: 3px; top: 8px; bottom: 8px; width: 3px; border-radius: 3px; background: var(--accent);
  }
  :global(.sel-list .opt) { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  :global(.sel-list .tick) { display: grid; color: var(--accent); }
  @media (prefers-reduced-motion: reduce) { :global(.sel-list) { animation: none; } }
</style>
