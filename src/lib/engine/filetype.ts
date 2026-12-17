/** Magic-byte file type detection. `?` in a signature is a wildcard byte. */
export interface FileSig { name: string; ext: string; mime: string; sig: string; offset?: number; }

export const FILE_SIGNATURES: FileSig[] = [
  { name: 'PNG image', ext: 'png', mime: 'image/png', sig: '89504e470d0a1a0a' },
  { name: 'JPEG image', ext: 'jpg', mime: 'image/jpeg', sig: 'ffd8ff' },
  { name: 'GIF image', ext: 'gif', mime: 'image/gif', sig: '47494638' },
  { name: 'WebP image', ext: 'webp', mime: 'image/webp', sig: '52494646????????57454250' },
  { name: 'BMP image', ext: 'bmp', mime: 'image/bmp', sig: '424d' },
  { name: 'ICO icon', ext: 'ico', mime: 'image/x-icon', sig: '00000100' },
  { name: 'TIFF image', ext: 'tif', mime: 'image/tiff', sig: '49492a00' },
  { name: 'TIFF image (BE)', ext: 'tif', mime: 'image/tiff', sig: '4d4d002a' },
  { name: 'PDF document', ext: 'pdf', mime: 'application/pdf', sig: '25504446' },
  { name: 'ZIP archive (or DOCX/XLSX/PPTX/JAR/APK)', ext: 'zip', mime: 'application/zip', sig: '504b0304' },
  { name: 'ZIP archive (empty)', ext: 'zip', mime: 'application/zip', sig: '504b0506' },
  { name: 'RAR archive', ext: 'rar', mime: 'application/vnd.rar', sig: '526172211a07' },
  { name: '7-Zip archive', ext: '7z', mime: 'application/x-7z-compressed', sig: '377abcaf271c' },
  { name: 'Gzip', ext: 'gz', mime: 'application/gzip', sig: '1f8b' },
  { name: 'Bzip2', ext: 'bz2', mime: 'application/x-bzip2', sig: '425a68' },
  { name: 'XZ', ext: 'xz', mime: 'application/x-xz', sig: 'fd377a585a00' },
  { name: 'Zstandard', ext: 'zst', mime: 'application/zstd', sig: '28b52ffd' },
  { name: 'LZ4 frame', ext: 'lz4', mime: 'application/x-lz4', sig: '04224d18' },
  { name: 'TAR archive', ext: 'tar', mime: 'application/x-tar', sig: '7573746172', offset: 257 },
  { name: 'Windows PE executable (EXE/DLL)', ext: 'exe', mime: 'application/vnd.microsoft.portable-executable', sig: '4d5a' },
  { name: 'ELF executable', ext: 'elf', mime: 'application/x-elf', sig: '7f454c46' },
  { name: 'Mach-O binary (64-bit)', ext: 'macho', mime: 'application/x-mach-binary', sig: 'cffaedfe' },
  { name: 'Mach-O binary (32-bit)', ext: 'macho', mime: 'application/x-mach-binary', sig: 'cefaedfe' },
  { name: 'Mach-O universal / Java class', ext: 'class', mime: 'application/java-vm', sig: 'cafebabe' },
  { name: 'Dalvik executable', ext: 'dex', mime: 'application/vnd.android.dex', sig: '6465780a' },
  { name: 'WebAssembly module', ext: 'wasm', mime: 'application/wasm', sig: '0061736d' },
  { name: 'MS Office legacy (OLE2: DOC/XLS/PPT/MSG)', ext: 'doc', mime: 'application/x-ole-storage', sig: 'd0cf11e0a1b11ae1' },
  { name: 'Windows shortcut (LNK)', ext: 'lnk', mime: 'application/x-ms-shortcut', sig: '4c0000000114020000000000c000000000000046' },
  { name: 'Windows event log (EVTX)', ext: 'evtx', mime: 'application/x-evtx', sig: '456c6646696c6500' },
  { name: 'Windows registry hive', ext: 'dat', mime: 'application/x-registry', sig: '72656766' },
  { name: 'Windows prefetch (compressed)', ext: 'pf', mime: 'application/x-prefetch', sig: '4d414d04' },
  { name: 'PCAP capture', ext: 'pcap', mime: 'application/vnd.tcpdump.pcap', sig: 'd4c3b2a1' },
  { name: 'PCAP capture (BE)', ext: 'pcap', mime: 'application/vnd.tcpdump.pcap', sig: 'a1b2c3d4' },
  { name: 'PCAPNG capture', ext: 'pcapng', mime: 'application/x-pcapng', sig: '0a0d0d0a' },
  { name: 'SQLite database', ext: 'sqlite', mime: 'application/vnd.sqlite3', sig: '53514c69746520666f726d6174203300' },
  { name: 'MP3 audio (ID3)', ext: 'mp3', mime: 'audio/mpeg', sig: '494433' },
  { name: 'WAV audio', ext: 'wav', mime: 'audio/wav', sig: '52494646????????57415645' },
  { name: 'OGG container', ext: 'ogg', mime: 'audio/ogg', sig: '4f676753' },
  { name: 'FLAC audio', ext: 'flac', mime: 'audio/flac', sig: '664c6143' },
  { name: 'MP4 / MOV video', ext: 'mp4', mime: 'video/mp4', sig: '????????66747970' },
  { name: 'Matroska / WebM video', ext: 'mkv', mime: 'video/x-matroska', sig: '1a45dfa3' },
  { name: 'AVI video', ext: 'avi', mime: 'video/x-msvideo', sig: '52494646????????41564920' },
  { name: 'RTF document', ext: 'rtf', mime: 'application/rtf', sig: '7b5c72746631' },
  { name: 'PostScript', ext: 'ps', mime: 'application/postscript', sig: '2521' },
  { name: 'ISO 9660 disk image', ext: 'iso', mime: 'application/x-iso9660-image', sig: '4344303031', offset: 0x8001 },
  { name: 'VMware disk (VMDK)', ext: 'vmdk', mime: 'application/x-vmdk', sig: '4b444d56' },
  { name: 'Microsoft cabinet (CAB)', ext: 'cab', mime: 'application/vnd.ms-cab-compressed', sig: '4d534346' },
  { name: 'PGP / GPG public key ring', ext: 'gpg', mime: 'application/pgp-keys', sig: '99' },
  { name: 'PEM encoded data', ext: 'pem', mime: 'application/x-pem-file', sig: '2d2d2d2d2d424547494e' },
  { name: 'OpenSSH private key', ext: 'key', mime: 'text/plain', sig: '2d2d2d2d2d424547494e204f50454e5353482050524956415445204b4559' },
  { name: 'XML document', ext: 'xml', mime: 'application/xml', sig: '3c3f786d6c' },
  { name: 'HTML document', ext: 'html', mime: 'text/html', sig: '3c21646f6374797065' },
  { name: 'UTF-8 text (BOM)', ext: 'txt', mime: 'text/plain', sig: 'efbbbf' },
  { name: 'UTF-16LE text (BOM)', ext: 'txt', mime: 'text/plain', sig: 'fffe' },
  { name: 'UTF-16BE text (BOM)', ext: 'txt', mime: 'text/plain', sig: 'feff' },
  { name: 'Shell script', ext: 'sh', mime: 'text/x-shellscript', sig: '2321' },
  { name: 'zlib stream', ext: 'zlib', mime: 'application/zlib', sig: '789c' },
  { name: 'zlib stream (best)', ext: 'zlib', mime: 'application/zlib', sig: '78da' },
  { name: 'zlib stream (fast)', ext: 'zlib', mime: 'application/zlib', sig: '7801' },
];

const compiled = FILE_SIGNATURES.map((s) => ({
  ...s,
  bytes: (s.sig.match(/../g) || []).map((h) => (h === '??' ? -1 : parseInt(h, 16))),
})).sort((a, b) => b.bytes.length - a.bytes.length);

export function detectFileType(b: Uint8Array): FileSig | null {
  for (const s of compiled) {
    const o = s.offset ?? 0;
    if (b.length < o + s.bytes.length) continue;
    let ok = true;
    for (let i = 0; i < s.bytes.length; i++) if (s.bytes[i] !== -1 && b[o + i] !== s.bytes[i]) { ok = false; break; }
    if (ok) {
      if (s.ext === 'gpg' && b.length < 64) continue;
      return s;
    }
  }
  return null;
}
