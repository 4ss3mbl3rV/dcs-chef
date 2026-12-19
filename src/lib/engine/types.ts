/**
 * Core type definitions shared by the UI thread and the worker.
 * The UI only ever sees `OpMeta` (no code); the worker owns `OpDef.run`.
 */
import type { Dish } from './dish';

export type DataType = 'string' | 'bytes';

export type ArgType =
  | 'string'      // single-line text
  | 'text'        // multi-line text
  | 'number'
  | 'boolean'
  | 'option'      // select from `options`
  | 'toggleString'; // text + encoding selector, value is { string, option }

export interface ToggleValue {
  string: string;
  option: string;
}

export interface ArgDef {
  name: string;
  type: ArgType;
  value: unknown;              // default value
  options?: string[];          // for option / toggleString
  min?: number;
  max?: number;
  step?: number;
  hint?: string;
}

export interface OpContext {
  progress(fraction: number): void;
}

export interface OpDef {
  name: string;
  category: string;
  description: string;
  inputType: DataType;
  outputType: DataType;
  args: ArgDef[];
  /** Extra search keywords. */
  tags?: string[];
  /** Flow-control ops are interpreted by the runner, not executed directly. */
  flow?: 'fork' | 'merge' | 'comment';
  run?: (input: any, args: any[], ctx: OpContext) => any | Promise<any>;
  /**
   * Optional streaming implementation used when this op is the first step and
   * the input is a File. Lets hashes/entropy run over multi-GB files with
   * constant memory.
   */
  stream?: (chunks: AsyncIterable<Uint8Array>, args: any[], total: number, ctx: OpContext) => Promise<any>;
}

export type OpMeta = Omit<OpDef, 'run' | 'stream'> & { streamable: boolean };

export interface RecipeStep {
  op: string;
  args: unknown[];
  disabled?: boolean;
  breakpoint?: boolean;
}

export interface BakeError {
  step: number;
  op: string;
  message: string;
  /** Set when the problem is the input file itself rather than a recipe step. */
  code?: 'unreadable' | 'too-large';
}

/** Chrome can't read a file larger than this into memory in one piece (measured: fails at 2.05 GB). */
export const MAX_IN_MEMORY_BYTES = 2 * 1024 * 1024 * 1024 - 1;

export interface MagicHint {
  /** Full suggested chain, e.g. [From Base64, Decode text (UTF-16LE)] */
  steps: { op: string; args: unknown[] }[];
  /** First step (kept for convenience) */
  op: string;
  args: unknown[];
  label: string;
  preview: string;
}

export interface BakeResult {
  id: number;
  ok: boolean;
  bytes?: Uint8Array;
  /** Decoded preview for display (capped). */
  preview?: string;
  isText?: boolean;
  /** 'text' | 'controls' (text with NULs/control bytes, e.g. UTF-16) | 'binary' */
  textKind?: 'text' | 'controls' | 'binary';
  outputType?: DataType;
  size?: number;
  ms?: number;
  error?: BakeError;
  stoppedAt?: number;
  hint?: MagicHint | null;
  fileType?: string | null;
}

export type BakeInput =
  | { kind: 'text'; text: string }
  | { kind: 'file'; file: Blob; name?: string }
  | { kind: 'bytes'; bytes: Uint8Array };

export type Dishish = Dish;
