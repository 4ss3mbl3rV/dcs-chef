<script lang="ts">
  import Icon from './Icon.svelte';
  import { app, chef } from '../lib/state.svelte';
  import { parseRecipe, toJSON } from '../lib/recipeFormat';
  import { saveRecipeFile, suggestName } from '../lib/recipeFile';
  import type { RecipeStep } from '../lib/engine/types';

  let name = $state('');
  let importText = $state('');
  let importErr = $state('');
  const base = import.meta.env.BASE_URL;

  const exportText = $derived(toJSON(app.recipe));
  const placeholder = $derived(app.recipeName || (app.recipe.length ? suggestName(app.recipe) : 'Recipe name'));

  $effect(() => { if (app.modal === 'recipes') name = app.recipeName; });

  async function saveFromModal() {
    if (await app.saveRecipeToFile(name)) app.modal = null;
  }

  function doImport() {
    importErr = '';
    try {
      const r = parseRecipe(importText);
      if (!r.length) throw new Error('Empty recipe');
      const skipped = app.loadRecipe(r);
      if (!app.recipe.length) throw new Error(`No supported operations found (unknown: ${skipped.join(', ')})`);
      app.toast(skipped.length ? `Imported ${app.recipe.length} steps · skipped: ${skipped.join(', ')}` : `Imported ${app.recipe.length} steps`, skipped.length ? 'info' : 'ok');
      importText = '';
      app.modal = null;
    } catch (e: any) { importErr = e.message; }
  }

  const SAMPLES: { name: string; recipe: RecipeStep[] }[] = [
    { name: 'Decode Base64 → Gunzip', recipe: [{ op: 'From Base64', args: [] }, { op: 'Gunzip', args: [] }] },
    { name: 'Hunt IOCs in logs (unique, defanged)', recipe: [{ op: 'Extract IP addresses', args: [true, false, true, false, true, true] }, { op: 'Defang IP Addresses', args: [] }] },
    { name: 'URL triage: fang → parse', recipe: [{ op: 'Fang URL', args: [] }, { op: 'Parse URI', args: [] }] },
    { name: 'Hash each line (SHA-256)', recipe: [{ op: 'Fork', args: [] }, { op: 'SHA2', args: ['256'] }, { op: 'Merge', args: [] }] },
    { name: 'PowerShell -enc decode', recipe: [{ op: 'From Base64', args: [] }, { op: 'Decode text', args: ['UTF-16LE'] }] },
    { name: 'Binary triage: strings (min length 6)', recipe: [{ op: 'Strings', args: ['All', 6] }] },
  ];

  function use(r: { name: string; recipe: RecipeStep[] }, keepName = true) {
    app.loadRecipe(r.recipe, keepName ? r.name : '');
    app.modal = null;
  }

  // Recipes saved in the browser by the earlier version: let people turn them into files.
  async function legacyToFile(s: { name: string; recipe: RecipeStep[] }) {
    const r = await saveRecipeFile({ name: s.name, recipe: s.recipe });
    if (r === 'saved' || r === 'downloaded') app.toast(`Saved “${s.name}” as a file`, 'ok');
    else if (r === 'blocked') app.toast('Saving files is blocked here', 'err');
  }

  function onKey(e: KeyboardEvent) { if (e.key === 'Escape') app.modal = null; }
</script>

<svelte:window onkeydown={onKey} />

