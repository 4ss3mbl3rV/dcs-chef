import type { OpDef } from '../engine/types';
import {
  toHex, latin1Decode, latin1Encode, utf8Encode, utf8Decode, charDelim, DELIMS,
} from '../engine/util';

const C = 'Data format';

const B64_ALPHABETS = [
  'A-Za-z0-9+/=',
  'A-Za-z0-9-_',
  'A-Za-z0-9-_=',
  './0-9A-Za-z=',
  'A-Za-z0-9+\\-=',
  'A-Za-z0-9+,=',
];

function expandAlphabet(a: string): string {
  // Expand ranges like A-Z, while treating "\-" as a literal dash.
  let out = '';
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '\\' && i + 1 < a.length) { out += a[++i]; continue; }
    if (a[i + 1] === '-' && i + 2 < a.length && a[i + 2] !== '\\') {
      const s = a.charCodeAt(i), e = a.charCodeAt(i + 2);
      if (e >= s) { for (let c = s; c <= e; c++) out += String.fromCharCode(c); i += 2; continue; }
    }
    out += a[i];
  }
  return out;
}

function base64Encode(b: Uint8Array, alphabet: string): string {
  const std = btoa(latin1Decode(b));
  const al = expandAlphabet(alphabet);
  if (al === 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=') return std;
  const stdA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
  const map = new Map<string, string>();
  for (let i = 0; i < 65; i++) map.set(stdA[i], al[i] ?? '');
  let out = '';
  for (const ch of std) out += map.get(ch) ?? '';
  return out;
}

function base64Decode(s: string, alphabet: string, removeNonAlpha: boolean): Uint8Array {
  const al = expandAlphabet(alphabet);
  const stdA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
  const map = new Map<string, string>();
  for (let i = 0; i < al.length; i++) map.set(al[i], stdA[i]);
  let t = '';
  for (const ch of s) {
    const m = map.get(ch);
    if (m !== undefined) t += m;
    else if (!removeNonAlpha && !/\s/.test(ch)) throw new Error(`Invalid Base64 character '${ch}'`);
  }
  t = t.replace(/=+$/, '');
  if (t.length % 4 === 1) throw new Error('Invalid Base64 length');
  while (t.length % 4) t += '=';
  return latin1Encode(atob(t));
}

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const B58 = {
  'Bitcoin': '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz',
  'Ripple': 'rpshnaf39wBUDNEGHJKLM4PQRST7VWXYZ2bcdeCg65jkm8oFqi1tuvAxyz',
};

function bigBaseEncode(bytes: Uint8Array, alphabet: string): string {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  const digits: number[] = [];
  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % alphabet.length;
      carry = (carry / alphabet.length) | 0;
    }
    while (carry) { digits.push(carry % alphabet.length); carry = (carry / alphabet.length) | 0; }
  }
  return alphabet[0].repeat(zeros) + digits.reverse().map((d) => alphabet[d]).join('');
}

function bigBaseDecode(s: string, alphabet: string): Uint8Array {
  s = s.replace(/\s/g, '');
  let zeros = 0;
  while (zeros < s.length && s[zeros] === alphabet[0]) zeros++;
  const bytes: number[] = [];
  for (let i = zeros; i < s.length; i++) {
    let carry = alphabet.indexOf(s[i]);
    if (carry < 0) throw new Error(`Invalid character '${s[i]}' at position ${i}`);
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * alphabet.length;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry) { bytes.push(carry & 0xff); carry >>= 8; }
  }
  return Uint8Array.from([...new Array(zeros).fill(0), ...bytes.reverse()]);
}

const HEX_DELIMS = ['Space', 'Percent', 'Comma', 'Semi-colon', 'Colon', 'Line feed', 'CRLF', '0x', '0x with comma', '\\x', 'None'];
const NUM_DELIMS = ['Space', 'Comma', 'Semi-colon', 'Colon', 'Line feed', 'CRLF', 'None'];

function hexDelim(name: string): { pre: string; sep: string } {
  switch (name) {
    case 'Percent': return { pre: '%', sep: '' };
    case '0x': return { pre: '0x', sep: '' };
    case '0x with comma': return { pre: '0x', sep: ',' };
    case '\\x': return { pre: '\\x', sep: '' };
    case 'None': return { pre: '', sep: '' };
    default: return { pre: '', sep: charDelim(name) };
  }
}

