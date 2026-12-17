<script lang="ts">
  import type { ArgDef, ToggleValue } from '../lib/engine/types';

  let { def, value = $bindable(), id }: { def: ArgDef; value: any; id: string } = $props();

  const wide = $derived(def.type === 'text' || def.type === 'toggleString' || (def.type === 'string' && def.name.length > 3));
</script>

{#if def.type === 'boolean'}
  <label class="check" for={id}>
    <input {id} type="checkbox" bind:checked={value} />
    <span class="box"></span>
    <span>{def.name}</span>
  </label>
{:else}
  <label class="arg" class:wide for={id}>
    <span class="lbl">{def.name}</span>
    {#if def.type === 'option'}
      <select {id} class="field" bind:value>
        {#each def.options ?? [] as o}<option value={o}>{o}</option>{/each}
      </select>
    {:else if def.type === 'number'}
      <input {id} class="field mono" type="number" bind:value min={def.min} max={def.max} step={def.step ?? 1} />
    {:else if def.type === 'text'}
      <textarea {id} class="field" rows="2" bind:value spellcheck="false"></textarea>
    {:else if def.type === 'toggleString'}
      <div class="toggle">
        <input {id} class="field mono" bind:value={(value as ToggleValue).string} spellcheck="false" autocomplete="off" />
        <select class="field enc" bind:value={(value as ToggleValue).option} aria-label="{def.name} format">
          {#each def.options ?? [] as o}<option value={o}>{o}</option>{/each}
        </select>
      </div>
    {:else}
      <input {id} class="field mono" bind:value spellcheck="false" autocomplete="off" />
    {/if}
  </label>
{/if}

<style>
  .arg { display: flex; flex-direction: column; gap: 4px; min-width: 0; flex: 1 1 130px; }
  .arg.wide { flex-basis: 100%; }
  .lbl { font-size: 11px; color: var(--muted); font-weight: 550; letter-spacing: .02em; }
  .toggle { display: flex; gap: 6px; }
  .toggle .field:first-child { flex: 1; min-width: 0; }
  .enc { width: 92px; flex: none; font-size: 12px; }
  .check { display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--text-2); cursor: pointer; flex: 1 1 100%; user-select: none; }
  .check input { position: absolute; opacity: 0; pointer-events: none; }
  .box {
    width: 16px; height: 16px; border-radius: 4px; border: 1.5px solid var(--border-strong); background: var(--input-bg);
    display: grid; place-items: center; transition: all .15s; flex: none;
  }
  .check input:checked + .box { background: var(--accent); border-color: var(--accent); }
  .check input:checked + .box::after { content: ''; width: 8px; height: 4.5px; border: 2px solid #fff; border-top: 0; border-right: 0; transform: rotate(-45deg) translate(1px, -1px); }
  .check input:focus-visible + .box { box-shadow: 0 0 0 3px var(--accent-soft); }
</style>
