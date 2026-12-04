import { BIRDS, partnerOf, type Bird, type PerBird } from "./bird.ts";
import { PIECES, fixedCourse, seededRandom, type Course, type Piece, type Tier } from "./course.ts";
import { RANGE_WIDTH_DB } from "./loudness.ts";
import { TICK_HZ } from "./messages.ts";
import { OPENING } from "./opening.ts";
import { PHYSICS, initialWorld, stepWorld, type WorldState } from "./physics.ts";
import { edgeAt, planShapes, waitOver, type PlanShape, type Wait } from "./planner.ts";
import { isBlowing } from "./hazards.ts";

/**
 * Checking Pieces with Human Models (ADR 0009): a Piece is played many times by pairs of simulated
 * players with a real player's flaws, through the pure `stepWorld`, and the share that cross says
 * whether it is Fair. `checkPiece` is the one way in; `npm run fairness` and the tests both call it.
 */

/**
 * A player's flaws. The numbers are estimates, kept here so they are easy to replace: a voice
 * accuracy test is to measure the voice error for real.
 */
export interface HumanModel {
  /** Round trip plus ping (ADR 0002/0003): a player sees the world, and is heard, this late. Drawn per try (s). */
  lagSeconds: readonly [min: number, max: number];
  /** How far a jump's peak voice misses the level aimed for: the standard deviation, in dB. */
  voicePeakErrorDb: number;
  /** Ticks a voice takes to rise from silence to its peak; the jump-boost window takes the peak. */
  riseTicks: number;
  /** From seeing it is time to act to acting (s). */
  reactionSeconds: number;
  /** In a move made together, one partner starts up to this much after the other. Drawn per try (s). */
  outOfStepSeconds: number;
}

export const HUMAN_MODEL: HumanModel = {
  lagSeconds: [0.1, 0.18],
  voicePeakErrorDb: 2.5,
  riseTicks: 3,
  reactionSeconds: 0.25,
  outOfStepSeconds: 0.15,
};

/** A Human Model with every flaw turned off: it plays like the perfect scripts. */
export const FLAWLESS: HumanModel = { lagSeconds: [0, 0], voicePeakErrorDb: 0, riseTicks: 1, reactionSeconds: 0, outOfStepSeconds: 0 };

/** What is checked: a Piece, or a stretch of one (`from`..`to`, in the Piece's own meters). */
export interface PieceCheck {
  name: string;
  piece: Piece;
  from?: number;
  to?: number;
}

const piece = (name: string): Piece => PIECES.find((p) => p.name === name)!;
const roof = OPENING.ceilings[0]!;

/** The Pieces where a gap sits under a low ceiling, the Opening's roof among them. */
export const CEILING_CHECKS: readonly PieceCheck[] = [
  { name: "low ceiling", piece: piece("low ceiling") },
  { name: "opening roof", piece: OPENING, from: roof.from - 3, to: roof.to + 1 },
  { name: "ceiling gap", piece: piece("ceiling gap") },
  { name: "ceiling run", piece: piece("ceiling run") },
];

/**
 * Every Piece `npm run fairness` checks, in the catalog's order: the Easy Pieces, the Opening's
 * roof, and the Medium and Hard Pieces crossed by timing and going together.
 */
export const PIECE_CHECKS: readonly PieceCheck[] = [
  ...["flat walk", "small gap", "gap", "steps", "step"].map((name) => ({ name, piece: piece(name) })),
  ...CEILING_CHECKS.slice(0, 2),
  ...["together gap", "crumbling platforms"].map((name) => ({ name, piece: piece(name) })),
  CEILING_CHECKS[2]!,
  ...["moving platform", "gusts", "narrow pillars"].map((name) => ({ name, piece: piece(name) })),
  CEILING_CHECKS[3]!,
];

/**
 * One macro-action of a plan. A hop: both Birds walk to `edge` and go quiet there; once both are
 * there, they hop it together, each aiming its voice's peak at `thrust`.
 */
export interface Move {
  kind: "hop";
  edge: number;
  thrust: number;
  /** In step, a spot apart: the Bird in front hops once its partner is ready a spot behind, and its partner hops onto the spot it left. */
  inStep?: boolean;
  /** Also wait at the edge for this before hopping. */
  wait?: Wait;
}

/** What a pair of players sets out to do, move by move, in the Piece's meters. */
export interface Plan {
  moves: readonly Move[];
}

