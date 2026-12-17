import type { OpDef, ArgDef } from '../engine/types';

const C = 'Extractors';

const COMMON: ArgDef[] = [
  { name: 'Display total', type: 'boolean', value: false },
  { name: 'Sort', type: 'boolean', value: false },
  { name: 'Unique', type: 'boolean', value: false },
];

function listResults(matches: string[], [total, sort, uniq]: any[]): string {
  let r = matches;
  if (uniq) r = [...new Set(r)];
  if (sort) r = [...r].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return (total ? `Total found: ${r.length}\n\n` : '') + r.join('\n');
}

function extractor(name: string, description: string, re: RegExp, extra: ArgDef[] = [], filter?: (m: string, a: any[]) => boolean, tags: string[] = []): OpDef {
  return {
    name, category: C, description, inputType: 'string', outputType: 'string', tags: ['ioc', ...tags],
    args: [...extra, ...COMMON],
    run: (s: string, args) => {
      const out: string[] = [];
      for (const m of s.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'))) {
        if (!filter || filter(m[0], args)) out.push(m[0]);
      }
      return listResults(out, args.slice(extra.length));
    },
  };
}

const IPV4 = /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])/;
const IPV6 = /(?<![:\w])(?:(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}|(?:[0-9a-f]{1,4}:){1,7}:|(?:[0-9a-f]{1,4}:){1,6}:[0-9a-f]{1,4}|(?:[0-9a-f]{1,4}:){1,5}(?::[0-9a-f]{1,4}){1,2}|(?:[0-9a-f]{1,4}:){1,4}(?::[0-9a-f]{1,4}){1,3}|(?:[0-9a-f]{1,4}:){1,3}(?::[0-9a-f]{1,4}){1,4}|(?:[0-9a-f]{1,4}:){1,2}(?::[0-9a-f]{1,4}){1,5}|[0-9a-f]{1,4}:(?::[0-9a-f]{1,4}){1,6}|:(?::[0-9a-f]{1,4}){1,7})(?![:\w])/i;

const isPrivate4 = (ip: string) => /^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|22[4-9]\.|2[3-5]\d\.)/.test(ip);

const STR_RANGES: Record<string, RegExp> = {
  'Alphanumeric + punctuation (A)': /[\x20-\x7e]/,
  'All printable chars (U)': /[\x20-\x7e\t]/,
};

