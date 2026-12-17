import type { OpDef } from '../engine/types';
import { charDelim, unescapeString, escapeRegex } from '../engine/util';

const C = 'Text';
const LINE_DELIMS = ['Line feed', 'CRLF', 'Space', 'Comma', 'Semi-colon', 'Colon', 'Tab', 'Nothing (separate chars)'];
const DELIM = (value = 'Line feed') => ({ name: 'Delimiter', type: 'option' as const, value, options: LINE_DELIMS });

function split(s: string, d: string): string[] {
  const dl = charDelim(d);
  if (dl === '') return Array.from(s);
  if (dl === '\n') return s.split(/\r?\n/);
  return s.split(dl);
}

function buildRegex(pattern: string, mode: string, flags: string): RegExp {
  if (mode === 'Simple string') return new RegExp(escapeRegex(pattern), flags);
  if (mode === 'Extended (\\n, \\t, \\x...)') return new RegExp(escapeRegex(unescapeString(pattern)), flags);
  return new RegExp(pattern, flags);
}

const words = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean);

export const textOps: OpDef[] = [
  {
    name: 'To Upper case', category: C, inputType: 'string', outputType: 'string', description: 'Converts text to upper case.',
    args: [{ name: 'Scope', type: 'option', value: 'All', options: ['All', 'Word', 'Sentence', 'Paragraph'] }],
    run: (s: string, [scope]) => {
      if (scope === 'Word') return s.replace(/(^|\s)(\S)/g, (_m, a, b) => a + b.toUpperCase());
      if (scope === 'Sentence') return s.replace(/(^\s*|[.!?]\s+)([a-z])/g, (_m, a, b) => a + b.toUpperCase());
      if (scope === 'Paragraph') return s.replace(/(^\s*|\n\s*)([a-z])/g, (_m, a, b) => a + b.toUpperCase());
      return s.toUpperCase();
    },
  },
  { name: 'To Lower case', category: C, inputType: 'string', outputType: 'string', description: 'Converts text to lower case.', args: [], run: (s: string) => s.toLowerCase() },
  {
    name: 'Change case style', category: C, inputType: 'string', outputType: 'string', tags: ['snake', 'camel', 'kebab'],
    description: 'Converts each line to camelCase, snake_case, kebab-case, PascalCase or CONSTANT_CASE.',
    args: [{ name: 'Style', type: 'option', value: 'snake_case', options: ['camelCase', 'PascalCase', 'snake_case', 'kebab-case', 'CONSTANT_CASE', 'Title Case'] }],
    run: (s: string, [style]) => s.split('\n').map((line) => {
      const w = words(line);
      const cap = (x: string) => x[0].toUpperCase() + x.slice(1).toLowerCase();
      switch (style) {
        case 'camelCase': return w.map((x, i) => (i ? cap(x) : x.toLowerCase())).join('');
        case 'PascalCase': return w.map(cap).join('');
        case 'kebab-case': return w.map((x) => x.toLowerCase()).join('-');
        case 'CONSTANT_CASE': return w.map((x) => x.toUpperCase()).join('_');
        case 'Title Case': return w.map(cap).join(' ');
        default: return w.map((x) => x.toLowerCase()).join('_');
      }
    }).join('\n'),
  },
  {
    name: 'Reverse', category: C, inputType: 'string', outputType: 'string', description: 'Reverses the input by character or line.',
    args: [{ name: 'By', type: 'option', value: 'Character', options: ['Character', 'Line', 'Word'] }],
    run: (s: string, [by]) => (by === 'Line' ? s.split(/\r?\n/).reverse().join('\n') : by === 'Word' ? s.split(/(\s+)/).reverse().join('') : Array.from(s).reverse().join('')),
  },
  {
    name: 'Sort', category: C, inputType: 'string', outputType: 'string', description: 'Sorts items split by a delimiter.',
    args: [DELIM(), { name: 'Reverse', type: 'boolean', value: false },
      { name: 'Order', type: 'option', value: 'Alphabetical (case sensitive)', options: ['Alphabetical (case sensitive)', 'Alphabetical (case insensitive)', 'Natural', 'Numeric', 'Length', 'IP address'] }],
    run: (s: string, [d, rev, order]) => {
      const items = split(s, d);
      const ipKey = (x: string) => x.split('.').map((n) => n.padStart(3, '0')).join('.');
      const cmp: Record<string, (a: string, b: string) => number> = {
        'Alphabetical (case sensitive)': (a, b) => (a < b ? -1 : a > b ? 1 : 0),
        'Alphabetical (case insensitive)': (a, b) => a.toLowerCase().localeCompare(b.toLowerCase()),
        'Natural': (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }),
        'Numeric': (a, b) => parseFloat(a) - parseFloat(b),
        'Length': (a, b) => a.length - b.length,
        'IP address': (a, b) => (ipKey(a) < ipKey(b) ? -1 : 1),
      };
      items.sort(cmp[order]);
      if (rev) items.reverse();
      return items.join(charDelim(d) === '\n' ? '\n' : charDelim(d));
    },
  },
  {
    name: 'Unique', category: C, inputType: 'string', outputType: 'string', tags: ['dedupe', 'uniq'], description: 'Removes duplicate items.',
    args: [DELIM(), { name: 'Display count', type: 'boolean', value: false }, { name: 'Sort by count', type: 'boolean', value: false }],
    run: (s: string, [d, count, byCount]) => {
      const m = new Map<string, number>();
      for (const it of split(s, d)) m.set(it, (m.get(it) ?? 0) + 1);
      let entries = [...m.entries()];
      if (byCount) entries.sort((a, b) => b[1] - a[1]);
      const dl = charDelim(d) === '' ? '\n' : charDelim(d);
      return entries.map(([k, v]) => (count ? `${String(v).padStart(6)} ${k}` : k)).join(count ? '\n' : dl);
    },
  },
  {
    name: 'Remove whitespace', category: C, inputType: 'string', outputType: 'string', description: 'Strips chosen whitespace characters.',
    args: [
      { name: 'Spaces', type: 'boolean', value: true }, { name: 'Carriage returns (\\r)', type: 'boolean', value: true },
      { name: 'Line feeds (\\n)', type: 'boolean', value: true }, { name: 'Tabs', type: 'boolean', value: true },
      { name: 'Form feeds (\\f)', type: 'boolean', value: true }, { name: 'Full stops', type: 'boolean', value: false },
    ],
    run: (s: string, [sp, cr, lf, tab, ff, dot]) => {
      const chars = (sp ? ' ' : '') + (cr ? '\\r' : '') + (lf ? '\\n' : '') + (tab ? '\\t' : '') + (ff ? '\\f' : '') + (dot ? '.' : '');
      return chars ? s.replace(new RegExp(`[${chars.replace('.', '\\.')}]`, 'g'), '') : s;
    },
  },
  {
    name: 'Trim lines', category: C, inputType: 'string', outputType: 'string', tags: ['strip'], description: 'Trims whitespace from each line and optionally drops empty lines.',
    args: [{ name: 'Drop empty lines', type: 'boolean', value: true }],
    run: (s: string, [drop]) => s.split(/\r?\n/).map((l) => l.trim()).filter((l) => !drop || l).join('\n'),
  },
  {
    name: 'Remove null bytes', category: C, inputType: 'bytes', outputType: 'bytes', description: 'Removes all 0x00 bytes.', args: [],
    run: (b: Uint8Array) => b.filter((c) => c !== 0),
  },
  {
    name: 'Find / Replace', category: C, inputType: 'string', outputType: 'string', tags: ['sed', 'substitute'],
    description: 'Replaces matches of a regex or string. Use $1… for capture groups.',
    args: [
      { name: 'Find', type: 'string', value: '' },
      { name: 'Mode', type: 'option', value: 'Regex', options: ['Regex', 'Simple string', 'Extended (\\n, \\t, \\x...)'] },
      { name: 'Replace', type: 'string', value: '' },
      { name: 'Global', type: 'boolean', value: true }, { name: 'Case insensitive', type: 'boolean', value: false },
      { name: 'Multiline (^ $ per line)', type: 'boolean', value: true }, { name: 'Dot matches all', type: 'boolean', value: false },
    ],
    run: (s: string, [find, mode, rep, g, i, m, dotAll]) => {
      if (!find) return s;
      const re = buildRegex(find, mode, (g ? 'g' : '') + (i ? 'i' : '') + (m ? 'm' : '') + (dotAll ? 's' : '') + 'u');
      return s.replace(re, mode === 'Regex' ? unescapeString(rep) : unescapeString(rep).replace(/\$/g, '$$$$'));
    },
  },
  {
    name: 'Regular expression', category: C, inputType: 'string', outputType: 'string', tags: ['regex', 'grep', 'match'],
    description: 'Runs a regex over the input and lists matches or capture groups.',
    args: [
      { name: 'Regex', type: 'string', value: '' },
      { name: 'Case insensitive', type: 'boolean', value: true },
      { name: 'Multiline', type: 'boolean', value: true },
      { name: 'Dot matches all', type: 'boolean', value: false },
      { name: 'Output format', type: 'option', value: 'List matches', options: ['List matches', 'List capture groups', 'List matches with capture groups', 'Count matches'] },
    ],
    run: (s: string, [pattern, i, m, dotAll, fmt]) => {
      if (!pattern) return s;
      const re = new RegExp(pattern, 'g' + (i ? 'i' : '') + (m ? 'm' : '') + (dotAll ? 's' : '') + 'u');
      const out: string[] = [];
      let n = 0;
      for (const match of s.matchAll(re)) {
        n++;
        if (fmt === 'Count matches') continue;
        if (fmt === 'List matches') out.push(match[0]);
        else if (fmt === 'List capture groups') out.push(match.slice(1).join('\t'));
        else out.push(`${match[0]}\n${match.slice(1).map((g, k) => `  ${k + 1}: ${g ?? ''}`).join('\n')}`);
        if (n > 1_000_000) break;
      }
      return fmt === 'Count matches' ? String(n) : out.join('\n');
    },
  },
  {
    name: 'Filter', category: C, inputType: 'string', outputType: 'string', tags: ['grep'], description: 'Keeps (or drops) items matching a regex.',
    args: [DELIM(), { name: 'Regex', type: 'string', value: '' }, { name: 'Invert condition', type: 'boolean', value: false }],
    run: (s: string, [d, pattern, inv]) => {
      const re = new RegExp(pattern || '.*', 'u');
      const dl = charDelim(d) === '' ? '' : charDelim(d);
      return split(s, d).filter((x) => re.test(x) !== inv).join(dl === '\r\n' ? '\r\n' : dl);
    },
  },
  {
    name: 'Head', category: C, inputType: 'string', outputType: 'string', description: 'Keeps the first N items (negative N = all but the last N).',
    args: [DELIM(), { name: 'Number', type: 'number', value: 10 }],
    run: (s: string, [d, n]) => split(s, d).slice(0, n).join(charDelim(d)),
  },
  {
    name: 'Tail', category: C, inputType: 'string', outputType: 'string', description: 'Keeps the last N items (negative N = skip the first N).',
    args: [DELIM(), { name: 'Number', type: 'number', value: 10 }],
    run: (s: string, [d, n]) => { const a = split(s, d); return (n < 0 ? a.slice(-n) : a.slice(-n || a.length)).join(charDelim(d)); },
  },
  {
    name: 'Count occurrences', category: C, inputType: 'string', outputType: 'string', description: 'Counts occurrences of a string or regex.',
    args: [{ name: 'Search', type: 'string', value: '' }, { name: 'Regex', type: 'boolean', value: false }],
    run: (s: string, [q, isRe]) => (q ? String((s.match(new RegExp(isRe ? q : escapeRegex(q), 'gu')) || []).length) : '0'),
  },
  {
    name: 'Split', category: C, inputType: 'string', outputType: 'string', description: 'Splits on one delimiter and joins with another.',
    args: [{ name: 'Split delimiter', type: 'string', value: ',' }, { name: 'Join delimiter', type: 'string', value: '\\n' }],
    run: (s: string, [a, b]) => s.split(unescapeString(a)).join(unescapeString(b)),
  },
  {
    name: 'Add line numbers', category: C, inputType: 'string', outputType: 'string', description: 'Prefixes each line with its number.',
    args: [{ name: 'Start at', type: 'number', value: 1 }],
    run: (s: string, [start]) => { const l = s.split('\n'); const w = String(l.length + start).length; return l.map((x, i) => `${String(i + start).padStart(w)} ${x}`).join('\n'); },
  },
  {
    name: 'Remove line numbers', category: C, inputType: 'string', outputType: 'string', description: 'Strips leading line numbers.', args: [],
    run: (s: string) => s.replace(/^\s*\d+[\s:.)|-]?\s?/gm, ''),
  },
  {
    name: 'Pad lines', category: C, inputType: 'string', outputType: 'string', description: 'Pads each line to a fixed width.',
    args: [{ name: 'Position', type: 'option', value: 'Start', options: ['Start', 'End'] }, { name: 'Length', type: 'number', value: 5 }, { name: 'Character', type: 'string', value: ' ' }],
    run: (s: string, [pos, len, ch]) => s.split('\n').map((l) => (pos === 'Start' ? l.padStart(len, ch || ' ') : l.padEnd(len, ch || ' '))).join('\n'),
  },
  {
    name: 'Take bytes', category: C, inputType: 'bytes', outputType: 'bytes', tags: ['slice', 'substring'], description: 'Keeps a slice of bytes.',
    args: [{ name: 'Start', type: 'number', value: 0 }, { name: 'Length', type: 'number', value: 5 }],
    run: (b: Uint8Array, [start, len]) => b.slice(start, start + len),
  },
  {
    name: 'Drop bytes', category: C, inputType: 'bytes', outputType: 'bytes', tags: ['slice', 'remove'], description: 'Removes a slice of bytes.',
    args: [{ name: 'Start', type: 'number', value: 0 }, { name: 'Length', type: 'number', value: 5 }],
    run: (b: Uint8Array, [start, len]) => { const out = new Uint8Array(Math.max(0, b.length - Math.min(len, Math.max(0, b.length - start)))); out.set(b.subarray(0, start)); out.set(b.subarray(start + len), Math.min(start, b.length)); return out; },
  },
  {
    name: 'Escape string', category: C, inputType: 'string', outputType: 'string', description: 'Escapes special characters with backslashes.',
    args: [{ name: 'Quote', type: 'option', value: 'Single', options: ['Single', 'Double', 'Backtick'] }, { name: 'Escape non-ASCII', type: 'boolean', value: false }],
    run: (s: string, [q, na]) => {
      const qc = q === 'Double' ? '"' : q === 'Backtick' ? '`' : "'";
      let out = '';
      for (const ch of s) {
        const c = ch.codePointAt(0)!;
        if (ch === '\\') out += '\\\\';
        else if (ch === qc) out += '\\' + qc;
        else if (ch === '\n') out += '\\n'; else if (ch === '\r') out += '\\r'; else if (ch === '\t') out += '\\t';
        else if (c < 32 || c === 127) out += '\\x' + c.toString(16).padStart(2, '0');
        else if (na && c > 127) out += c > 0xffff ? `\\u{${c.toString(16)}}` : '\\u' + c.toString(16).padStart(4, '0');
        else out += ch;
      }
      return out;
    },
  },
  { name: 'Unescape string', category: C, inputType: 'string', outputType: 'string', description: 'Interprets backslash escapes (\\n, \\x41, \\u0041…).', args: [], run: (s: string) => unescapeString(s) },
  {
    name: 'Text statistics', category: C, inputType: 'string', outputType: 'string', tags: ['count', 'wc', 'words', 'lines'],
    description: 'Counts characters, bytes, words and lines.', args: [],
    run: (s: string) => {
      const bytes = new TextEncoder().encode(s).length;
      return [`Characters: ${Array.from(s).length}`, `Bytes (UTF-8): ${bytes}`, `Words: ${(s.match(/\S+/g) || []).length}`,
        `Lines: ${s ? s.split(/\r?\n/).length : 0}`, `Non-empty lines: ${s.split(/\r?\n/).filter((l) => l.trim()).length}`].join('\n');
    },
  },
];
