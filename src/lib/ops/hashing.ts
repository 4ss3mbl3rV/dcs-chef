/**
 * Hashing via hash-wasm (WebAssembly). Every hash supports streaming, so when a
 * hash is the first step and the input is a file, the file is read in chunks
 * and never fully loaded into memory.
 */
import * as hw from 'hash-wasm';
import type { IHasher } from 'hash-wasm';
import type { ArgDef, OpDef } from '../engine/types';
import { toggleToBytes, TOGGLE_FORMATS, toHex, toBase64 } from '../engine/util';

const C = 'Hashing';
type Factory = (args: any[]) => Promise<IHasher>;

const OUT: ArgDef = { name: 'Output', type: 'option', value: 'Hex', options: ['Hex', 'Base64', 'Raw'] };

function formatDigest(d: Uint8Array, fmt: string): string | Uint8Array {
  if (fmt === 'Raw') return d;
  if (fmt === 'Base64') return toBase64(d);
  return toHex(d);
}

async function digestAll(h: IHasher, chunks: AsyncIterable<Uint8Array>): Promise<Uint8Array> {
  h.init();
  for await (const c of chunks) h.update(c);
  return h.digest('binary');
}

async function* once(b: Uint8Array) { yield b; }

function hashOp(name: string, description: string, factory: Factory, extraArgs: ArgDef[] = [], tags: string[] = []): OpDef {
  const outIdx = extraArgs.length;
  return {
    name, category: C, description, inputType: 'bytes', outputType: 'string', tags,
    args: [...extraArgs, OUT],
    run: async (b: Uint8Array, args) => formatDigest(await digestAll(await factory(args), once(b)), args[outIdx]),
    stream: async (chunks, args) => formatDigest(await digestAll(await factory(args), chunks), args[outIdx]),
  };
}

const sizeArg = (opts: number[], def: number): ArgDef => ({ name: 'Size', type: 'option', value: String(def), options: opts.map(String) });
const keyArg: ArgDef = { name: 'Key', type: 'toggleString', value: { string: '', option: 'UTF8' }, options: TOGGLE_FORMATS };

const HMAC_FUNCS: Record<string, () => Promise<IHasher>> = {
  'SHA256': hw.createSHA256, 'SHA1': hw.createSHA1, 'SHA512': hw.createSHA512, 'SHA384': hw.createSHA384,
  'SHA224': hw.createSHA224, 'MD5': hw.createMD5, 'SHA3-256': () => hw.createSHA3(256), 'SHA3-512': () => hw.createSHA3(512),
  'RIPEMD-160': hw.createRIPEMD160, 'BLAKE2b-512': () => hw.createBLAKE2b(512), 'SM3': hw.createSM3,
};

const ALL_HASHES: [string, () => Promise<IHasher>][] = [
  ['MD4', hw.createMD4], ['MD5', hw.createMD5], ['SHA1', hw.createSHA1],
  ['SHA224', hw.createSHA224], ['SHA256', hw.createSHA256], ['SHA384', hw.createSHA384], ['SHA512', hw.createSHA512],
  ['SHA3-224', () => hw.createSHA3(224)], ['SHA3-256', () => hw.createSHA3(256)], ['SHA3-384', () => hw.createSHA3(384)], ['SHA3-512', () => hw.createSHA3(512)],
  ['Keccak-256', () => hw.createKeccak(256)], ['RIPEMD-160', hw.createRIPEMD160], ['Whirlpool', hw.createWhirlpool],
  ['BLAKE2b-512', () => hw.createBLAKE2b(512)], ['BLAKE2s-256', () => hw.createBLAKE2s(256)], ['BLAKE3', () => hw.createBLAKE3(256)],
  ['SM3', hw.createSM3], ['CRC32', () => hw.createCRC32()], ['CRC32C', () => hw.createCRC32(0x82f63b78)], ['CRC64', () => hw.createCRC64()],
  ['Adler-32', hw.createAdler32], ['xxHash32', () => hw.createXXHash32()], ['xxHash64', () => hw.createXXHash64()], ['XXH3-64', () => hw.createXXHash3()],
];

