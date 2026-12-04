import { describe, expect, it } from "vitest";
import { PIECES, type Piece } from "./course.ts";
import { checkPiece } from "./fairness.ts";
import { fairnessReport } from "./fairness-report.ts";
import type { PieceCheck } from "./fairness-types.ts";
import { FLAWLESS } from "./human-model.ts";
import { CEILING_CHECKS, ROPE_CHECKS } from "./piece-checks.ts";

const check = (name: string): PieceCheck => ROPE_CHECKS.find((c) => c.name === name)!;
const moves = (name: string, c: PieceCheck = check(name)) => checkPiece(c, { model: FLAWLESS, tries: 1 }).plan?.moves.map((m) => `${m.kind} ${m.edge}`);
const togetherGap = PIECES.find((p) => p.name === "together gap")!;

describe("the planner's Rope moves", { timeout: 30_000 }, () => {
  it("checks the rope swing and the Opening's pit", () => {
    expect(ROPE_CHECKS.map((c) => c.name)).toEqual(["rope swing", "opening pit"]);
  });

  it("crosses the rope swing with a plan it found itself: hop up the steps, anchor and swing, then haul", () => {
    const { plan, fair } = checkPiece(check("rope swing"), { model: FLAWLESS, tries: 3 });
    expect(plan!.moves.map((m) => `${m.kind} ${m.edge}`)).toEqual(["hop 3", "hop 5", "hop 7", "swing 11", "haul 11"]);
    expect(fair.rate).toBe(1);
  });

  it("crosses the Opening's pit every time with flawless Human Models", () => {
    expect(checkPiece(check("opening pit"), { model: FLAWLESS, tries: 3 }).fair.rate).toBe(1);
  });

  it("takes the Opening's pit on the Rope, which Human Models cross more often than a hop over it", () => {
    // One Bird anchors at the lip while the other drops in and jumps out (again, if it falls back);
    // then the one across hauls the other as it climbs.
    const { plan, fair } = checkPiece(check("opening pit"), { tries: 20 });
    expect(plan!.moves.map((m) => `${m.kind} ${m.edge}`)).toEqual(["swing 74", "haul 74"]);
    expect(fair.rate).toBeGreaterThanOrEqual(0.9);
  });

  it("finds the same way out of the dip under the Opening's roof: its floor catches a Bird that bonks", () => {
    const { plan, fair } = checkPiece(CEILING_CHECKS.find((c) => c.name === "opening roof")!, { tries: 20 });
    expect(plan!.moves.map((m) => m.kind)).toEqual(["swing", "haul"]);
    expect(fair.rate).toBeGreaterThanOrEqual(0.9);
  });

  it("crosses the together gap together, not by one Bird swinging alone", () => {
    expect(moves("together gap", { name: "together gap", piece: togetherGap })).toEqual(["hop 5"]);
    // Under a roof that bonks every hop, only the Rope could get across, and it can't.
    const roofed: Piece = { ...togetherGap, ceilings: [{ from: 2, to: 9, height: 1.3 }] };
    expect(checkPiece({ name: "roofed together gap", piece: roofed }, { model: FLAWLESS, tries: 1 }).plan).toBeNull();
  });

  it("gives the same numbers for the same seed, every time", () => {
    const once = checkPiece(check("rope swing"), { tries: 10, seed: 3 });
    expect(checkPiece(check("rope swing"), { tries: 10, seed: 3 })).toEqual(once);
  });

  it("puts a row for each in the report, with Teeth for the rope swing and none for the Opening", () => {
    const results = ROPE_CHECKS.map((c) => checkPiece(c, { tries: 10 }));
    const report = fairnessReport(results);
    expect(report).toMatch(/rope swing\s+hard\s+\d+%\s+\d+% one Bird alone/);
    expect(report).toMatch(/opening pit\s+easy\s+\d+%\s+none/);
  });
});