{#if app.modal}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="backdrop" onclick={(e) => e.target === e.currentTarget && (app.modal = null)}>
    <div class="modal" role="dialog" aria-modal="true">
      {#if app.modal === 'recipes'}
        <header><h2><Icon name="book" size={18} /> Recipes</h2><button class="icon-btn" onclick={() => (app.modal = null)} aria-label="Close"><Icon name="x" /></button></header>
        <div class="grid">
          <section>
            <h3>Save to your computer</h3>
            <div class="row">
              <input class="field" bind:value={name} {placeholder} aria-label="Recipe name"
                onkeydown={(e) => e.key === 'Enter' && saveFromModal()} />
              <button class="btn primary" onclick={saveFromModal} disabled={!app.recipe.length}><Icon name="save" size={14} /> Save file</button>
            </div>
            <p class="muted">Saves a <code>.json</code> recipe file you can keep, back up, put in Git or send to your team. <kbd>Ctrl</kbd> <kbd>S</kbd> saves straight away.</p>

            <h3>Open a recipe file</h3>
            <div class="row">
              <button class="btn" onclick={() => app.openRecipeFile()}><Icon name="folder" size={14} /> Open file…</button>
              <span class="muted">or drop it onto the Recipe panel · <kbd>Ctrl</kbd> <kbd>O</kbd></span>
            </div>

            {#if app.saved.length}
              <h3>Saved in this browser (earlier version)</h3>
              <p class="muted">Recipes are now saved as files. Save these as files to keep them, then delete them here.</p>
              <ul class="saved">
                {#each app.saved as s (s.name)}
                  <li>
                    <button class="link" onclick={() => use(s)}>
                      <strong>{s.name}</strong>
                      <span>{s.recipe.map((x) => x.op).join(' → ')}</span>
                    </button>
                    <button class="icon-btn" title="Save as file" onclick={() => legacyToFile(s)}><Icon name="download" size={14} /></button>
                    <button class="icon-btn" title="Delete from this browser" onclick={() => (app.saved = app.saved.filter((x) => x !== s))}><Icon name="trash" size={14} /></button>
                  </li>
                {/each}
              </ul>
            {/if}

            <h3>DCS starter recipes</h3>
            <ul class="saved">
              {#each SAMPLES as s}
                <li><button class="link" onclick={() => use(s, false)}><strong>{s.name}</strong><span>{s.recipe.map((x) => x.op).join(' → ')}</span></button></li>
              {/each}
            </ul>
          </section>
          <section>
            <h3>Copy as text (JSON)</h3>
            <textarea class="field" rows="7" readonly value={exportText}></textarea>
            <button class="btn sm" onclick={() => navigator.clipboard.writeText(exportText).then(() => app.toast('Recipe JSON copied', 'ok'))}><Icon name="copy" size={13} /> Copy JSON</button>
            <h3>Paste a recipe</h3>
            <p class="muted">Paste JSON or a CyberChef recipe — both “Chef format” <code>From_Base64('A-Za-z0-9+/=',true)</code> and JSON exports work for supported operations.</p>
            <textarea class="field" rows="5" bind:value={importText} placeholder="[&#123;&quot;op&quot;:&quot;From Base64&quot;,&quot;args&quot;:[]&#125;]"></textarea>
            {#if importErr}<p class="err">{importErr}</p>{/if}
            <button class="btn primary sm" onclick={doImport} disabled={!importText.trim()}><Icon name="upload" size={13} /> Import recipe</button>
          </section>
        </div>
      {:else}
        <header><h2><img class="sym" src="{base}brand/dcs-symbol-64.png" alt="" /> About DCS Chef</h2><button class="icon-btn" onclick={() => (app.modal = null)} aria-label="Close"><Icon name="x" /></button></header>
        <div class="grid">
          <section>
            <p><strong>DCS Chef</strong> is Data Cyber Shield's in-browser workbench for decoding, encrypting, hashing, extracting and analysing data — built for SOC, DFIR and threat-intel work.</p>
            <p class="muted">Everything runs locally in your browser. No input, file or recipe ever leaves your machine.</p>
            <h3>Built for speed</h3>
            <ul class="facts">
              <li><Icon name="cpu" size={14} /> All operations run in Web Workers — the interface never freezes.</li>
              <li><Icon name="layers" size={14} /> Batch mode processes many files in parallel across {chef.poolSize} worker{chef.poolSize > 1 ? 's' : ''}.</li>
              <li><Icon name="stream" size={14} /> Hashing, entropy & frequency stream files in 8 MB chunks — multi-GB evidence with flat memory.</li>
              <li><Icon name="zap" size={14} /> WebAssembly hashing (hash-wasm) and zero-copy transfers between threads.</li>
              <li><Icon name="archive" size={14} /> Expand ZIP archives straight into a batch; export all results as one ZIP.</li>
            </ul>
          </section>
          <section>
            <h3>Keyboard shortcuts</h3>
            <table class="keys">
              <tbody>
                <tr><td><kbd>Ctrl</kbd> <kbd>Enter</kbd></td><td>Bake</td></tr>
                <tr><td><kbd>Ctrl</kbd> <kbd>K</kbd></td><td>Search operations</td></tr>
                <tr><td><kbd>↑</kbd> <kbd>↓</kbd> <kbd>Enter</kbd></td><td>Pick & add from search</td></tr>
                <tr><td><kbd>Ctrl</kbd> <kbd>S</kbd></td><td>Save recipe to a file</td></tr>
                <tr><td><kbd>Ctrl</kbd> <kbd>O</kbd></td><td>Open a recipe file</td></tr>
                <tr><td><kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>L</kbd></td><td>Toggle light / dark</td></tr>
                <tr><td><kbd>Shift</kbd> + drop</td><td>Add files to batch</td></tr>
              </tbody>
            </table>
            <h3>Contact</h3>
            <p class="muted">Data Cyber Shield Co., Ltd. · Vientiane Capital, Lao PDR<br />
              <a href="https://www.datacybershield.com" target="_blank" rel="noopener">www.datacybershield.com</a> · admin@datacybershield.com</p>
            <p class="credit">Inspired by GCHQ's CyberChef (Apache-2.0). Rebuilt from scratch with Svelte 5, Vite, Web Workers and WebAssembly.</p>
          </section>
        </div>
      {/if}
    </div>
  </div>
{/if}

<style>
  .backdrop { position: fixed; inset: 0; z-index: 100; display: grid; place-items: center; padding: 20px;
    background: color-mix(in srgb, #020611 55%, transparent); backdrop-filter: blur(4px); animation: rise .15s var(--ease); }
  .modal { width: min(920px, 100%); max-height: calc(100vh - 40px); overflow: auto; background: var(--panel); border: 1px solid var(--border-strong); border-radius: 14px; box-shadow: var(--shadow); }
  header { display: flex; align-items: center; justify-content: space-between; padding: 14px 18px; border-bottom: 1px solid var(--border); position: sticky; top: 0; background: var(--panel); z-index: 1; }
  h2 { margin: 0; font-size: 16px; display: flex; align-items: center; gap: 10px; }
  .sym { width: 22px; height: 22px; }
  h3 { margin: 16px 0 8px; font-size: 11.5px; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); }
  h3:first-child { margin-top: 0; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; padding: 18px; }
  section { min-width: 0; display: flex; flex-direction: column; gap: 6px; }
  section > p { margin: 0 0 6px; line-height: 1.6; }
  .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .row .field { flex: 1; min-width: 160px; }
  .muted { color: var(--muted); font-size: 12.5px; line-height: 1.55; margin: 0; }
  .err { color: var(--danger); font-size: 12.5px; margin: 0; }
  code { font-family: var(--font-mono); font-size: 11.5px; background: var(--panel-3); padding: 1px 4px; border-radius: 4px; }
  .saved { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  .saved li { display: flex; align-items: center; gap: 4px; }
  .link { flex: 1; min-width: 0; text-align: left; display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--panel-2); }
  .link:hover { border-color: var(--accent); }
  .link span { font-size: 11.5px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .facts { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 8px; }
  .facts li { display: flex; gap: 8px; align-items: flex-start; line-height: 1.5; color: var(--text-2); }
  .facts :global(svg) { color: var(--accent); margin-top: 3px; flex: none; }
  .keys { border-collapse: collapse; width: 100%; }
  .keys td { padding: 5px 0; border-bottom: 1px solid var(--border); color: var(--text-2); }
  .keys td:first-child { width: 55%; }
  a { color: var(--accent-ink); }
  .credit { font-size: 11.5px; color: var(--muted); margin-top: 10px; }
  .btn.sm { align-self: flex-start; }
  @media (max-width: 760px) { .grid { grid-template-columns: 1fr; } }
</style>