/** How a try that didn't cross went wrong: the first Bird to drop below ground level did so by... */
export type Failure =
  /** ...hitting its head on a ceiling. */
  | "bonk"
  /** ...landing short of the ground beyond the gap (or never jumping at all). */
  | "short"
  /** ...flying past it, into the next gap. */
  | "overshoot"
  /** ...standing on, or landing where, a crumbling platform gave way. */
  | "crumbled"
  /** ...jumping while a gust blew it back. */
  | "blown back"
  /** ...jumping while its partner stayed behind, so the Rope held it short. */
  | "left behind"
  /** Nobody dropped, but the pair never got across in time. */
  | "stuck";

export const FAILURES: readonly Failure[] = ["bonk", "short", "overshoot", "crumbled", "blown back", "left behind", "stuck"];

export interface CheckOptions {
  model?: HumanModel;
  /** How many tries each plan gets. */
  tries?: number;
  seed?: number;
}

export interface CheckResult {
  name: string;
  tier: Tier;
  /** The best plan found, or null if not even a flawless pair crosses with any. */
  plan: Plan | null;
  /** The Thrusts a flawless pair crosses with, and how wide that is in dB of voice; null for a plan with no hops. */
  thrustWindow: { from: number; to: number; db: number } | null;
  /** How careful pairs of Human Models do with the best plan. */
  fair: { rate: number; tries: number; failures: Record<Failure, number> };
}

/** The Thrusts a plan may aim for: from the jump threshold to full, a 0.2 dB step apart. */
const THRUSTS = Array.from({ length: 41 }, (_, i) => Math.round((PHYSICS.jumpThreshold + i * 0.01) * 100) / 100);

/**
 * Plays `check` with pairs of Human Models, `tries` times per plan, from a fixed seed: the same
 * options always give the same result. Of the plans the planner puts together that a flawless
 * pair crosses, keeps the one careful pairs cross most often at the middle of its Thrust window,
 * then finds the Thrust they cross it most often with.
 */
export function checkPiece(check: PieceCheck, options: CheckOptions = {}): CheckResult {
  const { model = HUMAN_MODEL, tries = 200, seed = 1 } = options;
  const course = courseWith(check.piece);
  const result = { name: check.name, tier: check.piece.tier };
  const noPlan = { ...result, plan: null, thrustWindow: null, fair: { rate: 0, tries: 0, failures: noFailures() } };
  const crosses = (plan: Plan) => playTry(check, course, plan, FLAWLESS, seededRandom(seed)) === "crossed";
  const fairFor = (plan: Plan) => monteCarlo(check, course, plan, model, tries, seed);

  const shapes = planShapes(check);
  if (shapes[0]!(1).moves.length === 0) {
    // Nothing to hop: walking across is the plan, at any Thrust.
    const plan = shapes[0]!(1);
    return crosses(plan) ? { ...result, plan, thrustWindow: null, fair: fairFor(plan) } : noPlan;
  }

  let chosen: { shape: PlanShape; window: { from: number; to: number }; candidates: number[]; rate: number } | undefined;
  for (const shape of shapes) {
    const window = widestRun(THRUSTS.filter((t) => crosses(shape(t))));
    if (!window) continue;
    const middle = (window.from + window.to) / 2;
    const candidates = THRUSTS.filter((t) => t >= window.from && t <= window.to).sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle));
    const { rate } = fairFor(shape(candidates[0]!));
    if (!chosen || rate > chosen.rate) chosen = { shape, window, candidates, rate };
  }
  if (!chosen) return noPlan;

  let best: { plan: Plan; fair: CheckResult["fair"] } | undefined;
  for (const t of chosen.candidates) {
    const plan = chosen.shape(t);
    const fair = fairFor(plan);
    if (!best || fair.rate > best.fair.rate) best = { plan, fair };
  }
  const { window } = chosen;
  return { ...result, plan: best!.plan, thrustWindow: { ...window, db: (window.to - window.from) * RANGE_WIDTH_DB }, fair: best!.fair };
}

function noFailures(): Record<Failure, number> {
  return { bonk: 0, short: 0, overshoot: 0, crumbled: 0, "blown back": 0, "left behind": 0, stuck: 0 };
}

function monteCarlo(check: PieceCheck, course: Course, plan: Plan, model: HumanModel, tries: number, seed: number): CheckResult["fair"] {
  const failures = noFailures();
  let crossed = 0;
  for (let i = 0; i < tries; i++) {
    // Each try has its own stream, so every plan meets the same pairs.
    const outcome = playTry(check, course, plan, model, seededRandom(seed * 7919 + i));
    if (outcome === "crossed") crossed++;
    else failures[outcome]++;
  }
  return { rate: crossed / tries, tries, failures };
}

