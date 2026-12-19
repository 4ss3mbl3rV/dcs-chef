/// <reference lib="webworker" />
/**
 * Chef worker — all operation code lives here, so the UI thread stays light.
 * Files are posted as Blob/File handles and read *inside* the worker, so large
 * inputs never pass through (or block) the main thread. Outputs are returned as
 * transferable buffers (zero-copy).
 */
import * as fflate from 'fflate';
import { catalog, OP_MAP } from '../lib/registry';
import { runRecipe, firstActiveStep } from '../lib/engine/runner';
import { Dish } from '../lib/engine/dish';
import { suggest } from '../lib/engine/magic';
import { detectFileType } from '../lib/engine/filetype';
import { utf8Decode, latin1Decode, classifyBytes } from '../lib/engine/util';
import { MAX_IN_MEMORY_BYTES, type BakeError, type BakeInput, type BakeResult, type RecipeStep } from '../lib/engine/types';
import { formatBytes } from '../lib/engine/util';

declare const self: DedicatedWorkerGlobalScope;

const CHUNK = 8 * 1024 * 1024;

async function* blobChunks(blob: Blob, onBytes: (n: number) => void): AsyncGenerator<Uint8Array> {
  let read = 0;
  for (let off = 0; off < blob.size; off += CHUNK) {
    const buf = new Uint8Array(await blob.slice(off, off + CHUNK).arrayBuffer());
    read += buf.length;
    onBytes(read);
    yield buf;
  }
}

interface BakeMsg {
  type: 'bake';
  id: number;
  recipe: RecipeStep[];
  input: BakeInput;
  previewLimit: number;
  wantHint: boolean;
}

async function bake(msg: BakeMsg): Promise<void> {
  const t0 = performance.now();
  let lastProg = 0;
  const progress = (v: number) => {
    const now = performance.now();
    if (now - lastProg > 100) { lastProg = now; self.postMessage({ type: 'progress', id: msg.id, value: v }); }
  };
  const ctx = { progress };

  let dish: Dish;
  let startAt = 0;
  const first = firstActiveStep(msg.recipe);
  const firstOp = first >= 0 ? OP_MAP.get(msg.recipe[first].op) : undefined;
  const input = msg.input;

  try {
    if (input.kind === 'file' && firstOp?.stream && !msg.recipe[first].breakpoint) {
      // Streaming fast path: constant memory for hashes / entropy over huge files.
      const step = msg.recipe[first];
      const args = firstOp.args.map((a, i) => (step.args[i] === undefined ? a.value : step.args[i]));
      const out = await firstOp.stream(blobChunks(input.file, (n) => progress(n / input.file.size)), args, input.file.size, ctx);
      dish = Dish.from(out);
      startAt = first + 1;
    } else if (input.kind === 'file') {
      if (input.file.size > MAX_IN_MEMORY_BYTES) throw Object.assign(new Error('too large'), { name: 'TooLargeError' });
      dish = new Dish(new Uint8Array(await input.file.arrayBuffer()));
    } else if (input.kind === 'bytes') {
      dish = new Dish(input.bytes);
    } else {
      dish = new Dish(input.text);
    }
  } catch (e: any) {
    // File handles go stale if the file changes on disk after it was opened (browser security rule).
    const unreadable = e?.name === 'NotReadableError' || e?.name === 'NotFoundError' || e?.name === 'SecurityError';
    const size = input.kind === 'file' ? input.file.size : 0;
    const error: BakeError = e?.name === 'TooLargeError' || (unreadable && size > MAX_IN_MEMORY_BYTES)
      ? { step: -1, op: '', code: 'too-large', message: `This file is ${formatBytes(size)}. Browsers can't load more than 2 GB into memory at once, so “${firstOp?.name ?? 'this recipe'}” can't run on it. Operations that stream — hashes, CRC, Entropy and Frequency distribution — work on files of any size when they are the first step. For a large archive such as .tar.gz, extract it on your computer first, then drop the extracted folder here to process its files in batch mode.` }
      : unreadable
      ? { step: -1, op: '', code: 'unreadable', message: `Can't read the input file any more${'name' in input && input.name ? ` (“${input.name}”)` : ''}. It was changed, moved or deleted after you opened it, or access to it was lost (e.g. a cloud file that went offline). Open the file again.` }
      : { step: first, op: firstOp?.name ?? '', message: e?.message ?? String(e) };
    const r: BakeResult = { id: msg.id, ok: false, error, ms: performance.now() - t0 };
    self.postMessage({ type: 'result', result: r });
    return;
  }

  const outcome = await runRecipe(msg.recipe, dish, ctx, startAt);
  const out = outcome.dish;
  const nativeString = out.native === 'string';
  const bytes = out.bytes;
  const textKind = nativeString ? 'text' : classifyBytes(bytes);
  const isText = textKind === 'text';
  let preview = '';
  if (msg.previewLimit > 0) {
    if (nativeString) preview = out.string.length > msg.previewLimit ? out.string.slice(0, msg.previewLimit) : out.string;
    else if (isText) preview = utf8Decode(bytes.length > msg.previewLimit ? bytes.subarray(0, msg.previewLimit) : bytes);
    else preview = latin1Decode(bytes.subarray(0, Math.min(bytes.length, 4096)));
  }

  let hint: import('../lib/engine/types').MagicHint | null = null;
  if (msg.wantHint && !outcome.error && bytes.length && bytes.length < 50 * 1024 * 1024) {
    try { hint = await suggest(bytes); } catch { hint = null; }
  }
  const ft = !isText ? detectFileType(bytes) : null;

  const result: BakeResult = {
    id: msg.id, ok: !outcome.error, bytes, preview, isText, textKind, size: bytes.length,
    ms: performance.now() - t0, error: outcome.error, stoppedAt: outcome.stoppedAt, hint,
    fileType: ft ? `${ft.name}|${ft.ext}|${ft.mime}` : null,
    outputType: out.native,
  };
  // Copy if the output is a view onto a shared input buffer we must not detach.
  const transfer = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? [bytes.buffer as ArrayBuffer] : [];
  self.postMessage({ type: 'result', result }, transfer);
}

