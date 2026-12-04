import { RANGE_WIDTH_DB } from "./loudness.ts";
import { FAILURES, type CheckOptions, type CheckResult, type HumanModel, type PieceCheck, type Plan, type PlanShape } from "./fairness-types.ts";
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

/**
 * The plan and its Thrust are chosen on tries of their own: always this many, from this seed, so
 * the choice is the same whatever `tries` a check asks for (the CI gate's and `npm run fairness`'s
 * agree), and the chosen plan is then scored on tries it wasn't chosen on, so its Fair doesn't
 * read high from being the luckiest of many.
 */
const SEARCH_TRIES = 40;
const SEARCH_SEED = 1_000_003;

/** How far apart the Thrusts a plan may aim for are: 0.2 dB of voice. */
const THRUST_STEP = 0.01;
/** The Thrusts a plan may aim for: from the jump threshold to full. */
const THRUSTS = Array.from({ length: 41 }, (_, i) => Math.round((PHYSICS.jumpThreshold + i * THRUST_STEP) * 100) / 100);

/**
 * Plays `check` with pairs of Human Models from fixed seeds: the same options always give the same
 * result. Of the plans the planner puts together that a flawless pair crosses, it chooses the one
 * careful pairs cross most often at the middle of its Thrust window, then the Thrust they cross it
 * most often with (on `SEARCH_TRIES` tries from `SEARCH_SEED`); then it plays that plan `tries`
 * times from `seed` for its Fair and its Teeth.
 */
export function checkPiece(check: PieceCheck, options: CheckOptions = {}): CheckResult {
  if (check.stretches) return checkStretches(check, check.stretches(check.piece), options);
  const { model = HUMAN_MODEL, tries = DEFAULT_TRIES, seed = DEFAULT_SEED } = options;
  const result = { name: check.name, tier: check.piece.tier };
  const chosen = choosePlan(check, model);
  if (!chosen) return { ...result, plan: null, thrustWindow: null, timingWindow: null, fair: { rate: 0, tries: 0, failures: noFailures() }, teeth: null };
  const { plan, thrustWindow } = chosen;
  return {
    ...result,
    plan,
    thrustWindow,
    timingWindow: timingWindow(check, plan),
    fair: playTries(check, plan, model, tries, seed),
    teeth: teethFor(check.piece, plan, model, (careless, m) => playTries(check, careless, m, tries, seed)),
  };
}

interface Choice {
  plan: Plan;
  thrustWindow: CheckResult["thrustWindow"];
}

/** Choices already made: a choice depends only on the check and the Human Model. */
const choices = new WeakMap<PieceCheck, Map<HumanModel, Choice | null>>();

/**
 * The plan to check `check` with: of the plans the planner puts together that a flawless pair
 * crosses, the one pairs of `model` cross most often at the middle of its Thrust window, aimed at
 * the Thrust in that window they cross it most often with (nearest the middle, on a tie). Null if
 * no plan crosses.
 */
function choosePlan(check: PieceCheck, model: HumanModel): Choice | null {
  const known = choices.get(check) ?? new Map<HumanModel, Choice | null>();
  choices.set(check, known);
  if (!known.has(model)) known.set(model, searchPlans(check, model));
  return known.get(model)!;
}

