<script lang="ts">
  import Icon from './Icon.svelte';
  import { app, chef, download, PREVIEW_LIMIT, TEXTAREA_LIMIT } from '../lib/state.svelte';
  import { formatBytes, renderControls } from '../lib/engine/util';
  import { blobPreview, hexdump, countLines, HEX_LIMIT } from '../lib/view';

  let { maximised = $bindable(false) }: { maximised?: boolean } = $props();

  type View = 'auto' | 'text' | 'hex' | 'image';
  let view = $state<View>('auto');
  let zipping = $state(0);
  let merged = $state<Blob | null>(null);

  // What we're showing: live result, a batch file's result, or merged batch output.
  interface Shown { bytes: Uint8Array | null; text: string; isText: boolean; kind: 'text' | 'controls' | 'binary'; size: number; ms?: number; mime?: string; ext?: string; typeName?: string; truncated: boolean; blob: Blob | null; error?: string; inputError?: boolean; tooLarge?: boolean; }
  let shown = $state.raw<Shown | null>(null);

  $effect(() => {
    if (app.mode !== 'batch') {
      merged = null;
      const r = app.result;
      if (!r) { shown = null; return; }
      const [typeName, ext, mime] = (r.fileType ?? '').split('|');
      shown = {
        bytes: r.bytes ?? null, text: r.preview ?? '', isText: !!r.isText, kind: r.textKind ?? (r.isText ? 'text' : 'binary'), size: r.size ?? 0, ms: r.ms,
        typeName, ext, mime, truncated: (r.size ?? 0) > PREVIEW_LIMIT && !!r.isText,
        blob: null, error: r.error ? r.error.message : undefined, inputError: r.error?.step === -1, tooLarge: r.error?.code === 'too-large',
      };
      return;
    }
    app.resultsVersion;
    const sel = app.selected;
    const res: import('../lib/state.svelte').FileResult | null | undefined = sel === -1 ? (merged ? { status: 'done', blob: merged, size: merged.size } : null) : app.results[sel];
    if (!res || !res.blob) { shown = res?.status === 'error' ? { bytes: null, text: '', isText: true, kind: 'text', size: 0, truncated: false, blob: null, error: res.error } : null; return; }
    const blob = res.blob;
    blobPreview(blob, PREVIEW_LIMIT).then((p) => {
      shown = {
        bytes: p.bytes, text: p.text, isText: p.isText, kind: p.kind, size: blob.size, ms: res.ms,
        typeName: p.fileType?.name, ext: p.fileType?.ext, mime: p.fileType?.mime, truncated: p.truncated, blob, error: res.error,
      };
    });
  });

  const isImage = $derived(!!shown?.mime?.startsWith('image/'));
  const effView = $derived<View>(view === 'auto' ? (isImage ? 'image' : shown?.kind === 'binary' ? 'hex' : 'text') : view === 'image' && !isImage ? 'text' : view);
  const imgUrl = $derived.by(() => {
    if (!isImage || !shown) return null;
    return URL.createObjectURL(shown.blob ?? new Blob([shown.bytes! as BlobPart], { type: shown.mime }));
  });
  $effect(() => { const u = imgUrl; return () => { if (u) URL.revokeObjectURL(u); }; });

  const display = $derived.by(() => {
    if (!shown) return '';
    if (effView === 'hex') return shown.bytes ? hexdump(shown.bytes) : '';
    if (shown.isText) return shown.text;
    // Non-UTF-8 / control bytes: show as text with visible control symbols (␀ ␛ …), like CyberChef
    return shown.bytes ? renderControls(shown.bytes.subarray(0, PREVIEW_LIMIT)) : '';
  });
  const lines = $derived(shown && effView === 'text' ? countLines(display) : 0);

  // ---- Colour control-character symbols: ␀ (NUL) red, other controls amber ----
  // Uses the CSS Custom Highlight API (no extra DOM nodes) and only marks what is on
  // screen (± a margin), refreshed on scroll — so a 1 MB output with 500k NULs stays fast.
  const WINDOW_MARGIN = 6000;   // characters before/after the visible area
  const MAX_MARKS = 8000;       // safety cap per refresh
  let preEl = $state<HTMLPreElement>();
  let colourOn = $state(false);

  function offsetAt(node: Node, x: number, y: number): number | null {
    const d = document as any;
    if (d.caretPositionFromPoint) { const p = d.caretPositionFromPoint(x, y); return p && p.offsetNode === node ? p.offset : null; }
    if (d.caretRangeFromPoint) { const r = d.caretRangeFromPoint(x, y); return r && r.startContainer === node ? r.startOffset : null; }
    return null;
  }

  $effect(() => {
    const el = preEl;
    const text = display;
    const reg = (globalThis as any).CSS?.highlights;
    const HL = (globalThis as any).Highlight;
    const clear = () => { reg?.delete('dcs-nul'); reg?.delete('dcs-ctl'); };
    colourOn = false;
    if (!el || !reg || !HL || effView !== 'text' || !shown || shown.isText || !/[\u2400-\u2421]/.test(text.slice(0, 200000))) { clear(); return; }
    colourOn = true;
    let raf = 0;
    let lastFrom = -1, lastTo = -1;
    const paint = () => {
      raf = 0;
      const node = el.firstChild;
      if (!node || node.nodeType !== 3) return;
      const r = el.getBoundingClientRect();
      const top = offsetAt(node, r.left + 16, r.top + 4);
      const bottom = offsetAt(node, r.right - 16, r.bottom - 4);
      const from = Math.max(0, (top ?? 0) - WINDOW_MARGIN);
      const to = Math.min(text.length, (bottom ?? (top ?? 0) + 20000) + WINDOW_MARGIN);
      if (from >= lastFrom && to <= lastTo && lastFrom >= 0) return; // already covered
      lastFrom = Math.max(0, from - WINDOW_MARGIN); lastTo = Math.min(text.length, to + WINDOW_MARGIN);
      const nul = new HL(), ctl = new HL();
      let n = 0;
      for (let i = lastFrom; i < lastTo && n < MAX_MARKS; i++) {
        const c = text.charCodeAt(i);
        if (c < 0x2400 || c > 0x2421) continue;
        const isNul = c === 0x2400;
        let j = i + 1;
        while (j < lastTo) {
          const d = text.charCodeAt(j);
          if (isNul ? d !== 0x2400 : !(d > 0x2400 && d <= 0x2421)) break;
          j++;
        }
        const range = new Range();
        range.setStart(node, i); range.setEnd(node, j);
        (isNul ? nul : ctl).add(range);
        n++;
        i = j - 1;
      }
      reg.set('dcs-nul', nul);
      reg.set('dcs-ctl', ctl);
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(paint); };
    const ro = new ResizeObserver(() => { lastFrom = lastTo = -1; schedule(); });
    ro.observe(el);
    el.addEventListener('scroll', schedule, { passive: true });
    schedule();
    return () => { cancelAnimationFrame(raf); ro.disconnect(); el.removeEventListener('scroll', schedule); clear(); };
  });

  function fullBlob(): Blob | null {
    if (!shown) return null;
    if (shown.blob) return shown.blob;
    if (app.result?.bytes) return new Blob([app.result.bytes as BlobPart], { type: shown.mime || (shown.isText ? 'text/plain' : 'application/octet-stream') });
    return null;
  }

  function fileName(): string {
    const ext = shown?.ext || (shown?.isText ? 'txt' : 'bin');
    if (app.mode === 'batch' && app.selected >= 0) return app.files[app.selected].name.replace(/\.[^./]+$/, '') + '.out.' + ext;
    if (app.mode === 'file') return app.files[0].name.replace(/\.[^./]+$/, '') + '.out.' + ext;
    return `dcs-chef-output.${ext}`;
  }

  async function copy() {
    const b = fullBlob();
    if (!b) return;
    if (b.size > 64 * 1024 * 1024) { app.toast('Output too large for clipboard — use Download', 'err'); return; }
    try {
      const all = new Uint8Array(await b.arrayBuffer());
      const text = effView === 'hex' ? hexdump(all, Infinity) : shown!.isText ? await b.text() : renderControls(all);
      await navigator.clipboard.writeText(text);
      app.toast(effView === 'hex' ? 'Hexdump copied' : 'Output copied', 'ok');
    } catch { app.toast('Clipboard blocked by the browser', 'err'); }
  }

  async function toInput() {
    const b = fullBlob();
    if (!b) return;
    if (shown!.isText && b.size <= TEXTAREA_LIMIT) {
      const t = await b.text();
      app.files = []; app.results = [];
      app.inputText = t;
    } else app.setFiles([{ name: fileName(), file: b }]);
    app.toast('Output moved to input', 'ok');
  }

  async function zipAll() {
    const entries = app.files.map((f, i) => ({ f, r: app.results[i] })).filter((x) => x.r?.status === 'done' && x.r.blob)
      .map(({ f, r }) => ({ name: f.name + (r.isText ? '.txt' : r.fileType ? '.' + r.fileType.split('|')[1] : '.bin'), blob: r.blob! }));
    if (!entries.length) { app.toast('No finished outputs yet', 'err'); return; }
    zipping = 0.001;
    try {
      const blob = await chef.zip(entries, 0, (v) => (zipping = Math.max(0.001, v)));
      download(blob, `dcs-chef-batch-${entries.length}-files.zip`);
    } catch (e: any) { app.toast(e.message, 'err'); }
    zipping = 0;
  }

  function mergeAll() {
    const parts: BlobPart[] = [];
    app.results.forEach((r) => { if (r.status === 'done' && r.blob && r.size) { parts.push(r.blob); parts.push('\n'); } });
    merged = new Blob(parts);
    app.selected = -1;
  }

  const stats = $derived(app.batchStats);
  const elapsed = $derived(((stats.endedAt || (app.batchRunning ? performance.now() : stats.endedAt)) - stats.startedAt) / 1000);
  const throughput = $derived(elapsed > 0 ? stats.inBytes / elapsed : 0);
  let tick = $state(0);
  $effect(() => { if (!app.batchRunning) return; const t = setInterval(() => tick++, 250); return () => clearInterval(t); });
  const liveElapsed = $derived.by(() => { void tick; return app.batchRunning ? (performance.now() - stats.startedAt) / 1000 : elapsed; });

  // Don't suggest simply undoing the last step (e.g. "Fang URL" right after "Defang URL").
  const PAIRS: [RegExp, string][] = [[/^To /, 'From '], [/^From /, 'To '], [/^Defang/, 'Fang'], [/^Fang/, 'Defang'], [/^Escape/, 'Unescape'], [/^Unescape/, 'Escape'],
    [/Encode/, 'Decode'], [/Decode/, 'Encode'], [/^Gzip$/, 'Gunzip'], [/Deflate/, 'Inflate'], [/Encrypt/, 'Decrypt']];
  const inverseOf = (n: string) => PAIRS.filter(([re]) => re.test(n)).map(([re, r]) => n.replace(re, r));
  const hint = $derived.by(() => {
    const h = app.result?.hint;
    if (!h) return null;
    const last = [...app.recipe].reverse().find((s) => !s.disabled && app.opMap.get(s.op)?.category !== 'Flow control');
    return last && inverseOf(last.op).includes(h.op) ? null : h;
  });

  function addHint() {
    const h = hint;
    if (!h) return;
    for (const s of h.steps ?? [{ op: h.op, args: h.args }]) {
      app.recipe.push({ op: s.op, args: app.defaultsFor(s.op).map((d, i) => (s.args[i] === undefined ? d : structuredClone(s.args[i]))) });
    }
    app.toast(h.steps.length > 1 ? `Added ${h.steps.length} steps` : `Added “${h.op}”`, 'ok');
  }
