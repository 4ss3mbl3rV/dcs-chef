/**
 * A Dish holds the data flowing through a recipe. It stores either a string
 * or bytes and converts lazily, so a chain of text operations never pays for
 * repeated UTF-8 encode/decode round-trips.
 */
import { utf8Decode, utf8Encode } from './util';
import type { DataType } from './types';

export class Dish {
  private _s: string | null;
  private _b: Uint8Array | null;

  constructor(value: string | Uint8Array) {
    if (typeof value === 'string') {
      this._s = value;
      this._b = null;
    } else {
      this._b = value;
      this._s = null;
    }
  }

  get native(): DataType {
    return this._b !== null && this._s === null ? 'bytes' : 'string';
  }

  get string(): string {
    if (this._s === null) this._s = utf8Decode(this._b!);
    return this._s;
  }

  get bytes(): Uint8Array {
    if (this._b === null) this._b = utf8Encode(this._s!);
    return this._b;
  }

  get(type: DataType): string | Uint8Array {
    return type === 'string' ? this.string : this.bytes;
  }

  get size(): number {
    return this._b ? this._b.length : this._s!.length;
  }

  static from(value: unknown): Dish {
    if (value instanceof Dish) return value;
    if (typeof value === 'string') return new Dish(value);
    if (value instanceof Uint8Array) return new Dish(value);
    if (value instanceof ArrayBuffer) return new Dish(new Uint8Array(value));
    if (Array.isArray(value)) return new Dish(Uint8Array.from(value));
    if (value === null || value === undefined) return new Dish('');
    if (typeof value === 'object') return new Dish(JSON.stringify(value, null, 2));
    return new Dish(String(value));
  }
}