function searchPlans(check: PieceCheck, model: HumanModel): Choice | null {
  const crosses = (plan: Plan) => crossesOnce(check, plan, FLAWLESS, SEARCH_SEED);
  const fairFor = (plan: Plan) => playTries(check, plan, model, SEARCH_TRIES, SEARCH_SEED).rate;

  const shapes = planShapes(check);
  if (shapes[0]!(1).moves.length === 0) {
    // Nothing to hop: walking across is the plan, at any Thrust.
    const plan = shapes[0]!(1);
    return crosses(plan) ? { plan, thrustWindow: null } : null;
  }

  let chosen: { shape: PlanShape; window: { from: number; to: number }; aims: number[]; rate: number } | undefined;
  // Hopping every gap and step first, each way; then with the Rope at one of the gaps instead.
  for (const shape of [...shapes, ...(check.hopsOnly ? [] : ropePlans(check.piece, shapes[0]!))]) {
    // A Rope plan is first tried 1 dB apart: most don't cross at all, and each try of one is long.
    if (!shapes.includes(shape) && !THRUSTS.filter((_, i) => i % 5 === 0).some((t) => crosses(shape(t)))) continue;
    const window = widestRun(THRUSTS.filter((t) => crosses(shape(t))));
    if (!window) continue;
    const aims = aimsIn(window);
    const rate = fairFor(shape(aims[0]!));
    if (!chosen || rate > chosen.rate) chosen = { shape, window, aims, rate };
    // Nothing beats every try crossing.
    if (rate === 1) break;
  }
  if (!chosen) return null;

  // The aims nearest the middle first: the first crossed most often wins, and nothing beats every try crossing.
  const { shape, window, aims } = chosen;
  let best = { aim: aims[0]!, rate: chosen.rate };
  for (const aim of aims.slice(1)) {
    if (best.rate === 1) break;
    const rate = fairFor(shape(aim));
    if (rate > best.rate) best = { aim, rate };
  }
  return { plan: shape(best.aim), thrustWindow: { ...window, db: (window.to - window.from) * RANGE_WIDTH_DB } };
}

/**
 * `check` crossed stretch by stretch: a careful pair crosses it only if it crosses every stretch,
 * so its Fair is the product of theirs (a stretch no plan crosses counts 0), and its failures are
 * theirs added up. Its plan is theirs in turn, if each has one.
 */
function checkStretches(check: PieceCheck, stretches: readonly PieceCheck[], options: CheckOptions): CheckResult {
  const results = stretches.map((c) => checkPiece(c, options));
  const failures = noFailures();
  for (const r of results) for (const f of FAILURES) failures[f] += r.fair.failures[f];
  const plans = results.map((r) => r.plan);
  return {
    name: check.name,
    tier: check.piece.tier,
    plan: plans.every((p) => p !== null) ? { moves: plans.flatMap((p) => p!.moves) } : null,
    thrustWindow: null,
    timingWindow: null,
    fair: { rate: results.reduce((rate, r) => rate * r.fair.rate, 1), tries: Math.max(...results.map((r) => r.fair.tries)), failures },
    teeth: null,
    stretches: results,
  };
}

/** How much later than the moment to go the timing window is looked for, and in what steps (s). */
const LATEST = 2;
const LATE_STEP = 0.1;

/** How late a flawless pair can take off, every take-off of `plan`, and still cross `check`: up to `LATEST`, else Infinity. */
function timingWindow(check: PieceCheck, plan: Plan): number {
  const takesOff = plan.moves.some((m) => m.kind !== "haul");
  if (!takesOff) return Infinity;
  for (let k = 1; k * LATE_STEP <= LATEST + 1e-9; k++) {
    if (!crossesOnce(check, late(plan, k * LATE_STEP), FLAWLESS, SEARCH_SEED)) return Math.round((k - 1) * LATE_STEP * 10) / 10;
  }
  return Infinity;
}

/** `plan` with every take-off (a hop, or setting off to swing) `seconds` late. */
function late(plan: Plan, seconds: number): Plan {
  return { moves: plan.moves.map((m) => (m.kind === "haul" ? m : { ...m, linger: (m.linger ?? 0) + seconds })) };
}

/** At most how many Thrusts in a window a plan is tried at, to choose its aim. */
const AIMS = 9;

/** The Thrusts in `window` a plan is tried at, evenly apart, nearest its middle first. */
function aimsIn(window: { from: number; to: number }): number[] {
  const middle = (window.from + window.to) / 2;
  const inWindow = THRUSTS.filter((t) => t >= window.from && t <= window.to);
  const stride = Math.ceil(inWindow.length / AIMS);
  const centre = inWindow.reduce((best, t, i) => (Math.abs(t - middle) < Math.abs(inWindow[best]! - middle) ? i : best), 0);
  return inWindow.filter((_, i) => (i - centre) % stride === 0).sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle));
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
