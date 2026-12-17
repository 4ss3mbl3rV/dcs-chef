/** Full operation registry (ops + Magic). Import this, not ops/index, at entry points. */
import { ALL_OPS, OP_MAP, catalog } from './ops';
import { magicOp } from './engine/magic';

if (!OP_MAP.has(magicOp.name)) {
  ALL_OPS.push(magicOp);
  OP_MAP.set(magicOp.name, magicOp);
}

export { ALL_OPS, OP_MAP, catalog };
