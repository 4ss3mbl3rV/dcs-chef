/**
 * Auto-detection ("Magic"): recognises common encodings and suggests the decoding
 * steps, looking up to 3 steps ahead (e.g. From Base64 → Decode text UTF-16LE,
 * From Hex → Gunzip). Powers both the output-panel suggestion and the Magic operation.
 */
import { OP_MAP } from '../ops';
import type { MagicHint, OpDef } from './types';
import { isProbablyText, latin1Decode, utf8Decode, classifyBytes, utf16Kind } from './util';
import { detectFileType } from './filetype';

interface Candidate {
  op: string;
  args: unknown[];
  label: string;
  /** s = decoded text ('' if not text), b = bytes, cut = sample was truncated */
  test: (s: string, b: Uint8Array, cut: boolean) => boolean;
  /**
   * Weak (guessy) detectors must clearly improve the data; strong ones (unmistakable formats)
   * are trusted whenever they decode to something readable.
   */
  weak?: boolean;
  /** Extra check on the decoded result. */
  accept?: (out: Uint8Array, input: Uint8Array) => boolean;
}

const count = (s: string, re: RegExp) => (s.match(re) || []).length;
const compact = (s: string) => s.replace(/\s+/g, '');
const hasMixedB64 = (s: string) => /[a-z]/.test(s) && (/[A-Z]/.test(s) || /[0-9+/]/.test(s));

