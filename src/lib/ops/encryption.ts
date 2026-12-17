import type { OpDef } from '../engine/types';
import {
  toggleToBytes, TOGGLE_FORMATS, toHex, fromHex, utf8Decode, utf8Encode, toBase64, fromBase64, latin1Decode,
} from '../engine/util';

const C = 'Encryption / Encoding';
const KEY = (name = 'Key', option = 'Hex') => ({ name, type: 'toggleString' as const, value: { string: '', option }, options: TOGGLE_FORMATS });

function rot(b: Uint8Array, lower: boolean, upper: boolean, nums: boolean, amount: number): Uint8Array {
  const out = new Uint8Array(b.length);
  const a26 = ((amount % 26) + 26) % 26, a10 = ((amount % 10) + 10) % 10;
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if (upper && c >= 65 && c <= 90) out[i] = ((c - 65 + a26) % 26) + 65;
    else if (lower && c >= 97 && c <= 122) out[i] = ((c - 97 + a26) % 26) + 97;
    else if (nums && c >= 48 && c <= 57) out[i] = ((c - 48 + a10) % 10) + 48;
    else out[i] = c;
  }
  return out;
}

function xor(b: Uint8Array, key: Uint8Array, scheme: string, nullPreserving: boolean): Uint8Array {
  if (!key.length) return b.slice();
  const out = new Uint8Array(b.length);
  let prev = 0;
  for (let i = 0; i < b.length; i++) {
    const k = key[i % key.length];
    const x = b[i];
    if (nullPreserving && (x === 0 || x === k)) { out[i] = x; continue; }
    if (scheme === 'Input differential') { out[i] = x ^ k ^ prev; prev = x; }
    else if (scheme === 'Output differential') { out[i] = x ^ k ^ prev; prev = out[i]; }
    else out[i] = x ^ k;
  }
  return out;
}

function vigenere(s: string, key: string, decode: boolean): string {
  const k = key.toLowerCase().replace(/[^a-z]/g, '');
  if (!k) throw new Error('Key must contain letters');
  let j = 0, out = '';
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    const base = c >= 65 && c <= 90 ? 65 : c >= 97 && c <= 122 ? 97 : 0;
    if (!base) { out += ch; continue; }
    const shift = k.charCodeAt(j++ % k.length) - 97;
    out += String.fromCharCode(((c - base + (decode ? 26 - shift : shift)) % 26) + base);
  }
  return out;
}

function rc4(data: Uint8Array, key: Uint8Array): Uint8Array {
  if (!key.length) throw new Error('RC4 requires a key');
  const S = new Uint8Array(256);
  for (let i = 0; i < 256; i++) S[i] = i;
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + S[i] + key[i % key.length]) & 255;
    [S[i], S[j]] = [S[j], S[i]];
  }
  const out = new Uint8Array(data.length);
  for (let n = 0, i = 0, j = 0; n < data.length; n++) {
    i = (i + 1) & 255; j = (j + S[i]) & 255;
    [S[i], S[j]] = [S[j], S[i]];
    out[n] = data[n] ^ S[(S[i] + S[j]) & 255];
  }
  return out;
}

const IO_FMT = ['Raw', 'Hex', 'Base64'];
const readFmt = (b: Uint8Array, f: string) => (f === 'Hex' ? fromHex(utf8Decode(b)) : f === 'Base64' ? fromBase64(utf8Decode(b)) : b);
const writeFmt = (b: Uint8Array, f: string) => (f === 'Hex' ? toHex(b) : f === 'Base64' ? toBase64(b) : b);