async function allHashes(chunks: AsyncIterable<Uint8Array>, total?: number): Promise<string> {
  const hashers = await Promise.all(ALL_HASHES.map(([, f]) => f()));
  hashers.forEach((h) => h.init());
  let len = 0;
  for await (const c of chunks) { len += c.length; for (const h of hashers) h.update(c); }
  const w = Math.max(...ALL_HASHES.map(([n]) => n.length)) + 2;
  return [`Bytes: ${total ?? len}`, '', ...ALL_HASHES.map(([n], i) => n.padEnd(w) + hashers[i].digest('hex'))].join('\n');
}

const HASH_SIGS: [RegExp, string][] = [
  [/^[a-f0-9]{8}$/i, 'CRC32, Adler-32, xxHash32, FNV-1a 32'],
  [/^[a-f0-9]{16}$/i, 'CRC64, xxHash64, MySQL (old), Half MD5'],
  [/^[a-f0-9]{32}$/i, 'MD5, MD4, NTLM, LM, RIPEMD-128, XXH128'],
  [/^[a-f0-9]{40}$/i, 'SHA-1, RIPEMD-160, Tiger-160, MySQL5 (without *)'],
  [/^\*[a-f0-9]{40}$/i, 'MySQL 4.1+ password hash'],
  [/^[a-f0-9]{56}$/i, 'SHA-224, SHA3-224'],
  [/^[a-f0-9]{64}$/i, 'SHA-256, SHA3-256, Keccak-256, BLAKE2s-256, BLAKE3, SM3, GOST'],
  [/^[a-f0-9]{96}$/i, 'SHA-384, SHA3-384'],
  [/^[a-f0-9]{128}$/i, 'SHA-512, SHA3-512, Whirlpool, BLAKE2b-512'],
  [/^\$2[abxy]?\$\d{2}\$[./A-Za-z0-9]{53}$/, 'bcrypt'],
  [/^\$argon2(id|i|d)\$/, 'Argon2'],
  [/^\$1\$/, 'MD5-crypt (Unix)'], [/^\$5\$/, 'SHA-256-crypt (Unix)'], [/^\$6\$/, 'SHA-512-crypt (Unix)'],
  [/^\$y\$/, 'yescrypt (Unix)'], [/^\$P\$|^\$H\$/, 'phpass (WordPress/phpBB)'],
  [/^[a-f0-9]{32}:[a-f0-9]{32}$/i, 'LM:NTLM pair (pwdump)'],
  [/^pbkdf2_sha256\$/, 'Django PBKDF2-SHA256'],
];

