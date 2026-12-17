<script lang="ts">
  let { dir = 'x', onmove }: { dir?: 'x' | 'y'; onmove: (delta: number) => void } = $props();
  let active = $state(false);

  function down(e: PointerEvent) {
    active = true;
    let last = dir === 'x' ? e.clientX : e.clientY;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const p = dir === 'x' ? ev.clientX : ev.clientY;
      onmove(p - last);
      last = p;
    };
    const up = () => { active = false; el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  }
</script>

<div class="split {dir}" class:active onpointerdown={down} role="separator" aria-orientation={dir === 'x' ? 'vertical' : 'horizontal'}></div>

<style>
  .split { position: relative; flex: none; touch-action: none; z-index: 3; }
  .split.x { width: 8px; cursor: col-resize; }
  .split.y { height: 8px; cursor: row-resize; }
  .split::after { content: ''; position: absolute; border-radius: 2px; background: transparent; transition: background .15s; }
  .split.x::after { top: 30%; bottom: 30%; left: 3px; width: 2px; }
  .split.y::after { left: 30%; right: 30%; top: 3px; height: 2px; }
  .split:hover::after, .split.active::after { background: var(--accent); }
</style>
