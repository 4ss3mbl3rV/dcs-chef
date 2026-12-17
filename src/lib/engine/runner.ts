/**
 * Recipe runner. Executes steps sequentially on a Dish, interpreting the
 * flow-control ops (Fork / Merge / Comment) itself.
 */
import { Dish } from './dish';
import { OP_MAP } from '../ops';
import type { BakeError, OpContext, RecipeStep } from './types';
import { unescapeString } from './util';

export interface RunOutcome {
  dish: Dish;
  error?: BakeError;
  stoppedAt?: number;
}

export class StepError extends Error {
  constructor(public step: number, public op: string, message: string) { super(message); }
}

/** Fill missing args with defaults so recipes from older versions still run. */
export function normaliseArgs(opName: string, args: unknown[] = []): unknown[] {
  const op = OP_MAP.get(opName);
  if (!op) return args;
  return op.args.map((a, i) => (args[i] === undefined ? a.value : args[i]));
}

async function runStep(step: RecipeStep, idx: number, dish: Dish, ctx: OpContext): Promise<Dish> {
  const op = OP_MAP.get(step.op);
  if (!op) throw new StepError(idx, step.op, `Unknown operation "${step.op}"`);
  if (!op.run) return dish;
  try {
    const out = await op.run(dish.get(op.inputType), normaliseArgs(step.op, step.args), ctx);
    return Dish.from(out);
  } catch (e: any) {
    throw new StepError(idx, step.op, e?.message ?? String(e));
  }
}

/** Find the Merge matching a Fork at `start` (supports nesting). */
function findMerge(steps: RecipeStep[], start: number): number {
  let depth = 0;
  for (let i = start + 1; i < steps.length; i++) {
    if (steps[i].disabled) continue;
    const f = OP_MAP.get(steps[i].op)?.flow;
    if (f === 'fork') depth++;
    if (f === 'merge') { if (depth === 0) return i; depth--; }
  }
  return steps.length;
}

async function runRange(steps: RecipeStep[], from: number, to: number, dish: Dish, ctx: OpContext, honourBreakpoints: boolean): Promise<RunOutcome> {
  for (let i = from; i < to; i++) {
    const step = steps[i];
    if (step.disabled) continue;
    if (honourBreakpoints && step.breakpoint) return { dish, stoppedAt: i };
    const op = OP_MAP.get(step.op);
    if (op?.flow === 'comment' || op?.flow === 'merge') continue;
    if (op?.flow === 'fork') {
      const [splitD, mergeD, ignore] = normaliseArgs(step.op, step.args) as [string, string, boolean];
      const end = findMerge(steps, i);
      const parts = dish.string.split(unescapeString(splitD));
      const results: string[] = [];
      for (const part of parts) {
        try {
          const r = await runRange(steps, i + 1, end, new Dish(part), ctx, false);
          if (r.error) throw new StepError(r.error.step, r.error.op, r.error.message);
          results.push(r.dish.string);
        } catch (e) {
          if (!ignore) throw e;
        }
      }
      dish = new Dish(results.join(unescapeString(mergeD)));
      i = end;
      continue;
    }
    dish = await runStep(step, i, dish, ctx);
    ctx.progress((i + 1) / to);
  }
  return { dish };
}

export async function runRecipe(steps: RecipeStep[], input: Dish, ctx: OpContext, startAt = 0): Promise<RunOutcome> {
  try {
    return await runRange(steps, startAt, steps.length, input, ctx, true);
  } catch (e: any) {
    if (e instanceof StepError) return { dish: input, error: { step: e.step, op: e.op, message: e.message } };
    return { dish: input, error: { step: -1, op: '', message: e?.message ?? String(e) } };
  }
}

/** Index of the first enabled, non-comment step, used to decide if streaming applies. */
export function firstActiveStep(steps: RecipeStep[]): number {
  return steps.findIndex((s) => !s.disabled && OP_MAP.get(s.op)?.flow !== 'comment');
}