async function zip(msg: { id: number; entries: { name: string; blob: Blob }[]; level: number }): Promise<void> {
  const chunks: Uint8Array[] = [];
  const done = new Promise<void>((resolve, reject) => {
    const z = new fflate.Zip((err, data, final) => {
      if (err) return reject(err);
      chunks.push(data);
      if (final) resolve();
    });
    (async () => {
      const used = new Map<string, number>();
      let i = 0;
      for (const e of msg.entries) {
        let name = e.name;
        const n = used.get(name) ?? 0;
        used.set(name, n + 1);
        if (n) name = name.replace(/(\.[^./]+)?$/, `_${n}$1`);
        const f = msg.level > 0 ? new fflate.ZipDeflate(name, { level: msg.level as any }) : new fflate.ZipPassThrough(name);
        z.add(f);
        for await (const c of blobChunks(e.blob, () => {})) f.push(c, false);
        f.push(new Uint8Array(0), true);
        self.postMessage({ type: 'progress', id: msg.id, value: ++i / msg.entries.length });
      }
      z.end();
    })().catch(reject);
  });
  await done;
  self.postMessage({ type: 'zipped', id: msg.id, blob: new Blob(chunks as BlobPart[], { type: 'application/zip' }) });
}

async function expand(msg: { id: number; file: Blob; prefix: string }): Promise<void> {
  const data = new Uint8Array(await msg.file.arrayBuffer());
  const files = fflate.unzipSync(data, { filter: (f) => !f.name.endsWith('/') });
  const entries = Object.entries(files).map(([name, bytes]) => ({ name: msg.prefix + name, blob: new Blob([bytes as BlobPart]) }));
  self.postMessage({ type: 'expanded', id: msg.id, entries });
}

self.onmessage = async (e: MessageEvent) => {
  const msg = e.data;
  try {
    if (msg.type === 'catalog') self.postMessage({ type: 'catalog', id: msg.id, ops: catalog() });
    else if (msg.type === 'bake') await bake(msg);
    else if (msg.type === 'zip') await zip(msg);
    else if (msg.type === 'expand') await expand(msg);
  } catch (err: any) {
    self.postMessage({ type: 'error', id: msg.id, message: err?.message ?? String(err) });
  }
};