async function aes(encrypt: boolean, data: Uint8Array, args: any[]): Promise<Uint8Array | string> {
  const [k, ivA, mode, inF, outF, extra, aadA] = args;
  const key = toggleToBytes(k);
  if (![16, 24, 32].includes(key.length)) throw new Error(`Invalid key length: ${key.length} bytes. AES needs 16, 24 or 32 bytes.`);
  const iv = toggleToBytes(ivA);
  const input = readFmt(data, inF);
  const cryptoKey = await crypto.subtle.importKey('raw', key as BufferSource, { name: `AES-${mode}` }, false, [encrypt ? 'encrypt' : 'decrypt']);
  let params: any;
  if (mode === 'CBC') {
    if (iv.length !== 16) throw new Error('CBC mode needs a 16-byte IV');
    params = { name: 'AES-CBC', iv };
  } else if (mode === 'CTR') {
    if (iv.length !== 16) throw new Error('CTR mode needs a 16-byte counter block (IV)');
    params = { name: 'AES-CTR', counter: iv, length: 64 };
  } else {
    if (!iv.length) throw new Error('GCM mode needs an IV (12 bytes recommended)');
    params = { name: 'AES-GCM', iv, tagLength: 128 };
    const aad = toggleToBytes(aadA);
    if (aad.length) params.additionalData = aad;
  }
  if (encrypt) {
    const ct = new Uint8Array(await crypto.subtle.encrypt(params, cryptoKey, input as BufferSource));
    if (mode === 'GCM') {
      const body = ct.subarray(0, ct.length - 16), tag = ct.subarray(ct.length - 16);
      if (outF === 'Raw') return ct;
      return `${writeFmt(body, outF)}\n\nTag: ${toHex(tag)}`;
    }
    return writeFmt(ct, outF);
  }
  let ct = input;
  if (mode === 'GCM') {
    const tag = toggleToBytes(extra);
    if (tag.length) { ct = new Uint8Array(input.length + tag.length); ct.set(input); ct.set(tag, input.length); }
  }
  try {
    const pt = new Uint8Array(await crypto.subtle.decrypt(params, cryptoKey, ct as BufferSource));
    return writeFmt(pt, outF);
  } catch {
    throw new Error(mode === 'GCM' ? 'Decryption failed — wrong key/IV, or authentication tag mismatch.' : 'Decryption failed — wrong key/IV or bad padding.');
  }
}

const MORSE: Record<string, string> = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--',
  N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.',
  '.': '.-.-.-', ',': '--..--', '?': '..--..', "'": '.----.', '!': '-.-.--', '/': '-..-.', '(': '-.--.', ')': '-.--.-', '&': '.-...',
  ':': '---...', ';': '-.-.-.', '=': '-...-', '+': '.-.-.', '-': '-....-', _: '..--.-', '"': '.-..-.', $: '...-..-', '@': '.--.-.',
};
const MORSE_REV = Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k]));

const b64url = (b: Uint8Array) => toBase64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s: string) => fromBase64(s.replace(/-/g, '+').replace(/_/g, '/'));

async function hmacSign(alg: string, key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const hash = { HS256: 'SHA-256', HS384: 'SHA-384', HS512: 'SHA-512' }[alg];
  if (!hash) throw new Error(`Unsupported algorithm ${alg} (HS256/HS384/HS512 supported)`);
  const k = await crypto.subtle.importKey('raw', key as BufferSource, { name: 'HMAC', hash }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data as BufferSource));
}

