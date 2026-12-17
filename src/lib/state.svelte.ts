/** Application state (Svelte 5 runes) and the actions that drive the workers. */
import { Chef } from './chef';
import type { BakeResult, OpMeta, RecipeStep } from './engine/types';
import { decodeShare } from './recipeFormat';

export const chef = new Chef();

const KEY = 'dcs-chef:';
function load<T>(k: string, d: T): T {
  try { const v = localStorage.getItem(KEY + k); return v === null ? d : JSON.parse(v); } catch { return d; }
}
function save(k: string, v: unknown) {
  try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch { /* quota / privacy mode */ }
}

export const DEFAULT_FAVS = ['Magic', 'From Base64', 'To Base64', 'From Hex', 'To Hex', 'Defang URL', 'Fang URL', 'Extract IP addresses', 'SHA2', 'Gunzip', 'Strings', 'Entropy'];

export const PREVIEW_LIMIT = 1_000_000; // chars shown in the output viewer
export const TEXTAREA_LIMIT = 4 * 1024 * 1024; // bigger pastes become a virtual file

export interface InputFile {
  id: number;
  name: string;
  size: number;
  file: Blob;
}

export interface FileResult {
  status: 'queued' | 'running' | 'done' | 'error';
  blob?: Blob;
  size?: number;
  ms?: number;
  isText?: boolean;
  error?: string;
  fileType?: string | null;
}

export interface Saved { name: string; recipe: RecipeStep[]; savedAt: number; }

let fileSeq = 1;

/** Keep the arg shape the UI expects (e.g. toggleString objects, numbers). */
export function coerceArg(def: unknown, v: unknown): unknown {
  if (v === undefined) return structuredClone(def);
  if (def && typeof def === 'object' && !Array.isArray(def)) {
    if (typeof v === 'string') return { ...(def as object), string: v };
    if (v && typeof v === 'object') return { ...(def as object), ...(v as object) };
  }
  if (typeof def === 'number' && typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) return Number(v);
  if (typeof def === 'string' && typeof v === 'number') return String(v);
  return v;
}

class AppState {
  ops = $state.raw<OpMeta[]>([]);
  opMap = $derived(new Map(this.ops.map((o) => [o.name, o])));
  ready = $state(false);

