/**
 * "Magic": heuristically detects encodings and suggests decoding steps.
 * Used both as the Magic operation and for the output-panel suggestion chip.
 */
import { OP_MAP } from '../ops';
import type { MagicHint, OpDef } from './types';
import { isProbablyText, latin1Decode, utf8Decode } from './util';
import { detectFileType } from './filetype';

interface Candidate { op: string; args: unknown[]; test: (s: string, b: Uint8Array) => boolean; label: string; }

const CANDIDATES: Candidate[] = [
  { op: 'From Base64', args: ['A-Za-z0-9+/=', true], label: 'Base64', test: (s) => s.length >= 8 && /^[A-Za-z0-9+/\r\n]+={0,2}\s*$/.test(s) && s.replace(/\s/g, '').length % 4 === 0 && /[0-9+/]|[a-z][A-Z]/.test(s) },
  { op: 'From Base64', args: ['A-Za-z0-9-_', true], label: 'Base64 (URL-safe)', test: (s) => s.length >= 8 && /^[A-Za-z0-9_-]+={0,2}\s*$/.test(s) && /[-_]/.test(s) },
  { op: 'From Hex', args: ['Auto'], label: 'Hex', test: (s) => s.length >= 4 && /^(?:(?:0x|\\x)?[0-9a-f]{2}[\s,:;]*)+$/i.test(s.trim()) && s.replace(/0x|\\x|[^0-9a-f]/gi, '').length % 2 === 0 },
  { op: 'From Binary', args: ['Space'], label: 'Binary', test: (s) => s.length >= 8 && /^[01\s]+$/.test(s) && s.replace(/\s/g, '').length % 8 === 0 },
  { op: 'From Decimal', args: ['Space'], label: 'Decimal bytes', test: (s) => /^(?:\b(?:25[0-5]|2[0-4]\d|1?\d?\d)\b[\s,]+){3,}(?:25[0-5]|2[0-4]\d|1?\d?\d)\s*$/.test(s) },
  { op: 'From Base32', args: [], label: 'Base32', test: (s) => s.length >= 8 && /^[A-Z2-7]+=*\s*$/.test(s) && s.trim().length % 8 === 0 },
  { op: 'URL Decode', args: [], label: 'URL encoding', test: (s) => /%[0-9a-f]{2}/i.test(s) && (s.match(/%[0-9a-f]{2}/gi) || []).length >= 2 },
  { op: 'From HTML Entity', args: [], label: 'HTML entities', test: (s) => /&(#x?[0-9a-f]+|[a-z]+);/i.test(s) },
  { op: 'Unescape Unicode Characters', args: ['\\u'], label: 'Unicode escapes', test: (s) => /\\u[0-9a-f]{4}/i.test(s) },
  { op: 'From Morse Code', args: [], label: 'Morse code', test: (s) => /^[.\-/\s]+$/.test(s) && /[.-]{2}/.test(s) && s.length > 4 },
  { op: 'Fang URL', args: [], label: 'Defanged IOCs', test: (s) => /hxxp|\[\.\]|\[:\/\/\]/i.test(s) },
  { op: 'JWT Decode', args: [], label: 'JSON Web Token', test: (s) => /^eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/.test(s.trim()) },
  { op: 'Gunzip', args: [], label: 'Gzip', test: (_s, b) => b[0] === 0x1f && b[1] === 0x8b },
  { op: 'Zlib Inflate', args: [], label: 'Zlib', test: (_s, b) => b[0] === 0x78 && [0x01, 0x5e, 0x9c, 0xda].includes(b[1]) },
  { op: 'From Hexdump', args: [], label: 'Hexdump', test: (s) => /^[0-9a-f]{7,8}:?\s+(?:[0-9a-f]{2}\s){4}/im.test(s) },
];

function score(b: Uint8Array): number {
  if (!b.length) return -1;
  if (detectFileType(b)) return 2;
  if (!isProbablyText(b)) return 0;
  const s = utf8Decode(b.subarray(0, 4096));
  const letters = (s.match(/[a-z\s]/gi) || []).length / s.length;
  const words = (s.match(/\b(the|and|of|to|is|in|that|for|http|www|com|user|admin|pass|flag)\b/gi) || []).length;
  return 1 + letters * 0.5 + Math.min(words, 10) * 0.05;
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
    return bytes;
  } catch { return null; }
}

function previewOf(b: Uint8Array): string {
  const sample = b.subarray(0, 160);
  const t = isProbablyText(sample) ? utf8Decode(sample) : latin1Decode(sample).replace(/[^\x20-\x7e]/g, '.');
  return t.replace(/\s+/g, ' ').slice(0, 80);
}

/** Single best next step for the output, or null. Cheap: works on a capped sample. */
export async function suggest(b: Uint8Array): Promise<MagicHint | null> {
  const sample = b.length > 65536 ? b.subarray(0, 65536) : b;
  const s = isProbablyText(sample) ? utf8Decode(sample) : '';
  const base = score(sample);
  let best: MagicHint | null = null, bestScore = base;
  for (const c of CANDIDATES) {
    if (!c.test(s, sample)) continue;
    // Hex/Base64 samples cut mid-way would mis-decode; only accept full inputs for text decoders on big data.
    const out = await tryCandidate(c, sample);
    if (!out) continue;
    const sc = score(out) + (c.label === 'Gzip' || c.label === 'Zlib' ? 1 : 0);
    if (sc > bestScore + 0.05) { bestScore = sc; best = { op: c.op, args: c.args, label: c.label, preview: previewOf(out) }; }
  }
  return best;
}

interface MagicNode { path: string[]; out: Uint8Array; score: number; }

export const magicOp: OpDef = {
  name: 'Magic', category: 'Utils', inputType: 'bytes', outputType: 'string', tags: ['auto', 'detect', 'decode'],
  description: 'Recursively tries common decodings and ranks the results — a quick way to identify unknown encodings.',
  args: [{ name: 'Depth', type: 'number', value: 3, min: 1, max: 6 }],
  run: async (b: Uint8Array, [depth]) => {
    const results: MagicNode[] = [];
    const seen = new Set<string>();
    const walk = async (data: Uint8Array, path: string[], d: number) => {
      if (d >= depth || results.length > 60) return;
      const sample = data.subarray(0, 262144);
      const s = isProbablyText(sample) ? utf8Decode(sample) : '';
      for (const c of CANDIDATES) {
        if (!c.test(s, sample)) continue;
        const out = await tryCandidate(c, data);
        if (!out) continue;
        const key = previewOf(out);
        if (seen.has(key)) continue;
        seen.add(key);
        const p = [...path, c.op];
        results.push({ path: p, out, score: score(out) - p.length * 0.02 });
        await walk(out, p, d + 1);
      }
    };
    await walk(b, [], 0);
    if (!results.length) return `No encodings detected.\nInput score: ${score(b).toFixed(2)} — the data may be plaintext, encrypted or an unsupported format.`;
    results.sort((a, b2) => b2.score - a.score);
    return results.slice(0, 15).map((r, i) => {
      const ft = detectFileType(r.out);
      return `#${i + 1}  ${r.path.join(' → ')}\n    ${ft ? `[${ft.name}] ` : ''}${previewOf(r.out)}`;
    }).join('\n\n');
  },
};
