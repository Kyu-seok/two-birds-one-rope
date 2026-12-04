import { BIRDS, partnerOf, type Bird, type PerBird } from "./bird.ts";
import { PIECES, fixedCourse, seededRandom, type Course, type Piece, type Tier } from "./course.ts";
import { RANGE_WIDTH_DB } from "./loudness.ts";
import { TICK_HZ } from "./messages.ts";
import { OPENING } from "./opening.ts";
import { PHYSICS, initialWorld, stepWorld, type WorldState } from "./physics.ts";
import { teethFor, type Teeth } from "./teeth.ts";
import { isRopeMove, ropePlans, ropeState, ropeVoice, type RopeMove, type RopeState } from "./fairness-rope.ts";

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
  /** Teeth's "one Bird alone": the partner out of step stays quiet this long (s), and nobody waits for a partner. */
  hangsBackSeconds?: number;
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
 * One macro-action of a plan. A hop: both Birds walk to `edge` and go quiet there; once both are
 * there, they hop it together, each aiming its voice's peak at `thrust`.
 */
export type Move = Hop | RopeMove;

export interface Hop {
  kind: "hop";
  edge: number;
  thrust: number;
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
  /** Nobody dropped, but the pair never got across in time. */
  | "stuck";

export const FAILURES: readonly Failure[] = ["bonk", "short", "overshoot", "stuck"];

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
  /** The Thrusts a flawless pair crosses with, and how wide that is in dB of voice. */
  thrustWindow: { from: number; to: number; db: number } | null;
  /** How careful pairs of Human Models do with the best plan. */
  fair: { rate: number; tries: number; failures: Record<Failure, number> };
  /** How careless pairs do with it: null if the Piece punishes no carelessness, or no plan crosses it. */
  teeth: Teeth | null;
}

/** The Thrusts a plan may aim for: from the jump threshold to full, a 0.2 dB step apart. */
const THRUSTS = Array.from({ length: 41 }, (_, i) => Math.round((PHYSICS.jumpThreshold + i * 0.01) * 100) / 100);

/**
 * Plays `check` with pairs of Human Models, `tries` times per plan, from a fixed seed: the same
 * options always give the same result. Finds the plan that crosses most often.
 */
export function checkPiece(check: PieceCheck, options: CheckOptions = {}): CheckResult {
  const { model = HUMAN_MODEL, tries = 200, seed = 1 } = options;
  const course = courseWith(check.piece);
  const result = { name: check.name, tier: check.piece.tier };
  const hops = (t: number) => planFor(check, t);
  let best: { plan: Plan; fair: CheckResult["fair"]; window: { from: number; to: number } } | undefined;
  // Hopping every gap and step first; then with the Rope at one of the gaps instead.
  for (const planAt of [hops, ...ropePlans(check.piece, hops)]) {
    const flawless = (t: number) => playTry(check, course, planAt(t), FLAWLESS, seededRandom(seed)) === "crossed";
    // A Rope plan is first tried 1 dB apart: most don't cross at all, and each try of one is long.
    if (planAt !== hops && !THRUSTS.filter((_, i) => i % 5 === 0).some(flawless)) continue;
    const crosses = THRUSTS.filter(flawless);
    const window = widestRun(crosses);
    if (!window) continue;
    const middle = (window.from + window.to) / 2;
    const candidates = THRUSTS.filter((t) => t >= window.from && t <= window.to).sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle));
    for (const t of candidates) {
      const plan = planAt(t);
      const fair = monteCarlo(check, course, plan, model, tries, seed);
      if (!best || fair.rate > best.fair.rate) best = { plan, fair, window };
      // Nothing beats every try crossing.
      if (best.fair.rate === 1) break;
    }
    if (best?.fair.rate === 1) break;
  }
  if (!best) return { ...result, plan: null, thrustWindow: null, fair: { rate: 0, tries: 0, failures: noFailures() }, teeth: null };
  const window = best.window;
  const teeth = teethFor(check.piece, best!.plan, model, (plan, m) => monteCarlo(check, course, plan, m, tries, seed));
  return { ...result, plan: best!.plan, thrustWindow: { ...window, db: (window.to - window.from) * RANGE_WIDTH_DB }, fair: best!.fair, teeth };
}

