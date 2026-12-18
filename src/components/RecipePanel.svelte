<script lang="ts">
  import Icon from './Icon.svelte';
  import ArgField from './ArgField.svelte';
  import { app } from '../lib/state.svelte';

  let dropAt = $state<number | null>(null);
  let collapsed = $state<Record<number, boolean>>({});
  let listEl: HTMLElement;

  const err = $derived(app.mode !== 'batch' && app.result?.error && app.result.error.step >= 0 ? app.result.error : null);
  const stoppedAt = $derived(app.mode !== 'batch' ? app.result?.stoppedAt : undefined);

  function indexFromEvent(e: DragEvent): number {
    const cards = [...listEl.querySelectorAll<HTMLElement>('[data-step]')];
    for (let i = 0; i < cards.length; i++) {
      const r = cards[i].getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) return i;
    }
    return cards.length;
  }

  let fileHover = $state(false);

  function onDragOver(e: DragEvent) {
    const types = e.dataTransfer?.types ?? [];
    if (types.includes('Files')) { e.preventDefault(); e.stopPropagation(); e.dataTransfer!.dropEffect = 'copy'; fileHover = true; return; }
    if (!types.includes('application/x-dcs-op') && !types.includes('application/x-dcs-step')) return;
    e.preventDefault();
    e.dataTransfer!.dropEffect = types.includes('application/x-dcs-step') ? 'move' : 'copy';
    dropAt = indexFromEvent(e);
  }

  function onDrop(e: DragEvent) {
    if (e.dataTransfer?.types.includes('Files')) {
      e.preventDefault(); e.stopPropagation();
      fileHover = false; dropAt = null;
      const f = e.dataTransfer.files[0];
      if (f) app.openRecipeFile(f);
      return;
    }
    const op = e.dataTransfer?.getData('application/x-dcs-op');
    const from = e.dataTransfer?.getData('application/x-dcs-step');
    const at = dropAt ?? app.recipe.length;
    dropAt = null;
    if (op) { e.preventDefault(); app.addOp(op, at); }
    else if (from !== undefined && from !== '') { e.preventDefault(); app.moveStep(Number(from), at); }
  }

  function stepDragStart(e: DragEvent, i: number) {
    e.dataTransfer!.setData('application/x-dcs-step', String(i));
    e.dataTransfer!.effectAllowed = 'move';
    app.dragStep = i;
  }

  function move(i: number, d: number) {
    const j = i + d;
    if (j < 0 || j >= app.recipe.length) return;
    const [s] = app.recipe.splice(i, 1);
    app.recipe.splice(j, 0, s);
  }
</script>