export const encryptionOps: OpDef[] = [
  {
    name: 'ROT13', category: C, inputType: 'bytes', outputType: 'bytes', tags: ['caesar', 'rot'],
    description: 'Rotates letters (and optionally digits) by a fixed amount. Default 13 is self-inverse.',
    args: [
      { name: 'Rotate lower case chars', type: 'boolean', value: true },
      { name: 'Rotate upper case chars', type: 'boolean', value: true },
      { name: 'Rotate numbers', type: 'boolean', value: false },
      { name: 'Amount', type: 'number', value: 13 },
    ],
    run: (b: Uint8Array, [l, u, n, a]) => rot(b, l, u, n, a),
  },
  {
    name: 'ROT47', category: C, inputType: 'bytes', outputType: 'bytes',
    description: 'Rotates printable ASCII characters (33–126).',
    args: [{ name: 'Amount', type: 'number', value: 47 }],
    run: (b: Uint8Array, [a]) => b.map((c) => (c >= 33 && c <= 126 ? ((c - 33 + ((a % 94) + 94)) % 94) + 33 : c)),
  },
  {
    name: 'XOR', category: C, inputType: 'bytes', outputType: 'bytes',
    description: 'XORs data with a repeating key.',
    args: [
      KEY(),
      { name: 'Scheme', type: 'option', value: 'Standard', options: ['Standard', 'Input differential', 'Output differential'] },
      { name: 'Null preserving', type: 'boolean', value: false },
    ],
    run: (b: Uint8Array, [k, s, n]) => xor(b, toggleToBytes(k), s, n),
  },
  {
    name: 'XOR Brute Force', category: C, inputType: 'bytes', outputType: 'string',
    description: 'Tries every single-byte XOR key and lists printable results. Use a crib to filter.',
    args: [
      { name: 'Sample length', type: 'number', value: 100, min: 1 },
      { name: 'Sample offset', type: 'number', value: 0, min: 0 },
      { name: 'Crib (known plaintext)', type: 'string', value: '' },
      { name: 'Output as hex', type: 'boolean', value: false },
    ],
    run: (b: Uint8Array, [len, off, crib, hex]) => {
      const sample = b.subarray(off, off + len);
      const lines: string[] = [];
      for (let k = 1; k < 256; k++) {
        const r = sample.map((c) => c ^ k);
        const text = latin1Decode(r);
        if (crib && !text.includes(crib)) continue;
        const printable = r.every((c) => (c >= 32 && c < 127) || c === 9 || c === 10 || c === 13);
        if (!crib && !printable) continue;
        lines.push(`Key = ${k.toString(16).padStart(2, '0')}: ${hex ? toHex(r) : text.replace(/[\r\n]/g, ' ')}`);
      }
      return lines.join('\n') || 'No printable results.';
    },
  },
  {
    name: 'Vigenère Encode', category: C, inputType: 'string', outputType: 'string', tags: ['vigenere'],
    description: 'Polyalphabetic substitution with a keyword.', args: [{ name: 'Key', type: 'string', value: '' }],
    run: (s: string, [k]) => vigenere(s, k, false),
  },
  {
    name: 'Vigenère Decode', category: C, inputType: 'string', outputType: 'string', tags: ['vigenere'],
    description: 'Reverses Vigenère encoding.', args: [{ name: 'Key', type: 'string', value: '' }],
    run: (s: string, [k]) => vigenere(s, k, true),
  },
  {
    name: 'Atbash Cipher', category: C, inputType: 'string', outputType: 'string',
    description: 'Mirrors the alphabet (A↔Z, B↔Y…).', args: [],
    run: (s: string) => s.replace(/[a-z]/gi, (ch) => {
      const base = ch <= 'Z' ? 65 : 97;
      return String.fromCharCode(base + 25 - (ch.charCodeAt(0) - base));
    }),
  },
  {
    name: 'To Morse Code', category: C, inputType: 'string', outputType: 'string',
    description: 'Converts text to Morse code. Letters separated by spaces, words by " / ".', args: [],
    run: (s: string) => s.toUpperCase().split(/\s+/).filter(Boolean).map((w) => Array.from(w).map((c) => MORSE[c] ?? '').filter(Boolean).join(' ')).join(' / '),
  },
  {
    name: 'From Morse Code', category: C, inputType: 'string', outputType: 'string',
    description: 'Decodes Morse code (word separator "/" or line break).', args: [],
    run: (s: string) => s.trim().split(/\s*[/\n|]\s*/).map((w) => w.split(/\s+/).map((c) => MORSE_REV[c] ?? '').join('')).join(' '),
  },
  {
    name: 'RC4', category: C, inputType: 'bytes', outputType: 'bytes',
    description: 'RC4 stream cipher (encrypts and decrypts).',
    args: [KEY('Passphrase', 'UTF8'), { name: 'Input format', type: 'option', value: 'Raw', options: IO_FMT }, { name: 'Output format', type: 'option', value: 'Raw', options: IO_FMT }],
    run: (b: Uint8Array, [k, inF, outF]) => {
      const r = writeFmt(rc4(readFmt(b, inF), toggleToBytes(k)), outF);
      return typeof r === 'string' ? utf8Encode(r) : r;
    },
  },
  {
    name: 'AES Encrypt', category: C, inputType: 'bytes', outputType: 'string',
    description: 'AES-128/192/256 encryption via WebCrypto (CBC with PKCS#7 padding, CTR or GCM).',
    args: [
      KEY(), KEY('IV'),
      { name: 'Mode', type: 'option', value: 'CBC', options: ['CBC', 'CTR', 'GCM'] },
      { name: 'Input', type: 'option', value: 'Raw', options: IO_FMT },
      { name: 'Output', type: 'option', value: 'Hex', options: IO_FMT },
      KEY('Additional Authenticated Data', 'UTF8'),
    ],
    run: async (b: Uint8Array, [k, iv, m, i, o, aad]) => aes(true, b, [k, iv, m, i, o, null, aad]),
  },
  {
    name: 'AES Decrypt', category: C, inputType: 'bytes', outputType: 'bytes',
    description: 'AES decryption via WebCrypto (CBC, CTR or GCM). For GCM, supply the tag separately or appended to the ciphertext.',
    args: [
      KEY(), KEY('IV'),
      { name: 'Mode', type: 'option', value: 'CBC', options: ['CBC', 'CTR', 'GCM'] },
      { name: 'Input', type: 'option', value: 'Hex', options: IO_FMT },
      { name: 'Output', type: 'option', value: 'Raw', options: IO_FMT },
      KEY('GCM Tag'),
      KEY('Additional Authenticated Data', 'UTF8'),
    ],
    run: async (b: Uint8Array, args) => {
      const r = await aes(false, b, args);
      return typeof r === 'string' ? utf8Encode(r) : r;
    },
  },
  {
    name: 'JWT Decode', category: C, inputType: 'string', outputType: 'string', tags: ['json web token'],
    description: 'Decodes the header and payload of a JSON Web Token (no signature check).', args: [],
    run: (s: string) => {
      const parts = s.trim().split('.');
      if (parts.length < 2) throw new Error('Not a JWT (expected header.payload.signature)');
      const dec = (p: string) => JSON.parse(utf8Decode(fromB64url(p)));
      const header = dec(parts[0]), payload = dec(parts[1]);
      const notes: string[] = [];
      for (const f of ['iat', 'nbf', 'exp']) if (typeof payload[f] === 'number') notes.push(`${f}: ${new Date(payload[f] * 1000).toISOString()}`);
      return JSON.stringify({ header, payload }, null, 2) + (notes.length ? `\n\n// ${notes.join('\n// ')}` : '');
    },
  },
  {
    name: 'JWT Sign', category: C, inputType: 'string', outputType: 'string', tags: ['json web token'],
    description: 'Signs a JSON payload as an HMAC JWT (HS256/384/512).',
    args: [KEY('Secret', 'UTF8'), { name: 'Algorithm', type: 'option', value: 'HS256', options: ['HS256', 'HS384', 'HS512'] }],
    run: async (s: string, [k, alg]) => {
      const payload = JSON.parse(s || '{}');
      const head = b64url(utf8Encode(JSON.stringify({ alg, typ: 'JWT' })));
      const body = b64url(utf8Encode(JSON.stringify(payload)));
      const sig = await hmacSign(alg, toggleToBytes(k), utf8Encode(`${head}.${body}`));
      return `${head}.${body}.${b64url(sig)}`;
    },
  },
  {
    name: 'JWT Verify', category: C, inputType: 'string', outputType: 'string', tags: ['json web token'],
    description: 'Verifies the signature of an HMAC JWT.',
    args: [KEY('Secret', 'UTF8')],
    run: async (s: string, [k]) => {
      const [h, p, sig] = s.trim().split('.');
      const header = JSON.parse(utf8Decode(fromB64url(h)));
      const expected = b64url(await hmacSign(header.alg, toggleToBytes(k), utf8Encode(`${h}.${p}`)));
      return expected === sig ? `Valid ${header.alg} signature ✔` : 'Invalid signature ✘';
    },
  },
];
