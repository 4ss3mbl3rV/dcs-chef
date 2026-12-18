<script lang="ts">
  import Header from './components/Header.svelte';
  import OpsPanel from './components/OpsPanel.svelte';
  import RecipePanel from './components/RecipePanel.svelte';
  import InputPanel from './components/InputPanel.svelte';
  import OutputPanel from './components/OutputPanel.svelte';
  import Splitter from './components/Splitter.svelte';
  import Modals from './components/Modals.svelte';
  import Icon from './components/Icon.svelte';
  import { app, chef } from './lib/state.svelte';
  import { formatBytes } from './lib/engine/util';

  let opsW = $state(Number(localStorage.getItem('dcs-chef:opsW')) || 290);
  let recipeW = $state(Number(localStorage.getItem('dcs-chef:recipeW')) || 380);
  let ioSplit = $state(Number(localStorage.getItem('dcs-chef:ioSplit')) || 0.5);
  let ioEl = $state<HTMLElement>();
  let maximised = $state(false);
  let opsPanel = $state<OpsPanel>();
  let winW = $state(innerWidth);
  const narrow = $derived(winW < 960);

  app.init().catch((e) => app.toast(`Failed to start workers: ${e.message}`, 'err'));

  $effect(() => { document.documentElement.dataset.theme = app.theme; });
  $effect(() => {
    // persist on any relevant change (cheap; debounced by microtask batching)
    JSON.stringify([app.recipe, app.favourites, app.saved, app.autoBake, app.wrap, app.theme, app.rememberInput]);
    app.inputText;
    const t = setTimeout(() => app.persist(), 300);
    return () => clearTimeout(t);
  });
  $effect(() => {
    localStorage.setItem('dcs-chef:opsW', String(opsW));
    localStorage.setItem('dcs-chef:recipeW', String(recipeW));
    localStorage.setItem('dcs-chef:ioSplit', String(ioSplit));
  });

  // ---- Auto-bake: recipe or input changes → debounced bake in the worker ----
  $effect(() => {
    if (!app.ready || !app.autoBake) return;
    const key = JSON.stringify(app.recipe);
    const text = app.inputText;
    const files = app.files;
    void text;
    if (app.mode === 'batch') {
      const total = files.reduce((a, f) => a + f.size, 0);
      if (files.length > 500 || total > 200 * 1024 * 1024) return; // big batches: run on demand
      if (key === app.batchRecipeKey) return;
    }
    const delay = app.mode === 'text' && text.length > 200_000 ? 350 : 140;
    const t = setTimeout(() => app.bake(), delay);
    return () => clearTimeout(t);
  });

  function onKey(e: KeyboardEvent) {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key === 'Enter') { e.preventDefault(); app.bake(); }
    else if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); if (narrow) app.mobileTab = 'ops'; setTimeout(() => opsPanel?.focusSearch()); }
    else if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); app.saveRecipeToFile(); }
    else if (mod && e.key.toLowerCase() === 'o') { e.preventDefault(); app.openRecipeFile(); }
    else if (mod && e.shiftKey && e.key.toLowerCase() === 'l') { e.preventDefault(); app.theme = app.theme === 'dark' ? 'light' : 'dark'; }
  }

  const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
  const totalIn = $derived(app.mode === 'text' ? new Blob([app.inputText]).size : app.files.reduce((a, f) => a + f.size, 0));
</script>

<svelte:window onkeydown={onKey} bind:innerWidth={winW} />

