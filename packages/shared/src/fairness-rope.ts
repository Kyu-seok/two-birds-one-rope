import { partnerOf } from "./bird.ts";
import type { Piece } from "./course.ts";
import type { Haul, Move, MoveKind, Plan, PlanShape, Swing, Turn } from "./fairness-types.ts";
import type { BirdState } from "./physics.ts";
import { groundPast } from "./planner.ts";
import { HOLD_TICKS, STOP, WALK, goTime, hupVoice, reached, voicePeak } from "./voicing.ts";

/**
 * The planner's Rope moves (ADR 0009), as the rope swing script in `hazard-pieces.test.ts` plays
 * them: one Bird anchors silent at a lip while the other drops off it and gets across with a
 * jump-level voice, then the one across hauls its partner up while it climbs.
 */

/**
 * The plans with Rope moves, for `hops`, the plan that hops every gap and step: each gap in turn
 * taken by anchor, swing and haul instead. (Not two gaps at once yet: no stretch checked needs it.)
 */
export function ropePlans(p: Piece, hops: PlanShape): PlanShape[] {
  const gaps = hops(1).moves.filter((m) => farSide(p, m.edge) > m.edge + 1e-9).map((m) => m.edge);
  const roped = (edges: readonly number[]) => (thrust: number): Plan => ({
    moves: hops(thrust).moves.flatMap((m): Move[] =>
      edges.includes(m.edge) ? [{ kind: "swing", edge: m.edge, thrust }, { kind: "haul", edge: m.edge, thrust: WALK }] : [m],
    ),
  });
  return gaps.map((g) => roped([g]));
}

/** Where the ground past the gap at `edge` starts. */
function farSide(p: Piece, edge: number): number {
  return groundPast(p, edge)?.from ?? Infinity;
}

/** A hanging Bird that moves less than this a tick (m), for `STILL_TICKS` ticks, is still. */
const STILL = 0.01;
const STILL_TICKS = 5;

/** One Human Model's progress through a Rope move. */
interface RopeState {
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

const ropeState = (): RopeState => ({ goAt: null, role: null, since: null, still: 0, from: null, peak: 0, hold: 0 });

export const SWING: MoveKind<Swing, RopeState> = { start: ropeState, voice: swingVoice, hangs: true, slow: () => true };

/** The one across walks on, hauling, until it sees both across; the one behind climbs, talking. */
export const HAUL: MoveKind<Haul, RopeState> = {
  start: ropeState,
  voice: (turn) => (bothAcross(turn) ? "done" : turn.move.thrust),
  hangs: true,
  slow: () => true,
};

/** Whether `b` stands on the ground past the gap a Rope move crosses. */
function across(turn: Turn<Swing | Haul>, b: BirdState): boolean {
  const far = farSide(turn.piece, turn.move.edge);
  return b.grounded && b.x >= far - 1e-9 && b.y >= heightAt(turn.piece, far) - 1e-6;
}

function bothAcross(turn: Turn<Swing | Haul>): boolean {
  return across(turn, turn.seen.birds[turn.bird]) && across(turn, turn.seen.birds[partnerOf(turn.bird)]);
}

function swingVoice(turn: Turn<Swing>, s: RopeState): number | "done" {
  const { seen, bird, move, piece: p, model, now, i } = turn;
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
      s.goAt = goTime(now, model, turn.late, move.linger);
      s.role = alone || self.x > partner.x || (self.x === partner.x && bird === "blue") ? "swinger" : "anchor";
    }
    if (s.role === null || !reached(now, s.goAt!)) return 0;
  }
  if (s.role === "anchor") return across(turn, partner) ? "done" : 0;

  if (across(turn, self)) return "done";
  if (self.grounded && self.y >= lip - 1e-6) {
    // On the lip (again, if it climbed back): walk off it.
    s.from = null;
    return WALK;
  }
  const floored = p.ground.some((g) => g.height < 0 && g.from >= move.edge - 1e-9 && g.to <= farSide(p, move.edge) + 1e-9);
  if (s.from !== null) {
    const thrust = hupVoice(i - s.from, s.peak, model, s.hold);
    if (thrust !== null) return thrust;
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
  if (!reached(now, goTime(s.since, model, 0))) return 0;
  s.since = null;
  s.peak = voicePeak(move.thrust, turn.normal() * model.voicePeakErrorDb);
  s.hold = floored ? HOLD_TICKS : Infinity;
  s.from = i;
  return swingVoice(turn, s);
}

/** The height of the ground at `x`. */
function heightAt(p: Piece, x: number): number {
  return Math.max(...p.ground.filter((s) => x >= s.from && x <= s.to).map((s) => s.height));
}