  theme = $state<'dark' | 'light'>(load('theme', matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'));
  favourites = $state<string[]>(load('favs', DEFAULT_FAVS));
  saved = $state<Saved[]>(load('saved', []));
  autoBake = $state<boolean>(load('autoBake', true));
  wrap = $state<boolean>(load('wrap', true));

  recipe = $state<RecipeStep[]>(load('recipe', []));
  inputText = $state<string>(load('input', ''));
  files = $state.raw<InputFile[]>([]);
  selected = $state(0);

  // live output
  result = $state.raw<BakeResult | null>(null);
  baking = $state(false);
  progress = $state(0);
  stale = $state(false);

  // batch
  results: FileResult[] = [];
  resultsVersion = $state(0);
  batchRunning = $state(false);
  batchStats = $state({ done: 0, errors: 0, total: 0, inBytes: 0, outBytes: 0, startedAt: 0, endedAt: 0 });
  private batchAbort: AbortController | null = null;
  batchRecipeKey = '';

  toasts = $state<{ id: number; text: string; kind: 'ok' | 'err' | 'info' }[]>([]);
  modal = $state<null | 'recipes' | 'about'>(null);
  mobileTab = $state<'ops' | 'recipe' | 'input' | 'output'>('input');

  get mode(): 'text' | 'file' | 'batch' {
    return this.files.length === 0 ? 'text' : this.files.length === 1 ? 'file' : 'batch';
  }

  async init() {
    this.ops = await chef.catalog();
    this.applyHash();
    this.recipe = this.recipe.filter((s) => this.opMap.has(s.op));
    addEventListener('hashchange', () => this.applyHash());
    this.ready = true;
  }

  /** Load a recipe/input from a share link (#recipe=…&input=…). Accepts CyberChef links too. */
  applyHash() {
    const shared = decodeShare(location.hash);
    if (shared.recipe) {
      const known = shared.recipe.filter((s) => this.opMap.has(s.op));
      this.recipe = known.map((s) => ({ ...s, args: this.defaultsFor(s.op).map((d, i) => coerceArg(d, s.args[i])) }));
    }
    if (shared.input !== undefined) { this.files = []; this.results = []; this.inputText = shared.input; }
    if (shared.recipe || shared.input !== undefined) history.replaceState(null, '', location.pathname + location.search);
  }

  persist() {
    save('theme', this.theme); save('favs', this.favourites); save('saved', this.saved);
    save('autoBake', this.autoBake); save('wrap', this.wrap);
    save('recipe', this.recipe);
    save('input', this.inputText.length < 512 * 1024 ? this.inputText : '');
  }

  toast(text: string, kind: 'ok' | 'err' | 'info' = 'info') {
    const id = Math.random();
    this.toasts.push({ id, text, kind });
    if (this.toasts.length > 3) this.toasts.shift();
    setTimeout(() => { this.toasts = this.toasts.filter((t) => t.id !== id); }, 2200);
  }

  // ---------------- Recipe editing ----------------
  defaultsFor(name: string): unknown[] {
    return (this.opMap.get(name)?.args ?? []).map((a) => structuredClone(a.value));
  }
  addOp(name: string, at?: number) {
    const step: RecipeStep = { op: name, args: this.defaultsFor(name) };
    if (at === undefined || at >= this.recipe.length) this.recipe.push(step);
    else this.recipe.splice(at, 0, step);
  }
  moveStep(from: number, to: number) {
    if (from === to || from + 1 === to) return;
    const [s] = this.recipe.splice(from, 1);
    this.recipe.splice(to > from ? to - 1 : to, 0, s);
  }
  removeStep(i: number) { this.recipe.splice(i, 1); }
  clearRecipe() { this.recipe = []; }
  toggleFav(name: string) {
    this.favourites = this.favourites.includes(name) ? this.favourites.filter((f) => f !== name) : [...this.favourites, name];
  }

  // ---------------- Input ----------------
  setFiles(list: { name: string; file: Blob }[], append = false) {
    const mapped = list.map((f) => ({ id: fileSeq++, name: f.name, size: f.file.size, file: f.file }));
    this.files = append ? [...this.files, ...mapped] : mapped;
    this.selected = 0;
    this.results = this.files.map(() => ({ status: 'queued' }));
    this.resultsVersion++;
    this.batchStats = { done: 0, errors: 0, total: this.files.length, inBytes: 0, outBytes: 0, startedAt: 0, endedAt: 0 };
    this.batchRecipeKey = '';
  }
  removeFile(i: number) {
    const next = this.files.filter((_, k) => k !== i);
    this.setFiles(next.map((f) => ({ name: f.name, file: f.file })));
  }
  clearInput() {
    this.cancelBatch();
    this.files = [];
    this.results = [];
    this.inputText = '';
    this.result = null;
  }

  // ---------------- Baking ----------------
  private bakeSeq = 0;

  async bake() {
    if (!this.ready) return;
    if (this.mode === 'batch') return this.runBatch();
    const seq = ++this.bakeSeq;
    const input = this.mode === 'file'
      ? { kind: 'file' as const, file: this.files[0].file, name: this.files[0].name }
      : { kind: 'text' as const, text: this.inputText };
    this.baking = true;
    this.progress = 0;
    try {
      const r = await chef.bake(this.recipe, input, {
        previewLimit: PREVIEW_LIMIT, wantHint: true,
        onProgress: (v) => { if (seq === this.bakeSeq) this.progress = v; },
      });
      if (seq !== this.bakeSeq) return;
      this.result = r;
      this.stale = false;
    } catch (e: any) {
      if (e?.name !== 'AbortError' && seq === this.bakeSeq) this.toast(e?.message ?? String(e), 'err');
    } finally {
      if (seq === this.bakeSeq) this.baking = false;
    }
  }

  async runBatch() {
    this.cancelBatch();
    const ac = new AbortController();
    this.batchAbort = ac;
    const files = this.files;
    this.results = files.map(() => ({ status: 'queued' }));
    this.batchStats = { done: 0, errors: 0, total: files.length, inBytes: 0, outBytes: 0, startedAt: performance.now(), endedAt: 0 };
    this.batchRecipeKey = JSON.stringify(this.recipe);
    this.batchRunning = true;
    this.resultsVersion++;
    let pendingFlush = false;
    const flush = () => {
      if (pendingFlush) return;
      pendingFlush = true;
      requestAnimationFrame(() => { pendingFlush = false; this.resultsVersion++; });
    };
    const stats = { ...this.batchStats };
    await chef.batch(this.recipe, files.map((f) => ({ name: f.name, file: f.file })), (i, r) => {
      if (ac.signal.aborted) return;
      if (r instanceof Error) {
        this.results[i] = { status: 'error', error: r.message };
        stats.errors++;
      } else {
        this.results[i] = {
          status: r.ok ? 'done' : 'error', blob: new Blob([r.bytes! as BlobPart]), size: r.size, ms: r.ms, isText: r.isText,
          error: r.error ? `Step ${r.error.step + 1} (${r.error.op}): ${r.error.message}` : undefined, fileType: r.fileType,
        };
        if (!r.ok) stats.errors++;
        stats.outBytes += r.size ?? 0;
      }
      stats.done++;
      stats.inBytes += files[i].size;
      this.batchStats = { ...stats };
      flush();
    }, ac.signal);
    if (this.batchAbort === ac) {
      this.batchRunning = false;
      this.batchStats = { ...this.batchStats, endedAt: performance.now() };
      this.batchAbort = null;
      this.resultsVersion++;
    }
  }

  cancelBatch() {
    if (this.batchAbort) {
      this.batchAbort.abort();
      this.batchAbort = null;
      this.batchRunning = false;
      this.results = this.results.map((r) => (r.status === 'done' || r.status === 'error' ? r : { status: 'queued' }));
      this.resultsVersion++;
    }
  }
}

export const app = new AppState();

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
