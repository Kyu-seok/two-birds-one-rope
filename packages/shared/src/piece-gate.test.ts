import { describe, expect, it } from "vitest";
import { DEFAULT_SEED, checkPiece } from "./fairness.ts";
import type { CheckResult, PieceCheck } from "./fairness-types.ts";
import { GATED_CHECKS } from "./piece-checks.ts";
import { carelessnessOf } from "./teeth.ts";
import { thresholdsFor } from "./thresholds.ts";

/**
 * The CI gate (ADR 0009): every Piece in the catalog, the Opening's roof hopped only, and the
 * whole Opening, played by pairs of Human Models and held to its Tier's thresholds (the Opening's
 * own for the last two). A Piece failing today is a known failure, so CI stays green; fixing it
 * makes its row here fail until it is taken off the list.
 */

/**
 * Fewer tries than `npm run fairness`'s 200, to keep `npm test` fast; the plan is chosen the same
 * way whatever the tries, and these give the same verdicts as 200 today. The seed is fixed.
 */
const TRIES = 20;
const SEED = DEFAULT_SEED;

type Gate = "Fair" | "Teeth";

/**
 * The (Piece, check) pairs that fail today, from a run of `npm run fairness` (200 tries) that this
 * test agrees with. Remove one once it passes.
 */
const KNOWN_FAILURES: readonly { piece: string; gate: Gate }[] = [
  // A voice's peak misses by more than the soft hop under a low ceiling allows (#19).
  { piece: "low ceiling", gate: "Fair" },
  { piece: "ceiling gap", gate: "Fair" },
  { piece: "ceiling run", gate: "Fair" },
  // Too loud overshoots the next pillar, too soft falls short: the window is too narrow (#20).
  { piece: "narrow pillars", gate: "Fair" },
  // Careful pairs cross it most often at Full Voice, and 6 dB softer still crosses a 1 m gap more
  // often than not (39% fail of 200; 45% of 20: near the 50% bar).
  { piece: "small gap", gate: "Teeth" },
  // Pairs that hop without waiting for the calm still cross: the near-full hop the gap takes beats the gust, or they hop again (#20).
  { piece: "gusts", gate: "Teeth" },
];

const memo = new Map<string, CheckResult>();
/** Each Piece is checked once, for both its Fair and its Teeth. */
function resultFor(check: PieceCheck): CheckResult {
  let result = memo.get(check.name);
  if (!result) memo.set(check.name, (result = checkPiece(check, { tries: TRIES, seed: SEED })));
  return result;
}

const hasTeethCheck = (check: PieceCheck) => carelessnessOf(check.piece) !== null && thresholdsFor(check.piece).teeth !== null;

const pct = (rate: number) => `${Math.round(rate * 100)}%`;

/** Passes if `rate` meets `threshold`, or, for a known failure, if it still doesn't. */
function gate(piece: string, which: Gate, rate: number, threshold: number) {
  const known = KNOWN_FAILURES.some((k) => k.piece === piece && k.gate === which);
  const passes = rate >= threshold;
  const [what, is, isNot] = which === "Fair" ? ["careful pairs crossed", "is Fair", "is not Fair"] : ["careless pairs failed", "has Teeth", "has no Teeth"];
  if (known) expect(passes, `${piece} now ${is} (${what} ${pct(rate)}, needs ${pct(threshold)}): take it off KNOWN_FAILURES`).toBe(false);
  else expect(passes, `${piece} ${isNot}: ${what} ${pct(rate)}, needs ${pct(threshold)}`).toBe(true);
}

describe("the CI gate: every Piece Fair and with Teeth for its Tier", () => {
  for (const check of GATED_CHECKS) {
    const thresholds = thresholdsFor(check.piece);
    // The whole Opening is crossed only if every stretch of it is.
    it(`${check.name} (${check.piece.tier}) is Fair: careful pairs cross at least ${pct(thresholds.fair)}`, () => {
      gate(check.name, "Fair", resultFor(check).fair.rate, thresholds.fair);
    });
    // A Piece that punishes nothing by design (a rest, the Opening) has no Teeth to check.
    it.skipIf(!hasTeethCheck(check))(`${check.name} (${check.piece.tier}) has Teeth: careless pairs fail at least ${pct(thresholds.teeth ?? 0)}`, () => {
      // A Piece no plan crosses has no careful plan to be careless with: no Teeth.
      gate(check.name, "Teeth", resultFor(check).teeth?.rate ?? 0, thresholds.teeth!);
    });
  }

  it("lists as known failures only Pieces and checks it makes", () => {
    for (const k of KNOWN_FAILURES) {
      const check = GATED_CHECKS.find((c) => c.name === k.piece);
      expect(check, `${k.piece} is no Piece`).toBeDefined();
      if (k.gate === "Teeth") expect(hasTeethCheck(check!), `${k.piece} has no Teeth check`).toBe(true);
    }
  });
});
