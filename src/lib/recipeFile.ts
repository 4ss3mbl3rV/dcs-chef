/**
 * Recipe files on the user's own computer.
 *
 * File format (.json):
 *   { "dcsChef": 1, "name": "…", "description": "…", "savedAt": "ISO-8601", "recipe": [ { "op", "args", … } ] }
 *
 * Opening also accepts a bare JSON array and CyberChef recipe text ("Chef format" or JSON).
 */
import type { RecipeStep } from './engine/types';
import { parseRecipe } from './recipeFormat';
import { download } from './download';

export const RECIPE_EXT = '.json';

export interface RecipeFile {
  name: string;
  description?: string;
  recipe: RecipeStep[];
}

export function suggestName(recipe: RecipeStep[]): string {
  const ops = recipe.filter((s) => !s.disabled).map((s) => s.op).slice(0, 3);
  return ops.length ? ops.join(' → ') : 'recipe';
}

export function fileNameFor(name: string): string {
  const base = name
    .replace(/→/g, '-')
    .replace(/[^\p{L}\p{M}\p{N} ._-]+/gu, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 80) || 'recipe';
  return `${base}.dcschef${RECIPE_EXT}`;
}

export function serialise(file: RecipeFile): string {
  const recipe = file.recipe.map((s) => {
    const o: Record<string, unknown> = { op: s.op, args: s.args };
    if (s.disabled) o.disabled = true;
    if (s.breakpoint) o.breakpoint = true;
    return o;
  });
  return JSON.stringify({
    dcsChef: 1,
    name: file.name,
    ...(file.description ? { description: file.description } : {}),
    savedAt: new Date().toISOString(),
    recipe,
  }, null, 2) + '\n';
}

export type SaveOutcome = 'saved' | 'downloaded' | 'cancelled' | 'blocked';

/**
 * Save to a file the user picks (Chromium's File System Access API), else as a
 * normal download into their Downloads folder.
 */
export async function saveRecipeFile(file: RecipeFile): Promise<SaveOutcome> {
  const text = serialise(file);
  const suggested = fileNameFor(file.name);
  const picker = (window as any).showSaveFilePicker;
  if (typeof picker === 'function') {
    try {
      const handle = await picker({
        suggestedName: suggested,
        types: [{ description: 'DCS Chef recipe', accept: { 'application/json': [RECIPE_EXT] } }],
      });
      const w = await handle.createWritable();
      await w.write(text);
      await w.close();
      return 'saved';
    } catch (e: any) {
      if (e?.name === 'AbortError') return 'cancelled';
      // SecurityError etc. (e.g. inside a sandboxed iframe) → fall back to download
    }
  }
  try {
    download(new Blob([text], { type: 'application/json' }), suggested);
    return 'downloaded';
  } catch {
    return 'blocked';
  }
}

/** Parse a recipe file's text (DCS Chef file, JSON array, or CyberChef recipe). */
export function parseRecipeFile(text: string, fallbackName = 'Recipe'): RecipeFile {
  const t = text.replace(/^\uFEFF/, '').trim();
  if (t.startsWith('{')) {
    const v = JSON.parse(t);
    if (Array.isArray(v.recipe)) {
      return { name: String(v.name || fallbackName), description: v.description ? String(v.description) : undefined, recipe: parseRecipe(JSON.stringify(v.recipe)) };
    }
  }
  return { name: fallbackName, recipe: parseRecipe(t) };
}

export async function readRecipeFile(file: Blob & { name?: string }): Promise<RecipeFile> {
  if (file.size > 2 * 1024 * 1024) throw new Error('File is too large to be a recipe (over 2 MB)');
  const fallback = (file.name || 'Recipe').replace(/(\.dcschef)?\.json$|\.txt$/i, '');
  return parseRecipeFile(await file.text(), fallback);
}

/** Let the user pick a recipe file (picker if available, else <input type=file>). */
export function pickRecipeFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,.txt,application/json,text/plain';
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}
