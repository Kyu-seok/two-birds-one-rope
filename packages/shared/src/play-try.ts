import { BIRDS, partnerOf, type Bird, type PerBird } from "./bird.ts";
import { fixedCourse, seededRandom, type Course, type Piece } from "./course.ts";
import { HOP } from "./fairness-hop.ts";
import { HAUL, SWING } from "./fairness-rope.ts";
import { FAILURES, type Failure, type HumanModel, type Move, type MoveKind, type PieceCheck, type Plan, type Tally, type Turn } from "./fairness-types.ts";
import { isBlowing } from "./hazards.ts";
import { TICK_HZ } from "./messages.ts";
import { PHYSICS, inLedgeGrace, initialWorld, stepWorld, type WorldState } from "./physics.ts";
import { groundPast } from "./planner.ts";
import { WALK } from "./voicing.ts";

/**
 * Playing a plan with pairs of Human Models through the pure `stepWorld`, and telling how a try
 * that didn't cross went wrong.
 */

/** Each kind of move, played its own way. */
const MOVE_KINDS: { [K in Move["kind"]]: MoveKind<Extract<Move, { kind: K }>, unknown> } = {
  hop: HOP as MoveKind<Extract<Move, { kind: "hop" }>, unknown>,
  swing: SWING as MoveKind<Extract<Move, { kind: "swing" }>, unknown>,
  haul: HAUL as MoveKind<Extract<Move, { kind: "haul" }>, unknown>,
};

const kindOf = (move: Move) => MOVE_KINDS[move.kind] as MoveKind<Move, unknown>;

