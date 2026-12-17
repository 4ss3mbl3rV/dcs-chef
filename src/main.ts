import './app.css';
import { mount } from 'svelte';
import App from './App.svelte';

// Apply saved theme before first paint to avoid a flash.
try {
  const t = JSON.parse(localStorage.getItem('dcs-chef:theme') || 'null');
  document.documentElement.dataset.theme = t || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
} catch { document.documentElement.dataset.theme = 'dark'; }

export default mount(App, { target: document.getElementById('app')! });
