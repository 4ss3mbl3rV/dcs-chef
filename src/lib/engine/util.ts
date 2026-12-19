/** Shared byte/string helpers. Hot paths avoid per-char string concatenation. */
import type { ToggleValue } from './types';

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8');

export const utf8Encode = (s: string): Uint8Array => enc.encode(s);
export const utf8Decode = (b: Uint8Array): string => dec.decode(b);

/** Bytes -> string, one char per byte (Latin-1). Chunked to avoid call-stack limits. */
export function latin1Decode(b: Uint8Array): string {
  let out = '';
  const CH = 0x8000;
  for (let i = 0; i < b.length; i += CH) {
    out += String.fromCharCode.apply(null, b.subarray(i, i + CH) as unknown as number[]);
  }
  return out;
}

export function latin1Encode(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));

export function toHex(b: Uint8Array, delim = ''): string {
  const parts = new Array<string>(b.length);
  for (let i = 0; i < b.length; i++) parts[i] = HEX[b[i]];
  return parts.join(delim);
}

export function fromHex(s: string): Uint8Array {
  const clean = s.replace(/0x|\\x|[^0-9a-fA-F]/g, '');
  const out = new Uint8Array(clean.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.substr(i * 2, 2), 16);
  return out;
}

export function toBase64(b: Uint8Array): string {
  return btoa(latin1Decode(b));
}

export function fromBase64(s: string): Uint8Array {
  return latin1Encode(atob(s.replace(/[^A-Za-z0-9+/=]/g, '')));
}

export const TOGGLE_FORMATS = ['UTF8', 'Hex', 'Base64', 'Latin1', 'Decimal', 'Binary'];

/** Convert a toggleString argument ({string, option}) into bytes. */
export function toggleToBytes(v: ToggleValue | string | undefined): Uint8Array {
  if (v === undefined || v === null) return new Uint8Array();
  if (typeof v === 'string') return utf8Encode(v);
  const s = v.string ?? '';
  switch ((v.option || 'UTF8').toLowerCase()) {
    case 'hex': return fromHex(s);
    case 'base64': return fromBase64(s);
    case 'latin1': return latin1Encode(s);
    case 'decimal': return Uint8Array.from(s.split(/[^0-9]+/).filter(Boolean).map(Number));
    case 'binary': return Uint8Array.from((s.replace(/[^01]/g, '').match(/.{1,8}/g) || []).map((x) => parseInt(x, 2)));
    default: return utf8Encode(s);
  }
}

export const DELIMS: Record<string, string> = {
  'Space': ' ',
  'Comma': ',',
  'Semi-colon': ';',
  'Colon': ':',
  'Line feed': '\n',
  'CRLF': '\r\n',
  'Tab': '\t',
  'Nothing (separate chars)': '',
  'None': '',
};

export const delimOptions = (...names: string[]) => names;

export function charDelim(name: string): string {
  return name in DELIMS ? DELIMS[name] : name;
}

/** Regex-safe split by named delimiter. */
export function splitBy(s: string, name: string): string[] {
  const d = charDelim(name);
  if (d === '') return Array.from(s);
  return s.split(d);
}

export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Decode backslash escapes like \n, \t, \x41, A. */
export function unescapeString(s: string): string {
  return s.replace(/\\(x[0-9a-fA-F]{2}|u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|[0-7]{1,3}|.)/g, (_m, e: string) => {
    if (e[0] === 'x') return String.fromCharCode(parseInt(e.slice(1), 16));
    if (e.startsWith('u{')) return String.fromCodePoint(parseInt(e.slice(2, -1), 16));
    if (e[0] === 'u') return String.fromCharCode(parseInt(e.slice(1), 16));
    if (/^[0-7]+$/.test(e)) return String.fromCharCode(parseInt(e, 8));
    return ({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', '0': '\0' } as Record<string, string>)[e] ?? e;
  });
}

export function isProbablyText(b: Uint8Array, sample = 4096): boolean {
  const n = Math.min(b.length, sample);
  if (n === 0) return true;
  let bad = 0;
  for (let i = 0; i < n; i++) {
    const c = b[i];
    if (c === 0) return false;
    if (c < 9 || (c > 13 && c < 32) || c === 127) bad++;
  }
  if (bad / n > 0.05) return false;
  // Validate UTF-8 on the sample (tolerate a truncated trailing sequence).
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(0, Math.max(0, n - 4)));
    return true;
  } catch {
    return false;
  }
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const u = ['KB', 'MB', 'GB', 'TB'];
  let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
  return `${n.toFixed(n < 10 ? 2 : 1)} ${u[i]}`;
}

export function concatBytes(parts: Uint8Array[]): Uint8Array {
  let len = 0;
  for (const p of parts) len += p.length;
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** How output should be displayed: clean text, text containing control bytes (e.g. NULs in UTF-16), or binary. */
export type TextKind = 'text' | 'controls' | 'binary';

export function classifyBytes(b: Uint8Array, sample = 65536): TextKind {
  if (isProbablyText(b, Math.min(sample, 4096))) return 'text';
  const n = Math.min(b.length, sample);
  if (!n) return 'text';
  let printable = 0, nul = 0, high = 0;
  for (let i = 0; i < n; i++) {
    const c = b[i];
    if (c === 0) nul++;
    else if ((c >= 32 && c < 127) || c === 9 || c === 10 || c === 13) printable++;
    else if (c >= 0x80) high++;
  }
  // Mostly printable once NULs are ignored (UTF-16 text, NUL-padded strings, logs with stray control bytes)
  if ((printable + nul) / n >= 0.9 && printable / n >= 0.3) return 'controls';
  // Valid UTF-8 heavy in non-ASCII (e.g. Lao/Thai text with a few control bytes)
  if ((printable + high) / n >= 0.9) {
    try { new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(0, Math.max(0, n - 4))); return 'controls'; } catch { /* binary */ }
  }
  return 'binary';
}

/** UTF-16 detection: BOM, or zero bytes concentrated on one side of each code unit. */
export function utf16Kind(b: Uint8Array): 'LE' | 'BE' | null {
  if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) return 'LE';
  if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) return 'BE';
  const n = Math.min(b.length, 8192) & ~1;
  if (n < 8) return null;
  let zEven = 0, zOdd = 0, pEven = 0, pOdd = 0;
  for (let i = 0; i < n; i += 2) {
    const e = b[i], o = b[i + 1];
    if (e === 0) zEven++; else if ((e >= 32 && e < 127) || e === 9 || e === 10 || e === 13) pEven++;
    if (o === 0) zOdd++; else if ((o >= 32 && o < 127) || o === 9 || o === 10 || o === 13) pOdd++;
  }
  const units = n / 2;
  if (zOdd / units >= 0.6 && pEven / units >= 0.6 && zEven / units < 0.2) return 'LE';
  if (zEven / units >= 0.6 && pOdd / units >= 0.6 && zOdd / units < 0.2) return 'BE';
  return null;
}

/** Decode bytes for the text view, drawing control characters as visible symbols (␀ ␛ …) like CyberChef. */
export function renderControls(b: Uint8Array): string {
  return new TextDecoder('utf-8').decode(b).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,
    (c) => String.fromCharCode(c === '\x7f' ? 0x2421 : 0x2400 + c.charCodeAt(0)));
}
