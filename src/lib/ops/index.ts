import type { OpDef, OpMeta } from '../engine/types';
import { dataFormatOps } from './dataformat';
import { encryptionOps } from './encryption';
import { hashingOps } from './hashing';
import { compressionOps } from './compression';
import { textOps } from './text';
import { extractorOps } from './extractors';
import { networkingOps } from './networking';
import { miscOps } from './misc';

export const ALL_OPS: OpDef[] = [
  ...dataFormatOps, ...encryptionOps, ...hashingOps, ...compressionOps, ...textOps,
  ...extractorOps, ...networkingOps, ...miscOps,
];

export const OP_MAP = new Map(ALL_OPS.map((o) => [o.name, o]));

export const CATEGORY_ORDER = [
  'Data format', 'Encryption / Encoding', 'Hashing', 'Compression', 'Text', 'Extractors',
  'Networking', 'Forensics', 'Date / Time', 'Arithmetic / Logic', 'Utils', 'Flow control',
];

export function catalog(): OpMeta[] {
  return ALL_OPS.map(({ run, stream, ...meta }) => ({ ...meta, streamable: !!stream }));
}
