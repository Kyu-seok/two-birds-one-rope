import type { Bird } from "./bird.ts";
import type { Piece, Tier } from "./course.ts";
import type { WorldState } from "./physics.ts";

/**
 * The words of checking Pieces with Human Models (ADR 0009), shared by the plan search, the try
 * simulation, the Rope moves, the planner, Teeth and the reports. Types only: no module here
 * imports another checking module for its types.
 */

/**
 * A player's flaws. The numbers are estimates, kept in `human-model.ts` so they are easy to
 * replace: a voice accuracy test is to measure the voice error for real.
 */
export interface HumanModel {
  /** Round trip plus ping (ADR 0002/0003): a player sees the world this late. The whole round trip is put on what it sees: its voice moves its Bird at once. Drawn per try (s). */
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

/** What is checked: a Piece, or a stretch of one (`from`..`to`, in the Piece's own meters). */
export interface PieceCheck {
  name: string;
  piece: Piece;
  from?: number;
  to?: number;
  /** Plan hops only, never the Rope: to see how a stretch goes for pairs that don't drop in and climb out. */
  hopsOnly?: boolean;
  /**
   * A Piece no one plan crosses, checked as consecutive stretches of `piece` (laid out on it, so a
   * varied Piece moves them too): a pair crosses it only if it crosses every stretch in turn.
   */
  stretches?: (piece: Piece) => readonly PieceCheck[];
}

/** What a pair waits for at an edge before hopping, besides each other. */
export type Wait =
  /** The calm between gusts, with enough of it left to hop across. */
  | "calm"
  /** The gap to the next ground near its narrowest: a moving platform close. */
  | "near";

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
  /** Once both are ready to hop, stay this much longer first (s): Teeth's lingering, or a late take-off. */
  linger?: number;
}

/**
 * Anchor and swing: both walk to the lip at `edge` and go quiet. The Bird behind anchors there,
 * silent; the one in front walks off and, hanging well below the lip, swings across with its voice
 * at `thrust` until it catches the far ledge. Over a pit with a floor it jumps out of the pit
 * instead, again each time it falls back.
 */
export interface Swing {
  kind: "swing";
  edge: number;
  thrust: number;
  /** Once both are ready at the lip, stay this much longer before setting off (s): a late take-off. */
  linger?: number;
}

/** Haul: the Bird across walks on, hauling; the one left behind walks off the lip and climbs, talking at `thrust`. */
export interface Haul {
  kind: "haul";
  edge: number;
  thrust: number;
}

export type RopeMove = Swing | Haul;

/** What a pair of players sets out to do, move by move, in the Piece's meters. */
export interface Plan {
  moves: readonly Move[];
}

/** One way of crossing a Piece, at any Thrust: every hop aims at `thrust`. */
export type PlanShape = (thrust: number) => Plan;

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

/** How a batch of tries went: the share that counts (crossed, for Fair; failed, for Teeth), out of how many, and how those that failed did. */
export interface Tally {
  rate: number;
  tries: number;
  failures: Record<Failure, number>;
}

/** The careless play a Piece exists to punish (the glossary's Teeth). */
export type Carelessness = "too loud" | "too soft" | "ignoring timing" | "one Bird alone";

/** How careless pairs did: the share that failed, and how. */
export interface Teeth extends Tally {
  carelessness: Carelessness;
}

/** What a player sees and knows on its turn at a move: the tick it is choosing its voice for. */
export interface Turn<M extends Move = Move> {
  bird: Bird;
  /** The tick it is choosing its voice for, and the Run time it sees then. */
  i: number;
  now: number;
  /** The tick it sees the world at, a lag late; the world then, and a tick before that. */
  seenTick: number;
  seen: WorldState;
  before: WorldState;
  plan: Plan;
  /** The move it is at, and where that is in the plan. */
  move: M;
  index: number;
  piece: Piece;
  model: HumanModel;
  /** Extra wait before setting off, for the partner out of step. */
  late: number;
  /** A standard normal draw, for how far each jump's voice misses. */
  normal: () => number;
  /** Set by a move whose player stands waiting for the calm or the platform this tick: that isn't stuck. */
  waiting: boolean;
}

/** How one kind of move is played: the one place that kind's behaviour lives. */
export interface MoveKind<M extends Move, S> {
  /** A player's state as it starts the move; `errorDb` is how far its first jump's voice will miss. */
  start(errorDb: number): S;
  /** The Thrust the player's voice gives this turn, or "done" once it sees the move made. */
  voice(turn: Turn<M>, state: S): number | "done";
  /** Whether a Bird making it may drop below ground level by design: it hangs on the Rope. */
  hangs: boolean;
  /** Whether it takes longer than walking and hopping: a wait for the calm or a platform, or a drop, swing and climb. */
  slow(move: M): boolean;
}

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
  /**
   * How late a flawless pair can take off, every take-off of the plan (s after the moment to go: the
   * partner ready, the calm or the platform there), and still cross; Infinity if any time will do.
   * Null if no plan crosses, or for a check made stretch by stretch.
   */
  timingWindow: number | null;
  /** How careful pairs of Human Models do with the best plan. */
  fair: Tally;
  /** How careless pairs do with it: null if the Piece punishes no carelessness, or no plan crosses it. */
  teeth: Teeth | null;
  /** For a check made stretch by stretch, each stretch's result. */
  stretches?: CheckResult[];
}
