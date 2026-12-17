<script lang="ts">
  import Icon from './Icon.svelte';
  import { app } from '../lib/state.svelte';
  import { encodeShare } from '../lib/recipeFormat';

  const base = import.meta.env.BASE_URL;

  function toggleTheme() {
    const root = document.documentElement;
    root.classList.add('theme-anim');
    app.theme = app.theme === 'dark' ? 'light' : 'dark';
    setTimeout(() => root.classList.remove('theme-anim'), 450);
  }

  async function share() {
    const withInput = app.mode === 'text' && app.inputText.length > 0 && app.inputText.length <= 16384;
    const url = `${location.origin}${location.pathname}#${encodeShare(app.recipe, withInput ? app.inputText : undefined)}`;
    try {
      await navigator.clipboard.writeText(url);
      app.toast(withInput ? 'Share link (recipe + input) copied' : 'Share link (recipe) copied', 'ok');
    } catch {
      prompt('Copy this link:', url);
    }
  }
</script>

<header class="topbar">
  <a class="brand" href="https://www.datacybershield.com" target="_blank" rel="noopener" title="Data Cyber Shield">
    <img class="full" src="{base}brand/dcs-logo-{app.theme === 'dark' ? 'dark' : 'light'}.png" alt="Data Cyber Shield" />
    <img class="sym" src="{base}brand/dcs-symbol-64.png" alt="Data Cyber Shield" />
  </a>
  <span class="divider" aria-hidden="true"></span>
  <div class="product">
    <span class="name">Chef</span>
    <span class="tag">Data Transformation Workbench</span>
  </div>

  <div class="spacer"></div>

  <nav class="actions">
    <button class="btn ghost" onclick={() => (app.modal = 'recipes')} title="Saved recipes, import & export">
      <Icon name="book" /> <span class="lbl">Recipes</span>
    </button>
    <button class="btn ghost" onclick={share} title="Copy a share link">
      <Icon name="share" /> <span class="lbl">Share</span>
    </button>
    <button class="btn ghost" onclick={() => (app.modal = 'about')} title="About & shortcuts">
      <Icon name="info" /> <span class="lbl">About</span>
    </button>
    <button class="theme-toggle" class:light={app.theme === 'light'} onclick={toggleTheme}
      role="switch" aria-checked={app.theme === 'light'} aria-label="Toggle light / dark theme"
      title={app.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}>
      <span class="knob">
        <span class="ico moon"><Icon name="moon" size={14} /></span>
        <span class="ico sun"><Icon name="sun" size={14} /></span>
      </span>
    </button>
  </nav>
</header>

<style>
  .topbar {
    position: relative; height: 58px; flex: none;
    display: flex; align-items: center; gap: 14px; padding: 0 16px 0 18px;
    background: var(--panel); border-bottom: 1px solid var(--border);
    overflow: hidden;
  }
  .topbar::after {
    content: ''; position: absolute; left: 0; right: 0; bottom: -1px; height: 2px;
    background: linear-gradient(90deg, var(--dcs-blue) 0%, var(--dcs-blue-400) 30%, transparent 75%);
  }
  .brand { display: flex; align-items: center; position: relative; z-index: 1; }
  .brand img { height: 30px; width: auto; display: block; }
  .brand .sym { display: none; }
  .divider { width: 1px; height: 26px; background: var(--border-strong); }
  .product { display: flex; align-items: baseline; gap: 10px; position: relative; z-index: 1; }
  .name {
    font-weight: 750; font-size: 19px; letter-spacing: -.01em;
    background: linear-gradient(90deg, var(--dcs-blue-400), var(--dcs-blue));
    -webkit-background-clip: text; background-clip: text; color: transparent;
  }
  .tag { font-size: 12px; color: var(--muted); letter-spacing: .01em; }
  .actions { display: flex; align-items: center; gap: 4px; position: relative; z-index: 1; }

  .theme-toggle {
    margin-left: 8px; width: 58px; height: 30px; border-radius: 999px; padding: 3px;
    border: 1px solid var(--border-strong); background: var(--panel-3);
    position: relative; transition: background .3s var(--ease);
  }
  .theme-toggle:hover { border-color: var(--accent); }
  .knob {
    display: block; width: 22px; height: 22px; border-radius: 50%;
    background: linear-gradient(180deg, var(--dcs-blue-400), var(--dcs-blue));
    box-shadow: 0 2px 8px -2px rgba(19, 103, 210, .8);
    position: relative; transform: translateX(0); transition: transform .35s var(--ease);
    color: #fff;
  }
  .theme-toggle.light .knob { transform: translateX(28px); }
  .ico { position: absolute; inset: 0; display: grid; place-items: center; transition: opacity .25s, transform .35s var(--ease); }
  .sun { opacity: 0; transform: rotate(-90deg) scale(.6); }
  .theme-toggle.light .sun { opacity: 1; transform: none; }
  .theme-toggle.light .moon { opacity: 0; transform: rotate(90deg) scale(.6); }

  @media (max-width: 1100px) { .tag { display: none; } }
  @media (max-width: 760px) {
    .lbl, .divider { display: none; }
    .brand .full { display: none; }
    .brand .sym { display: block; height: 30px; }
    .theme-toggle { margin-left: 2px; }
    .topbar { gap: 10px; padding: 0 10px; }
  }
</style>
