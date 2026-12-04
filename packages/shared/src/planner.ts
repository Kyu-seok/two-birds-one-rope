import type { Piece, Span } from "./course.ts";
import type { Hop, PieceCheck, Plan } from "./fairness.ts";
import { isBlowing, motionOffset } from "./hazards.ts";

/**
 * The planner for checking Pieces (ADR 0009): it reads a Piece's ground, gusts and moving
 * platforms and puts together the plans a pair of players could set out with, from a few
 * macro-actions: walk to an edge, go quiet, wait for a condition (the calm between gusts, the
 * platform near, the partner ready) and hop at an aimed Thrust, together or in step a spot apart.
 * No Piece has a plan written for it by hand; `checkPiece` plays each and keeps the best.
 */

/** What a pair waits for at an edge before hopping, besides each other. */
export type Wait =
  /** The calm between gusts, with enough of it left to hop across. */
  | "calm"
  /** The gap to the next ground near its narrowest: a moving platform close. */
  | "near";

/** One way of crossing a Piece, at any Thrust: every hop aims at `thrust`. */
export type PlanShape = (thrust: number) => Plan;

/** How long the calm must still last when a pair decides to hop into it (s). */
const CALM_LEFT = 1;
/** How close to its narrowest a moving gap must be to hop it (m). */
const NEAR = 0.15;

/** Something to hop on a Piece: from the end of `from` (at `edge`) onto `onto`, a gap or a step up. */
interface Obstacle {
  edge: number;
  from: Span;
  onto: Span;
  wait?: Wait;
}

/**
 * The plans worth trying on a stretch of a Piece: every obstacle hopped together, or in step;
 * waiting for the calm or the platform where there is one, or not.
 */
export function planShapes(check: PieceCheck): PlanShape[] {
  const from = check.from ?? 0;
  const to = check.to ?? check.piece.length;
  const obstacles = obstaclesOf(check.piece).filter((o) => o.edge >= from && o.edge < to);
  const waits = obstacles.some((o) => o.wait) ? [true, false] : [true];
  const shapes: PlanShape[] = [];
  for (const inStep of [false, true]) {
    for (const wait of waits) {
      shapes.push((thrust) => ({
        moves: obstacles.map((o): Hop => ({
          kind: "hop",
          edge: o.edge,
          thrust,
          ...(inStep ? { inStep } : {}),
          ...(wait && o.wait ? { wait: o.wait } : {}),
        })),
      }));
    }
  }
  return obstacles.length ? shapes : [() => ({ moves: [] })];
}

/** The gaps and steps up along a Piece, in order. A pit or dip (ground below 0) is hopped over like a gap. */
function obstaclesOf(p: Piece): Obstacle[] {
  const walkable = p.ground.filter((s) => s.height >= 0).sort((a, b) => a.from - b.from);
  const obstacles: Obstacle[] = [];
  for (let i = 1; i < walkable.length; i++) {
    const a = walkable[i - 1]!;
    const b = walkable[i]!;
    if (b.from <= a.to + 1e-9 && b.height <= a.height) continue;
    const o: Obstacle = { edge: a.to, from: a, onto: b };
    if (a.move || b.move) o.wait = "near";
    else if ((p.gusts ?? []).some((g) => g.push < 0 && g.on < g.period && g.from < b.from + 1 && g.to > a.to - 1)) o.wait = "calm";
    obstacles.push(o);
  }
  return obstacles;
}

/** The span a move hops from. */
function spanOf(p: Piece, move: { edge: number }): Span | undefined {
  return p.ground.find((s) => s.height >= 0 && s.to === move.edge);
}

/** Where a move's edge is at Run `time`: it rides along with a moving platform. */
export function edgeAt(p: Piece, move: { edge: number }, time: number): number {
  const from = spanOf(p, move);
  return move.edge + (from?.move ? motionOffset(from.move, time) : 0);
}

/** Whether what a move waits for holds at Run `time`, as a player sees it. */
export function waitOver(p: Piece, move: Hop, time: number): boolean {
  if (move.wait === "calm") return (p.gusts ?? []).every((g) => !isBlowing(g, time) && !isBlowing(g, time + CALM_LEFT));
  if (move.wait === "near") {
    const o = obstaclesOf(p).find((x) => x.edge === move.edge)!;
    return gapAt(o, time) - narrowestGap(p, o) < NEAR;
  }
  return true;
}

const narrowest = new WeakMap<Piece, Map<number, number>>();

/** How narrow a moving obstacle's gap gets over its platforms' cycle. */
function narrowestGap(p: Piece, o: Obstacle): number {
  const known = narrowest.get(p) ?? new Map<number, number>();
  narrowest.set(p, known);
  let gap = known.get(o.edge);
  if (gap === undefined) {
    const period = Math.max(o.from.move?.period ?? 0, o.onto.move?.period ?? 0);
    gap = Infinity;
    for (let k = 0; k < 120; k++) gap = Math.min(gap, gapAt(o, (period * k) / 120));
    known.set(o.edge, gap);
  }
  return gap;
}

/** How wide an obstacle's gap is at Run `time`. */
function gapAt(o: Obstacle, time: number): number {
  const shift = (s: Span) => (s.move ? motionOffset(s.move, time) : 0);
  return o.onto.from + shift(o.onto) - (o.from.to + shift(o.from));
}