<section class="panel recipe">
  <div class="panel-head">
    <span class="panel-title">Recipe</span>
    <span class="panel-meta" title={app.recipeName}>
      {#if app.recipeName}<span class="rname">{app.recipeName}</span>{' · '}{/if}{app.recipe.length} step{app.recipe.length === 1 ? '' : 's'}
    </span>
    <span class="spacer"></span>
    <button class="icon-btn" title="Open a recipe file (Ctrl+O)" onclick={() => app.openRecipeFile()}><Icon name="folder" /></button>
    <button class="icon-btn" title="Save recipe to your computer (Ctrl+S)" disabled={!app.recipe.length} onclick={() => app.saveRecipeToFile()}><Icon name="save" /></button>
    <button class="icon-btn" title="Clear recipe" disabled={!app.recipe.length} onclick={() => app.clearRecipe()}><Icon name="trash" /></button>
  </div>

  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="steps" bind:this={listEl} ondragover={onDragOver} ondrop={onDrop} ondragleave={(e) => { if (!listEl.contains(e.relatedTarget as Node)) { dropAt = null; fileHover = false; } }}>
    {#if fileHover}
      <div class="file-drop"><Icon name="book" size={24} /><strong>Drop to open recipe file</strong><span>.json recipe or CyberChef recipe</span></div>
    {/if}
    {#each app.recipe as step, i (step)}
      {@const meta = app.opMap.get(step.op)}
      {#if dropAt === i}<div class="drop-line"></div>{/if}
      <article class="step" data-step={i} class:dragging={app.dragStep === i}
        class:disabled={step.disabled} class:error={err?.step === i} class:paused={stoppedAt === i}
        class:flow={meta?.category === 'Flow control'}>
        <header class="step-head" draggable="true" ondragstart={(e) => stepDragStart(e, i)} ondragend={() => { app.dragStep = null; dropAt = null; }}
          title="Drag to reorder · drag onto Operations to remove">
          <span class="grip"><Icon name="grip" size={14} stroke={3} /></span>
          <span class="num">{i + 1}</span>
          <button class="title" onclick={() => (collapsed[i] = !collapsed[i])} title={meta?.description}>
            {step.op}
          </button>
          <div class="tools">
            <button class="icon-btn sm" title="Move up" onclick={() => move(i, -1)} disabled={i === 0}><span class="rot-up"><Icon name="chevronDown" size={14} /></span></button>
            <button class="icon-btn sm" title="Move down" onclick={() => move(i, 1)} disabled={i === app.recipe.length - 1}><Icon name="chevronDown" size={14} /></button>
            <button class="icon-btn sm" class:active={step.disabled} title={step.disabled ? 'Enable step' : 'Disable step'} onclick={() => (step.disabled = !step.disabled)}>
              <Icon name={step.disabled ? 'eyeOff' : 'eye'} size={14} />
            </button>
            <button class="icon-btn sm" class:active={step.breakpoint} title="Breakpoint — stop before this step" onclick={() => (step.breakpoint = !step.breakpoint)}>
              <Icon name="pause" size={14} />
            </button>
            <button class="icon-btn sm del" title="Remove step" onclick={() => app.removeStepWithUndo(i)}><Icon name="x" size={14} /></button>
          </div>
        </header>
        {#if !collapsed[i] && meta && meta.args.length}
          <div class="args">
            {#each meta.args as def, j}
              <ArgField {def} bind:value={step.args[j]} id="arg-{i}-{j}" />
            {/each}
          </div>
        {/if}
        {#if err?.step === i}
          <div class="err-msg"><Icon name="alert" size={14} /> {err.message}</div>
        {/if}
        {#if stoppedAt === i}
          <div class="pause-msg"><Icon name="pause" size={13} /> Paused here — output shows the data <em>before</em> this step.</div>
        {/if}
      </article>
    {/each}
    {#if dropAt === app.recipe.length && app.recipe.length}<div class="drop-line"></div>{/if}

    {#if !app.recipe.length}
      <div class="empty drop-empty" class:hot={dropAt !== null}>
        <div class="glyph"><Icon name="layers" size={26} /></div>
        <strong>Build your recipe</strong>
        <span>Drag operations here, double-click one,<br />or search and press <kbd>Enter</kbd>.</span>
        <button class="btn sm" onclick={() => app.openRecipeFile()}><Icon name="folder" size={13} /> Open a recipe file</button>
      </div>
    {/if}
  </div>

  <footer class="bake-bar">
    <button class="btn primary bake" onclick={() => app.bake()} disabled={!app.ready}>
      {#if app.baking || app.batchRunning}<span class="spin"><Icon name="zap" size={16} /></span>{:else}<Icon name="zap" size={16} />{/if}
      {app.mode === 'batch' ? `Bake ${app.files.length} files` : 'Bake'}
      <kbd class="kbd-on">Ctrl ⏎</kbd>
    </button>
    <label class="auto" title="Bake automatically when the recipe or input changes">
      <input type="checkbox" bind:checked={app.autoBake} />
      <span class="sw"></span>
      Auto
    </label>
  </footer>
</section>

<style>
  .recipe { height: 100%; }
  .steps { flex: 1; overflow-y: auto; padding: 10px; display: flex; flex-direction: column; gap: 8px; position: relative; }
  .rname { color: var(--accent-ink); font-weight: 600; }
  .panel-meta { max-width: 190px; }
  .file-drop {
    position: absolute; inset: 8px; z-index: 5; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
    border: 2px dashed var(--accent); border-radius: var(--radius); background: color-mix(in srgb, var(--panel) 85%, transparent);
    color: var(--text-2); pointer-events: none; animation: rise .15s var(--ease);
  }
  .file-drop :global(svg) { color: var(--accent); }
  .file-drop span { font-size: 12px; color: var(--muted); }
  .step {
    border: 1px solid var(--border); border-radius: var(--radius); background: var(--panel-2);
    animation: rise .2s var(--ease); position: relative; flex: none;
  }
  .step::before {
    content: ''; position: absolute; left: -1px; top: 10px; bottom: 10px; width: 3px; border-radius: 0 3px 3px 0;
    background: var(--accent);
  }
  .step.flow::before { background: var(--warn); }
  .step.disabled { opacity: .5; }
  .step.dragging { opacity: .4; border-style: dashed; }
  .step.disabled .title { text-decoration: line-through; }
  .step.error { border-color: var(--danger); background: var(--danger-soft); }
  .step.error::before { background: var(--danger); }
  .step.paused { border-color: var(--warn); }
  .step-head { display: flex; align-items: center; gap: 4px; height: 38px; padding: 0 4px 0 6px; cursor: grab; }
  .grip { color: var(--muted); display: grid; opacity: .6; }
  .num {
    font-size: 10.5px; font-weight: 700; color: var(--accent-ink); background: var(--accent-soft);
    min-width: 20px; height: 18px; border-radius: 5px; display: grid; place-items: center; font-variant-numeric: tabular-nums;
  }
  .title { flex: 1; min-width: 0; text-align: left; border: 0; background: none; font-weight: 620; padding: 0 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tools { display: flex; opacity: .35; transition: opacity .15s; }
  .step:hover .tools, .step:focus-within .tools { opacity: 1; }
  .icon-btn.sm { width: 26px; height: 26px; }
  .rot-up { display: grid; transform: rotate(180deg); }
  .del:hover { color: var(--danger); }
  .args { display: flex; flex-wrap: wrap; gap: 10px; padding: 4px 12px 12px; }
  .err-msg, .pause-msg { display: flex; gap: 6px; align-items: flex-start; padding: 0 12px 10px; font-size: 12px; color: var(--danger); line-height: 1.45; word-break: break-word; }
  .pause-msg { color: var(--warn); }
  .drop-line { height: 3px; border-radius: 3px; background: var(--accent); box-shadow: 0 0 10px var(--accent); flex: none; margin: -5px 0; }
  .drop-empty { border: 1.5px dashed var(--border-strong); border-radius: var(--radius); flex: 1; transition: all .2s; line-height: 1.6; }
  .drop-empty.hot { border-color: var(--accent); background: var(--accent-soft); }
  .glyph { width: 52px; height: 52px; border-radius: 14px; display: grid; place-items: center; background: var(--accent-soft); color: var(--accent); margin: 0 auto 4px; }

  .bake-bar { display: flex; align-items: center; gap: 10px; padding: 10px; border-top: 1px solid var(--border); background: var(--panel-2); }
  .bake { flex: 1; height: 40px; justify-content: center; font-size: 14px; }
  .kbd-on { background: rgba(255, 255, 255, .15); border-color: rgba(255, 255, 255, .25); color: #fff; margin-left: 4px; }
  @media (max-width: 960px) { .kbd-on { display: none; } }
  .auto { display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--text-2); cursor: pointer; user-select: none; }
  .auto input { position: absolute; opacity: 0; }
  .sw { width: 32px; height: 18px; border-radius: 999px; background: var(--panel-3); border: 1px solid var(--border-strong); position: relative; transition: background .2s; }
  .sw::after { content: ''; position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 50%; background: var(--muted); transition: transform .25s var(--ease), background .2s; }
  .auto input:checked + .sw { background: var(--accent); border-color: var(--accent); }
  .auto input:checked + .sw::after { transform: translateX(14px); background: #fff; }
  .auto input:focus-visible + .sw { box-shadow: 0 0 0 3px var(--accent-soft); }
</style>
