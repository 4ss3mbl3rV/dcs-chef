import { classifyBytes, toHex, type TextKind } from './engine/util';
import { detectFileType } from './engine/filetype';

export const HEX_LIMIT = 64 * 1024;

export function hexdump(b: Uint8Array, limit = HEX_LIMIT): string {
  const n = Math.min(b.length, limit);
  const lines: string[] = [];
  for (let i = 0; i < n; i += 16) {
    const row = b.subarray(i, Math.min(i + 16, n));
    let asc = '';
    for (const c of row) asc += c >= 32 && c < 127 ? String.fromCharCode(c) : '·';
    const hex = toHex(row, ' ');
    lines.push(`${i.toString(16).padStart(8, '0')}  ${hex.slice(0, 23).padEnd(23)}  ${hex.slice(24).padEnd(23)}  ${asc}`);
  }
  return lines.join('\n');
}

export interface Preview { text: string; bytes: Uint8Array; isText: boolean; kind: TextKind; truncated: boolean; fileType: ReturnType<typeof detectFileType>; }

export async function blobPreview(blob: Blob, limit = 1_000_000): Promise<Preview> {
  const bytes = new Uint8Array(await blob.slice(0, limit).arrayBuffer());
  const kind = classifyBytes(bytes);
  const isText = kind === 'text';
  return {
    bytes, isText, kind, truncated: blob.size > limit,
    text: isText ? new TextDecoder().decode(bytes) : '',
    fileType: isText ? null : detectFileType(bytes),
  };
}

export function countLines(s: string): number {
  let n = s.length ? 1 : 0;
  for (let i = s.indexOf('\n'); i !== -1; i = s.indexOf('\n', i + 1)) n++;
  return n;
}