/** The longest run of consecutive Thrusts in `crosses`. */
function widestRun(crosses: readonly number[]): { from: number; to: number } | null {
  let best: { from: number; to: number } | null = null;
  let start = 0;
  for (let i = 0; i < crosses.length; i++) {
    if (i > 0 && crosses[i]! - crosses[i - 1]! > 0.0101) start = i;
    if (!best || crosses[i]! - crosses[start]! > best.to - best.from) best = { from: crosses[start]!, to: crosses[i]! };
  }
  return best;
}

function stretch(check: PieceCheck): { from: number; to: number } {
  return { from: check.from ?? 0, to: check.to ?? check.piece.length };
}

/** The Piece at 0 m, with flat ground before and after it. */
function courseWith(p: Piece): Course {
  const flat = (length: number): Piece => ({ name: "flat", tier: "easy", length, ground: [{ from: 0, to: length, height: 0 }], ceilings: [] });
  return fixedCourse([
    { x: -30, piece: flat(30) },
    { x: 0, piece: p },
    { x: p.length, piece: flat(40) },
  ]);
}

const TICK = 1 / TICK_HZ;
/** A walking voice, as the scripts use. */
const WALK = 0.35;
/** How far short of an edge a player means to go quiet. */
const STOP = 0.45;
/** Ticks a hop's voice holds its peak before falling silent: a short "hup!". */
const HOLD_TICKS = 2;

/** One Human Model's state through a try. */
interface Player {
  /** How many ticks late it sees the world. */
  lag: number;
  /** Extra wait before a move made together, if it is the partner out of step. */
  late: number;
  /** How far its voice's peak misses, in dB, for each hop. */
  errorsDb: number[];
  /** How many hops it has made. */
  hops: number;
  /** Run time at which it starts the move it is waiting at. */
  goAt: number | null;
  /** The tick its hop's voice started, and the move it is. */
  hupFrom: number | null;
  hup?: Move;
}

/** Plays `plan` once with a pair of Human Models whose flaws are drawn from `random`. */
function playTry(check: PieceCheck, course: Course, plan: Plan, model: HumanModel, random: () => number): "crossed" | Failure {
  const { from, to } = stretch(check);
  const lateBird: Bird = random() < 0.5 ? "pink" : "blue";
  const outOfStep = random() * model.outOfStepSeconds;
  const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const player = (bird: Bird): Player => ({
    lag: Math.round((model.lagSeconds[0] + random() * (model.lagSeconds[1] - model.lagSeconds[0])) * TICK_HZ),
    late: bird === lateBird ? outOfStep : 0,
    errorsDb: plan.moves.map(() => normal() * model.voicePeakErrorDb),
    hops: 0,
    goAt: null,
    hupFrom: null,
  });
  const players: PerBird<Player> = { pink: player("pink"), blue: player("blue") };

  const w0 = initialWorld();
  const history: WorldState[] = [{ ...w0, birds: { pink: { ...w0.birds.pink, x: from - 3 }, blue: { ...w0.birds.blue, x: from - 2 } } }];
  const bonked: PerBird<boolean> = { pink: false, blue: false };
  const blown: PerBird<boolean> = { pink: false, blue: false };
  const tookOff: PerBird<number> = { pink: from - 3, blue: from - 2 };
  // Time to walk and hop, and to wait for a calm or a platform at each edge that asks it.
  const seconds = 8 + 3 * plan.moves.length + 6 * plan.moves.filter((m) => m.wait).length;

  for (let i = 1; i <= seconds * TICK_HZ; i++) {
    const thrust = { pink: voice("pink", i), blue: voice("blue", i) };
    const w = stepWorld(history[i - 1]!, thrust, TICK, course);
    history.push(w);
    for (const bird of BIRDS) {
      const b = w.birds[bird];
      if (b.grounded) {
        bonked[bird] = false;
        blown[bird] = false;
        tookOff[bird] = b.x;
        continue;
      }
      if ((check.piece.gusts ?? []).some((g) => g.push < 0 && b.x >= g.from && b.x <= g.to && isBlowing(g, w.time))) blown[bird] = true;
      if (check.piece.ceilings.some((c) => b.x > c.from && b.x < c.to && Math.abs(b.y + PHYSICS.birdHeight - c.height) < 1e-6)) {
        bonked[bird] = true;
      }
    }
    const dropped = BIRDS.find((bird) => w.birds[bird].y < 0);
    if (dropped) return bonked[dropped] ? "bonk" : whyDropped(check.piece, w, dropped, tookOff[dropped], blown[dropped]);
    if (BIRDS.every((bird) => w.birds[bird].grounded && w.birds[bird].x > to)) return "crossed";
  }
  return "stuck";

  /** The Thrust a player's voice gives on tick `i`, deciding from what it sees of the world. */
  function voice(bird: Bird, i: number): number {
    const me = players[bird];
    const now = history[i - 1]!.time;
    if (me.hupFrom !== null && me.hup) {
      const k = i - me.hupFrom;
      const peak = Math.min(1, Math.max(0, me.hup.thrust + me.errorsDb[me.hops % me.errorsDb.length]! / RANGE_WIDTH_DB));
      if (k < model.riseTicks) return (peak * (k + 1)) / model.riseTicks;
      if (k < model.riseTicks + HOLD_TICKS) return peak;
      me.hupFrom = null;
      me.goAt = null;
      me.hops++;
      return 0;
    }
    const seen = history[Math.max(0, i - 1 - me.lag)]!;
    const self = seen.birds[bird];
    if (!self.grounded) return 0;
    // The next edge ahead of a Bird, as this player sees it.
    const edge = (k: number) => edgeAt(check.piece, plan.moves[k]!, seen.time);
    const next = (x: number) => {
      const k = plan.moves.findIndex((_, j) => x < edge(j));
      return k < 0 ? plan.moves.length : k;
    };
    const ready = (x: number, k: number) => k < plan.moves.length && x >= edge(k) - STOP;
    const m = next(self.x);
    const move = plan.moves[m];
    if (!move) return WALK;
    if (!ready(self.x, m)) return WALK;
    // Quiet at the edge. Once the partner is seen ready (and the calm or the platform is there), hop, a reaction later.
    const partner = seen.birds[partnerOf(bird)];
    const pm = next(partner.x);
    const partnerReady = move.inStep
      ? (partner.grounded && ready(partner.x, pm) && (pm === m - 1 || (pm === m && self.x >= partner.x))) || pm >= m + 2 || (pm === plan.moves.length && partner.grounded)
      : partner.grounded && pm === m && ready(partner.x, m);
    if (me.goAt === null && partnerReady && waitOver(check.piece, move, seen.time)) me.goAt = now + model.reactionSeconds + me.late;
    if (me.goAt === null || now + 1e-9 < me.goAt) return 0;
    me.hupFrom = i;
    me.hup = move;
    return voice(bird, i);
  }
}

