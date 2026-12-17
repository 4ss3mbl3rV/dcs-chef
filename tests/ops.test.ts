import { describe, it, expect } from 'vitest';
import '../src/lib/registry';
import { runRecipe } from '../src/lib/engine/runner';
import { Dish } from '../src/lib/engine/dish';
import { suggest } from '../src/lib/engine/magic';
import { ALL_OPS } from '../src/lib/registry';
import type { RecipeStep } from '../src/lib/engine/types';

const ctx = { progress() {} };
async function bake(recipe: RecipeStep[] | [string, unknown[]?][], input: string | Uint8Array) {
  const steps = (recipe as any[]).map((r) => (Array.isArray(r) ? { op: r[0], args: r[1] ?? [] } : r));
  const r = await runRecipe(steps, new Dish(input), ctx);
  if (r.error) throw new Error(`${r.error.op}: ${r.error.message}`);
  return r.dish;
}
const s = async (recipe: any, input: string | Uint8Array) => (await bake(recipe, input)).string;

describe('data format', () => {
  it('base64 round trip', async () => {
    expect(await s([['To Base64']], 'Data Cyber Shield')).toBe('RGF0YSBDeWJlciBTaGllbGQ=');
    expect(await s([['From Base64']], 'RGF0YSBDeWJlciBTaGllbGQ=')).toBe('Data Cyber Shield');
    expect(await s([['To Base64', ['A-Za-z0-9-_']]], '\xff\xfe')).toBe('w7_Dvg');
  });
  it('hex', async () => {
    expect(await s([['To Hex']], 'AB')).toBe('41 42');
    expect(await s([['To Hex', ['0x with comma']]], 'AB')).toBe('0x41,0x42');
    expect(await s([['From Hex']], '0x41 0x42\\x43')).toBe('ABC');
  });
  it('base32/58/85', async () => {
    expect(await s([['To Base32']], 'hello')).toBe('NBSWY3DP');
    expect(await s([['From Base32']], 'NBSWY3DP')).toBe('hello');
    expect(await s([['To Base58']], 'hello world')).toBe('StV1DL6CwTryKyV');
    expect(await s([['From Base58']], 'StV1DL6CwTryKyV')).toBe('hello world');
    expect(await s([['To Base85']], 'hello')).toBe('<~BOu!rDZ~>');
    expect(await s([['From Base85']], '<~BOu!rDZ~>')).toBe('hello');
  });
  it('binary, decimal, url, html, charcode', async () => {
    expect(await s([['To Binary']], 'A')).toBe('01000001');
    expect(await s([['From Decimal']], '72 105')).toBe('Hi');
    expect(await s([['URL Encode', [true]]], "a b&c'")).toBe('a%20b%26c%27');
    expect(await s([['URL Decode']], 'a%20b+c')).toBe('a b c');
    expect(await s([['To HTML Entity']], '<a>')).toBe('&lt;a&gt;');
    expect(await s([['From HTML Entity']], '&lt;&#65;&#x42;')).toBe('<AB');
    expect(await s([['To Charcode']], 'ສ')).toBe('eaa');
  });
  it('hexdump round trip', async () => {
    const dump = await s([['To Hexdump']], 'The quick brown fox jumps');
    expect(dump.split('\n')[0]).toBe('00000000  54 68 65 20 71 75 69 63 6b 20 62 72 6f 77 6e 20  |The quick brown |');
    expect(await s([['From Hexdump']], dump)).toBe('The quick brown fox jumps');
  });
  it('json', async () => {
    expect(await s([['JSON Minify']], '{ "a": [1, 2] }')).toBe('{"a":[1,2]}');
    expect(await s([['JSON to CSV']], '[{"a":1,"b":"x,y"}]')).toBe('a,b\n1,"x,y"');
  });
});

