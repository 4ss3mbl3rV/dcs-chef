/** Date/Time, Forensics, Arithmetic/Logic, Utils and Flow-control operations. */
import type { OpDef } from '../engine/types';
import { toggleToBytes, TOGGLE_FORMATS, toHex, toBase64, charDelim } from '../engine/util';
import { detectFileType, FILE_SIGNATURES } from '../engine/filetype';

const DT = 'Date / Time';
const FX = 'Forensics';
const AL = 'Arithmetic / Logic';
const UT = 'Utils';
const FL = 'Flow control';

const UNITS = ['Seconds (s)', 'Milliseconds (ms)', 'Microseconds (μs)', 'Nanoseconds (ns)'];
const unitDiv = (u: string) => ({ 'Seconds (s)': 1, 'Milliseconds (ms)': 1e3, 'Microseconds (μs)': 1e6, 'Nanoseconds (ns)': 1e9 } as Record<string, number>)[u];
const FILETIME_EPOCH_DIFF = 116444736000000000n; // 100ns intervals between 1601 and 1970

function fmtDate(d: Date, tz: string): string {
  if (Number.isNaN(d.getTime())) throw new Error('Invalid date');
  if (tz === 'UTC') return d.toISOString().replace('T', ' ').replace('Z', ' UTC');
  return d.toLocaleString('en-GB', { timeZone: tz, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ` (${tz})`;
}
const TZS = ['UTC', 'Asia/Vientiane', 'Asia/Bangkok', 'Asia/Singapore', 'Asia/Tokyo', 'Europe/London', 'America/New_York', 'America/Los_Angeles'];

function entropy(freq: Float64Array | number[], total: number): number {
  let e = 0;
  for (let i = 0; i < 256; i++) if (freq[i]) { const p = freq[i] / total; e -= p * Math.log2(p); }
  return e;
}
function entropyReport(freq: number[], total: number): string {
  const e = entropy(freq, total);
  const band = e > 7.5 ? 'Very high — likely encrypted or compressed' : e > 6 ? 'High — compressed, packed or encoded binary' : e > 4 ? 'Medium — typical of text or code' : 'Low — repetitive or structured data';
  const bar = '█'.repeat(Math.round(e * 4)).padEnd(32, '░');
  return `Shannon entropy: ${e.toFixed(6)} bits/byte\n${bar}  ${(e / 8 * 100).toFixed(1)}%\n\nBytes: ${total}\nAssessment: ${band}`;
}

function bitwise(fn: (x: number, k: number) => number) {
  return (b: Uint8Array, [key]: any[]) => {
    const k = toggleToBytes(key);
    const out = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) out[i] = fn(b[i], k.length ? k[i % k.length] : 0) & 255;
    return out;
  };
}
const KEYARG = { name: 'Key', type: 'toggleString' as const, value: { string: '', option: 'Hex' }, options: TOGGLE_FORMATS };

const nums = (s: string, d: string) => {
  const dl = charDelim(d);
  return (dl ? s.split(dl) : s.split(/\s+/)).map((x) => parseFloat(x)).filter((x) => !Number.isNaN(x));
};
const NUM_DELIM = { name: 'Delimiter', type: 'option' as const, value: 'Space', options: ['Space', 'Comma', 'Line feed', 'Semi-colon', 'Colon', 'Tab'] };

export const miscOps: OpDef[] = [
  // ---------- Date / Time ----------
  {
    name: 'From UNIX Timestamp', category: DT, inputType: 'string', outputType: 'string', tags: ['epoch', 'time'],
    description: 'Converts UNIX timestamps (one per line) to human-readable dates.',
    args: [{ name: 'Units', type: 'option', value: UNITS[0], options: UNITS }, { name: 'Time zone', type: 'option', value: 'UTC', options: TZS }],
    run: (s: string, [u, tz]) => s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => fmtDate(new Date((Number(l) / unitDiv(u)) * 1000), tz)).join('\n'),
  },
  {
    name: 'To UNIX Timestamp', category: DT, inputType: 'string', outputType: 'string', tags: ['epoch'],
    description: 'Parses dates (ISO 8601, RFC 2822…) to UNIX timestamps.',
    args: [{ name: 'Units', type: 'option', value: UNITS[0], options: UNITS }, { name: 'Treat input as UTC if no zone', type: 'boolean', value: true }],
    run: (s: string, [u, utc]) => s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
      const t = utc && /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?)?$/.test(l) ? l.replace(' ', 'T') + (l.length > 10 ? 'Z' : 'T00:00:00Z') : l;
      const ms = Date.parse(t);
      if (Number.isNaN(ms)) throw new Error(`Cannot parse date '${l}'`);
      return String(Math.floor((ms / 1000) * unitDiv(u)));
    }).join('\n'),
  },
  {
    name: 'Windows Filetime to UNIX Timestamp', category: DT, inputType: 'string', outputType: 'string', tags: ['ntfs', 'filetime', 'forensics'],
    description: 'Converts Windows FILETIME (100-ns intervals since 1601) to a UNIX timestamp and date.',
    args: [{ name: 'Input format', type: 'option', value: 'Decimal', options: ['Decimal', 'Hex (big endian)', 'Hex (little endian)'] }],
    run: (s: string, [f]) => s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
      let v: bigint;
      if (f === 'Decimal') v = BigInt(l);
      else {
        let h = l.replace(/^0x|[^0-9a-f]/gi, '');
        if (f === 'Hex (little endian)') h = (h.match(/../g) || []).reverse().join('');
        v = BigInt('0x' + h);
      }
      const ns100 = v - FILETIME_EPOCH_DIFF;
      const secs = Number(ns100 / 10000000n);
      return `${secs}\t${fmtDate(new Date(Number(ns100 / 10000n)), 'UTC')}`;
    }).join('\n'),
  },
  {
    name: 'UNIX Timestamp to Windows Filetime', category: DT, inputType: 'string', outputType: 'string', tags: ['filetime'],
    description: 'Converts UNIX timestamps (seconds) to Windows FILETIME.',
    args: [{ name: 'Output format', type: 'option', value: 'Decimal', options: ['Decimal', 'Hex (big endian)', 'Hex (little endian)'] }],
    run: (s: string, [f]) => s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
      const v = BigInt(Math.round(Number(l) * 1e7)) + FILETIME_EPOCH_DIFF;
      if (f === 'Decimal') return v.toString();
      const h = v.toString(16).padStart(16, '0');
      return f === 'Hex (big endian)' ? h : h.match(/../g)!.reverse().join('');
    }).join('\n'),
  },
  {
    name: 'Current time', category: DT, inputType: 'string', outputType: 'string', tags: ['now', 'date'],
    description: 'Outputs the current time in several formats (ignores input).', args: [],
    run: () => { const d = new Date(); return [`ISO 8601: ${d.toISOString()}`, `UNIX (s): ${Math.floor(d.getTime() / 1000)}`, `UNIX (ms): ${d.getTime()}`, `Vientiane: ${fmtDate(d, 'Asia/Vientiane')}`, `FILETIME: ${(BigInt(d.getTime()) * 10000n + FILETIME_EPOCH_DIFF).toString()}`].join('\n'); },
  },

  // ---------- Forensics ----------
  {
    name: 'Detect File Type', category: FX, inputType: 'bytes', outputType: 'string', tags: ['magic', 'signature', 'mime'],
    description: `Identifies the file format from its magic bytes (${FILE_SIGNATURES.length} signatures).`, args: [],
    run: (b: Uint8Array) => {
      const t = detectFileType(b);
      return t ? `File type:  ${t.name}\nExtension:  ${t.ext}\nMIME type:  ${t.mime}\n\nFirst bytes: ${toHex(b.subarray(0, 16), ' ')}` : `Unrecognised file type.\nFirst bytes: ${toHex(b.subarray(0, 16), ' ')}`;
    },
  },
  {
    name: 'Entropy', category: FX, inputType: 'bytes', outputType: 'string', tags: ['shannon', 'packed', 'encrypted'],
    description: 'Calculates Shannon entropy to spot encrypted, compressed or packed data. Streams large files.', args: [],
    run: (b: Uint8Array) => { const f = new Array(256).fill(0); for (let i = 0; i < b.length; i++) f[b[i]]++; return entropyReport(f, b.length); },
    stream: async (chunks, _a, _t) => {
      const f = new Array(256).fill(0); let n = 0;
      for await (const c of chunks) { for (let i = 0; i < c.length; i++) f[c[i]]++; n += c.length; }
      return entropyReport(f, n);
    },
  },
  {
    name: 'Frequency distribution', category: FX, inputType: 'bytes', outputType: 'string', tags: ['histogram', 'byte count'],
    description: 'Byte frequency table with a bar chart. Streams large files.',
    args: [{ name: 'Show zero values', type: 'boolean', value: false }],
    run: (b: Uint8Array, a) => freqReport(countBytes(b), b.length, a[0]),
    stream: async (chunks, a) => { const f = new Array(256).fill(0); let n = 0; for await (const c of chunks) { for (let i = 0; i < c.length; i++) f[c[i]]++; n += c.length; } return freqReport(f, n, a[0]); },
  },

  // ---------- Arithmetic / Logic ----------
  { name: 'NOT', category: AL, inputType: 'bytes', outputType: 'bytes', description: 'Bitwise NOT of each byte.', args: [], run: (b: Uint8Array) => b.map((c) => ~c & 255) },
  { name: 'AND', category: AL, inputType: 'bytes', outputType: 'bytes', description: 'Bitwise AND with a repeating key.', args: [KEYARG], run: bitwise((x, k) => x & k) },
  { name: 'OR', category: AL, inputType: 'bytes', outputType: 'bytes', description: 'Bitwise OR with a repeating key.', args: [KEYARG], run: bitwise((x, k) => x | k) },
  { name: 'ADD', category: AL, inputType: 'bytes', outputType: 'bytes', description: 'Adds a repeating key to each byte (mod 256).', args: [KEYARG], run: bitwise((x, k) => x + k) },
  { name: 'SUB', category: AL, inputType: 'bytes', outputType: 'bytes', description: 'Subtracts a repeating key from each byte (mod 256).', args: [KEYARG], run: bitwise((x, k) => x - k + 256) },
  {
    name: 'Bit shift', category: AL, inputType: 'bytes', outputType: 'bytes', description: 'Shifts the bits of each byte left or right.',
    args: [{ name: 'Direction', type: 'option', value: 'Left', options: ['Left', 'Right (logical)', 'Right (arithmetic)'] }, { name: 'Amount', type: 'number', value: 1, min: 0, max: 7 }],
    run: (b: Uint8Array, [d, n]) => b.map((c) => (d === 'Left' ? (c << n) & 255 : d === 'Right (logical)' ? c >>> n : ((c << 24) >> (24 + n)) & 255)),
  },
  {
    name: 'Rotate bits', category: AL, inputType: 'bytes', outputType: 'bytes', tags: ['rol', 'ror'], description: 'Rotates the bits of each byte.',
    args: [{ name: 'Direction', type: 'option', value: 'Left', options: ['Left', 'Right'] }, { name: 'Amount', type: 'number', value: 1, min: 0, max: 7 }],
    run: (b: Uint8Array, [d, n]) => { const k = ((n % 8) + 8) % 8; return b.map((c) => (d === 'Left' ? ((c << k) | (c >>> (8 - k))) : ((c >>> k) | (c << (8 - k)))) & 255); },
  },
  {
    name: 'Number statistics', category: AL, inputType: 'string', outputType: 'string', tags: ['sum', 'mean', 'median', 'average'],
    description: 'Sum, mean, median, min, max and standard deviation of a list of numbers.', args: [NUM_DELIM],
    run: (s: string, [d]) => {
      const n = nums(s, d);
      if (!n.length) return 'No numbers found.';
      const sum = n.reduce((a, b) => a + b, 0), mean = sum / n.length;
      const sorted = [...n].sort((a, b) => a - b), mid = sorted.length >> 1;
      const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
      const sd = Math.sqrt(n.reduce((a, b) => a + (b - mean) ** 2, 0) / n.length);
      return [`Count:   ${n.length}`, `Sum:     ${sum}`, `Mean:    ${mean}`, `Median:  ${median}`, `Min:     ${sorted[0]}`, `Max:     ${sorted[sorted.length - 1]}`, `Std dev: ${sd}`].join('\n');
    },
  },
  {
    name: 'Convert base', category: AL, inputType: 'string', outputType: 'string', tags: ['radix', 'hex to decimal'],
    description: 'Converts whitespace-separated integers between bases (2–36). Arbitrary precision.',
    args: [{ name: 'Input base', type: 'number', value: 10, min: 2, max: 36 }, { name: 'Output base', type: 'number', value: 16, min: 2, max: 36 }],
    run: (s: string, [from, to]) => s.split(/\s+/).filter(Boolean).map((t) => {
      const neg = t.startsWith('-'); const digits = t.replace(/^-|^0x/i, '').toLowerCase();
      let v = 0n; const B = BigInt(from);
      for (const ch of digits) { const d = parseInt(ch, 36); if (Number.isNaN(d) || d >= from) throw new Error(`'${t}' is not a base-${from} number`); v = v * B + BigInt(d); }
      return (neg ? '-' : '') + v.toString(to);
    }).join(' '),
  },

  // ---------- Utils ----------
  {
    name: 'Generate UUID', category: UT, inputType: 'string', outputType: 'string', tags: ['guid', 'random'],
    description: 'Generates random (v4) UUIDs. Ignores input.', args: [{ name: 'Count', type: 'number', value: 1, min: 1, max: 10000 }],
    run: (_s: string, [n]) => Array.from({ length: n }, () => crypto.randomUUID()).join('\n'),
  },
  {
    name: 'Random bytes', category: UT, inputType: 'string', outputType: 'string', tags: ['prng', 'csprng', 'key', 'iv'],
    description: 'Generates cryptographically secure random bytes (e.g. for keys and IVs). Ignores input.',
    args: [{ name: 'Number of bytes', type: 'number', value: 32, min: 1, max: 65536 }, { name: 'Output', type: 'option', value: 'Hex', options: ['Hex', 'Base64', 'Integer list'] }],
    run: (_s: string, [n, out]) => {
      const b = crypto.getRandomValues(new Uint8Array(n));
      return out === 'Base64' ? toBase64(b) : out === 'Integer list' ? b.join(' ') : toHex(b);
    },
  },
  {
    name: 'Generate password', category: UT, inputType: 'string', outputType: 'string', tags: ['random'],
    description: 'Generates strong random passwords with a CSPRNG. Ignores input.',
    args: [
      { name: 'Length', type: 'number', value: 20, min: 4, max: 512 }, { name: 'Count', type: 'number', value: 5, min: 1, max: 1000 },
      { name: 'Symbols', type: 'boolean', value: true }, { name: 'Avoid ambiguous (0O1lI)', type: 'boolean', value: true },
    ],
    run: (_s: string, [len, count, sym, amb]) => {
      let pool = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789' + (sym ? '!@#$%^&*()-_=+[]{};:,.?/' : '');
      if (amb) pool = pool.replace(/[0O1lI]/g, '');
      const limit = 256 - (256 % pool.length);
      return Array.from({ length: count }, () => {
        let p = '';
        while (p.length < len) for (const r of crypto.getRandomValues(new Uint8Array(len * 2))) if (r < limit && p.length < len) p += pool[r % pool.length];
        return p;
      }).join('\n');
    },
  },
  { name: 'Comment', category: FL, flow: 'comment', inputType: 'string', outputType: 'string', description: 'Adds a note to the recipe. Does nothing to the data.', args: [{ name: 'Comment', type: 'text', value: '' }] },
  {
    name: 'Fork', category: FL, flow: 'fork', inputType: 'string', outputType: 'string', tags: ['map', 'each line'],
    description: 'Splits the input and runs the following steps on each piece separately (until Merge).',
    args: [
      { name: 'Split delimiter', type: 'string', value: '\\n' }, { name: 'Merge delimiter', type: 'string', value: '\\n' },
      { name: 'Ignore errors', type: 'boolean', value: false },
    ],
  },
  { name: 'Merge', category: FL, flow: 'merge', inputType: 'string', outputType: 'string', description: 'Ends a Fork: joins the pieces back together.', args: [] },
];

function countBytes(b: Uint8Array) { const f = new Array(256).fill(0); for (let i = 0; i < b.length; i++) f[b[i]]++; return f; }
function freqReport(f: number[], total: number, zeros: boolean): string {
  const max = Math.max(...f, 1);
  const lines = [`Total bytes: ${total}`, `Distinct bytes: ${f.filter(Boolean).length}`, '', 'Byte   Char  Count        %       '];
  for (let i = 0; i < 256; i++) {
    if (!f[i] && !zeros) continue;
    const ch = i >= 32 && i < 127 ? String.fromCharCode(i) : '·';
    lines.push(`0x${i.toString(16).padStart(2, '0')}   ${ch}     ${String(f[i]).padEnd(12)} ${((f[i] / (total || 1)) * 100).toFixed(2).padStart(6)}  ${'▇'.repeat(Math.ceil((f[i] / max) * 30))}`);
  }
  return lines.join('\n');
}