export const extractorOps: OpDef[] = [
  {
    name: 'Extract IP addresses', category: C, inputType: 'string', outputType: 'string', tags: ['ioc', 'ipv4', 'ipv6'],
    description: 'Finds IPv4 and/or IPv6 addresses.',
    args: [
      { name: 'IPv4', type: 'boolean', value: true }, { name: 'IPv6', type: 'boolean', value: false },
      { name: 'Remove private / reserved IPv4', type: 'boolean', value: false }, ...COMMON,
    ],
    run: (s: string, [v4, v6, rmLocal, ...rest]) => {
      const out: string[] = [];
      if (v4) for (const m of s.matchAll(new RegExp(IPV4.source, 'g'))) if (!rmLocal || !isPrivate4(m[0])) out.push(m[0]);
      if (v6) for (const m of s.matchAll(new RegExp(IPV6.source, 'gi'))) if (m[0].includes(':') && m[0].length > 2) out.push(m[0]);
      return listResults(out, rest);
    },
  },
  extractor('Extract email addresses', 'Finds email addresses.', /[a-z0-9._%+-]+@(?:[a-z0-9-]+\.)+[a-z]{2,}/i),
  extractor('Extract URLs', 'Finds http(s)/ftp URLs.', /\b(?:https?|ftp|hxxps?):\/\/[^\s"'<>`]+[^\s"'<>`.,;:)\]]/i, [], undefined, ['links']),
  extractor('Extract domains', 'Finds fully qualified domain names.', /\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63})\b/i, [], (m) => !/^\d+(\.\d+)+$/.test(m), ['fqdn', 'hostname']),
  extractor('Extract MAC addresses', 'Finds MAC addresses (colon or dash separated).', /\b[0-9a-f]{2}(?:([:-])[0-9a-f]{2})(?:\1[0-9a-f]{2}){4}\b/i),
  extractor('Extract file paths', 'Finds Windows and Unix file paths.', /(?:[a-z]:\\(?:[^\\\s/:*?"<>|]+\\)*[^\\\s/:*?"<>|]*|(?<![\w.])\/(?:[\w.-]+\/)+[\w.-]+)/i),
  {
    name: 'Extract hashes', category: C, inputType: 'string', outputType: 'string', tags: ['ioc', 'md5', 'sha256'],
    description: 'Finds hex strings of common hash lengths (MD5, SHA-1, SHA-256, SHA-512).',
    args: [
      { name: 'MD5 (32)', type: 'boolean', value: true }, { name: 'SHA-1 (40)', type: 'boolean', value: true },
      { name: 'SHA-256 (64)', type: 'boolean', value: true }, { name: 'SHA-512 (128)', type: 'boolean', value: true }, ...COMMON,
    ],
    run: (s: string, [a, b, c, d, ...rest]) => {
      const lens = new Set([a && 32, b && 40, c && 64, d && 128].filter(Boolean));
      const out = [...s.matchAll(/\b[a-f0-9]{32,128}\b/gi)].map((m) => m[0]).filter((m) => lens.has(m.length));
      return listResults(out, rest);
    },
  },
  extractor('Extract CVE IDs', 'Finds CVE identifiers like CVE-2024-3400.', /\bCVE-\d{4}-\d{4,7}\b/i, [], undefined, ['vulnerability']),
  extractor('Extract Bitcoin addresses', 'Finds Bitcoin addresses (legacy and bech32).', /\b(?:bc1[ac-hj-np-z02-9]{11,71}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})\b/, [], undefined, ['crypto', 'wallet']),
  {
    name: 'Strings', category: 'Forensics', inputType: 'bytes', outputType: 'string', tags: ['printable', 'binary'],
    description: 'Extracts printable strings from binary data (like the Unix strings tool), including UTF-16LE.',
    args: [
      { name: 'Encoding', type: 'option', value: 'Single byte', options: ['Single byte', '16-bit littleendian', 'All'] },
      { name: 'Minimum length', type: 'number', value: 4, min: 1 },
      { name: 'Match', type: 'option', value: 'All printable chars (U)', options: Object.keys(STR_RANGES) },
      { name: 'Show offsets', type: 'boolean', value: false },
      ...COMMON,
    ],
    run: (b: Uint8Array, [encd, min, match, offsets, ...rest]) => {
      const re = STR_RANGES[match];
      const ok = (c: number) => c < 128 && re.test(String.fromCharCode(c));
      const okTable = new Uint8Array(256);
      for (let i = 0; i < 128; i++) okTable[i] = ok(i) ? 1 : 0;
      const out: string[] = [];
      const emit = (start: number, chars: number[]) => {
        if (chars.length >= min) out.push((offsets ? start.toString(16).padStart(8, '0') + '  ' : '') + String.fromCharCode(...chars));
      };
      if (encd !== '16-bit littleendian') {
        let start = 0, cur: number[] = [];
        for (let i = 0; i < b.length; i++) {
          if (okTable[b[i]]) { if (!cur.length) start = i; cur.push(b[i]); if (cur.length > 4096) { emit(start, cur); cur = []; } }
          else { emit(start, cur); cur = []; }
        }
        emit(start, cur);
      }
      if (encd !== 'Single byte') {
        for (const phase of [0, 1]) {
          let start = 0, cur: number[] = [];
          for (let i = phase; i + 1 < b.length; i += 2) {
            if (okTable[b[i]] && b[i + 1] === 0) { if (!cur.length) start = i; cur.push(b[i]); }
            else { emit(start, cur); cur = []; }
          }
          emit(start, cur);
        }
      }
      return listResults(out, rest);
    },
  },
];