<div class="shell" style="--ops-w:{opsW}px">
  <Header />

  {#if narrow}
    <nav class="tabs">
      {#each [['ops', 'Operations'], ['recipe', 'Recipe'], ['input', 'Input'], ['output', 'Output']] as [k, label]}
        <button class:on={app.mobileTab === k} onclick={() => (app.mobileTab = k as any)}>{label}{#if k === 'recipe' && app.recipe.length} <span class="badge">{app.recipe.length}</span>{/if}</button>
      {/each}
    </nav>
    <main class="mobile">
      {#if app.mobileTab === 'ops'}<OpsPanel bind:this={opsPanel} />
      {:else if app.mobileTab === 'recipe'}<RecipePanel />
      {:else if app.mobileTab === 'input'}<InputPanel />
      {:else}<OutputPanel bind:maximised />{/if}
    </main>
  {:else}
    <main class="workspace" style="grid-template-columns:{opsW}px 8px {recipeW}px 8px minmax(320px,1fr)">
      <OpsPanel bind:this={opsPanel} />
      <Splitter onmove={(d) => (opsW = clamp(opsW + d, 200, 460))} />
      <RecipePanel />
      <Splitter onmove={(d) => (recipeW = clamp(recipeW + d, 280, 640))} />
      <section class="io" bind:this={ioEl} style="grid-template-rows:{maximised ? '0px 0px 1fr' : `${ioSplit}fr 8px ${1 - ioSplit}fr`}">
        <div class="io-cell" class:hidden={maximised}><InputPanel /></div>
        {#if !maximised}<Splitter dir="y" onmove={(d) => (ioSplit = clamp(ioSplit + d / (ioEl?.clientHeight || 1), 0.15, 0.85))} />{:else}<div></div>{/if}
        <div class="io-cell"><OutputPanel bind:maximised /></div>
      </section>
    </main>
  {/if}

  <footer class="status">
    <span class="st-item"><span class="led" class:on={app.ready}></span>{app.ready ? 'Ready' : 'Starting workers…'}</span>
    <span class="st-item"><Icon name="cpu" size={12} /> 1 live + {chef.poolSize} batch workers</span>
    <span class="st-item"><Icon name="layers" size={12} /> {app.ops.length} operations</span>
    <span class="st-item"><Icon name="shield" size={12} /> 100% local — data never leaves this browser</span>
    <span class="spacer"></span>
    <span class="st-item">Input {formatBytes(totalIn)}</span>
    <span class="st-item slogan">Your Security, Our Priority</span>
  </footer>

  <div class="toasts" aria-live="polite">
    {#each app.toasts as t (t.id)}
      <div class="toast {t.kind}" class:has-action={!!t.action}>
        <Icon name={t.kind === 'err' ? 'alert' : t.kind === 'ok' ? 'check' : 'info'} size={14} /> {t.text}
        {#if t.action}
          <button class="toast-action" onclick={() => { t.action!.run(); app.dismissToast(t.id); }}>{t.action.label}</button>
        {/if}
      </div>
    {/each}
  </div>

  <Modals />
</div>

<style>
  .shell { height: 100%; display: flex; flex-direction: column; }
  .workspace { flex: 1; min-height: 0; display: grid; padding: 10px; gap: 0; }
  .io { display: grid; min-height: 0; min-width: 0; }
  .io-cell { min-height: 0; min-width: 0; overflow: hidden; }
  .io-cell.hidden { visibility: hidden; }

  .tabs { display: flex; gap: 4px; padding: 8px 10px 0; flex: none; }
  .tabs button { flex: 1; height: 34px; border: 1px solid var(--border); background: var(--panel); border-radius: var(--radius-sm); font-weight: 600; font-size: 12.5px; color: var(--muted); }
  .tabs button.on { color: var(--accent-ink); border-color: var(--accent); background: var(--accent-soft); }
  .mobile { flex: 1; min-height: 0; padding: 8px 10px 10px; display: flex; flex-direction: column; }
  .mobile > :global(*) { flex: 1; }

  .status {
    flex: none; height: 28px; display: flex; align-items: center; gap: 16px; padding: 0 14px;
    border-top: 1px solid var(--border); background: var(--panel); font-size: 11.5px; color: var(--muted); overflow: hidden; white-space: nowrap;
  }
  .st-item { display: inline-flex; align-items: center; gap: 5px; }
  .led { width: 7px; height: 7px; border-radius: 50%; background: var(--warn); animation: pulse 1.2s infinite; }
  .led.on { background: var(--ok); animation: none; box-shadow: 0 0 6px var(--ok); }
  .slogan { color: var(--accent-ink); font-weight: 600; letter-spacing: .02em; }
  @media (max-width: 1200px) { .st-item:nth-child(4) { display: none; } }
  @media (max-width: 760px) { .st-item:nth-child(2), .st-item:nth-child(3), .slogan { display: none; } }

  .toasts { position: fixed; bottom: 40px; right: 18px; display: flex; flex-direction: column; gap: 6px; z-index: 200; pointer-events: none; align-items: flex-end; }
  .toast {
    display: flex; align-items: center; gap: 8px; padding: 8px 14px; border-radius: 999px; font-size: 12.5px; font-weight: 550;
    background: var(--panel); border: 1px solid var(--border-strong); box-shadow: var(--shadow); animation: rise .2s var(--ease);
  }
  .toast.has-action { pointer-events: auto; padding-right: 6px; }
  .toast-action {
    margin-left: 6px; height: 26px; padding: 0 12px; border-radius: 999px; border: 0;
    background: var(--accent); color: #fff; font-weight: 650; font-size: 12px;
  }
  .toast-action:hover { background: var(--dcs-blue-600); }
  .toast.ok :global(svg) { color: var(--ok); }
  .toast.err { border-color: var(--danger); color: var(--danger); }
  .toast.info :global(svg) { color: var(--accent); }
</style>
