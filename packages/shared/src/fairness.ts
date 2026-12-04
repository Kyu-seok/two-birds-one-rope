import { BIRDS, partnerOf, type Bird, type PerBird } from "./bird.ts";
import { PIECES, fixedCourse, seededRandom, type Course, type Piece, type Tier } from "./course.ts";
import { RANGE_WIDTH_DB } from "./loudness.ts";
import { TICK_HZ } from "./messages.ts";
import { OPENING, OPENING_START } from "./opening.ts";
import { PHYSICS, inLedgeGrace, initialWorld, stepWorld, type WorldState } from "./physics.ts";
import { edgeAt, planShapes, waitOver, type PlanShape, type Wait } from "./planner.ts";
import { isBlowing } from "./hazards.ts";
import { teethFor, type Teeth } from "./teeth.ts";
import { ROPE_CHECKS, isRopeMove, ropePlans, ropeState, ropeVoice, type RopeMove, type RopeState } from "./fairness-rope.ts";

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

const openingPit = ROPE_CHECKS.find((c) => c.name === "opening pit")!;

/**
 * The whole Opening, as consecutive stretches from the start line to its end: no one aimed Thrust
 * crosses it all (the roof's dip takes the Rope, the together gap a near-full jump), so each
 * stretch gets its own plan. The roof and the pit are the stretches checked on their own above.
 */
export const OPENING_CHECKS: readonly PieceCheck[] = [
  // The Birds set off from the start line, as in a Run (a check starts them 3 m before its `from`).
  { name: "opening hop", piece: OPENING, from: OPENING_START + 3, to: CEILING_CHECKS[1]!.from },
  CEILING_CHECKS[1]!,
  { name: "opening together gap", piece: OPENING, from: CEILING_CHECKS[1]!.to, to: openingPit.from },
  openingPit,
];

/**
 * The whole Opening checked stretch by stretch with `checkPiece`: a careful pair crosses it only
 * if it crosses every stretch, so its Fair is the product of theirs (a stretch no plan crosses
 * counts 0). A stretch already in `checked` (with the same options) isn't checked again.
 */
export function checkOpening(options: CheckOptions = {}, checked: readonly CheckResult[] = []): { fair: number; stretches: CheckResult[] } {
  const stretches = OPENING_CHECKS.map((c) => checked.find((r) => r.name === c.name) ?? checkPiece(c, options));
  return { fair: stretches.reduce((fair, r) => fair * r.fair.rate, 1), stretches };
}

/**
 * One macro-action of a plan. A hop: both Birds walk to `edge` and go quiet there; once both are
 * there, they hop it together, each aiming its voice's peak at `thrust`.
 */
export type Move = Hop | RopeMove;

export interface Hop {
  kind: "hop";
  edge: number;
  thrust: number;
  /** In step, a spot apart: the Bird in front hops once its partner is ready a spot behind, and its partner hops onto the spot it left. */
  inStep?: boolean;
  /** Also wait at the edge for this before hopping. */
  wait?: Wait;
  /** Teeth's lingering: once both are ready to hop, stay this much longer first (s). */
  linger?: number;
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
  /** ...jumping while a gust blew it back. Also a pair that never got across because gusts kept blowing their hops back. */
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
  /** How careless pairs do with it: null if the Piece punishes no carelessness, or no plan crosses it. */
  teeth: Teeth | null;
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
  const noPlan = { ...result, plan: null, thrustWindow: null, fair: { rate: 0, tries: 0, failures: noFailures() }, teeth: null };
  const crosses = (plan: Plan) => playTry(check, course, plan, FLAWLESS, seededRandom(seed)) === "crossed";
  const fairFor = (plan: Plan) => monteCarlo(check, course, plan, model, tries, seed);
  const teethOf = (plan: Plan) => teethFor(check.piece, plan, model, (careless, m) => monteCarlo(check, course, careless, m, tries, seed));

  const shapes = planShapes(check);
  if (shapes[0]!(1).moves.length === 0) {
    // Nothing to hop: walking across is the plan, at any Thrust.
    const plan = shapes[0]!(1);
    return crosses(plan) ? { ...result, plan, thrustWindow: null, fair: fairFor(plan), teeth: teethOf(plan) } : noPlan;
  }

  let chosen: { shape: PlanShape; window: { from: number; to: number }; candidates: number[]; fair: CheckResult["fair"] } | undefined;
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
/** How far ahead of its partner a player walks on. */
const KEEP_CLOSE = 3;
/** The longest walk to a Piece's first edge (m): the time a try is given covers walking this far. */
const RUN_UP = 9;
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
  const blown: PerBird<boolean> = { pink: false, blue: false };
  const held: PerBird<boolean> = { pink: false, blue: false };
  let blownEver = false;
  const tookOff: PerBird<number> = { pink: from - 3, blue: from - 2 };
  // Time to walk and hop, and to wait for a calm or a platform at each edge that asks it, or into
  // a gust; a Rope move takes longer: a drop, a swing or a jump out, a climb.
  let still = { ...history[0]!.birds, at: 0 };
  /** Whether a player stands waiting for the calm or the platform this tick: that isn't stuck. */
  let waiting = false;
  const waits = plan.moves.filter((m) => isRopeMove(m) || m.wait).length + (check.piece.gusts?.length ? 1 : 0);
  // A longer walk to the first edge than any Piece has (the Opening's, from the start line) takes longer.
  const runUp = (plan.moves[0]?.edge ?? to) - history[0]!.birds.pink.x;
  const seconds = 8 + 3 * plan.moves.length + 6 * waits + Math.max(0, runUp - RUN_UP) / PHYSICS.walkSpeedMin;

