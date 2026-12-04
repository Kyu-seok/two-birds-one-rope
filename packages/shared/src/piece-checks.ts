import { PIECES, type Piece } from "./course.ts";
import { checkPiece } from "./fairness.ts";
import type { CheckOptions, CheckResult, PieceCheck } from "./fairness-types.ts";
import { OPENING, OPENING_START } from "./opening.ts";

/** The Piece in the catalog called `name`. */
export const catalogPiece = (name: string): Piece => PIECES.find((p) => p.name === name)!;

const roof = OPENING.ceilings[0]!;

/** The Pieces where a gap sits under a low ceiling, the Opening's roof among them. */
export const CEILING_CHECKS: readonly PieceCheck[] = [
  { name: "low ceiling", piece: catalogPiece("low ceiling") },
  { name: "opening roof", piece: OPENING, from: roof.from - 3, to: roof.to + 1 },
  { name: "ceiling gap", piece: catalogPiece("ceiling gap") },
  { name: "ceiling run", piece: catalogPiece("ceiling run") },
];

/**
 * Every Piece `npm run fairness` checks, in the catalog's order: the Easy Pieces, the Opening's
 * roof, and the Medium and Hard Pieces crossed by timing and going together.
 */
export const PIECE_CHECKS: readonly PieceCheck[] = [
  ...["flat walk", "small gap", "gap", "steps", "step"].map((name) => ({ name, piece: catalogPiece(name) })),
  ...CEILING_CHECKS.slice(0, 2),
  ...["together gap", "crumbling platforms"].map((name) => ({ name, piece: catalogPiece(name) })),
  CEILING_CHECKS[2]!,
  ...["moving platform", "gusts", "narrow pillars"].map((name) => ({ name, piece: catalogPiece(name) })),
  CEILING_CHECKS[3]!,
];

const pit = OPENING.ground.find((s) => s.height < -1)!;

/** The stretches that take the Rope: the rope swing, and the Opening's pit (to the Opening's end). */
export const ROPE_CHECKS: readonly PieceCheck[] = [
  { name: "rope swing", piece: catalogPiece("rope swing") },
  { name: "opening pit", piece: OPENING, from: pit.from - 3, to: OPENING.length },
];

const openingPit = ROPE_CHECKS[1]!;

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