describe('hashing', () => {
  it('known digests', async () => {
    expect(await s([['MD5']], 'abc')).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(await s([['SHA1']], 'abc')).toBe('a9993e364706816aba3e25717850c26c9cd0d89d');
    expect(await s([['SHA2', ['256']]], 'abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(await s([['SHA3', ['256']]], 'abc')).toBe('3a985da74fe225b2045c172d6bd390bd855f086e3e9d525b46bfe24511431532');
    expect(await s([['CRC32 Checksum']], 'abc')).toBe('352441c2');
    expect(await s([['HMAC', [{ string: 'key', option: 'UTF8' }, 'SHA256']]], 'The quick brown fox jumps over the lazy dog'))
      .toBe('f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8');
  });
  it('all hashes', async () => {
    const out = await s([['Generate all hashes']], 'abc');
    expect(out).toContain('900150983cd24fb0d6963f7d28e17f72');
  });
});

describe('encryption', () => {
  it('rot13 / xor / rc4', async () => {
    expect(await s([['ROT13']], 'Hello')).toBe('Uryyb');
    expect(await s([['ROT47']], 'Hello')).toBe('w6==@');
    expect(await s([['XOR', [{ string: '01', option: 'Hex' }]], ['To Hex', ['None']]], 'AB')).toBe('4043');
    expect(await s([['RC4', [{ string: 'Key', option: 'UTF8' }, 'Raw', 'Hex']]], 'Plaintext')).toBe('bbf316e8d940af0ad3');
  });
  it('vigenere', async () => {
    expect(await s([['Vigenère Encode', ['LEMON']]], 'ATTACKATDAWN')).toBe('LXFOPVEFRNHR');
    expect(await s([['Vigenère Decode', ['LEMON']]], 'LXFOPVEFRNHR')).toBe('ATTACKATDAWN');
  });
  it('aes cbc / gcm round trip', async () => {
    const key = { string: '000102030405060708090a0b0c0d0e0f', option: 'Hex' };
    const iv = { string: '0f0e0d0c0b0a09080706050403020100', option: 'Hex' };
    const ct = await s([['AES Encrypt', [key, iv, 'CBC', 'Raw', 'Hex']]], 'secret message');
    expect(ct).toMatch(/^[0-9a-f]{32}$/);
    expect(await s([['AES Decrypt', [key, iv, 'CBC', 'Hex', 'Raw']]], ct)).toBe('secret message');
    // Known vector: AES-128-CBC, NIST SP800-38A F.2.1 first block
    const nk = { string: '2b7e151628aed2a6abf7158809cf4f3c', option: 'Hex' };
    const niv = { string: '000102030405060708090a0b0c0d0e0f', option: 'Hex' };
    const out = await s([['From Hex'], ['AES Encrypt', [nk, niv, 'CBC', 'Raw', 'Hex']]], '6bc1bee22e409f96e93d7e117393172a');
    expect(out.slice(0, 32)).toBe('7649abac8119b246cee98e9b12e9197d');
    const g = await s([['AES Encrypt', [key, { string: '000000000000000000000000', option: 'Hex' }, 'GCM', 'Raw', 'Raw']], ['To Hex', ['None']]], 'hi');
    expect(await s([['AES Decrypt', [key, { string: '000000000000000000000000', option: 'Hex' }, 'GCM', 'Hex', 'Raw']]], g)).toBe('hi');
  });
  it('jwt', async () => {
    const tok = await s([['JWT Sign', [{ string: 'your-256-bit-secret', option: 'UTF8' }, 'HS256']]], '{"sub":"1234567890","name":"John Doe","iat":1516239022}');
    expect(tok).toBe('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c');
    expect(await s([['JWT Verify', [{ string: 'your-256-bit-secret', option: 'UTF8' }]]], tok)).toContain('Valid');
    expect(await s([['JWT Decode']], tok)).toContain('John Doe');
  });
});

describe('compression', () => {
  it('gzip / zlib / zip round trips', async () => {
    const txt = 'DCS '.repeat(500);
    expect((await bake([['Gzip'], ['Gunzip']], txt)).string).toBe(txt);
    expect((await bake([['Zlib Deflate'], ['Zlib Inflate']], txt)).string).toBe(txt);
    expect((await bake([['Raw Deflate'], ['Raw Inflate']], txt)).string).toBe(txt);
    expect((await bake([['Gzip'], ['Decompress (auto)']], txt)).string).toBe(txt);
    expect((await bake([['Zip', ['a.txt']], ['Unzip file']], txt)).string).toBe(txt);
    expect(await s([['Zip', ['a.txt']], ['List ZIP contents']], txt)).toContain('a.txt');
  });
});

describe('text & extractors', () => {
  it('text ops', async () => {
    expect(await s([['Sort']], 'b\na\nc')).toBe('a\nb\nc');
    expect(await s([['Unique']], 'a\na\nb')).toBe('a\nb');
    expect(await s([['Find / Replace', ['(\\w+)@', 'Regex', '[$1]@']]], 'bob@x.com')).toBe('[bob]@x.com');
    expect(await s([['Regular expression', ['\\d+', true, true, false, 'Count matches']]], 'a1 b22 c333')).toBe('3');
    expect(await s([['Change case style', ['snake_case']]], 'dataCyberShield')).toBe('data_cyber_shield');
    expect(await s([['Head', ['Line feed', 2]]], '1\n2\n3')).toBe('1\n2');
    expect(await s([['Tail', ['Line feed', 2]]], '1\n2\n3')).toBe('2\n3');
  });
  it('extractors', async () => {
    const log = 'Conn from 10.0.0.5 to 8.8.8.8 and 999.1.1.1, mail admin@datacybershield.com, see https://evil.example.com/x?a=1. Hash 900150983cd24fb0d6963f7d28e17f72 CVE-2024-3400';
    expect(await s([['Extract IP addresses']], log)).toBe('10.0.0.5\n8.8.8.8');
    expect(await s([['Extract IP addresses', [true, false, true]]], log)).toBe('8.8.8.8');
    expect(await s([['Extract email addresses']], log)).toBe('admin@datacybershield.com');
    expect(await s([['Extract URLs']], log)).toBe('https://evil.example.com/x?a=1');
    expect(await s([['Extract hashes']], log)).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(await s([['Extract CVE IDs']], log)).toBe('CVE-2024-3400');
  });
  it('strings', async () => {
    const bin = new Uint8Array([0, 1, 2, ...new TextEncoder().encode('hello world'), 0, 0, 0x41, 0, 0x42, 0, 0x43, 0, 0x44, 0, 0, 0]);
    expect(await s([['Strings', ['All', 4]]], bin)).toBe('hello world\nABCD');
  });
});

describe('networking & time', () => {
  it('defang / fang', async () => {
    expect(await s([['Defang URL']], 'https://evil.com/a.php')).toBe('hxxps[://]evil[.]com/a[.]php');
    expect(await s([['Fang URL']], 'hxxps[://]evil[.]com/a[.]php')).toBe('https://evil.com/a.php');
    expect(await s([['Defang IP Addresses']], '1.2.3.4')).toBe('1[.]2[.]3[.]4');
  });
  it('ip range / format', async () => {
    const out = await s([['Parse IP range']], '192.168.1.0/30');
    expect(out).toContain('Addresses: 4');
    expect(await s([['Change IP format']], '192.168.1.1')).toBe('3232235777');
  });
  it('timestamps', async () => {
    expect(await s([['From UNIX Timestamp']], '0')).toBe('1970-01-01 00:00:00.000 UTC');
    expect(await s([['To UNIX Timestamp']], '2024-01-01')).toBe('1704067200');
    expect(await s([['Windows Filetime to UNIX Timestamp']], '133485408000000000')).toMatch(/^1704067200\t2024-01-01/);
  });
});

describe('flow & magic', () => {
  it('fork/merge', async () => {
    expect(await s([['Fork'], ['To Base64'], ['Merge']], 'a\nb')).toBe('YQ==\nYg==');
    expect(await s([['Fork', [',', '|']], ['To Upper case'], ['Merge'], ['Reverse']], 'ab,cd')).toBe('DC|BA');
  });
  it('disabled steps & breakpoints', async () => {
    const r = await runRecipe([{ op: 'To Base64', args: [], disabled: true }, { op: 'To Upper case', args: [] }, { op: 'Reverse', args: [], breakpoint: true }], new Dish('ab'), ctx);
    expect(r.dish.string).toBe('AB');
    expect(r.stoppedAt).toBe(2);
  });
  it('errors report the step', async () => {
    const r = await runRecipe([{ op: 'To Upper case', args: [] }, { op: 'JSON Minify', args: [] }], new Dish('{bad'), ctx);
    expect(r.error?.step).toBe(1);
  });
  it('magic suggestions', async () => {
    expect((await suggest(new TextEncoder().encode('SGVsbG8gZnJvbSB0aGUgRENTIFNPQyB0ZWFt')))?.op).toBe('From Base64');
    expect((await suggest(new TextEncoder().encode('48 65 6c 6c 6f 20 77 6f 72 6c 64')))?.op).toBe('From Hex');
    const m = await s([['Magic']], 'NTQgNjggNjUgMjAgNjYgNmMgNjEgNjc=');
    expect(m.split('\n')[0]).toContain('From Base64 → From Hex');
  });
  it('every op runs on empty input without crashing the runner', async () => {
    for (const op of ALL_OPS) {
      if (op.flow) continue;
      const r = await runRecipe([{ op: op.name, args: [] }], new Dish(''), ctx);
      expect(r).toBeTruthy();
    }
    expect(ALL_OPS.length).toBeGreaterThan(120);
  });
});
