import * as fflate from 'fflate';
import type { OpDef } from '../engine/types';
import { formatBytes } from '../engine/util';

const C = 'Compression';
const LEVEL = { name: 'Compression level', type: 'number' as const, value: 6, min: 0, max: 9 };
const lvl = (n: number) => Math.min(9, Math.max(0, n | 0)) as fflate.DeflateOptions['level'];

function wrap<T>(fn: () => T, what: string): T {
  try { return fn(); } catch (e: any) { throw new Error(`${what} failed: ${e?.message ?? e}. Is the input really ${what.split(' ')[0]} data?`); }
}

export const compressionOps: OpDef[] = [
  {
    name: 'Gzip', category: C, inputType: 'bytes', outputType: 'bytes', description: 'Compresses data with gzip.',
    args: [LEVEL, { name: 'Filename (optional)', type: 'string', value: '' }],
    run: (b: Uint8Array, [l, fn]) => fflate.gzipSync(b, { level: lvl(l), filename: fn || undefined }),
  },
  {
    name: 'Gunzip', category: C, inputType: 'bytes', outputType: 'bytes', description: 'Decompresses gzip data.', args: [],
    run: (b: Uint8Array) => wrap(() => fflate.gunzipSync(b), 'gzip decompression'),
  },
  {
    name: 'Zlib Deflate', category: C, inputType: 'bytes', outputType: 'bytes', description: 'Compresses with zlib (RFC 1950).', args: [LEVEL],
    run: (b: Uint8Array, [l]) => fflate.zlibSync(b, { level: lvl(l) }),
  },
  {
    name: 'Zlib Inflate', category: C, inputType: 'bytes', outputType: 'bytes', description: 'Decompresses zlib data.', args: [],
    run: (b: Uint8Array) => wrap(() => fflate.unzlibSync(b), 'zlib decompression'),
  },
  {
    name: 'Raw Deflate', category: C, inputType: 'bytes', outputType: 'bytes', description: 'Raw DEFLATE (RFC 1951) without headers.', args: [LEVEL],
    run: (b: Uint8Array, [l]) => fflate.deflateSync(b, { level: lvl(l) }),
  },
  {
    name: 'Raw Inflate', category: C, inputType: 'bytes', outputType: 'bytes', description: 'Decompresses raw DEFLATE data.', args: [],
    run: (b: Uint8Array) => wrap(() => fflate.inflateSync(b), 'deflate decompression'),
  },
  {
    name: 'Decompress (auto)', category: C, inputType: 'bytes', outputType: 'bytes', tags: ['detect'],
    description: 'Detects gzip / zlib / raw deflate and decompresses.', args: [],
    run: (b: Uint8Array) => wrap(() => fflate.decompressSync(b), 'auto decompression'),
  },
  {
    name: 'Zip', category: C, inputType: 'bytes', outputType: 'bytes', description: 'Wraps the input in a ZIP archive as a single file.',
    args: [{ name: 'Filename', type: 'string', value: 'file.txt' }, LEVEL],
    run: (b: Uint8Array, [fn, l]) => fflate.zipSync({ [fn || 'file']: [b, { level: lvl(l) }] }),
  },
  {
    name: 'List ZIP contents', category: C, inputType: 'bytes', outputType: 'string', tags: ['unzip'],
    description: 'Lists entries of a ZIP archive with sizes.', args: [],
    run: (b: Uint8Array) => {
      const rows: string[] = [];
      let total = 0;
      wrap(() => fflate.unzipSync(b, {
        filter: (f) => { rows.push(`${formatBytes(f.originalSize).padStart(10)}  ${formatBytes(f.size).padStart(10)}  ${f.name}`); total += f.originalSize; return false; },
      }), 'ZIP parsing');
      return [`${'Size'.padStart(10)}  ${'Packed'.padStart(10)}  Name`, ...rows, '', `${rows.length} entries, ${formatBytes(total)} uncompressed`].join('\n');
    },
  },
  {
    name: 'Unzip file', category: C, inputType: 'bytes', outputType: 'bytes', tags: ['extract'],
    description: 'Extracts one file from a ZIP archive (by name, or the first file if blank). Use batch mode to expand whole archives.',
    args: [{ name: 'Path inside archive', type: 'string', value: '' }],
    run: (b: Uint8Array, [path]) => {
      let picked = '';
      const files = wrap(() => fflate.unzipSync(b, {
        filter: (f) => { if (picked || f.name.endsWith('/')) return false; if (!path || f.name === path) { picked = f.name; return true; } return false; },
      }), 'ZIP parsing');
      if (!picked) throw new Error(path ? `'${path}' not found in archive` : 'Archive is empty');
      return files[picked];
    },
  },
];
