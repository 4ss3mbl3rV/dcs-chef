/**
 * Recipe (de)serialisation. Accepts:
 *  - JSON: [{ "op": "To Base64", "args": [...] }]  (same shape as CyberChef "Clean JSON")
 *  - CyberChef "Chef format": To_Base64('A-Za-z0-9+/=')From_Hex('Auto')
 *  - URL fragment produced by this app (#recipe=<base64url JSON>)
 */
import type { RecipeStep } from './engine/types';

export function toJSON(r: RecipeStep[], pretty = true): string {
  const clean = r.map((s) => {
    const o: any = { op: s.op, args: s.args };
    if (s.disabled) o.disabled = true;
    if (s.breakpoint) o.breakpoint = true;
    return o;
  });
  return JSON.stringify(clean, null, pretty ? 2 : 0);
}

const b64urlEncode = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlDecode = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

export function encodeShare(r: RecipeStep[], input?: string): string {
  const parts = [`recipe=${b64urlEncode(toJSON(r, false))}`];
  if (input) parts.push(`input=${b64urlEncode(input)}`);
  return parts.join('&');
}

export function decodeShare(hash: string): { recipe?: RecipeStep[]; input?: string } {
  const out: { recipe?: RecipeStep[]; input?: string } = {};
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const r = params.get('recipe');
  const i = params.get('input');
  try { if (r) out.recipe = parseRecipe(r.startsWith('[') || r.includes('(') ? r : b64urlDecode(r)); } catch { /* ignore */ }
  try { if (i) out.input = b64urlDecode(i); } catch { /* ignore */ }
  return out;
}

/** Tiny literal parser for CyberChef's Chef format arguments (single-quoted strings, numbers, booleans, objects, arrays). */
function parseLiterals(src: string): unknown[] {
  let i = 0;
  const ws = () => { while (i < src.length && /\s/.test(src[i])) i++; };
  const value = (): unknown => {
    ws();
    const c = src[i];
    if (c === "'" || c === '"') {
      const q = c; i++; let s = '';
      while (i < src.length && src[i] !== q) {
        if (src[i] === '\\') {
          const n = src[++i];
          s += n === 'n' ? '\n' : n === 't' ? '\t' : n === 'r' ? '\r' : n;
          i++;
        } else s += src[i++];
      }
      i++;
      return s;
    }
    if (c === '{') {
      i++; const o: Record<string, unknown> = {};
      ws();
      while (src[i] !== '}') {
        const k = String(value()); ws(); i++; // ':'
        o[k] = value(); ws();
        if (src[i] === ',') i++;
        ws();
        if (i >= src.length) break;
      }
      i++;
      return o;
    }
    if (c === '[') {
      i++; const a: unknown[] = [];
      ws();
      while (src[i] !== ']' && i < src.length) { a.push(value()); ws(); if (src[i] === ',') i++; ws(); }
      i++;
      return a;
    }
    const m = src.slice(i).match(/^(true|false|null|-?\d+(?:\.\d+)?(?:e[+-]?\d+)?|[A-Za-z_]\w*)/i);
    if (!m) throw new Error(`Unexpected '${c}' in recipe`);
    i += m[0].length;
    if (m[0] === 'true') return true;
    if (m[0] === 'false') return false;
    if (m[0] === 'null') return null;
    const n = Number(m[0]);
    return Number.isNaN(n) ? m[0] : n;
  };
  const out: unknown[] = [];
  ws();
  while (i < src.length) { out.push(value()); ws(); if (src[i] === ',') i++; ws(); }
  return out;
}

function parseChefFormat(s: string): RecipeStep[] {
  const steps: RecipeStep[] = [];
  let i = 0;
  while (i < s.length) {
    const m = s.slice(i).match(/^\s*([A-Za-z0-9_\-/.À-ɏ]+)\(/);
    if (!m) break;
    i += m[0].length;
    let depth = 1, q: string | null = null, j = i;
    for (; j < s.length; j++) {
      const c = s[j];
      if (q) { if (c === '\\') j++; else if (c === q) q = null; continue; }
      if (c === "'" || c === '"') q = c;
      else if (c === '(') depth++;
      else if (c === ')' && --depth === 0) break;
    }
    const args = parseLiterals(s.slice(i, j));
    i = j + 1;
    const step: RecipeStep = { op: m[1].replace(/_/g, ' '), args };
    const flags = s.slice(i).match(/^(\/(?:disabled|breakpoint))+/);
    if (flags) {
      if (flags[0].includes('disabled')) step.disabled = true;
      if (flags[0].includes('breakpoint')) step.breakpoint = true;
      i += flags[0].length;
    }
    steps.push(step);
  }
  if (!steps.length) throw new Error('Could not parse recipe');
  return steps;
}

export function parseRecipe(text: string): RecipeStep[] {
  const t = text.trim();
  if (!t) return [];
  if (t.startsWith('[') || t.startsWith('{')) {
    const v = JSON.parse(t);
    const arr = Array.isArray(v) ? v : Array.isArray(v?.recipe) ? v.recipe : [v];
    return arr.map((s: any) => ({ op: String(s.op), args: Array.isArray(s.args) ? s.args : [], disabled: !!s.disabled, breakpoint: !!s.breakpoint }));
  }
  return parseChefFormat(t);
}