function noFailures(): Record<Failure, number> {
  return { bonk: 0, short: 0, overshoot: 0, stuck: 0 };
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

/** The plan for a stretch: hop every gap and step up in it together, aiming at `thrust`. */
function planFor(check: PieceCheck, thrust: number): Plan {
  const { from, to } = stretch(check);
  // A pit or dip (ground below 0) is jumped over like a gap.
  const walkable = check.piece.ground.filter((s) => s.height >= 0).sort((a, b) => a.from - b.from);
  const edges = walkable.slice(1).flatMap((s, i) => (s.from > walkable[i]!.to + 1e-9 ? [walkable[i]!.to] : s.height > walkable[i]!.height ? [s.from] : []));
  return { moves: edges.filter((e) => e >= from && e < to).map((edge) => ({ kind: "hop", edge, thrust }) as const) };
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
/** How far ahead of its partner a player walks on. */
const KEEP_CLOSE = 3;
/** A pair that hasn't moved for this long (s) is stuck. */
const STUCK_SECONDS = 2;
/** Ticks a hop's voice holds its peak before falling silent: a short "hup!". */
const HOLD_TICKS = 2;

/** One Human Model's state through a try. */
interface Player {
  /** How many ticks late it sees the world. */
  lag: number;
  /** Extra wait before a move made together, if it is the partner out of step. */
  late: number;
  /** How far its voice's peak misses, in dB, for each move. */
  errorsDb: number[];
  move: number;
  /** Run time at which it starts the move it is waiting at. */
  goAt: number | null;
  /** The tick its hop's voice started, and the tick it last ended. */
  hupFrom: number | null;
  hupEnded: number;
  rope: RopeState;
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
    move: 0,
    goAt: null,
    hupFrom: null,
    hupEnded: -Infinity,
    rope: ropeState(),
  });
  const players: PerBird<Player> = { pink: player("pink"), blue: player("blue") };

  const w0 = initialWorld();
  const history: WorldState[] = [{ ...w0, birds: { pink: { ...w0.birds.pink, x: from - 3 }, blue: { ...w0.birds.blue, x: from - 2 } } }];
  const bonked: PerBird<boolean> = { pink: false, blue: false };
  const tookOff: PerBird<number> = { pink: from - 3, blue: from - 2 };
  // A Rope move takes longer: a drop, a swing or a jump out, a climb.
  let still = { ...history[0]!.birds, at: 0 };
  const seconds = 8 + 3 * plan.moves.length + 6 * plan.moves.filter(isRopeMove).length;

  for (let i = 1; i <= seconds * TICK_HZ; i++) {
    const thrust = { pink: voice("pink", i), blue: voice("blue", i) };
    const w = stepWorld(history[i - 1]!, thrust, TICK, course);
    history.push(w);
    for (const bird of BIRDS) {
      const b = w.birds[bird];
      if (b.grounded) {
        bonked[bird] = false;
        tookOff[bird] = b.x;
      } else if (check.piece.ceilings.some((c) => b.x > c.from && b.x < c.to && Math.abs(b.y + PHYSICS.birdHeight - c.height) < 1e-6)) {
        bonked[bird] = true;
      }
    }
    // On the Rope a Bird drops below ground level by design: only both falling fails it.
    const dropped = BIRDS.find((bird) => w.birds[bird].y < 0 && !isRopeMove(plan.moves[players[bird].move]));
    if (dropped) return bonked[dropped] ? "bonk" : shortOrOver(check.piece, tookOff[dropped], w.birds[dropped].x);
    if (w.fallen) return "short";
    if (BIRDS.every((bird) => w.birds[bird].grounded && w.birds[bird].x > to)) return "crossed";
    // A pair that hasn't moved for a while is stuck for good: a Bird hanging still, or walking into a wall.
    if (BIRDS.some((bird) => Math.hypot(w.birds[bird].x - still[bird].x, w.birds[bird].y - still[bird].y) > 0.05)) still = { ...w.birds, at: i };
    else if (i - still.at > STUCK_SECONDS * TICK_HZ) return "stuck";
  }
  return "stuck";

  /** The Thrust a player's voice gives on tick `i`, deciding from what it sees of the world. */
  function voice(bird: Bird, i: number): number {
    const me = players[bird];
    const now = history[i - 1]!.time;
    const move = plan.moves[me.move];
    if (model.hangsBackSeconds !== undefined && bird === lateBird && now < model.hangsBackSeconds) return 0;
    if (isRopeMove(move)) {
      const seen = history[Math.max(0, i - 1 - me.lag)]!;
      const before = history[Math.max(0, i - 2 - me.lag)]!;
      const turn = { bird, i, now, seen, before, move, piece: check.piece, model, late: me.late, state: me.rope, normal };
      const thrust = ropeVoice(turn);
      if (thrust !== "done") return thrust;
      me.move++;
      me.rope = ropeState();
      return voice(bird, i);
    }
    if (me.hupFrom !== null && move) {
      const k = i - me.hupFrom;
      const peak = Math.min(1, Math.max(0, move.thrust + me.errorsDb[me.move]! / RANGE_WIDTH_DB));
      if (k < model.riseTicks) return (peak * (k + 1)) / model.riseTicks;
      if (k < model.riseTicks + HOLD_TICKS) return peak;
      me.hupFrom = null;
      me.goAt = null;
      me.hupEnded = i;
      // If it has to hop again, its voice misses afresh.
      me.errorsDb[me.move] = normal() * model.voicePeakErrorDb;
      return 0;
    }
    // After a hop, it waits to see where it landed: past the edge, the move is made; short of a
    // step, it hops again.
    if (i - 1 - me.lag <= me.hupEnded) return 0;
    const seen = history[Math.max(0, i - 1 - me.lag)]!;
    const self = seen.birds[bird];
    if (!self.grounded) return 0;
    if (move && self.x > move.edge + 1e-6) {
      me.move++;
      return voice(bird, i);
    }
    if (!move) return WALK;
    const partner = seen.birds[partnerOf(bird)];
    // It waits for a partner left behind (say, short of a step): a taut Rope would hold the partner down.
    if (model.hangsBackSeconds === undefined && partner.x < self.x - KEEP_CLOSE) return 0;
    if (self.x < move.edge - STOP) return WALK;
    // Quiet at the edge. Once both are seen there, hop, a reaction later.
    const ready = (x: number) => x >= move.edge - STOP && x <= move.edge;
    const partnerReady = partner.grounded && (ready(partner.x) || partner.x > move.edge);
    if (me.goAt === null && (model.hangsBackSeconds !== undefined || partnerReady) && ready(self.x)) me.goAt = now + model.reactionSeconds + me.late;
    if (me.goAt === null || now + 1e-9 < me.goAt) return 0;
    me.hupFrom = i;
    return voice(bird, i);
  }
}

