import type { HumanModel } from "./fairness-types.ts";
import { RANGE_WIDTH_DB } from "./loudness.ts";

/** How a Human Model uses its voice, the same for every kind of move. */

/** A walking voice, as the scripts use. */
export const WALK = 0.35;
/** How far short of an edge a player means to go quiet. */
export const STOP = 0.45;
/** Ticks a jump's voice holds its peak before falling silent: a short "hup!". */
export const HOLD_TICKS = 2;

/** Where a jump's voice peaks: `thrust` aimed for, missed by `errorDb`, kept between silence and full. */
export function voicePeak(thrust: number, errorDb: number): number {
  return Math.min(1, Math.max(0, thrust + errorDb / RANGE_WIDTH_DB));
}

/** A jump's voice `k` ticks after it started: rising to `peak` over the model's rise, then held `hold` ticks. Null once it is over. */
export function hupVoice(k: number, peak: number, model: HumanModel, hold = HOLD_TICKS): number | null {
  if (k < model.riseTicks) return (peak * (k + 1)) / model.riseTicks;
  if (k < model.riseTicks + hold) return peak;
  return null;
}

/** The Run time a player acts, having seen at `now` that it is time: a reaction later, plus any wait of its own. */
export function goTime(now: number, model: HumanModel, late: number, linger = 0): number {
  return now + model.reactionSeconds + late + linger;
}

/** Whether Run time `now` has reached `at`. */
export function reached(now: number, at: number): boolean {
  return now + 1e-9 >= at;
}