export const CANDIDATES: Candidate[] = [
  // ---- text encodings of bytes ----
  { op: 'From Base64', args: ['A-Za-z0-9+/=', true], label: 'Base64', test: (s, _b, cut) => {
    if (/[ \t]/.test(s.trim())) return false; // Base64 wraps with line breaks, never spaces
    const c = compact(s);
    return c.length >= 8 && /^[A-Za-z0-9+/]+={0,2}$/.test(c) && (cut || c.length % 4 !== 1) && hasMixedB64(c) && !/^[0-9a-f]+$/i.test(c);
  } },
  { op: 'From Base64', args: ['A-Za-z0-9-_', true], label: 'Base64 (URL-safe)', test: (s) => {
    const c = compact(s);
    return c.length >= 8 && /^[A-Za-z0-9_-]+={0,2}$/.test(c) && /[-_]/.test(c) && /[A-Z]/.test(c) && /[a-z]/.test(c);
  } },
  { op: 'Unescape string', args: [], label: 'Escaped string (\\x41)', test: (s) => count(s, /\\x[0-9a-f]{2}/gi) >= 3 || count(s, /\\[0-7]{3}/g) >= 3 },
  { op: 'From Hex', args: ['Auto'], label: 'Hex', test: (s, _b, cut) => {
    const t = s.trim();
    if (t.length < 4 || !/^(?:(?:0x|\\x|%)?[0-9a-f]{2}[\s,:;-]*)+$/i.test(t)) return false;
    return cut || t.replace(/0x|\\x|%|[^0-9a-f]/gi, '').length % 2 === 0;
  } },
  { op: 'From Hexdump', args: [], label: 'Hexdump', test: (s) => /^[0-9a-f]{7,8}:?\s+(?:[0-9a-f]{2}\s){4}/im.test(s) },
  { op: 'From Binary', args: ['Space'], label: 'Binary', test: (s, _b, cut) => s.length >= 8 && /^[01\s]+$/.test(s) && (cut || compact(s).length % 8 === 0) },
  { op: 'From Decimal', args: ['Space'], label: 'Decimal bytes', test: (s) => /^\s*(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)[\s,]+){3,}(?:25[0-5]|2[0-4]\d|1?\d?\d)?\s*$/.test(s) },
  { op: 'From Octal', args: ['Space'], label: 'Octal bytes', weak: true, test: (s) => /^\s*(?:[0-3]?[0-7]{1,2}\s+){3,}[0-3]?[0-7]{1,2}\s*$/.test(s) && /[0-7]{3}/.test(s) && !/[89]/.test(s) },
  { op: 'From Base32', args: [], label: 'Base32', test: (s, _b, cut) => { const c = compact(s); return c.length >= 8 && /^[A-Z2-7]+=*$/.test(c) && (cut || c.length % 8 === 0) && /[2-7]/.test(c); } },
  { op: 'From Base58', args: ['Bitcoin'], label: 'Base58', weak: true, test: (s) => { const c = s.trim(); return c.length >= 12 && c.length <= 2000 && /^[1-9A-HJ-NP-Za-km-z]+$/.test(c) && /[1-9]/.test(c) && /[a-z]/.test(c) && /[A-Z]/.test(c); } },
  { op: 'From Base85', args: ['Ascii85'], label: 'Ascii85', test: (s) => /^\s*<~[\s\S]+~>\s*$/.test(s) },
  { op: 'URL Decode', args: [], label: 'URL encoding', test: (s) => count(s, /%[0-9a-f]{2}/gi) >= 2 },
  { op: 'From HTML Entity', args: [], label: 'HTML entities', test: (s) => count(s, /&(#x?[0-9a-f]+|[a-z]{2,8});/gi) >= 2 },
  { op: 'From Quoted Printable', args: [], label: 'Quoted-printable', test: (s) => count(s, /=[0-9A-F]{2}/g) >= 3 && (/=\r?\n/.test(s) || /=3D|=20|=C2|=E0/.test(s)) },
  { op: 'Unescape Unicode Characters', args: ['\\u'], label: 'Unicode escapes', test: (s) => count(s, /\\u[0-9a-f]{4}/gi) >= 2 },
  { op: 'From Morse Code', args: [], label: 'Morse code', test: (s) => s.trim().length > 4 && /^[.\-/\s|]+$/.test(s) && /[.-]{2}/.test(s) },
  { op: 'From Charcode', args: ['Space', 16], label: 'Char codes (hex)', weak: true, test: (s) => /^\s*(?:[0-9a-f]{2,4}\s+){3,}[0-9a-f]{2,4}\s*$/i.test(s) && /[0-9a-f]{3,4}/i.test(s) },
  { op: 'Fang URL', args: [], label: 'Defanged IOCs', test: (s) => /hxxps?|\[\.\]|\[:\/\/\]|\(\.\)/i.test(s) },
  { op: 'JWT Decode', args: [], label: 'JSON Web Token', test: (s) => /^\s*eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*\s*$/.test(s) },
  { op: 'ROT13', args: [true, true, false, 13], label: 'ROT13', weak: true, accept: (o) => wordHits(utf8Decode(o)) >= 2, test: (s) => s.length >= 12 && s.length < 20000 && count(s, /[a-z]/gi) / s.length > 0.6 && wordHits(s) === 0 },

  // ---- byte-level ----
  { op: 'Decode text', args: ['UTF-16LE'], label: 'UTF-16LE text', test: (_s, b) => utf16Kind(b) === 'LE' },
  { op: 'Decode text', args: ['UTF-16BE'], label: 'UTF-16BE text', test: (_s, b) => utf16Kind(b) === 'BE' },
  { op: 'Gunzip', args: [], label: 'Gzip', test: (_s, b) => b[0] === 0x1f && b[1] === 0x8b },
  { op: 'Zlib Inflate', args: [], label: 'Zlib', test: (_s, b) => b[0] === 0x78 && [0x01, 0x5e, 0x9c, 0xda].includes(b[1]) },
  { op: 'List ZIP contents', args: [], label: 'ZIP archive', test: (_s, b) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04 },
  { op: 'Raw Inflate', args: [], label: 'Raw DEFLATE', weak: true, accept: (o, i) => o.length >= Math.max(32, i.length) && (!!detectFileType(o) || (classifyBytes(o) === 'text' && wordHits(utf8Decode(o)) >= 1)), test: (s, b) => !s && b.length >= 8 && classifyBytes(b) === 'binary' && !detectFileType(b) },
];

const WORDS = /\b(the|and|of|to|is|in|that|for|it|with|as|was|on|are|be|this|by|from|or|have|not|you|http|https|www|com|net|org|user|admin|password|pass|login|root|flag|key|token|error|data|file|name|id|true|false|null|function|var|return|if|else|echo|cmd|powershell|invoke|new|object|system|windows|bin|bash|exec|get|set|post|host|server)\b/gi;
function wordHits(s: string): number { return count(s.slice(0, 4096), WORDS); }
const READABLE = 0.75; // score of UTF-16 text / clean text / known file types

/** Containers that are usually decoded further — don't let them win as a final result. */
const INTERMEDIATE = new Set(['gz', 'zlib', 'zip', 'bz2', 'xz', 'zst', 'lz4']);

function score(b: Uint8Array): number {
  if (!b.length) return -1;
  const ft = detectFileType(b);
  if (ft && !['txt', 'xml', 'html', 'sh', 'pem', 'key'].includes(ft.ext)) return INTERMEDIATE.has(ft.ext) ? 1.0 : 2.2;
  const kind = classifyBytes(b);
  if (kind === 'binary') return 0.2;
  if (kind === 'controls') return utf16Kind(b) ? 0.8 : 0.6;
  const s = utf8Decode(b.subarray(0, 4096));
  const letters = count(s, /[\p{L}\s]/gu) / s.length;
  const symbols = count(s, /[^\p{L}\p{N}\s.,:;'"!?()\-_/@]/gu) / s.length;
  return 1 + letters * 0.5 - symbols * 0.4 + Math.min(wordHits(s), 12) * 0.05;
}

async function tryCandidate(c: Candidate, b: Uint8Array): Promise<Uint8Array | null> {
  const op = OP_MAP.get(c.op);
  if (!op?.run) return null;
  try {
    const input = op.inputType === 'string' ? utf8Decode(b) : b;
    const out = await op.run(input, op.args.map((a, i) => (c.args[i] === undefined ? a.value : c.args[i])), { progress() {} });
    const bytes = typeof out === 'string' ? new TextEncoder().encode(out) : out instanceof Uint8Array ? out : null;
    if (!bytes || !bytes.length) return null;
    if (typeof out === 'string' && out === input) return null;
    if (bytes.length === b.length && bytes.every((x, i) => x === b[i])) return null;
    return bytes;
  } catch { return null; }
}

function previewOf(b: Uint8Array): string {
  const ft = detectFileType(b);
  const sample = b.subarray(0, 200);
  const u16 = utf16Kind(sample);
  const t = u16 ? new TextDecoder(u16 === 'LE' ? 'utf-16le' : 'utf-16be').decode(sample)
    : isProbablyText(sample) ? utf8Decode(sample) : latin1Decode(sample).replace(/[^\x20-\x7e]/g, '·');
  return (ft && ft.ext !== 'txt' ? `[${ft.name}] ` : '') + t.replace(/\s+/g, ' ').trim().slice(0, 90);
}

/** Cut a large sample on a boundary that keeps Base64/32/hex/binary groups intact. */
function sampleOf(b: Uint8Array, limit: number): { s: Uint8Array; cut: boolean } {
  if (b.length <= limit) return { s: b, cut: false };
  let end = limit;
  const nl = b.lastIndexOf(10, limit);
  if (nl > limit / 2) end = nl;
  else end = limit - (limit % 72); // 72 = lcm of 4, 8, 9 (Base64, Base32, "01010101 ")
  return { s: b.subarray(0, end), cut: true };
}

interface Node { steps: { op: string; args: unknown[]; label: string }[]; out: Uint8Array; score: number; rank: number; }

async function search(b: Uint8Array, opts: { depth: number; limit: number; maxNodes: number }): Promise<{ base: number; nodes: Node[] }> {
  const { s: root, cut } = sampleOf(b, opts.limit);
  const base = score(root);
  const nodes: Node[] = [];
  const seen = new Set<string>();
  const walk = async (data: Uint8Array, path: Node['steps'], truncated: boolean, parentScore: number, strongSteps: number) => {
    if (path.length >= opts.depth || nodes.length >= opts.maxNodes) return;
    const kind = classifyBytes(data);
    const text = kind === 'text' ? utf8Decode(data) : '';
    for (const c of CANDIDATES) {
      if (nodes.length >= opts.maxNodes) return;
      if (path.length && path[path.length - 1].op === c.op && c.op === 'ROT13') continue;
      let ok = false;
      try { ok = c.test(text, data, truncated); } catch { ok = false; }
      if (!ok) continue;
      const out = await tryCandidate(c, data);
      if (!out) continue;
      const key = out.length + ':' + previewOf(out);
      if (seen.has(key)) continue;
      seen.add(key);
      const sc = score(out);
      // Every step in a chain must be justified on its own.
      const valid = c.weak ? sc > parentScore + 0.08 : sc >= READABLE || sc > parentScore + 0.08;
      if (!valid || (c.accept && !c.accept(out, data))) continue;
      const steps = [...path, { op: c.op, args: c.args, label: c.label }];
      const strong = strongSteps + (c.weak ? 0 : 1);
      nodes.push({ steps, out, score: sc, rank: sc + strong * 0.12 - steps.length * 0.03 });
      await walk(out, steps, false, sc, strong);
    }
  };
  await walk(root, [], cut, base, 0);
  return { base, nodes };
}

/** Best decoding chain for the data, or null if nothing beats leaving it as it is. */
export async function suggest(b: Uint8Array): Promise<MagicHint | null> {
  if (!b.length) return null;
  const { base, nodes } = await search(b, { depth: 3, limit: 32768, maxNodes: 40 });
  let best: Node | null = null;
  for (const n of nodes) if (!best || n.rank > best.rank) best = n;
  if (!best) return null;
  return {
    steps: best.steps.map(({ op, args }) => ({ op, args })),
    op: best.steps[0].op,
    args: best.steps[0].args,
    label: best.steps.map((s) => s.label).join(' → '),
    preview: previewOf(best.out),
  };
}

export const magicOp: OpDef = {
  name: 'Magic', category: 'Utils', inputType: 'bytes', outputType: 'string', tags: ['auto', 'detect', 'decode'],
  description: 'Recursively tries common decodings (Base64, hex, UTF-16, gzip, URL, HTML, ROT13…) and ranks the results — a quick way to identify unknown encodings.',
  args: [{ name: 'Depth', type: 'number', value: 3, min: 1, max: 6 }],
  run: async (b: Uint8Array, [depth]) => {
    const { base, nodes } = await search(b, { depth: Math.max(1, Math.min(6, depth | 0)), limit: 262144, maxNodes: 80 });
    if (!nodes.length) return `No encodings detected.\nInput score: ${base.toFixed(2)} — the data may be plaintext, encrypted or an unsupported format.`;
    nodes.sort((a, z) => z.rank - a.rank);
    return nodes.slice(0, 15).map((n, i) => `#${i + 1}  ${n.steps.map((s) => s.op + (s.op === 'Decode text' ? ` (${s.args[0]})` : '')).join(' → ')}   [score ${n.rank.toFixed(2)}]\n    ${previewOf(n.out)}`).join('\n\n');
  },
};
