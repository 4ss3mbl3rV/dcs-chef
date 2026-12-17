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
}

export interface MagicHint {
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