/** Whether a Bird that took off at `tookOff` and dropped at `x` fell short of the ground past the gap, or flew past it. */
function shortOrOver(p: Piece, tookOff: number, x: number): Failure {
  const landing = p.ground.filter((s) => s.height >= 0).find((s) => s.from > tookOff + 1e-9);
  return landing && x > landing.to ? "overshoot" : "short";
}

/** A table of results, one row per Piece, for `npm run fairness`. */
export function fairnessReport(results: readonly CheckResult[]): string {
  const rows = [["Piece", "Tier", "Fair", "Teeth", "Aim", "Thrust window", "Most common failure"]];
  for (const r of results) {
    if (!r.plan || !r.thrustWindow) {
      rows.push([r.name, r.tier, "no plan crosses it", "", "", "", ""]);
      continue;
    }
    const w = r.thrustWindow;
    const failed = FAILURES.filter((f) => r.fair.failures[f] > 0).sort((a, b) => r.fair.failures[b] - r.fair.failures[a]);
    const common = failed[0] ? `${failed[0]} (${r.fair.failures[failed[0]]} of ${r.fair.tries})` : "none";
    rows.push([
      r.name,
      r.tier,
      `${Math.round(r.fair.rate * 100)}%`,
      r.teeth ? `${Math.round(r.teeth.rate * 100)}% ${r.teeth.carelessness}` : "none",
      r.plan.moves[0]?.thrust.toFixed(2) ?? "",
      `${w.from.toFixed(2)}–${w.to.toFixed(2)}, ${w.db.toFixed(1)} dB`,
      common,
    ]);
  }
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map((row) => row[i]!.length)));
  return rows.map((row) => row.map((cell, i) => cell.padEnd(widths[i]!)).join("  ").trimEnd()).join("\n");
}
