import { partnerOf, type Bird } from "./bird.ts";
import { PIECES, type Piece } from "./course.ts";
import type { HumanModel, Move, PieceCheck, Plan } from "./fairness.ts";
import { RANGE_WIDTH_DB } from "./loudness.ts";
import { OPENING } from "./opening.ts";
import type { BirdState, WorldState } from "./physics.ts";

/**
 * The planner's Rope moves (ADR 0009), as the rope swing script in `hazard-pieces.test.ts` plays
 * them: one Bird anchors silent at a lip while the other drops off it and gets across with a
 * jump-level voice, then the one across hauls its partner up while it climbs.
 */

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
}

/** Haul: the Bird across walks on, hauling; the one left behind walks off the lip and climbs, talking at `thrust`. */
export interface Haul {
  kind: "haul";
  edge: number;
  thrust: number;
}

export type RopeMove = Swing | Haul;

const piece = (name: string): Piece => PIECES.find((p) => p.name === name)!;
const pit = OPENING.ground.find((s) => s.height < -1)!;

/** The stretches that take the Rope: the rope swing, and the Opening's pit (to the Opening's end). */
export const ROPE_CHECKS: readonly PieceCheck[] = [
  { name: "rope swing", piece: piece("rope swing") },
  { name: "opening pit", piece: OPENING, from: pit.from - 3, to: OPENING.length },
];

export function isRopeMove(move: Move | undefined): move is RopeMove {
  return move?.kind === "swing" || move?.kind === "haul";
}

/**
 * The plans with Rope moves, for `hops`, the plan that hops every gap and step: each gap in turn
 * taken by anchor, swing and haul instead. (Not two gaps at once yet: no stretch checked needs it.)
 */
export function ropePlans(p: Piece, hops: (thrust: number) => Plan): ((thrust: number) => Plan)[] {
  const gaps = hops(1).moves.filter((m) => isGap(p, m.edge)).map((m) => m.edge);
  const roped = (edges: readonly number[]) => (thrust: number): Plan => ({
    moves: hops(thrust).moves.flatMap((m): Move[] =>
      edges.includes(m.edge) ? [{ kind: "swing", edge: m.edge, thrust }, { kind: "haul", edge: m.edge, thrust: WALK }] : [m],
    ),
  });
  return gaps.map((g) => roped([g]));
}

/** Whether `edge` is the lip of a gap (rather than the foot of a step). */
function isGap(p: Piece, edge: number): boolean {
  return farSide(p, edge) > edge + 1e-9;
}

/** Where the ground past the gap at `edge` starts. */
function farSide(p: Piece, edge: number): number {
  return Math.min(...p.ground.filter((s) => s.height >= 0 && s.from >= edge - 1e-9).map((s) => s.from));
}

const WALK = 0.35;
const STOP = 0.45;
/** A hanging Bird that moves less than this a tick (m), for `STILL_TICKS` ticks, is still. */
const STILL = 0.01;
const STILL_TICKS = 5;
/** Ticks a jump out of a pit holds its peak: a short "hup!". */
const HOLD_TICKS = 2;

/** One Human Model's progress through a Rope move. */
export interface RopeState {
  /** Run time at which it sets off from the lip. */
  goAt: number | null;
  role: "anchor" | "swinger" | null;
  /** Run time it first saw itself ready to swing or jump out. */
  since: number | null;
  /** Ticks it has seen itself hang still. */
  still: number;
  /** The voice it is making: from which tick, at what peak, held how many ticks. */
  from: number | null;
  peak: number;
  hold: number;
}

export function ropeState(): RopeState {
  return { goAt: null, role: null, since: null, still: 0, from: null, peak: 0, hold: 0 };
}

/** What a player's turn at a Rope move sees and knows. */
export interface RopeTurn {
  bird: Bird;
  /** The tick it is choosing its voice for, and the Run time it sees. */
  i: number;
  now: number;
  /** The world as it sees it, a lag late, and a tick before that. */
  seen: WorldState;
  before: WorldState;
  move: RopeMove;
  piece: Piece;
  model: HumanModel;
  /** Extra wait before setting off, for the partner out of step. */
  late: number;
  state: RopeState;
  /** A standard normal draw, for how far each attempt's voice misses. */
  normal: () => number;
}

/** The Thrust a player's voice gives this tick for a Rope move, or "done" once it sees the move made. */
export function ropeVoice(turn: RopeTurn): number | "done" {
  const { seen, bird, move, piece: p } = turn;
  const self = seen.birds[bird];
  const partner = seen.birds[partnerOf(bird)];
  const far = farSide(p, move.edge);
  const across = (b: BirdState) => b.grounded && b.x >= far - 1e-9 && b.y >= heightAt(p, far) - 1e-6;
  if (move.kind === "haul") return across(self) && across(partner) ? "done" : move.thrust;
  return swingVoice(turn, across(self), across(partner));
}

function swingVoice(turn: RopeTurn, selfAcross: boolean, partnerAcross: boolean): number | "done" {
  const { seen, bird, move, piece: p, model, now, i, state: s } = turn;
  const self = seen.birds[bird];
  const partner = seen.birds[partnerOf(bird)];
  const lip = heightAt(p, move.edge - 1e-6);

  if (s.role === null) {
    // Walk to the lip and go quiet. Once both are seen there, the one in front sets off, a reaction later.
    if (!self.grounded) return 0;
    if (self.x < move.edge - STOP) return WALK;
    const ready = (b: BirdState) => b.grounded && b.x >= move.edge - STOP && b.x < move.edge;
    const alone = model.hangsBackSeconds !== undefined;
    if (s.goAt === null && ready(self) && (alone || ready(partner))) {
      s.goAt = now + model.reactionSeconds + turn.late;
      s.role = alone || self.x > partner.x || (self.x === partner.x && bird === "blue") ? "swinger" : "anchor";
    }
    if (s.role === null || now + 1e-9 < s.goAt!) return 0;
  }
  if (s.role === "anchor") return partnerAcross ? "done" : 0;

  if (selfAcross) return "done";
  if (self.grounded && self.y >= lip - 1e-6) {
    // On the lip (again, if it climbed back): walk off it.
    s.from = null;
    return WALK;
  }
  const floored = p.ground.some((g) => g.height < 0 && g.from >= move.edge - 1e-9 && g.to <= farSide(p, move.edge) + 1e-9);
  if (s.from !== null) {
    const k = i - s.from;
    if (k < model.riseTicks) return (s.peak * (k + 1)) / model.riseTicks;
    if (k < model.riseTicks + s.hold) return s.peak;
    s.from = null;
  }
  // Landed on the pit's floor: jump out. Hanging still below the lip: swing.
  const was = turn.before.birds[bird];
  s.still = Math.hypot(self.x - was.x, self.y - was.y) < STILL ? s.still + 1 : 0;
  if (floored ? !self.grounded : s.still < STILL_TICKS) {
    s.since = null;
    return 0;
  }
  s.since ??= now;
  if (now + 1e-9 < s.since + model.reactionSeconds) return 0;
  s.since = null;
  s.peak = Math.min(1, Math.max(0, move.thrust + (turn.normal() * model.voicePeakErrorDb) / RANGE_WIDTH_DB));
  s.hold = floored ? HOLD_TICKS : Infinity;
  s.from = i;
  return swingVoice(turn, selfAcross, partnerAcross);
}

/** The height of the ground at `x`. */
function heightAt(p: Piece, x: number): number {
  return Math.max(...p.ground.filter((s) => x >= s.from && x <= s.to).map((s) => s.height));
}
