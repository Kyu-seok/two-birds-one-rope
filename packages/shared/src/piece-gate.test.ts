import { describe, expect, it } from "vitest";
import { PIECES, type Piece } from "./course.ts";
import { checkPiece } from "./fairness.ts";
import type { CheckResult } from "./fairness-types.ts";
import { checkOpening } from "./piece-checks.ts";
import { OPENING } from "./opening.ts";
import { carelessnessOf } from "./teeth.ts";
import { thresholdsFor } from "./thresholds.ts";

/**
 * The CI gate (ADR 0009): every Piece in the catalog, and the whole Opening, played by pairs of
 * Human Models and held to its Tier's thresholds. A Piece failing today is a known failure, so CI
 * stays green; fixing it makes its row here fail until it is taken off the list.
 */

/** Fewer tries per plan than `npm run fairness`'s 200, to keep `npm test` fast (it gives the same verdicts as 200 today); the seed is fixed. */
const TRIES = 20;
const SEED = 1;

type Gate = "Fair" | "Teeth";

/** The (Piece, check) pairs that fail today, from a run of this test. Remove one once it passes. */
const KNOWN_FAILURES: readonly { piece: string; gate: Gate }[] = [
  // A voice's peak misses by more than the soft hop under a low ceiling allows (#19).
  { piece: "low ceiling", gate: "Fair" },
  { piece: "ceiling gap", gate: "Fair" },
  { piece: "ceiling run", gate: "Fair" },
  // Too loud overshoots the next pillar, too soft falls short: the window is too narrow (#20).
  { piece: "narrow pillars", gate: "Fair" },
  // Pairs that hop without waiting for the calm still cross: the near-full hop the gap takes beats the gust, or they hop again (#20).
  { piece: "gusts", gate: "Teeth" },
];

const memo = new Map<string, CheckResult>();
/** Each Piece is checked once, for both its Fair and its Teeth. */
function resultFor(piece: Piece): CheckResult {
  let result = memo.get(piece.name);
  if (!result) memo.set(piece.name, (result = checkPiece({ name: piece.name, piece }, { tries: TRIES, seed: SEED })));
  return result;
}

const pct = (rate: number) => `${Math.round(rate * 100)}%`;

/** Passes if `rate` meets `threshold`, or, for a known failure, if it still doesn't. */
function gate(piece: string, which: Gate, rate: number, threshold: number) {
  const known = KNOWN_FAILURES.some((k) => k.piece === piece && k.gate === which);
  const passes = rate >= threshold;
  const [what, is, isNot] = which === "Fair" ? ["careful pairs crossed", "is Fair", "is not Fair"] : ["careless pairs failed", "has Teeth", "has no Teeth"];
  if (known) expect(passes, `${piece} now ${is} (${what} ${pct(rate)}, needs ${pct(threshold)}): take it off KNOWN_FAILURES`).toBe(false);
  else expect(passes, `${piece} ${isNot}: ${what} ${pct(rate)}, needs ${pct(threshold)}`).toBe(true);
}

describe("the CI gate: every Piece Fair and with Teeth for its Tier", { timeout: 60_000 }, () => {
  for (const piece of PIECES) {
    const thresholds = thresholdsFor(piece);
    it(`${piece.name} (${piece.tier}) is Fair: careful pairs cross at least ${pct(thresholds.fair)}`, () => {
      gate(piece.name, "Fair", resultFor(piece).fair.rate, thresholds.fair);
    });
    // A Piece that punishes nothing by design (a rest) has no Teeth to check.
    it.skipIf(carelessnessOf(piece) === null || thresholds.teeth === null)(
      `${piece.name} (${piece.tier}) has Teeth: careless pairs fail at least ${pct(thresholds.teeth ?? 0)}`,
      () => {
        // A Piece no plan crosses has no careful plan to be careless with: no Teeth.
        gate(piece.name, "Teeth", resultFor(piece).teeth?.rate ?? 0, thresholds.teeth!);
      },
    );
  }

  it(`the Opening is Fair: careful pairs cross every stretch of it at least ${pct(thresholdsFor(OPENING).fair)}`, () => {
    gate(OPENING.name, "Fair", checkOpening({ tries: TRIES, seed: SEED }).fair, thresholdsFor(OPENING).fair);
  });

  it("lists as known failures only Pieces and checks it makes", () => {
    const names = [...PIECES.map((p) => p.name), OPENING.name];
    for (const k of KNOWN_FAILURES) {
      expect(names, `${k.piece} is no Piece`).toContain(k.piece);
      if (k.gate === "Teeth") expect(k.piece === OPENING.name || carelessnessOf(PIECES.find((p) => p.name === k.piece)!) === null, `${k.piece} has no Teeth check`).toBe(false);
    }
  });
});