  for (let i = 1; i <= seconds * TICK_HZ; i++) {
    waiting = false;
    const thrust = { pink: voice("pink", i), blue: voice("blue", i) };
    const w = stepWorld(history[i - 1]!, thrust, TICK, course);
    history.push(w);
    for (const bird of BIRDS) {
      const b = w.birds[bird];
      if (b.grounded) {
        bonked[bird] = false;
        blown[bird] = false;
        held[bird] = false;
        tookOff[bird] = b.x;
        continue;
      }
      if ((check.piece.gusts ?? []).some((g) => g.push < 0 && b.x >= g.from && b.x <= g.to && isBlowing(g, w.time))) blown[bird] = blownEver = true;
      const p = w.birds[partnerOf(bird)];
      if (p.grounded && p.x < b.x && Math.hypot(b.x - p.x, b.y - p.y) >= w.ropeLength - 0.05) held[bird] = true;
      if (check.piece.ceilings.some((c) => b.x > c.from && b.x < c.to && Math.abs(b.y + PHYSICS.birdHeight - c.height) < 1e-6)) {
        bonked[bird] = true;
      }
    }
    // On the Rope a Bird drops below ground level by design: only both falling fails it. Just off
    // a ledge, it can still jump.
    const dropped = BIRDS.find((bird) => w.birds[bird].y < 0 && !inLedgeGrace(w.birds[bird]) && !isRopeMove(plan.moves[players[bird].move]));
    if (dropped) return bonked[dropped] ? "bonk" : whyDropped(check.piece, w, dropped, tookOff[dropped], blown[dropped], held[dropped]);
    if (w.fallen) return "short";
    if (BIRDS.every((bird) => w.birds[bird].grounded && w.birds[bird].x > to)) return "crossed";
    // A pair that hasn't moved for a while is stuck for good: a Bird hanging still, or walking into a wall.
    if (waiting || BIRDS.some((bird) => Math.hypot(w.birds[bird].x - still[bird].x, w.birds[bird].y - still[bird].y) > 0.05)) still = { ...w.birds, at: i };
    else if (i - still.at > STUCK_SECONDS * TICK_HZ) break;
  }
  // Hopping into a gust that blows it back onto the near side, again and again.
  return blownEver ? "blown back" : "stuck";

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
    // Where a move's edge is, as this player sees it: it rides along with a moving platform.
    const edge = (k: number) => edgeAt(check.piece, plan.moves[k]!, seen.time);
    if (move && self.x > edge(me.move) + 1e-6) {
      me.move++;
      return voice(bird, i);
    }
    if (!move) return WALK;
    const partner = seen.birds[partnerOf(bird)];
    // It waits for a partner left behind (say, short of a step): a taut Rope would hold the partner down.
    if (model.hangsBackSeconds === undefined && partner.x < self.x - KEEP_CLOSE) return 0;
    if (self.x < edge(me.move) - STOP) return WALK;
    // Quiet at the edge. Once the partner is seen ready, or already past it (and the calm or the
    // platform is there), hop, a reaction later.
    const ready = (x: number, k: number) => k < plan.moves.length && x >= edge(k) - STOP && x <= edge(k) + 1e-6;
    const m = me.move;
    const pm = ((k) => (k < 0 ? plan.moves.length : k))(plan.moves.findIndex((_, k) => partner.x <= edge(k) + 1e-6));
    // One Bird alone (Teeth) waits for nobody.
    const partnerReady =
      model.hangsBackSeconds !== undefined ||
      (move.inStep
        ? (partner.grounded && ready(partner.x, pm) && (pm === m - 1 || (pm === m && self.x >= partner.x))) || pm >= m + 2 || (pm === plan.moves.length && partner.grounded)
        : partner.grounded && (ready(partner.x, m) || partner.x > edge(m)));
    const timed = waitOver(check.piece, move, seen.time);
    waiting ||= !timed;
    if (me.goAt === null && partnerReady && ready(self.x, m) && timed) me.goAt = now + model.reactionSeconds + me.late + (move.linger ?? 0);
    waiting ||= me.goAt !== null && now + 1e-9 < me.goAt;
    if (me.goAt === null || now + 1e-9 < me.goAt) return 0;
    me.hupFrom = i;
    return voice(bird, i);
  }
}

/**
 * Why `bird` dropped in `w`, having taken off at `tookOff`: `held` short by the Rope, its partner
 * standing behind, or `blown` back by a gust on the way.
 */
function whyDropped(p: Piece, w: WorldState, bird: Bird, tookOff: number, blown: boolean, held: boolean): Failure {
  const b = w.birds[bird];
  if (held) return "left behind";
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
  const rows = [["Piece", "Tier", "Fair", "Teeth", "Aim", "Thrust window", "Most common failure"]];
  for (const r of results) {
    if (!r.plan) {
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
      w ? `${w.from.toFixed(2)}–${w.to.toFixed(2)}, ${w.db.toFixed(1)} dB` : "no hops",
      common,
    ]);
  }
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map((row) => row[i]!.length)));
  return rows.map((row) => row.map((cell, i) => cell.padEnd(widths[i]!)).join("  ").trimEnd()).join("\n");
}