/** Plays `plan` `tries` times with pairs of `model`, each try its own stream from `seed`: the same arguments always give the same tally. */
export function playTries(check: PieceCheck, plan: Plan, model: HumanModel, tries: number, seed: number): Tally {
  const course = courseWith(check.piece);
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

/** Whether a pair of `model` crosses `check` with `plan`, playing it once from `seed`. */
export function crossesOnce(check: PieceCheck, plan: Plan, model: HumanModel, seed: number): boolean {
  return playTry(check, courseWith(check.piece), plan, model, seededRandom(seed)) === "crossed";
}

export function noFailures(): Record<Failure, number> {
  return Object.fromEntries(FAILURES.map((f) => [f, 0])) as Record<Failure, number>;
}

const courses = new WeakMap<Piece, Course>();

/** The Piece at 0 m, with flat ground before and after it. */
function courseWith(p: Piece): Course {
  const known = courses.get(p);
  if (known) return known;
  const flat = (length: number): Piece => ({ name: "flat", tier: "easy", length, ground: [{ from: 0, to: length, height: 0 }], ceilings: [] });
  const course = fixedCourse([
    { x: -30, piece: flat(30) },
    { x: 0, piece: p },
    { x: p.length, piece: flat(40) },
  ]);
  courses.set(p, course);
  return course;
}

const TICK = 1 / TICK_HZ;
/** The longest walk to a Piece's first edge (m): the time a try is given covers walking this far. */
const RUN_UP = 9;
/** A pair that hasn't moved for this long (s) is stuck. */
const STUCK_SECONDS = 2;

/** One Human Model's state through a try. */
interface HumanModelInTry {
  /** How many ticks late it sees the world. */
  lag: number;
  /** Extra wait before a move made together, if it is the partner out of step. */
  late: number;
  /** How far its first jump's voice misses, in dB, for each move. */
  errorsDb: number[];
  /** The move it is at, and its state in that move. */
  move: number;
  state: unknown;
}

/** What happened to a Bird since it last stood on the ground. */
interface Flight {
  /** Where it took off. */
  tookOff: number;
  /** It hit its head on a ceiling, a gust blew it back, or the Rope held it short with its partner behind. */
  bonked: boolean;
  blown: boolean;
  held: boolean;
}

/** Plays `plan` once with a pair of Human Models whose flaws are drawn from `random`. */
function playTry(check: PieceCheck, course: Course, plan: Plan, model: HumanModel, random: () => number): "crossed" | Failure {
  const from = check.from ?? 0;
  const to = check.to ?? check.piece.length;
  const lateBird: Bird = random() < 0.5 ? "pink" : "blue";
  const outOfStep = random() * model.outOfStepSeconds;
  const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const humanModel = (bird: Bird): HumanModelInTry => {
    const lag = Math.round((model.lagSeconds[0] + random() * (model.lagSeconds[1] - model.lagSeconds[0])) * TICK_HZ);
    const errorsDb = plan.moves.map(() => normal() * model.voicePeakErrorDb);
    return { lag, late: bird === lateBird ? outOfStep : 0, errorsDb, move: 0, state: startMove(plan, 0, errorsDb) };
  };
  const players: PerBird<HumanModelInTry> = { pink: humanModel("pink"), blue: humanModel("blue") };

  const w0 = initialWorld();
  const history: WorldState[] = [{ ...w0, birds: { pink: { ...w0.birds.pink, x: from - 3 }, blue: { ...w0.birds.blue, x: from - 2 } } }];
  const flights: PerBird<Flight> = { pink: grounded(from - 3), blue: grounded(from - 2) };
  let blownEver = false;
  const seconds = timeAllowed(check, plan, history[0]!.birds.pink.x, to);
  let still = { ...history[0]!.birds, at: 0 };

  for (let i = 1; i <= seconds * TICK_HZ; i++) {
    const turn = { waiting: false };
    const thrust = { pink: voice("pink", i, turn), blue: voice("blue", i, turn) };
    const w = stepWorld(history[i - 1]!, thrust, TICK, course);
    history.push(w);
    for (const bird of BIRDS) blownEver = follow(check.piece, w, bird, flights) || blownEver;
    // On the Rope a Bird drops below ground level by design: only both falling fails it. Just off
    // a ledge, it can still jump.
    const dropped = BIRDS.find((bird) => w.birds[bird].y < 0 && !inLedgeGrace(w.birds[bird]) && !hangs(plan.moves[players[bird].move]));
    if (dropped) return flights[dropped].bonked ? "bonk" : whyDropped(check.piece, w, dropped, flights[dropped]);
    if (w.fallen) return "short";
    if (BIRDS.every((bird) => w.birds[bird].grounded && w.birds[bird].x > to)) return "crossed";
    // A pair that hasn't moved for a while is stuck for good: a Bird hanging still, or walking into a wall.
    if (turn.waiting || BIRDS.some((bird) => Math.hypot(w.birds[bird].x - still[bird].x, w.birds[bird].y - still[bird].y) > 0.05)) still = { ...w.birds, at: i };
    else if (i - still.at > STUCK_SECONDS * TICK_HZ) break;
  }
  // Hopping into a gust that blows it back onto the near side, again and again.
  return blownEver ? "blown back" : "stuck";

  /** The Thrust a player's voice gives on tick `i`, deciding from what it sees of the world. */
  function voice(bird: Bird, i: number, tick: { waiting: boolean }): number {
    const me = players[bird];
    const now = history[i - 1]!.time;
    if (model.hangsBackSeconds !== undefined && bird === lateBird && now < model.hangsBackSeconds) return 0;
    const move = plan.moves[me.move];
    const seenTick = i - 1 - me.lag;
    const seen = history[Math.max(0, seenTick)]!;
    // Every move made: walk on.
    if (!move) return seen.birds[bird].grounded ? WALK : 0;
    const turn: Turn = {
      bird, i, now, seenTick, seen, before: history[Math.max(0, seenTick - 1)]!,
      plan, move, index: me.move, piece: check.piece, model, late: me.late, normal, waiting: false,
    };
    const thrust = kindOf(move).voice(turn, me.state);
    tick.waiting ||= turn.waiting;
    if (thrust !== "done") return thrust;
    me.move++;
    me.state = startMove(plan, me.move, me.errorsDb);
    return voice(bird, i, tick);
  }
}

function startMove(plan: Plan, k: number, errorsDb: readonly number[]): unknown {
  const move = plan.moves[k];
  return move ? kindOf(move).start(errorsDb[k]!) : null;
}

const hangs = (move: Move | undefined) => move !== undefined && kindOf(move).hangs;

/**
 * The time a try is given: to walk and hop, and to wait for a calm or a platform at each edge that
 * asks it, or into a gust; a Rope move takes longer (a drop, a swing or a jump out, a climb). A
 * longer walk to the first edge than any Piece has (the Opening's, from the start line) takes longer,
 * and so does lingering before a take-off.
 */
function timeAllowed(check: PieceCheck, plan: Plan, start: number, to: number): number {
  const waits = plan.moves.filter((m) => kindOf(m).slow(m)).length + (check.piece.gusts?.length ? 1 : 0);
  const runUp = (plan.moves[0]?.edge ?? to) - start;
  const lingering = plan.moves.reduce((s, m) => s + (("linger" in m && m.linger) || 0), 0);
  return 8 + 3 * plan.moves.length + 6 * waits + Math.max(0, runUp - RUN_UP) / PHYSICS.walkSpeedMin + lingering;
}

const grounded = (x: number): Flight => ({ tookOff: x, bonked: false, blown: false, held: false });

/** Notes what happens to `bird` in `w` while it is off the ground; whether a gust blows it back. */
function follow(p: Piece, w: WorldState, bird: Bird, flights: PerBird<Flight>): boolean {
  const b = w.birds[bird];
  if (b.grounded) {
    flights[bird] = grounded(b.x);
    return false;
  }
  const f = flights[bird];
  const blown = (p.gusts ?? []).some((g) => g.push < 0 && b.x >= g.from && b.x <= g.to && isBlowing(g, w.time));
  if (blown) f.blown = true;
  const partner = w.birds[partnerOf(bird)];
  if (partner.grounded && partner.x < b.x && Math.hypot(b.x - partner.x, b.y - partner.y) >= w.ropeLength - 0.05) f.held = true;
  if (p.ceilings.some((c) => b.x > c.from && b.x < c.to && Math.abs(b.y + PHYSICS.birdHeight - c.height) < 1e-6)) f.bonked = true;
  return blown;
}

/**
 * Why `bird` dropped in `w`: held short by the Rope, its partner standing behind; blown back by a
 * gust on the way; through a crumbling platform; or short of, or past, the ground beyond the gap.
 */
function whyDropped(p: Piece, w: WorldState, bird: Bird, flight: Flight): Failure {
  const b = w.birds[bird];
  if (flight.held) return "left behind";
  if (flight.blown) return "blown back";
  if (p.ground.some((s) => s.crumble && b.x >= s.from && b.x <= s.to)) return "crumbled";
  const landing = groundPast(p, flight.tookOff + 2e-9);
  return landing && b.x > landing.to ? "overshoot" : "short";
}
