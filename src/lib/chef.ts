/**
 * Main-thread client for the chef workers.
 *  - one "live" worker for interactive baking (terminated & respawned when a
 *    new bake supersedes a slow one, so the UI never waits on stale work)
 *  - a pool of workers (≈ CPU cores) for batch processing many files in parallel
 */
import type { BakeInput, BakeResult, OpMeta, RecipeStep } from './engine/types';

const makeWorker = () => new Worker(new URL('../worker/chef.worker.ts', import.meta.url), { type: 'module' });

type Pending = { resolve: (v: any) => void; reject: (e: any) => void; onProgress?: (v: number) => void };

class Channel {
  worker: Worker;
  busy = false;
  private pending = new Map<number, Pending>();

  constructor() {
    this.worker = makeWorker();
    this.worker.onmessage = (e) => this.handle(e.data);
    this.worker.onerror = (e) => {
      for (const p of this.pending.values()) p.reject(new Error(e.message || 'Worker crashed'));
      this.pending.clear();
      this.busy = false;
    };
  }

  private handle(m: any) {
    if (m.type === 'progress') { this.pending.get(m.id)?.onProgress?.(m.value); return; }
    const id = m.type === 'result' ? m.result.id : m.id;
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id);
    this.busy = this.pending.size > 0;
    if (m.type === 'error') p.reject(new Error(m.message));
    else if (m.type === 'result') p.resolve(m.result);
    else p.resolve(m);
  }

  request<T>(id: number, msg: any, onProgress?: (v: number) => void, transfer: Transferable[] = []): Promise<T> {
    this.busy = true;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onProgress });
      this.worker.postMessage({ ...msg, id }, transfer);
    });
  }

  terminate() {
    this.worker.terminate();
    for (const p of this.pending.values()) p.reject(new DOMException('Cancelled', 'AbortError'));
    this.pending.clear();
  }
}

let nextId = 1;

export interface BatchItem {
  name: string;
  file: Blob;
}

export class Chef {
  private live = new Channel();
  private pool: Channel[] = [];
  readonly poolSize = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));

  async catalog(): Promise<OpMeta[]> {
    const m = await this.live.request<{ ops: OpMeta[] }>(nextId++, { type: 'catalog' });
    return m.ops;
  }

  /** Interactive bake. A newer call cancels an older one still running. */
  async bake(recipe: RecipeStep[], input: BakeInput, opts: { previewLimit: number; wantHint: boolean; onProgress?: (v: number) => void }): Promise<BakeResult> {
    if (this.live.busy) {
      this.live.terminate();
      this.live = new Channel();
    }
    const id = nextId++;
    return this.live.request<BakeResult>(id, {
      type: 'bake', recipe: $snapshot(recipe), input, previewLimit: opts.previewLimit, wantHint: opts.wantHint,
    }, opts.onProgress);
  }

  private ensurePool() {
    while (this.pool.length < this.poolSize) this.pool.push(new Channel());
  }

  /**
   * Runs the recipe over every item using all pool workers. Results stream back
   * via onResult as they finish. Returns when everything is done or aborted.
   */
  async batch(recipe: RecipeStep[], items: BatchItem[], onResult: (index: number, r: BakeResult | Error) => void, signal: AbortSignal): Promise<void> {
    this.ensurePool();
    const snap = $snapshot(recipe);
    let cursor = 0;
    const runLane = async (lane: Channel) => {
      while (!signal.aborted) {
        const idx = cursor++;
        if (idx >= items.length) return;
        try {
          const r = await lane.request<BakeResult>(nextId++, {
            type: 'bake', recipe: snap, input: { kind: 'file', file: items[idx].file, name: items[idx].name }, previewLimit: 0, wantHint: false,
          });
          onResult(idx, r);
        } catch (e: any) {
          if (signal.aborted) return;
          onResult(idx, e instanceof Error ? e : new Error(String(e)));
        }
      }
    };
    const onAbort = () => { for (const c of this.pool) c.terminate(); this.pool = []; };
    signal.addEventListener('abort', onAbort, { once: true });
    await Promise.all(this.pool.map(runLane));
    signal.removeEventListener('abort', onAbort);
  }

  async zip(entries: { name: string; blob: Blob }[], level: number, onProgress?: (v: number) => void): Promise<Blob> {
    this.ensurePool();
    const m = await this.pool[0].request<{ blob: Blob }>(nextId++, { type: 'zip', entries, level }, onProgress);
    return m.blob;
  }

  async expandZip(file: Blob, prefix: string): Promise<{ name: string; blob: Blob }[]> {
    this.ensurePool();
    const m = await this.pool[0].request<{ entries: { name: string; blob: Blob }[] }>(nextId++, { type: 'expand', file, prefix });
    return m.entries;
  }
}

/** Deep plain copy (strip Svelte proxies) for postMessage. */
function $snapshot<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
}