function numberList(bytes: Uint8Array, radix: number, delim: string, pad: number): string {
  const d = charDelim(delim);
  const parts = new Array<string>(bytes.length);
  for (let i = 0; i < bytes.length; i++) parts[i] = bytes[i].toString(radix).padStart(pad, '0');
  return parts.join(d);
}

function parseNumberList(s: string, radix: number, delim: string): Uint8Array {
  const d = charDelim(delim);
  const tokens = (d ? s.split(d) : s.split(/\s+/)).map((t) => t.trim()).filter(Boolean);
  const out = new Uint8Array(tokens.length);
  for (let i = 0; i < tokens.length; i++) {
    const v = parseInt(tokens[i], radix);
    if (Number.isNaN(v)) throw new Error(`Invalid value '${tokens[i]}'`);
    out[i] = v;
  }
  return out;
}

// Ascii85 / Z85
const Z85 = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ.-:+=^!/*?&<>()[]{}@%$#';
function a85Encode(b: Uint8Array, z85: boolean): string {
  let out = '';
  for (let i = 0; i < b.length; i += 4) {
    const chunk = [b[i], b[i + 1] ?? 0, b[i + 2] ?? 0, b[i + 3] ?? 0];
    const pad = Math.max(0, i + 4 - b.length);
    let v = ((chunk[0] << 24) | (chunk[1] << 16) | (chunk[2] << 8) | chunk[3]) >>> 0;
    if (!z85 && v === 0 && pad === 0) { out += 'z'; continue; }
    const digits = new Array(5);
    for (let j = 4; j >= 0; j--) { digits[j] = v % 85; v = Math.floor(v / 85); }
    out += digits.slice(0, 5 - pad).map((d) => (z85 ? Z85[d] : String.fromCharCode(d + 33))).join('');
  }
  return z85 ? out : `<~${out}~>`;
}
function a85Decode(s: string, z85: boolean): Uint8Array {
  s = s.replace(/\s/g, '');
  if (!z85) s = s.replace(/^<~/, '').replace(/~>$/, '').replace(/z/g, '!!!!!');
  const out: number[] = [];
  for (let i = 0; i < s.length; i += 5) {
    const grp = s.slice(i, i + 5);
    const pad = 5 - grp.length;
    let v = 0;
    for (let j = 0; j < 5; j++) {
      const ch = grp[j];
      const d = ch === undefined ? 84 : z85 ? Z85.indexOf(ch) : ch.charCodeAt(0) - 33;
      if (d < 0 || d > 84) throw new Error(`Invalid Base85 character '${ch}'`);
      v = v * 85 + d;
    }
    const bytes = [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
    out.push(...bytes.slice(0, 4 - pad));
  }
  return Uint8Array.from(out);
}

const HTML_NAMED: Record<string, string> = {
  '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot', "'": 'apos', ' ': 'nbsp', '©': 'copy', '®': 'reg',
  '™': 'trade', '€': 'euro', '£': 'pound', '¥': 'yen', '§': 'sect', '°': 'deg', '±': 'plusmn', '×': 'times', '÷': 'divide',
};
const HTML_REV = Object.fromEntries(Object.entries(HTML_NAMED).map(([k, v]) => [v, k]));

function utf16(s: string, le: boolean): Uint8Array {
  const out = new Uint8Array(s.length * 2);
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    out[i * 2 + (le ? 0 : 1)] = c & 0xff;
    out[i * 2 + (le ? 1 : 0)] = c >> 8;
  }
  return out;
}

const DECODE_ENCODINGS = ['UTF-8', 'UTF-16LE', 'UTF-16BE', 'ISO-8859-1 (Latin-1)', 'Windows-1252', 'Windows-874 (Thai)', 'ISO-8859-11', 'Shift_JIS', 'GBK', 'Big5', 'EUC-KR', 'KOI8-R', 'Windows-1251'];
const ENCODE_ENCODINGS = ['UTF-8', 'UTF-16LE', 'UTF-16BE', 'ISO-8859-1 (Latin-1)'];
const encLabel = (s: string) => s.replace(/ \(.*\)$/, '');

export const dataFormatOps: OpDef[] = [
  {
    name: 'To Base64', category: C, inputType: 'bytes', outputType: 'string',
    description: 'Encodes raw data into Base64 using the chosen alphabet.',
    args: [{ name: 'Alphabet', type: 'option', value: B64_ALPHABETS[0], options: B64_ALPHABETS }],
    run: (b: Uint8Array, [al]) => base64Encode(b, al),
  },
  {
    name: 'From Base64', category: C, inputType: 'string', outputType: 'bytes',
    description: 'Decodes Base64 back into raw data. Whitespace is ignored.',
    args: [
      { name: 'Alphabet', type: 'option', value: B64_ALPHABETS[0], options: B64_ALPHABETS },
      { name: 'Remove non-alphabet chars', type: 'boolean', value: true },
    ],
    run: (s: string, [al, rm]) => base64Decode(s, al, rm),
  },
  {
    name: 'To Base32', category: C, inputType: 'bytes', outputType: 'string',
    description: 'RFC 4648 Base32 encoding.',
    args: [],
    run: (b: Uint8Array) => {
      let bits = 0, val = 0, out = '';
      for (const byte of b) {
        val = (val << 8) | byte; bits += 8;
        while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; }
      }
      if (bits > 0) out += B32[(val << (5 - bits)) & 31];
      while (out.length % 8) out += '=';
      return out;
    },
  },
  {
    name: 'From Base32', category: C, inputType: 'string', outputType: 'bytes',
    description: 'Decodes RFC 4648 Base32.',
    args: [],
    run: (s: string) => {
      const clean = s.toUpperCase().replace(/[^A-Z2-7]/g, '');
      let bits = 0, val = 0; const out: number[] = [];
      for (const ch of clean) {
        val = (val << 5) | B32.indexOf(ch); bits += 5;
        if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
      }
      return Uint8Array.from(out);
    },
  },
  {
    name: 'To Base58', category: C, inputType: 'bytes', outputType: 'string',
    description: 'Base58 encoding (Bitcoin or Ripple alphabet).',
    args: [{ name: 'Alphabet', type: 'option', value: 'Bitcoin', options: Object.keys(B58) }],
    run: (b: Uint8Array, [al]) => bigBaseEncode(b, B58[al as keyof typeof B58]),
  },
  {
    name: 'From Base58', category: C, inputType: 'string', outputType: 'bytes',
    description: 'Decodes Base58.',
    args: [{ name: 'Alphabet', type: 'option', value: 'Bitcoin', options: Object.keys(B58) }],
    run: (s: string, [al]) => bigBaseDecode(s, B58[al as keyof typeof B58]),
  },
  {
    name: 'To Base85', category: C, inputType: 'bytes', outputType: 'string',
    description: 'Ascii85 (Adobe) or Z85 (ZeroMQ) encoding.',
    args: [{ name: 'Variant', type: 'option', value: 'Ascii85', options: ['Ascii85', 'Z85'] }],
    run: (b: Uint8Array, [v]) => a85Encode(b, v === 'Z85'),
  },
  {
    name: 'From Base85', category: C, inputType: 'string', outputType: 'bytes',
    description: 'Decodes Ascii85 or Z85.',
    args: [{ name: 'Variant', type: 'option', value: 'Ascii85', options: ['Ascii85', 'Z85'] }],
    run: (s: string, [v]) => a85Decode(s, v === 'Z85'),
  },
  {
    name: 'To Hex', category: C, inputType: 'bytes', outputType: 'string',
    description: 'Converts data to hexadecimal byte notation.',
    args: [
      { name: 'Delimiter', type: 'option', value: 'Space', options: HEX_DELIMS },
      { name: 'Bytes per line', type: 'number', value: 0, min: 0 },
    ],
    run: (b: Uint8Array, [delim, perLine]) => {
      const { pre, sep } = hexDelim(delim);
      const parts = new Array<string>(b.length);
      for (let i = 0; i < b.length; i++) parts[i] = pre + toHex(b.subarray(i, i + 1));
      if (!perLine) return parts.join(sep);
      const lines: string[] = [];
      for (let i = 0; i < parts.length; i += perLine) lines.push(parts.slice(i, i + perLine).join(sep));
      return lines.join('\n');
    },
  },
  {
    name: 'From Hex', category: C, inputType: 'string', outputType: 'bytes',
    description: 'Converts hexadecimal (any common delimiter, 0x / \\x / % prefixes) back to bytes.',
    args: [{ name: 'Delimiter', type: 'option', value: 'Auto', options: ['Auto', ...HEX_DELIMS] }],
    run: (s: string) => {
      const clean = s.replace(/0x|\\x|%|[^0-9a-fA-F]/g, '');
      if (clean.length % 2) throw new Error('Hex input has an odd number of digits');
      const out = new Uint8Array(clean.length / 2);
      for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.substr(i * 2, 2), 16);
      return out;
    },
  },
  {
    name: 'To Binary', category: C, inputType: 'bytes', outputType: 'string',
    description: 'Displays each byte as 8 binary digits.',
    args: [{ name: 'Delimiter', type: 'option', value: 'Space', options: NUM_DELIMS }],
    run: (b: Uint8Array, [d]) => numberList(b, 2, d, 8),
  },
  {
    name: 'From Binary', category: C, inputType: 'string', outputType: 'bytes',
    description: 'Converts a binary string back into bytes (8 bits per byte).',
    args: [{ name: 'Delimiter', type: 'option', value: 'Space', options: NUM_DELIMS }],
    run: (s: string) => {
      const bits = s.replace(/[^01]/g, '');
      const out = new Uint8Array(Math.floor(bits.length / 8));
      for (let i = 0; i < out.length; i++) out[i] = parseInt(bits.substr(i * 8, 8), 2);
      return out;
    },
  },
  {
    name: 'To Decimal', category: C, inputType: 'bytes', outputType: 'string',
    description: 'Displays bytes as decimal numbers.',
    args: [{ name: 'Delimiter', type: 'option', value: 'Space', options: NUM_DELIMS }],
    run: (b: Uint8Array, [d]) => numberList(b, 10, d, 0),
  },
  {
    name: 'From Decimal', category: C, inputType: 'string', outputType: 'bytes',
    description: 'Converts a list of decimal byte values into data.',
    args: [{ name: 'Delimiter', type: 'option', value: 'Space', options: NUM_DELIMS }],
    run: (s: string, [d]) => parseNumberList(s, 10, d === 'None' ? 'Space' : d),
  },
  {
    name: 'To Octal', category: C, inputType: 'bytes', outputType: 'string',
    description: 'Displays bytes as octal numbers.',
    args: [{ name: 'Delimiter', type: 'option', value: 'Space', options: NUM_DELIMS }],
    run: (b: Uint8Array, [d]) => numberList(b, 8, d, 0),
  },
  {
    name: 'From Octal', category: C, inputType: 'string', outputType: 'bytes',
    description: 'Converts octal byte values into data.',
    args: [{ name: 'Delimiter', type: 'option', value: 'Space', options: NUM_DELIMS }],
    run: (s: string, [d]) => parseNumberList(s, 8, d === 'None' ? 'Space' : d),
  },
  {
    name: 'To Charcode', category: C, inputType: 'string', outputType: 'string',
    description: 'Converts text to Unicode code points in the chosen base.',
    args: [
      { name: 'Delimiter', type: 'option', value: 'Space', options: NUM_DELIMS },
      { name: 'Base', type: 'number', value: 16, min: 2, max: 36 },
    ],
    run: (s: string, [d, base]) => Array.from(s).map((c) => c.codePointAt(0)!.toString(base)).join(charDelim(d)),
  },
  {
    name: 'From Charcode', category: C, inputType: 'string', outputType: 'string',
    description: 'Converts Unicode code points back into text.',
    args: [
      { name: 'Delimiter', type: 'option', value: 'Space', options: NUM_DELIMS },
      { name: 'Base', type: 'number', value: 16, min: 2, max: 36 },
    ],
    run: (s: string, [d, base]) => {
      const dl = charDelim(d);
      return (dl ? s.split(dl) : s.split(/\s+/)).map((t) => t.trim()).filter(Boolean)
        .map((t) => String.fromCodePoint(parseInt(t, base))).join('');
    },
  },
  {
    name: 'URL Encode', category: C, inputType: 'string', outputType: 'string', tags: ['percent'],
    description: 'Percent-encodes text for use in URLs.',
    args: [{ name: 'Encode all special chars', type: 'boolean', value: false }],
    run: (s: string, [all]) => (all
      ? encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())
      : encodeURI(s)),
  },
  {
    name: 'URL Decode', category: C, inputType: 'string', outputType: 'string', tags: ['percent'],
    description: 'Decodes percent-encoded text. "+" is treated as a space.',
    args: [],
    run: (s: string) => {
      const t = s.replace(/\+/g, ' ');
      try { return decodeURIComponent(t); } catch {
        return t.replace(/(%[0-9a-fA-F]{2})+/g, (m) => { try { return decodeURIComponent(m); } catch { return m; } });
      }
    },
  },
  {
    name: 'To HTML Entity', category: C, inputType: 'string', outputType: 'string',
    description: 'Converts characters to HTML entities.',
    args: [
      { name: 'Convert all characters', type: 'boolean', value: false },
      { name: 'Format', type: 'option', value: 'Named entities', options: ['Named entities', 'Numeric entities', 'Hex entities'] },
    ],
    run: (s: string, [all, fmt]) => Array.from(s).map((ch) => {
      const cp = ch.codePointAt(0)!;
      const special = /[&<>"']/.test(ch) || cp > 127;
      if (!all && !special) return ch;
      if (fmt === 'Named entities' && HTML_NAMED[ch]) return `&${HTML_NAMED[ch]};`;
      return fmt === 'Hex entities' ? `&#x${cp.toString(16)};` : `&#${cp};`;
    }).join(''),
  },
  {
    name: 'From HTML Entity', category: C, inputType: 'string', outputType: 'string',
    description: 'Decodes named, decimal and hex HTML entities.',
    args: [],
    run: (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
      return HTML_REV[e.toLowerCase()] ?? m;
    }),
  },
  {
    name: 'Escape Unicode Characters', category: C, inputType: 'string', outputType: 'string',
    description: 'Converts characters to escape sequences like \\u00e9.',
    args: [
      { name: 'Prefix', type: 'option', value: '\\u', options: ['\\u', '%u', 'U+'] },
      { name: 'Encode all chars', type: 'boolean', value: false },
      { name: 'Uppercase hex', type: 'boolean', value: true },
    ],
    run: (s: string, [prefix, all, upper]) => {
      let out = '';
      for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        if (!all && c < 128) { out += s[i]; continue; }
        let h = c.toString(16).padStart(4, '0');
        if (upper) h = h.toUpperCase();
        out += prefix + h;
      }
      return out;
    },
  },
  {
    name: 'Unescape Unicode Characters', category: C, inputType: 'string', outputType: 'string',
    description: 'Converts \\uXXXX, %uXXXX and U+XXXX sequences into characters.',
    args: [{ name: 'Prefix', type: 'option', value: '\\u', options: ['\\u', '%u', 'U+'] }],
    run: (s: string, [prefix]) => {
      const p = prefix.replace(/[\\+%]/g, (c: string) => '\\' + c);
      return s.replace(new RegExp(p + '([0-9a-fA-F]{4,6})', 'g'), (_m, h) => String.fromCodePoint(parseInt(h, 16)));
    },
  },
  {
    name: 'To Quoted Printable', category: C, inputType: 'bytes', outputType: 'string',
    description: 'MIME quoted-printable encoding (RFC 2045).',
    args: [],
    run: (b: Uint8Array) => {
      let line = '', out = '';
      for (let i = 0; i < b.length; i++) {
        const c = b[i];
        let t: string;
        if (c === 10) { out += line + '\r\n'; line = ''; continue; }
        if (c === 13 && b[i + 1] === 10) continue;
        if ((c >= 33 && c <= 126 && c !== 61) || c === 32 || c === 9) t = String.fromCharCode(c);
        else t = '=' + c.toString(16).toUpperCase().padStart(2, '0');
        if (line.length + t.length > 75) { out += line + '=\r\n'; line = ''; }
        line += t;
      }
      return out + line;
    },
  },
  {
    name: 'From Quoted Printable', category: C, inputType: 'string', outputType: 'bytes',
    description: 'Decodes MIME quoted-printable text.',
    args: [],
    run: (s: string) => {
      const t = s.replace(/=\r?\n/g, '');
      const out: number[] = [];
      for (let i = 0; i < t.length; i++) {
        if (t[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(t.substr(i + 1, 2))) { out.push(parseInt(t.substr(i + 1, 2), 16)); i += 2; }
        else out.push(...utf8Encode(t[i]));
      }
      return Uint8Array.from(out);
    },
  },
  {
    name: 'Encode text', category: C, inputType: 'string', outputType: 'bytes', tags: ['charset', 'utf16'],
    description: 'Encodes text into bytes using the chosen character encoding.',
    args: [{ name: 'Encoding', type: 'option', value: 'UTF-8', options: ENCODE_ENCODINGS }],
    run: (s: string, [e]) => {
      if (e === 'UTF-16LE') return utf16(s, true);
      if (e === 'UTF-16BE') return utf16(s, false);
      if (e.startsWith('ISO-8859-1')) return latin1Encode(s);
      return utf8Encode(s);
    },
  },
  {
    name: 'Decode text', category: C, inputType: 'bytes', outputType: 'string', tags: ['charset', 'utf16', 'thai'],
    description: 'Decodes bytes into text using the chosen character encoding.',
    args: [{ name: 'Encoding', type: 'option', value: 'UTF-8', options: DECODE_ENCODINGS }],
    run: (b: Uint8Array, [e]) => {
      if (e.startsWith('ISO-8859-1 ')) return latin1Decode(b);
      return new TextDecoder(encLabel(e)).decode(b);
    },
  },
  {
    name: 'To Hexdump', category: C, inputType: 'bytes', outputType: 'string',
    description: 'Classic hexdump view: offset, hex bytes and printable ASCII.',
    args: [
      { name: 'Width', type: 'number', value: 16, min: 1, max: 64 },
      { name: 'Upper case hex', type: 'boolean', value: false },
      { name: 'Include final length', type: 'boolean', value: false },
    ],
    run: (b: Uint8Array, [width, upper, final]) => {
      const w = Math.max(1, width | 0);
      const lines: string[] = [];
      for (let i = 0; i < b.length; i += w) {
        const row = b.subarray(i, i + w);
        let hex = toHex(row, ' ');
        if (upper) hex = hex.toUpperCase();
        let asc = '';
        for (const c of row) asc += c >= 32 && c < 127 ? String.fromCharCode(c) : '.';
        lines.push(`${i.toString(16).padStart(8, '0')}  ${hex.padEnd(w * 3 - 1, ' ')}  |${asc.padEnd(w, ' ')}|`);
      }
      if (final) lines.push(b.length.toString(16).padStart(8, '0'));
      return lines.join('\n');
    },
  },
  {
    name: 'From Hexdump', category: C, inputType: 'string', outputType: 'bytes',
    description: 'Parses hexdump output (xxd, hexdump -C, CyberChef) back into bytes.',
    args: [],
    run: (s: string) => {
      const out: number[] = [];
      for (const line of s.split(/\r?\n/)) {
        const m = line.match(/^\s*[0-9a-fA-F]+:?\s+((?:[0-9a-fA-F]{2}\s{1,2}){1,64}|(?:[0-9a-fA-F]{4}\s){1,32})/);
        if (!m) continue;
        const hex = m[1].replace(/\s/g, '');
        for (let i = 0; i + 1 < hex.length; i += 2) out.push(parseInt(hex.substr(i, 2), 16));
      }
      return Uint8Array.from(out);
    },
  },
  {
    name: 'Swap endianness', category: C, inputType: 'bytes', outputType: 'bytes',
    description: 'Reverses byte order within each word.',
    args: [{ name: 'Word length (bytes)', type: 'number', value: 4, min: 1 }],
    run: (b: Uint8Array, [wl]) => {
      const n = Math.max(1, wl | 0);
      const out = new Uint8Array(b.length);
      for (let i = 0; i < b.length; i += n) {
        const w = b.subarray(i, i + n);
        for (let j = 0; j < w.length; j++) out[i + j] = w[w.length - 1 - j];
      }
      return out;
    },
  },
  {
    name: 'JSON Beautify', category: C, inputType: 'string', outputType: 'string', tags: ['pretty', 'format'],
    description: 'Pretty-prints JSON.',
    args: [
      { name: 'Indent', type: 'option', value: '2 spaces', options: ['2 spaces', '4 spaces', 'Tab'] },
      { name: 'Sort keys', type: 'boolean', value: false },
    ],
    run: (s: string, [ind, sort]) => {
      if (!s.trim()) return '';
      let v = JSON.parse(s);
      if (sort) {
        const sortObj = (o: any): any => Array.isArray(o) ? o.map(sortObj)
          : o && typeof o === 'object' ? Object.fromEntries(Object.keys(o).sort().map((k) => [k, sortObj(o[k])])) : o;
        v = sortObj(v);
      }
      return JSON.stringify(v, null, ind === 'Tab' ? '\t' : ind === '4 spaces' ? 4 : 2);
    },
  },
  {
    name: 'JSON Minify', category: C, inputType: 'string', outputType: 'string',
    description: 'Removes whitespace from JSON.',
    args: [],
    run: (s: string) => (s.trim() ? JSON.stringify(JSON.parse(s)) : ''),
  },
  {
    name: 'JSON to CSV', category: C, inputType: 'string', outputType: 'string',
    description: 'Converts a JSON array of objects to CSV.',
    args: [
      { name: 'Cell delimiter', type: 'string', value: ',' },
      { name: 'Row delimiter', type: 'option', value: 'Line feed', options: ['Line feed', 'CRLF'] },
    ],
    run: (s: string, [cd, rd]) => {
      let data = JSON.parse(s);
      if (!Array.isArray(data)) data = [data];
      const keys = [...new Set(data.flatMap((r: any) => (r && typeof r === 'object' ? Object.keys(r) : [])))] as string[];
      const esc = (v: unknown) => {
        const t = v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
        return /["\n\r]/.test(t) || t.includes(cd) ? `"${t.replace(/"/g, '""')}"` : t;
      };
      return [keys.map(esc).join(cd), ...data.map((r: any) => keys.map((k) => esc(r?.[k])).join(cd))].join(DELIMS[rd]);
    },
  },
  {
    name: 'CSV to JSON', category: C, inputType: 'string', outputType: 'string',
    description: 'Parses CSV (with quoted fields) into a JSON array.',
    args: [
      { name: 'Cell delimiter', type: 'string', value: ',' },
      { name: 'First row is header', type: 'boolean', value: true },
    ],
    run: (s: string, [cd, header]) => {
      const rows: string[][] = [];
      let row: string[] = [], cell = '', q = false;
      for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if (q) {
          if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
        } else if (c === '"') q = true;
        else if (s.startsWith(cd, i)) { row.push(cell); cell = ''; i += cd.length - 1; }
        else if (c === '\n' || c === '\r') {
          if (c === '\r' && s[i + 1] === '\n') i++;
          row.push(cell); rows.push(row); row = []; cell = '';
        } else cell += c;
      }
      if (cell || row.length) { row.push(cell); rows.push(row); }
      if (!header) return JSON.stringify(rows, null, 2);
      const [h, ...rest] = rows;
      return JSON.stringify(rest.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? '']))), null, 2);
    },
  },
  {
    name: 'XML Beautify', category: C, inputType: 'string', outputType: 'string', tags: ['pretty', 'html'],
    description: 'Indents XML/HTML markup.',
    args: [{ name: 'Indent', type: 'option', value: '2 spaces', options: ['2 spaces', '4 spaces', 'Tab'] }],
    run: (s: string, [ind]) => {
      const pad = ind === 'Tab' ? '\t' : ind === '4 spaces' ? '    ' : '  ';
      const tokens = s.replace(/>\s+</g, '><').split(/(<[^>]+>)/).filter((t) => t.trim());
      let depth = 0; const out: string[] = [];
      for (const t of tokens) {
        if (/^<\//.test(t)) depth = Math.max(0, depth - 1);
        out.push(pad.repeat(depth) + t.trim());
        if (/^<[^!?/][^>]*[^/]>$/.test(t) || /^<[a-zA-Z]>$/.test(t)) depth++;
      }
      // Collapse <a>text</a> patterns onto one line
      return out.join('\n').replace(/(<([\w:-]+)[^>]*>)\n\s*([^<\n]+)\n\s*(<\/\2>)/g, '$1$3$4');
    },
  },
  {
    name: 'XML Minify', category: C, inputType: 'string', outputType: 'string',
    description: 'Removes whitespace between XML tags and comments.',
    args: [{ name: 'Preserve comments', type: 'boolean', value: false }],
    run: (s: string, [keep]) => (keep ? s : s.replace(/<!--[\s\S]*?-->/g, '')).replace(/>\s+</g, '><').trim(),
  },
];

export { base64Decode, expandAlphabet, B64_ALPHABETS, utf8Decode };
