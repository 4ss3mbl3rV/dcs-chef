<script lang="ts" generics="T">
  import type { Snippet } from 'svelte';

  let { items, rowHeight = 40, row }: { items: T[]; rowHeight?: number; row: Snippet<[T, number]> } = $props();

  let scrollTop = $state(0);
  let height = $state(400);
  const overscan = 8;
  const start = $derived(Math.max(0, Math.floor(scrollTop / rowHeight) - overscan));
  const end = $derived(Math.min(items.length, Math.ceil((scrollTop + height) / rowHeight) + overscan));
  const visible = $derived(items.slice(start, end));
</script>

<div class="vl" bind:clientHeight={height} onscroll={(e) => (scrollTop = (e.currentTarget as HTMLElement).scrollTop)}>
  <div style="height:{items.length * rowHeight}px; position:relative">
    <div style="transform:translateY({start * rowHeight}px)">
      {#each visible as item, k (start + k)}
        <div style="height:{rowHeight}px">{@render row(item, start + k)}</div>
      {/each}
    </div>
  </div>
</div>

<style>
  .vl { flex: 1; overflow-y: auto; min-height: 0; }
</style>
