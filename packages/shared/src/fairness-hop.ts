import { partnerOf } from "./bird.ts";
import type { Hop, MoveKind, Turn } from "./fairness-types.ts";
import { edgeAt, waitOver } from "./planner.ts";
import { STOP, WALK, goTime, hupVoice, reached, voicePeak } from "./voicing.ts";

/**
 * The planner's hop, as a Human Model plays it: walk to the edge, go quiet, and once the partner
 * is seen ready (and the calm or the platform is there) hop, a reaction later.
 */

/** How far ahead of its partner a player walks on. */
const KEEP_CLOSE = 3;

/** One Human Model's progress through a hop. */
interface HopState {
  /** How far its next jump's voice misses, in dB. */
  errorDb: number;
  /** Run time at which it hops. */
  goAt: number | null;
  /** The tick its jump's voice started, and the tick it last ended. */
  hupFrom: number | null;
  hupEnded: number;
}

export const HOP: MoveKind<Hop, HopState> = {
  start: (errorDb) => ({ errorDb, goAt: null, hupFrom: null, hupEnded: -Infinity }),
  voice: hopVoice,
  hangs: false,
  slow: (move) => move.wait !== undefined,
};

function hopVoice(turn: Turn<Hop>, s: HopState): number | "done" {
  const { move, model, now, i } = turn;
  if (s.hupFrom !== null) {
    const thrust = hupVoice(i - s.hupFrom, voicePeak(move.thrust, s.errorDb), model);
    if (thrust !== null) return thrust;
    s.hupFrom = null;
    s.goAt = null;
    s.hupEnded = i;
    // If it has to hop again, its voice misses afresh.
    s.errorDb = turn.normal() * model.voicePeakErrorDb;
    return 0;
  }
  // After a hop, it waits to see where it landed: past the edge, the move is made; short of a
  // step, it hops again.
  if (turn.seenTick <= s.hupEnded) return 0;
  const self = turn.seen.birds[turn.bird];
  if (!self.grounded) return 0;
  // Where a move's edge is, as this player sees it: it rides along with a moving platform.
  const edge = (k: number) => edgeAt(turn.piece, turn.plan.moves[k]!, turn.seen.time);
  if (self.x > edge(turn.index) + 1e-6) return "done";
  const partner = turn.seen.birds[partnerOf(turn.bird)];
  const alone = model.hangsBackSeconds !== undefined;
  // It waits for a partner left behind (say, short of a step): a taut Rope would hold the partner down.
  if (!alone && partner.x < self.x - KEEP_CLOSE) return 0;
  if (self.x < edge(turn.index) - STOP) return WALK;
  // Quiet at the edge. Once the partner is seen ready, or already past it (and the calm or the
  // platform is there), hop, a reaction later. One Bird alone (Teeth) waits for nobody.
  const timed = waitOver(turn.piece, move, turn.seen.time);
  turn.waiting ||= !timed;
  if (s.goAt === null && (alone || partnerReady(turn, edge)) && readyAt(edge, turn.index, self.x, turn.plan.moves.length) && timed) {
    s.goAt = goTime(now, model, turn.late, move.linger);
  }
  turn.waiting ||= s.goAt !== null && !reached(now, s.goAt);
  if (s.goAt === null || !reached(now, s.goAt)) return 0;
  s.hupFrom = i;
  return hopVoice(turn, s);
}

/** Whether a Bird at `x` stands ready for move `k`: quiet just short of its edge. */
function readyAt(edge: (k: number) => number, k: number, x: number, moves: number): boolean {
  return k < moves && x >= edge(k) - STOP && x <= edge(k) + 1e-6;
}

/** Whether the player sees its partner ready for it to hop. */
function partnerReady(turn: Turn<Hop>, edge: (k: number) => number): boolean {
  const partner = turn.seen.birds[partnerOf(turn.bird)];
  const self = turn.seen.birds[turn.bird];
  const m = turn.index;
  const moves = turn.plan.moves.length;
  if (!turn.move.inStep) return partner.grounded && (readyAt(edge, m, partner.x, moves) || partner.x > edge(m));
  // In step: the partner is a spot behind, ready at the move before (or behind it at this edge);
  // or it is already two moves on, or past them all.
  const at = partnerAt(turn, edge);
  const behind = partner.grounded && readyAt(edge, at, partner.x, moves) && (at === m - 1 || (at === m && self.x >= partner.x));
  return behind || at >= m + 2 || (at === moves && partner.grounded);
}

/** The move the partner is at: the first whose edge it hasn't passed, or the plan's length once past them all. */
function partnerAt(turn: Turn<Hop>, edge: (k: number) => number): number {
  const partner = turn.seen.birds[partnerOf(turn.bird)];
  const k = turn.plan.moves.findIndex((_, k) => partner.x <= edge(k) + 1e-6);
  return k < 0 ? turn.plan.moves.length : k;
}
