import type { Piece } from "./course.ts";
import type { Failure, HumanModel, Move, Plan } from "./fairness.ts";
import { RANGE_WIDTH_DB } from "./loudness.ts";
import { PHYSICS } from "./physics.ts";

/**
 * Teeth (ADR 0009): each Piece names the carelessness it exists to punish, and careless pairs of
 * Human Models, following the careful plan with that one flaw added, must fail it most of the time.
 */
export type Carelessness = "full voice" | "too soft" | "ignoring timing" | "one Bird alone";

/**
 * The one place each Piece names its carelessness, by name. `null`: the Piece punishes nothing (a
 * rest, or the Opening, which teaches). A Piece missing here is an error.
 */
const CARELESSNESS: Readonly<Record<string, Carelessness | null>> = {
  opening: null,
  "flat walk": null,
  "small gap": "too soft",
  gap: "too soft",
  // A walking voice stalls at a step; it takes a jump.
  steps: "too soft",
  step: "too soft",
  "low ceiling": "full voice",
  "together gap": "one Bird alone",
  "crumbling platforms": "ignoring timing",
  "ceiling gap": "full voice",
  "moving platform": "ignoring timing",
  "rope swing": "one Bird alone",
  gusts: "ignoring timing",
  "narrow pillars": "full voice",
  "ceiling run": "full voice",
};

/** The carelessness `piece` exists to punish, or null if none. Throws for a Piece that names none. */
export function carelessnessOf(piece: Piece): Carelessness | null {
  const named = CARELESSNESS[piece.name];
  if (named === undefined) throw new Error(`Piece "${piece.name}" names no carelessness: add it to CARELESSNESS in teeth.ts`);
  return named;
}

/** How careless pairs did: the share that failed, and how. */
export interface Teeth {
  carelessness: Carelessness;
  rate: number;
  tries: number;
  failures: Record<Failure, number>;
}

/** How far under the careful aim a too-soft voice's jumps are, in dB. */
const TOO_SOFT_DB = 6;

/**
 * The careful plan and Human Model with one carelessness added. Each works on any kind of move:
 * - full voice: every jump-level Thrust a move aims at becomes 1;
 * - too soft: every jump-level Thrust is aimed `TOO_SOFT_DB` lower;
 * - ignoring timing: every move of a waiting kind is dropped; on crumbling ground, the pair lingers
 *   on each crumbling platform longer than it holds before hopping off it;
 * - one Bird alone: one Bird sets off and makes its moves without waiting, while its partner hangs back.
 */
export function careless(carelessness: Carelessness, plan: Plan, model: HumanModel, piece: Piece): { plan: Plan; model: HumanModel } {
  const aim = (to: (thrust: number) => number): Plan => ({
    moves: plan.moves.map((m) => ("thrust" in m && typeof m.thrust === "number" && m.thrust >= PHYSICS.jumpThreshold ? { ...m, thrust: to(m.thrust) } : m)),
  });
  switch (carelessness) {
    case "full voice":
      return { plan: aim(() => 1), model };
    case "too soft":
      return { plan: aim((t) => Math.max(0, t - TOO_SOFT_DB / RANGE_WIDTH_DB)), model };
    case "ignoring timing":
      return { plan: { moves: plan.moves.filter((m) => !WAITING_KINDS.has(m.kind)).map(withoutWait).map((m) => lingering(piece, m)) }, model };
    case "one Bird alone":
      return { plan, model: { ...model, hangsBackSeconds: HANG_BACK_SECONDS } };
  }
}

/** A move that waits for the right moment as part of it (a hop's `wait`), made without waiting. */
function withoutWait<M extends object>(m: M): M {
  if (!("wait" in m)) return m;
  const { wait: _, ...rest } = m;
  return rest as M;
}

/** A hop off a crumbling platform, made after lingering on it longer than it holds. */
function lingering(piece: Piece, m: Move): Move {
  const on = piece.ground.find((s) => s.crumble && Math.abs(s.to - m.edge) < 1e-9);
  return m.kind === "hop" && on?.crumble ? { ...m, linger: on.crumble.holdSeconds + LINGER_MORE } : m;
}

/** How much longer than a crumbling platform holds a lingering pair stays on it (s). */
const LINGER_MORE = 0.5;

/** Move kinds that only wait for the right moment; ignoring timing skips them. */
const WAITING_KINDS: ReadonlySet<string> = new Set(["wait"]);

/** Long enough for the other Bird to reach the first edge and jump before its partner sets off. */
const HANG_BACK_SECONDS = 3;

/**
 * Teeth for `piece`, given the careful `plan` and `model`: `play` replays a plan with a model as
 * the Fair check does. Null for a Piece that punishes nothing.
 */
export function teethFor(
  piece: Piece,
  plan: Plan,
  model: HumanModel,
  play: (plan: Plan, model: HumanModel) => { rate: number; tries: number; failures: Record<Failure, number> },
): Teeth | null {
  const carelessness = carelessnessOf(piece);
  if (!carelessness) return null;
  const pair = careless(carelessness, plan, model, piece);
  const { rate, tries, failures } = play(pair.plan, pair.model);
  return { carelessness, rate: 1 - rate, tries, failures };
}
