import { PIECES, type Piece } from "./course.ts";
import { checkPiece } from "./fairness.ts";
import type { CheckOptions, CheckResult, PieceCheck } from "./fairness-types.ts";
import { OPENING, OPENING_START } from "./opening.ts";

/**
 * The one list of what is checked (ADR 0009): the rows of `npm run fairness`, the checks the CI
 * gate holds to their thresholds, and the names `--vary` finds.
 */

/** The Piece in the catalog called `name`. */
export const catalogPiece = (name: string): Piece => PIECES.find((p) => p.name === name)!;

/**
 * The Opening as consecutive stretches from the start line to its end, laid out on `opening`: no
 * one aimed Thrust crosses it all (the roof's dip takes the Rope, the together gap a near-full
 * jump), so each stretch gets its own plan.
 */
export function openingStretches(opening: Piece): PieceCheck[] {
  const roof = opening.ceilings[0]!;
  const pit = opening.ground.filter((s) => s.height < 0).at(-1)!;
  const roofStretch = { name: "opening roof", piece: opening, from: roof.from - 3, to: roof.to + 1 };
  // A check starts the Birds 3 m before its `from`: the first stretch, from the start line, as in a Run.
  return [
    { name: "opening hop", piece: opening, from: OPENING_START + 3, to: roofStretch.from },
    roofStretch,
    { name: "opening together gap", piece: opening, from: roofStretch.to, to: pit.from - 3 },
    { name: "opening pit", piece: opening, from: pit.from - 3, to: opening.length },
  ];
}

const opening: PieceCheck = { name: OPENING.name, piece: OPENING, stretches: openingStretches };
const [openingHop, openingRoof, openingTogetherGap, openingPit] = openingStretches(OPENING);
const catalog: readonly PieceCheck[] = PIECES.map((piece) => ({ name: piece.name, piece }));

/**
 * The Opening's roof checked by hops alone: the soft hop its hint teaches, for pairs that don't
 * drop into the dip and climb out. Held to the Opening's bar, like the whole Opening.
 */
export const openingRoofHopOnly: PieceCheck = { ...openingRoof!, name: "opening roof (hop only)", hopsOnly: true };

/**
 * What the CI gate holds to their thresholds: every Piece in the catalog, checked whole, the
 * Opening's roof hopped only, and the whole Opening.
 */
export const GATED_CHECKS: readonly PieceCheck[] = [...catalog, openingRoofHopOnly, opening];

/**
 * Every check `npm run fairness` reports, in order: the catalog's Pieces, then the Opening's
 * stretches (its roof also hopped only) and the whole Opening.
 */
export const CHECKS: readonly PieceCheck[] = [
  ...catalog,
  openingHop!,
  openingRoof!,
  openingRoofHopOnly,
  openingTogetherGap!,
  openingPit!,
  opening,
];

/** The check called `name`. Throws, naming the checks there are, for a name it doesn't know. */
export function findCheck(name: string): PieceCheck {
  const check = CHECKS.find((c) => c.name === name);
  if (check) return check;
  throw new Error(`No check called "${name}". The checks: ${CHECKS.map((c) => c.name).join(", ")}`);
}

/** `checks` checked with `options`, in order; a stretch also checked as part of a whole is checked once. */
export function checkAll(checks: readonly PieceCheck[], options: CheckOptions = {}): CheckResult[] {
  const wholes = new Map(checks.filter((c) => c.stretches).map((c) => [c, checkPiece(c, options)]));
  const stretches = [...wholes.values()].flatMap((r) => r.stretches ?? []);
  return checks.map((c) => wholes.get(c) ?? stretches.find((r) => r.name === c.name) ?? checkPiece(c, options));
}