</script>

<section class="panel output" class:max={maximised}>
  {#if app.baking && app.progress > 0 && app.progress < 1}
    <div class="progress" style="--p:{app.progress}"></div>
  {:else if app.baking}
    <div class="progress indet"></div>
  {/if}
  <div class="panel-head">
    <span class="panel-title">Output</span>
    <span class="panel-meta">
      {#if shown && !shown.error}
        {formatBytes(shown.size)}{#if effView === 'text'} · {lines.toLocaleString()} lines{/if}{#if shown.kind === 'controls'} · contains control bytes{:else if shown.kind === 'binary' && !shown.typeName} · binary{/if}{#if shown.typeName} · {shown.typeName}{/if}{#if shown.ms !== undefined} · {shown.ms < 1 ? '<1' : Math.round(shown.ms)} ms{/if}
      {/if}
    </span>
    {#if app.mode !== 'batch' && app.result?.stoppedAt !== undefined}<span class="badge warn">Paused at step {app.result.stoppedAt + 1}</span>{/if}
    {#if shown?.error}<span class="badge err">Error</span>{/if}
    <span class="spacer"></span>
    <div class="seg" role="group" aria-label="View">
      <button class:on={effView === 'text'} onclick={() => (view = 'text')} title="Text view"><Icon name="text" size={14} /></button>
      <button class:on={effView === 'hex'} onclick={() => (view = 'hex')} title="Hex view"><Icon name="hex" size={14} /></button>
      {#if isImage}<button class:on={effView === 'image'} onclick={() => (view = 'image')} title="Image preview"><Icon name="image" size={14} /></button>{/if}
    </div>
    <button class="icon-btn" class:active={app.wrap} title="Word wrap" onclick={() => (app.wrap = !app.wrap)}><Icon name="wrap" /></button>
    <button class="icon-btn" title="Copy output" onclick={copy} disabled={!shown || !!shown.error}><Icon name="copy" /></button>
    <button class="icon-btn" title="Download output" onclick={() => { const b = fullBlob(); if (b) download(b, fileName()); }} disabled={!shown || !!shown.error}><Icon name="download" /></button>
    <button class="icon-btn" title="Replace input with output" onclick={toInput} disabled={!shown || !!shown.error}><Icon name="replace" /></button>
    <button class="icon-btn" title={maximised ? 'Restore' : 'Maximise'} onclick={() => (maximised = !maximised)}><Icon name={maximised ? 'minimize' : 'maximize'} /></button>
  </div>

  {#if app.mode !== 'batch' && hint && !app.baking}
    {@const h = hint}
    <button class="hint" onclick={addHint} title="Click to add {h.steps.map((s) => s.op).join(' → ')} to the recipe">
      <span class="wand"><Icon name="wand" size={15} /></span>
      <span class="hint-body">
        <span class="hint-text">Looks like <strong>{h.label}</strong></span>
        <span class="hint-steps">
          {#each h.steps as s, i}{#if i}<span class="arrow">→</span>{/if}<span class="chip">{s.op}{s.op === 'Decode text' ? ` (${s.args[0]})` : ''}</span>{/each}
        </span>
        <span class="hint-prev mono">{h.preview}</span>
      </span>
      <span class="hint-add"><Icon name="plus" size={13} /> Add</span>
    </button>
  {/if}

  <div class="body">
    {#if !shown}
      <div class="empty">
        {#if app.mode === 'batch'}
          <span>{app.batchRunning ? 'Processing…' : 'Select a file to view its output, or press Bake.'}</span>
        {:else}
          <span>Output appears here.</span>
        {/if}
      </div>
    {:else if shown.error}
      <div class="error-box"><Icon name="alert" size={18} /><div><strong>{shown.tooLarge ? 'File too large for this recipe' : shown.inputError ? "Couldn't read the input file" : 'Recipe failed'}</strong><p>{shown.error}</p></div></div>
    {:else if effView === 'image' && imgUrl}
      <div class="img-wrap"><img src={imgUrl} alt="Output preview" /></div>
    {:else}
      <pre class="out mono" bind:this={preEl} class:nowrap={!app.wrap || effView === 'hex'}>{display}</pre>
      {#if colourOn}
        <div class="legend">
          <span><span class="sw nul">␀</span> null byte (0x00)</span>
          <span><span class="sw ctl">␛</span> other control character</span>
        </div>
      {/if}
      {#if (effView === 'text' && shown.size > PREVIEW_LIMIT) || (effView === 'hex' && shown.size > HEX_LIMIT)}
        <div class="trunc">Showing the first {effView === 'hex' ? formatBytes(HEX_LIMIT) : formatBytes(PREVIEW_LIMIT)} of {formatBytes(shown.size)} — download for the full output.</div>
      {/if}
    {/if}
  </div>

  {#if app.mode === 'batch'}
    <footer class="batch-bar">
      <div class="bar"><div class="fill" class:done={!app.batchRunning && stats.done === stats.total && stats.total > 0} style="width:{stats.total ? (stats.done / stats.total) * 100 : 0}%"></div></div>
      <div class="bb-row">
        <span class="bb-stat"><strong>{stats.done.toLocaleString()}</strong>/{stats.total.toLocaleString()}</span>
        {#if stats.errors}<span class="bb-stat err">{stats.errors} failed</span>{/if}
        <span class="bb-stat"><Icon name="clock" size={12} /> {liveElapsed.toFixed(1)} s</span>
        {#if throughput > 0}<span class="bb-stat"><Icon name="zap" size={12} /> {formatBytes(throughput)}/s</span>{/if}
        <span class="bb-stat"><Icon name="cpu" size={12} /> {chef.poolSize} worker{chef.poolSize === 1 ? '' : 's'}</span>
        <span class="spacer"></span>
        {#if app.batchRunning}
          <button class="btn sm danger" onclick={() => app.cancelBatch()}><Icon name="stop" size={12} /> Cancel</button>
        {:else}
          <button class="btn sm" onclick={mergeAll} disabled={!stats.done} title="Concatenate every text output into one view (e.g. IOCs across all logs)"><Icon name="layers" size={13} /> Merge</button>
          <button class="btn sm primary" onclick={zipAll} disabled={!stats.done || zipping > 0}>
            <Icon name="archive" size={13} /> {zipping ? `Zipping ${Math.round(zipping * 100)}%` : 'Download all (.zip)'}
          </button>
        {/if}
      </div>
    </footer>
  {/if}
</section>

<style>
  .output { height: 100%; position: relative; }
  .progress { position: absolute; top: 0; left: 0; height: 2px; z-index: 2; width: calc(var(--p) * 100%); background: var(--accent); box-shadow: 0 0 8px var(--accent); transition: width .15s; }
  .progress.indet { width: 30%; animation: indet 1.1s ease-in-out infinite; }
  @keyframes indet { from { left: -30%; } to { left: 100%; } }
  .body { flex: 1; min-height: 0; display: flex; flex-direction: column; position: relative; }
  .out { flex: 1; margin: 0; padding: 12px 14px; overflow: auto; font-size: 12.5px; line-height: 1.6; white-space: pre-wrap; word-break: break-word; color: var(--text); background: var(--input-bg); outline: none; tab-size: 4; }
  .out.nowrap { white-space: pre; word-break: normal; }
  :global(::highlight(dcs-nul)) { color: var(--danger); background-color: color-mix(in srgb, var(--danger) 16%, transparent); }
  :global(::highlight(dcs-ctl)) { color: var(--warn); background-color: color-mix(in srgb, var(--warn) 16%, transparent); }
  .legend { display: flex; flex-wrap: wrap; gap: 6px 16px; align-items: center; padding: 6px 14px; font-size: 11.5px; color: var(--muted); border-top: 1px solid var(--border); background: var(--panel-2); }
  .legend .sw { display: inline-grid; place-items: center; min-width: 18px; height: 16px; margin-right: 5px; border-radius: 4px; font-family: var(--font-mono); font-size: 11px; }
  .legend .sw.nul { color: var(--danger); background: color-mix(in srgb, var(--danger) 16%, transparent); }
  .legend .sw.ctl { color: var(--warn); background: color-mix(in srgb, var(--warn) 16%, transparent); }
  .trunc { padding: 6px 14px; font-size: 11.5px; color: var(--warn); border-top: 1px solid var(--border); background: var(--panel-2); }
  .seg { display: flex; border: 1px solid var(--border); border-radius: var(--radius-sm); overflow: hidden; margin-right: 2px; }
  .seg button { width: 30px; height: 26px; display: grid; place-items: center; background: transparent; border: 0; color: var(--muted); }
  .seg button.on { background: var(--accent-soft); color: var(--accent); }

  .hint {
    display: flex; align-items: center; gap: 10px; margin: 8px 10px 0; padding: 7px 10px; border-radius: var(--radius-sm);
    border: 1px solid color-mix(in srgb, var(--accent) 45%, transparent); background: var(--accent-soft); color: var(--text-2);
    text-align: left; animation: rise .2s var(--ease); flex: none; min-width: 0;
  }
  .hint:hover { box-shadow: var(--accent-glow); }
  .wand { color: var(--accent); display: grid; }
  .hint-body { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; }
  .hint-text { white-space: nowrap; font-size: 12.5px; }
  .hint-steps { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px; }
  .chip { font-size: 11.5px; font-weight: 600; padding: 1px 7px; border-radius: 999px; background: var(--panel); border: 1px solid color-mix(in srgb, var(--accent) 35%, transparent); color: var(--accent-ink); white-space: nowrap; }
  .arrow { color: var(--muted); font-size: 11px; }
  .hint-prev { flex: 1 1 100%; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); font-size: 11.5px; }
  .hint-add { display: inline-flex; align-items: center; gap: 4px; flex: none; font-size: 12px; font-weight: 650; color: #fff; background: var(--accent); padding: 4px 10px; border-radius: 999px; }

  .error-box { margin: 14px; padding: 14px; border-radius: var(--radius); background: var(--danger-soft); border: 1px solid color-mix(in srgb, var(--danger) 40%, transparent); color: var(--danger); display: flex; gap: 12px; }
  .error-box > :global(svg) { flex: none; margin-top: 1px; }
  .error-box p { margin: 4px 0 0; color: var(--text-2); font-family: var(--font-mono); font-size: 12px; word-break: break-word; line-height: 1.6; }
  .img-wrap { flex: 1; display: grid; place-items: center; overflow: auto; padding: 16px;
    background: repeating-conic-gradient(var(--panel-2) 0 25%, var(--panel) 0 50%) 0 0 / 18px 18px; }
  .img-wrap img { max-width: 100%; max-height: 100%; image-rendering: auto; box-shadow: var(--shadow); }

  .batch-bar { border-top: 1px solid var(--border); background: var(--panel-2); padding: 8px 10px 10px; display: flex; flex-direction: column; gap: 8px; }
  .bar { height: 4px; border-radius: 4px; background: var(--panel-3); overflow: hidden; }
  .fill { height: 100%; background: linear-gradient(90deg, var(--dcs-blue), var(--dcs-blue-400)); transition: width .2s; }
  .fill.done { background: var(--ok); }
  .bb-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  .bb-stat { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .bb-stat strong { color: var(--text); }
  .bb-stat.err { color: var(--danger); }
</style>
