import { describe, expect, it } from "vitest";
import { PIECES } from "./course.ts";
import { checkPiece } from "./fairness.ts";
import { FLAWLESS } from "./human-model.ts";
import { OPENING, OPENING_START } from "./opening.ts";
import { CHECKS, GATED_CHECKS, findCheck, openingStretches } from "./piece-checks.ts";

describe("the checks the report makes", () => {
  it("are every Piece in the catalog, the Opening's stretches with its roof also hopped only, and the whole Opening", () => {
    expect(CHECKS.map((c) => c.name)).toEqual([
      ...PIECES.map((p) => p.name),
      "opening hop",
      "opening roof",
      "opening roof (hop only)",
      "opening together gap",
      "opening pit",
      "opening",
    ]);
  });

  it("gate every Piece in the catalog, the Opening's roof hopped only, and the whole Opening, not its other stretches", () => {
    expect(GATED_CHECKS.map((c) => c.name)).toEqual([...PIECES.map((p) => p.name), "opening roof (hop only)", "opening"]);
  });

  it("cover the Opening from the start line to its end with consecutive stretches: the first hop, the roof, the together gap, the pit", () => {
    const stretches = openingStretches(OPENING);
    expect(stretches.map((c) => c.name)).toEqual(["opening hop", "opening roof", "opening together gap", "opening pit"]);
    expect(stretches.every((c) => c.piece === OPENING)).toBe(true);
    // The Birds set off where they stand in a Run: a check starts them 3 m before its `from`.
    expect(stretches[0]!.from! - 3).toBe(OPENING_START);
    for (let i = 1; i < stretches.length; i++) expect(stretches[i]!.from).toBe(stretches[i - 1]!.to);
    expect(stretches.at(-1)!.to).toBe(OPENING.length);
  });

  it("are each found by name, as `--vary` finds them", () => {
    for (const c of CHECKS) expect(findCheck(c.name), c.name).toBe(c);
  });

  it("name the checks there are, for a name it doesn't know", () => {
    expect(() => findCheck("cieling run")).toThrow(/cieling run.*ceiling run.*opening roof.*opening/s);
  });
});

describe("the whole Opening, checked stretch by stretch", () => {
  it("is Fair only as often as every stretch is crossed in turn: the product of theirs", () => {
    const whole = checkPiece(findCheck("opening"), { model: FLAWLESS, tries: 2 });
    expect(whole.stretches!.map((r) => r.name)).toEqual(["opening hop", "opening roof", "opening together gap", "opening pit"]);
    expect(whole.stretches!.every((r) => r.plan !== null)).toBe(true);
    expect(whole.fair.rate).toBe(whole.stretches!.reduce((rate, r) => rate * r.fair.rate, 1));
    expect(whole.fair.rate).toBe(1);
  });
});

describe("the Opening's roof, hopped only", () => {
  it("is checked with hops alone, never by dropping into the dip and climbing out", () => {
    const { plan } = checkPiece(findCheck("opening roof (hop only)"), { model: FLAWLESS, tries: 1 });
    expect(plan!.moves.map((m) => m.kind)).toEqual(["hop"]);
  });
});