export const hashingOps: OpDef[] = [
  hashOp('MD5', 'MD5 message digest (128-bit). Broken for collision resistance — use for identification only.', () => hw.createMD5()),
  hashOp('MD4', 'MD4 message digest (128-bit).', () => hw.createMD4()),
  hashOp('SHA1', 'SHA-1 (160-bit).', () => hw.createSHA1()),
  hashOp('SHA2', 'SHA-2 family: SHA-224, SHA-256, SHA-384 or SHA-512.', ([s]) => ({
    '224': hw.createSHA224, '256': hw.createSHA256, '384': hw.createSHA384, '512': hw.createSHA512,
  } as Record<string, () => Promise<IHasher>>)[s](), [sizeArg([224, 256, 384, 512], 256)], ['sha256', 'sha512']),
  hashOp('SHA3', 'SHA-3 (Keccak, FIPS 202).', ([s]) => hw.createSHA3(Number(s) as any), [sizeArg([224, 256, 384, 512], 256)]),
  hashOp('Keccak', 'Original Keccak (as used by Ethereum).', ([s]) => hw.createKeccak(Number(s) as any), [sizeArg([224, 256, 384, 512], 256)]),
  hashOp('RIPEMD-160', 'RIPEMD-160 (used in Bitcoin addresses).', () => hw.createRIPEMD160()),
  hashOp('Whirlpool', 'Whirlpool (512-bit).', () => hw.createWhirlpool()),
  hashOp('BLAKE2b', 'BLAKE2b with optional key.', ([s, k]) => hw.createBLAKE2b(Number(s), toggleToBytes(k).length ? toggleToBytes(k) : undefined),
    [sizeArg([128, 160, 256, 384, 512], 512), keyArg]),
  hashOp('BLAKE2s', 'BLAKE2s with optional key.', ([s, k]) => hw.createBLAKE2s(Number(s), toggleToBytes(k).length ? toggleToBytes(k) : undefined),
    [sizeArg([128, 160, 256], 256), keyArg]),
  hashOp('BLAKE3', 'BLAKE3 — very fast modern hash, optional 32-byte key.', ([s, k]) => hw.createBLAKE3(Number(s), toggleToBytes(k).length ? toggleToBytes(k) : undefined),
    [sizeArg([128, 256, 512], 256), keyArg]),
  hashOp('SM3', 'SM3 (Chinese national standard).', () => hw.createSM3()),
  hashOp('CRC32 Checksum', 'CRC-32 (IEEE) or CRC-32C (Castagnoli).', ([v]) => hw.createCRC32(v === 'CRC-32C' ? 0x82f63b78 : 0xedb88320),
    [{ name: 'Variant', type: 'option', value: 'CRC-32', options: ['CRC-32', 'CRC-32C'] }], ['crc']),
  hashOp('CRC64 Checksum', 'CRC-64 (ECMA-182 / XZ).', () => hw.createCRC64(), [], ['crc']),
  hashOp('Adler-32 Checksum', 'Adler-32 checksum (as used in zlib).', () => hw.createAdler32()),
  hashOp('xxHash', 'Non-cryptographic xxHash family — extremely fast.', ([v, seed]) => {
    const sd = Number(seed) >>> 0;
    if (v === 'xxHash32') return hw.createXXHash32(sd);
    if (v === 'XXH3-64') return hw.createXXHash3(sd);
    if (v === 'XXH3-128') return hw.createXXHash128(sd);
    return hw.createXXHash64(sd);
  }, [
    { name: 'Variant', type: 'option', value: 'xxHash64', options: ['xxHash32', 'xxHash64', 'XXH3-64', 'XXH3-128'] },
    { name: 'Seed', type: 'number', value: 0, min: 0 },
  ]),
  hashOp('HMAC', 'Keyed-hash message authentication code.', ([k, fn]) => hw.createHMAC(HMAC_FUNCS[fn](), toggleToBytes(k)),
    [keyArg, { name: 'Hashing function', type: 'option', value: 'SHA256', options: Object.keys(HMAC_FUNCS) }]),
  {
    name: 'Generate all hashes', category: C, inputType: 'bytes', outputType: 'string',
    description: `Computes ${ALL_HASHES.length} digests in a single pass over the data. Streams large files.`,
    args: [],
    run: (b: Uint8Array) => allHashes(once(b), b.length),
    stream: (chunks, _a, total) => allHashes(chunks, total),
  },
  {
    name: 'Analyse hash', category: C, inputType: 'string', outputType: 'string', tags: ['identify'],
    description: 'Guesses the algorithm of each hash (one per line) from its length and format.',
    args: [],
    run: (s: string) => s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((h) => {
      const hits = HASH_SIGS.filter(([re]) => re.test(h)).map(([, n]) => n);
      return `${h}\n  Length: ${h.length} chars${/^[a-f0-9]+$/i.test(h) ? ` (${h.length * 4} bits)` : ''}\n  Candidates: ${hits.join('; ') || 'Unknown'}`;
    }).join('\n\n'),
  },
  {
    name: 'Bcrypt', category: C, inputType: 'string', outputType: 'string', tags: ['password'],
    description: 'Hashes a password with bcrypt and a random salt.',
    args: [{ name: 'Rounds', type: 'number', value: 10, min: 4, max: 15 }],
    run: (s: string, [r]) => hw.bcrypt({ password: s, salt: crypto.getRandomValues(new Uint8Array(16)), costFactor: r, outputType: 'encoded' }),
  },
  {
    name: 'Bcrypt compare', category: C, inputType: 'string', outputType: 'string', tags: ['password', 'verify'],
    description: 'Checks whether the input password matches a bcrypt hash.',
    args: [{ name: 'Hash', type: 'string', value: '' }],
    run: async (s: string, [h]) => ((await hw.bcryptVerify({ password: s, hash: h })) ? 'Match ✔' : 'No match ✘'),
  },
  {
    name: 'Argon2', category: C, inputType: 'string', outputType: 'string', tags: ['password', 'kdf'],
    description: 'Argon2 password hashing (id/i/d).',
    args: [
      { name: 'Salt', type: 'toggleString', value: { string: 'somesalt', option: 'UTF8' }, options: TOGGLE_FORMATS },
      { name: 'Iterations', type: 'number', value: 3, min: 1 },
      { name: 'Memory (KiB)', type: 'number', value: 4096, min: 8 },
      { name: 'Parallelism', type: 'number', value: 1, min: 1 },
      { name: 'Hash length', type: 'number', value: 32, min: 4 },
      { name: 'Type', type: 'option', value: 'Argon2id', options: ['Argon2id', 'Argon2i', 'Argon2d'] },
      { name: 'Output', type: 'option', value: 'Encoded', options: ['Encoded', 'Hex'] },
    ],
    run: (s: string, [salt, it, mem, par, len, type, out]) => {
      const fn = type === 'Argon2i' ? hw.argon2i : type === 'Argon2d' ? hw.argon2d : hw.argon2id;
      return fn({ password: s, salt: toggleToBytes(salt), iterations: it, memorySize: mem, parallelism: par, hashLength: len, outputType: out === 'Hex' ? 'hex' : 'encoded' });
    },
  },
  {
    name: 'Derive PBKDF2 key', category: C, inputType: 'string', outputType: 'string', tags: ['kdf'],
    description: 'Derives a key from a passphrase with PBKDF2.',
    args: [
      { name: 'Salt', type: 'toggleString', value: { string: '', option: 'Hex' }, options: TOGGLE_FORMATS },
      { name: 'Iterations', type: 'number', value: 10000, min: 1 },
      { name: 'Key size (bits)', type: 'number', value: 256, min: 8, step: 8 },
      { name: 'Hashing function', type: 'option', value: 'SHA256', options: ['SHA1', 'SHA256', 'SHA384', 'SHA512'] },
    ],
    run: (s: string, [salt, it, bits, fn]) => hw.pbkdf2({
      password: s, salt: toggleToBytes(salt), iterations: it, hashLength: Math.ceil(bits / 8),
      hashFunction: HMAC_FUNCS[fn](), outputType: 'hex',
    }),
  },
  {
    name: 'Scrypt', category: C, inputType: 'string', outputType: 'string', tags: ['kdf', 'password'],
    description: 'scrypt key derivation.',
    args: [
      { name: 'Salt', type: 'toggleString', value: { string: '', option: 'Hex' }, options: TOGGLE_FORMATS },
      { name: 'Cost (N)', type: 'number', value: 16384, min: 2 },
      { name: 'Block size (r)', type: 'number', value: 8, min: 1 },
      { name: 'Parallelism (p)', type: 'number', value: 1, min: 1 },
      { name: 'Key length', type: 'number', value: 64, min: 1 },
    ],
    run: (s: string, [salt, n, r, p, len]) => hw.scrypt({ password: s, salt: toggleToBytes(salt), costFactor: n, blockSize: r, parallelism: p, hashLength: len, outputType: 'hex' }),
  },
];
