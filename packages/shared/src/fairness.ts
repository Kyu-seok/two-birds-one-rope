import { RANGE_WIDTH_DB } from "./loudness.ts";
import type { CheckOptions, CheckResult, PieceCheck, Plan, PlanShape, Tally } from "./fairness-types.ts";
import { ropePlans } from "./fairness-rope.ts";
import { HUMAN_MODEL, FLAWLESS } from "./human-model.ts";
import { PHYSICS } from "./physics.ts";
import { planShapes } from "./planner.ts";
import { crossesOnce, noFailures, playTries } from "./play-try.ts";
import { teethFor } from "./teeth.ts";

/**
 * Checking Pieces with Human Models (ADR 0009): a Piece is played many times by pairs of simulated
 * players with a real player's flaws, through the pure `stepWorld`, and the share that cross says
 * whether it is Fair. `checkPiece` is the one way in; `npm run fairness` and the tests both call it.
 */

/** How many tries `npm run fairness` gives each plan, and the seed every check starts from by default. */
export const DEFAULT_TRIES = 200;
export const DEFAULT_SEED = 1;

/** How far apart the Thrusts a plan may aim for are: 0.2 dB of voice. */
const THRUST_STEP = 0.01;
/** The Thrusts a plan may aim for: from the jump threshold to full. */
const THRUSTS = Array.from({ length: 41 }, (_, i) => Math.round((PHYSICS.jumpThreshold + i * THRUST_STEP) * 100) / 100);

/**
 * Plays `check` with pairs of Human Models, `tries` times per plan, from a fixed seed: the same
 * options always give the same result. Of the plans the planner puts together that a flawless
 * pair crosses, keeps the one careful pairs cross most often at the middle of its Thrust window,
 * then finds the Thrust they cross it most often with.
 */
export function checkPiece(check: PieceCheck, options: CheckOptions = {}): CheckResult {
  const { model = HUMAN_MODEL, tries = DEFAULT_TRIES, seed = DEFAULT_SEED } = options;
  const result = { name: check.name, tier: check.piece.tier };
  const noPlan = { ...result, plan: null, thrustWindow: null, fair: { rate: 0, tries: 0, failures: noFailures() }, teeth: null };
  const crosses = (plan: Plan) => crossesOnce(check, plan, FLAWLESS, seed);
  const fairFor = (plan: Plan) => playTries(check, plan, model, tries, seed);
  const teethOf = (plan: Plan) => teethFor(check.piece, plan, model, (careless, m) => playTries(check, careless, m, tries, seed));

  const shapes = planShapes(check);
  if (shapes[0]!(1).moves.length === 0) {
    // Nothing to hop: walking across is the plan, at any Thrust.
    const plan = shapes[0]!(1);
    return crosses(plan) ? { ...result, plan, thrustWindow: null, fair: fairFor(plan), teeth: teethOf(plan) } : noPlan;
  }

  let chosen: { shape: PlanShape; window: { from: number; to: number }; candidates: number[]; fair: Tally } | undefined;
  // Hopping every gap and step first, each way; then with the Rope at one of the gaps instead.
  for (const shape of [...shapes, ...ropePlans(check.piece, shapes[0]!)]) {
    // A Rope plan is first tried 1 dB apart: most don't cross at all, and each try of one is long.
    if (!shapes.includes(shape) && !THRUSTS.filter((_, i) => i % 5 === 0).some((t) => crosses(shape(t)))) continue;
    const window = widestRun(THRUSTS.filter((t) => crosses(shape(t))));
    if (!window) continue;
    const middle = (window.from + window.to) / 2;
    const candidates = THRUSTS.filter((t) => t >= window.from && t <= window.to).sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle));
    const fair = fairFor(shape(candidates[0]!));
    if (!chosen || fair.rate > chosen.fair.rate) chosen = { shape, window, candidates, fair };
    // Nothing beats every try crossing.
    if (fair.rate === 1) break;
  }
  if (!chosen) return noPlan;

  const { shape, window, candidates } = chosen;
  let best = { plan: shape(candidates[0]!), fair: chosen.fair };
  for (const t of candidates.slice(1)) {
    if (best.fair.rate === 1) break;
    const plan = shape(t);
    const fair = fairFor(plan);
    if (fair.rate > best.fair.rate) best = { plan, fair };
  }
  return { ...result, plan: best.plan, thrustWindow: { ...window, db: (window.to - window.from) * RANGE_WIDTH_DB }, fair: best.fair, teeth: teethOf(best.plan) };
}

/** The longest run of Thrusts in `crosses` that are a step apart. */
function widestRun(crosses: readonly number[]): { from: number; to: number } | null {
  let best: { from: number; to: number } | null = null;
  let start = 0;
  for (let i = 0; i < crosses.length; i++) {
    if (i > 0 && crosses[i]! - crosses[i - 1]! > THRUST_STEP * 1.01) start = i;
    if (!best || crosses[i]! - crosses[start]! > best.to - best.from) best = { from: crosses[start]!, to: crosses[i]! };
  }
  return best;
}
