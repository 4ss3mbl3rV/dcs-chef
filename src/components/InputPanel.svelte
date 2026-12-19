<script lang="ts">
  import Icon from './Icon.svelte';
  import VirtualList from './VirtualList.svelte';
  import { app, chef, TEXTAREA_LIMIT } from '../lib/state.svelte';
  import { filesFromDrop, filesFromInput } from '../lib/files';
  import { formatBytes } from '../lib/engine/util';
  import { blobPreview, hexdump, countLines, type Preview } from '../lib/view';
  import type { InputFile } from '../lib/state.svelte';
  import { MAX_IN_MEMORY_BYTES } from '../lib/engine/types';

  let fileInput: HTMLInputElement;
  let folderInput: HTMLInputElement;
  let dragging = $state(false);
  let dragDepth = 0;
  let preview = $state<Preview | null>(null);
  let expanding = $state(false);

  const textStats = $derived(app.mode === 'text' ? { chars: app.inputText.length, lines: countLines(app.inputText) } : null);
  const totalSize = $derived(app.files.reduce((a, f) => a + f.size, 0));
  const single = $derived(app.mode === 'file' ? app.files[0] : null);
  const isZip = $derived(single ? preview?.fileType?.ext === 'zip' || /\.zip$/i.test(single.name) : false);

  $effect(() => {
    const f = single;
    preview = null;
    if (f) blobPreview(f.file, 4096).then((p) => { if (single === f) preview = p; });
  });

  function hasFiles(e: DragEvent) { return e.dataTransfer?.types.includes('Files'); }
  function onEnter(e: DragEvent) { if (!hasFiles(e)) return; e.preventDefault(); dragDepth++; dragging = true; }
  function onLeave() { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) dragging = false; }
  async function onDrop(e: DragEvent) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0; dragging = false;
    const files = await filesFromDrop(e.dataTransfer!);
    if (files.length) load(files, e.shiftKey || e.altKey);
  }

  let loading = $state(false);
  async function load(files: { name: string; file: Blob }[], append = false) {
    loading = true;
    try {
      const n = await app.addFiles(files, append && app.files.length > 0);
      if (n) app.toast(n === 1 && app.files.length === 1 ? `Loaded ${app.files[0].name} (${formatBytes(app.files[0].size)})` : `Loaded ${app.files.length} files — batch mode`, 'ok');
    } finally { loading = false; }
  }

  function onPaste(e: ClipboardEvent) {
    const files = [...(e.clipboardData?.files ?? [])];
    if (files.length) { e.preventDefault(); load(files.map((f) => ({ name: f.name || 'pasted.bin', file: f }))); return; }
    const text = e.clipboardData?.getData('text/plain') ?? '';
    if (text.length > TEXTAREA_LIMIT) {
      e.preventDefault();
      load([{ name: 'pasted.txt', file: new Blob([text], { type: 'text/plain' }) }]);
      app.toast('Large paste kept as a file for speed', 'info');
    }
  }

  async function expand() {
    if (!single) return;
    expanding = true;
    try {
      const entries = await chef.expandZip(single.file, '');
      if (!entries.length) app.toast('Archive is empty', 'err');
      else load(entries.map((e) => ({ name: e.name, file: e.blob })));
    } catch (e: any) {
      app.toast(`Could not expand: ${e.message}`, 'err');
    } finally { expanding = false; }
  }

  function resultFor(i: number) { app.resultsVersion; return app.results[i]; }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<section class="panel input" ondragenter={onEnter} ondragleave={onLeave} ondragover={(e) => hasFiles(e) && e.preventDefault()} ondrop={onDrop}>
  <div class="panel-head">
    <span class="panel-title">Input</span>
    <span class="panel-meta">
      {#if textStats}{textStats.chars.toLocaleString()} chars · {textStats.lines.toLocaleString()} lines
      {:else if single}{formatBytes(single.size)}
      {:else}{app.files.length.toLocaleString()} files · {formatBytes(totalSize)}{/if}
    </span>
    <span class="spacer"></span>
    <button class="icon-btn" title="Open file(s) — or drag & drop anywhere here" onclick={() => fileInput.click()}><Icon name="files" /></button>
    <button class="icon-btn" title="Open a folder (batch)" onclick={() => folderInput.click()}><Icon name="folder" /></button>
    {#if app.mode === 'text'}
      <button class="icon-btn" class:active={app.rememberInput}
        title={app.rememberInput ? 'Remembering input after refresh (saved in this browser) — click to stop' : 'Input is cleared on refresh — click to remember it in this browser'}
        aria-pressed={app.rememberInput}
        onclick={() => { app.rememberInput = !app.rememberInput; app.toast(app.rememberInput ? 'Input will be kept in this browser after refresh' : 'Input will be cleared on refresh', 'info'); }}>
        <Icon name="save" />
      </button>
    {/if}
    <button class="icon-btn" title="Clear input" onclick={() => app.clearInput()}><Icon name="trash" /></button>
    <input bind:this={fileInput} type="file" multiple hidden onchange={(e) => { const f = filesFromInput(e.currentTarget.files); if (f.length) load(f); e.currentTarget.value = ''; }} />
    <input bind:this={folderInput} type="file" webkitdirectory hidden onchange={(e) => { const f = filesFromInput(e.currentTarget.files); if (f.length) load(f); e.currentTarget.value = ''; }} />
  </div>

  <div class="body">
    {#if app.mode === 'text'}
      <textarea class="editor mono" class:nowrap={!app.wrap} bind:value={app.inputText} onpaste={onPaste}
        spellcheck="false" autocomplete="off" placeholder="Paste or type data here, or drop files / folders…"
        aria-label="Input data"></textarea>
    {:else if single}
      <div class="file-card">
        <div class="file-top">
          <div class="file-ico"><Icon name="file" size={22} /></div>
          <div class="file-info">
            <strong title={single.name}>{single.name}</strong>
            <span>{formatBytes(single.size)} · {single.size.toLocaleString()} bytes{#if preview?.fileType} · {preview.fileType.name}{:else if preview?.isText} · Text{/if}</span>
          </div>
          {#if isZip}
            <button class="btn sm" onclick={expand} disabled={expanding} title="Unpack every entry into batch mode">
              <Icon name="archive" size={14} /> {expanding ? 'Expanding…' : 'Expand to batch'}
            </button>
          {/if}
          <button class="icon-btn" title="Remove file" onclick={() => app.clearInput()}><Icon name="x" /></button>
        </div>
        <div class="file-note">
          {#if single.inMemory}
            <Icon name="check" size={13} /> Copied into memory — later changes to the file on disk won't affect it.
          {:else}
            <Icon name="stream" size={13} /> Large file: read from disk in 8 MB chunks inside a worker. Don't move or edit it while working.
          {/if}
        </div>
        {#if single.size > MAX_IN_MEMORY_BYTES}
          <div class="file-warn">
            <Icon name="alert" size={14} />
            <span><strong>Over 2 GB — browsers can't load this into memory.</strong> Only streaming operations work on it: hashes (MD5, SHA…, Generate all hashes), CRC, Entropy and Frequency distribution, as the first step.
            For a .tar.gz evidence archive, extract it on your computer and drop the folder in for batch mode.</span>
          </div>
        {/if}
        {#if preview}
          <pre class="file-preview mono">{preview.isText ? preview.text : hexdump(preview.bytes, 1024)}</pre>
        {/if}
      </div>
    {:else}
      <div class="batch-head">
        <span class="badge">Batch mode</span>
        <span class="bh-text">{app.batchStats.done.toLocaleString()} / {app.files.length.toLocaleString()} processed{#if app.batchStats.errors} · <span class="e">{app.batchStats.errors} errors</span>{/if}</span>
        <span class="spacer"></span>
        <button class="btn sm ghost" onclick={() => fileInput.click()}><Icon name="plus" size={13} /> Add</button>
      </div>
      <VirtualList items={app.files} rowHeight={38}>
        {#snippet row(f: InputFile, i: number)}
          {@const r = resultFor(i)}
          <button class="frow" class:sel={app.selected === i} onclick={() => (app.selected = i)}>
            <span class="st st-{r?.status}">
              {#if r?.status === 'done'}<Icon name="check" size={13} stroke={2.4} />
              {:else if r?.status === 'error'}<Icon name="alert" size={13} />
              {:else}<span class="dot"></span>{/if}
            </span>
            <span class="fname" title={f.name}>{f.name}</span>
            <span class="fsize">{formatBytes(f.size)}{#if r?.status === 'done'} → {formatBytes(r.size ?? 0)}{/if}</span>
            <span class="rm" role="button" tabindex="-1" title="Remove" onclick={(e) => { e.stopPropagation(); app.removeFile(i); }} onkeydown={() => {}}><Icon name="x" size={12} /></span>
          </button>
        {/snippet}
      </VirtualList>
    {/if}

    {#if loading}
      <div class="drop-overlay"><div class="drop-card"><span class="spin"><Icon name="zap" size={24} /></span><strong>Loading files…</strong></div></div>
    {/if}
    {#if dragging}
      <div class="drop-overlay">
        <div class="drop-card">
          <Icon name="upload" size={28} />
          <strong>Drop files or folders</strong>
          <span>One file → direct input · many files → parallel batch<br />Hold <kbd>Shift</kbd> to add to the current batch</span>
        </div>
      </div>
    {/if}
  </div>
</section>

<style>
  .input { height: 100%; }
  .body { flex: 1; min-height: 0; position: relative; display: flex; flex-direction: column; }
  .editor {
    flex: 1; width: 100%; resize: none; border: 0; outline: 0; padding: 12px 14px; background: var(--input-bg);
    color: var(--text); font-size: 12.5px; line-height: 1.6; tab-size: 4;
  }
  .editor.nowrap { white-space: pre; overflow-x: auto; }
  .editor::placeholder { color: var(--muted); }

  .file-card { padding: 14px; display: flex; flex-direction: column; gap: 10px; min-height: 0; flex: 1; }
  .file-top { display: flex; align-items: center; gap: 12px; }
  .file-ico { width: 44px; height: 44px; border-radius: 11px; display: grid; place-items: center; background: var(--accent-soft); color: var(--accent); flex: none; }
  .file-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .file-info strong { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .file-info span { color: var(--muted); font-size: 12px; }
  .file-note { display: flex; gap: 6px; align-items: center; font-size: 11.5px; color: var(--muted); }
  .file-warn { display: flex; gap: 8px; align-items: flex-start; padding: 9px 11px; border-radius: var(--radius-sm); font-size: 12px; line-height: 1.55;
    color: var(--text-2); background: color-mix(in srgb, var(--warn) 12%, transparent); border: 1px solid color-mix(in srgb, var(--warn) 40%, transparent); }
  .file-warn :global(svg) { color: var(--warn); flex: none; margin-top: 2px; }
  .file-warn strong { color: var(--text); }
  .file-preview { flex: 1; margin: 0; overflow: auto; padding: 10px 12px; border-radius: var(--radius-sm); background: var(--input-bg); border: 1px solid var(--border); font-size: 11.5px; line-height: 1.55; color: var(--text-2); white-space: pre; }

  .batch-head { display: flex; align-items: center; gap: 10px; padding: 8px 12px; border-bottom: 1px solid var(--border); font-size: 12.5px; color: var(--text-2); }
  .bh-text .e { color: var(--danger); }
  .frow {
    display: flex; align-items: center; gap: 10px; width: 100%; height: 100%; padding: 0 12px; border: 0;
    border-bottom: 1px solid var(--border); background: transparent; text-align: left; color: var(--text);
  }
  .frow:hover { background: var(--panel-2); }
  .frow.sel { background: var(--accent-soft); box-shadow: inset 3px 0 0 var(--accent); }
  .st { width: 18px; height: 18px; display: grid; place-items: center; border-radius: 50%; flex: none; color: var(--muted); }
  .st-done { color: var(--ok); background: color-mix(in srgb, var(--ok) 14%, transparent); }
  .st-error { color: var(--danger); background: var(--danger-soft); }
  .st-running .dot, .st-queued .dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
  .fname { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 12.5px; }
  .fsize { font-size: 11.5px; color: var(--muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .rm { display: grid; place-items: center; width: 20px; height: 20px; border-radius: 4px; color: var(--muted); opacity: 0; }
  .frow:hover .rm { opacity: 1; }
  .rm:hover { background: var(--panel-3); color: var(--danger); }

  .drop-overlay {
    position: absolute; inset: 8px; z-index: 5; display: grid; place-items: center; pointer-events: none;
    border: 2px dashed var(--accent); border-radius: var(--radius); background: color-mix(in srgb, var(--panel) 80%, transparent);
    backdrop-filter: blur(3px); animation: rise .15s var(--ease);
  }
  .drop-card { display: flex; flex-direction: column; align-items: center; gap: 6px; text-align: center; color: var(--text-2); line-height: 1.5; }
  .drop-card :global(svg) { color: var(--accent); }
</style>