/** Why `bird` dropped in `w`, having taken off at `tookOff`, `blown` back by a gust on the way. */
function whyDropped(p: Piece, w: WorldState, bird: Bird, tookOff: number, blown: boolean): Failure {
  const b = w.birds[bird];
  const partner = w.birds[partnerOf(bird)];
  if (partner.grounded && partner.x < b.x && Math.hypot(b.x - partner.x, b.y - partner.y) >= w.ropeLength - 0.05) return "left behind";
  if (blown) return "blown back";
  if (p.ground.some((s) => s.crumble && b.x >= s.from && b.x <= s.to)) return "crumbled";
  return shortOrOver(p, tookOff, b.x);
}

/** Whether a Bird that took off at `tookOff` and dropped at `x` fell short of the ground past the gap, or flew past it. */
function shortOrOver(p: Piece, tookOff: number, x: number): Failure {
  const landing = p.ground.filter((s) => s.height >= 0).find((s) => s.from > tookOff + 1e-9);
  return landing && x > landing.to ? "overshoot" : "short";
}

/** A table of results, one row per Piece, for `npm run fairness`. */
export function fairnessReport(results: readonly CheckResult[]): string {
  const rows = [["Piece", "Tier", "Fair", "Aim", "Thrust window", "Most common failure"]];
  for (const r of results) {
    if (!r.plan) {
      rows.push([r.name, r.tier, "no plan crosses it", "", "", ""]);
      continue;
    }
    const w = r.thrustWindow;
    const failed = FAILURES.filter((f) => r.fair.failures[f] > 0).sort((a, b) => r.fair.failures[b] - r.fair.failures[a]);
    const common = failed[0] ? `${failed[0]} (${r.fair.failures[failed[0]]} of ${r.fair.tries})` : "none";
    rows.push([
      r.name,
      r.tier,
      `${Math.round(r.fair.rate * 100)}%`,
      r.plan.moves[0]?.thrust.toFixed(2) ?? "",
      w ? `${w.from.toFixed(2)}–${w.to.toFixed(2)}, ${w.db.toFixed(1)} dB` : "no hops",
      common,
    ]);
  }
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map((row) => row[i]!.length)));
  return rows.map((row) => row.map((cell, i) => cell.padEnd(widths[i]!)).join("  ").trimEnd()).join("\n");
}
