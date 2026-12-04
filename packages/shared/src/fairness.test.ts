import { describe, expect, it } from "vitest";
import { checkPiece } from "./fairness.ts";
import { fairnessReport } from "./fairness-report.ts";
import { FAILURES, type Hop, type PieceCheck } from "./fairness-types.ts";
import { FLAWLESS, HUMAN_MODEL } from "./human-model.ts";
import { CEILING_CHECKS, OPENING_CHECKS, PIECE_CHECKS, checkOpening } from "./piece-checks.ts";
import type { Piece } from "./course.ts";
import { OPENING, OPENING_START } from "./opening.ts";

const check = (name: string): PieceCheck => CEILING_CHECKS.find((c) => c.name === name)!;

describe("checking the ceiling Pieces with Human Models", { timeout: 30_000 }, () => {
  it("has a check for each of the four ceiling Pieces, the Opening's roof among them", () => {
    expect(CEILING_CHECKS.map((c) => c.name)).toEqual(["low ceiling", "opening roof", "ceiling gap", "ceiling run"]);
  });

  it("finds a plan that crosses every ceiling Piece every time when the Human Models have no flaws", () => {
    for (const c of CEILING_CHECKS) {
      const result = checkPiece(c, { model: FLAWLESS, tries: 5 });
      expect(result.plan, c.name).not.toBeNull();
      expect(result.fair.rate, c.name).toBe(1);
    }
  });

  it("hops each gap of the ceiling run in turn, together", () => {
    const { plan } = checkPiece(check("ceiling run"), { model: FLAWLESS, tries: 1 });
    expect(plan!.moves.map((m) => m.edge)).toEqual([4, 6.4, 8.8, 11.2]);
  });

  it("gives the same numbers for the same seed, every time", () => {
    const once = checkPiece(check("ceiling gap"), { tries: 20, seed: 7 });
    const again = checkPiece(check("ceiling gap"), { tries: 20, seed: 7 });
    expect(again).toEqual(once);
  });

  it("finds the ceiling run far from Fair for Hard (40%), as the playtest found", () => {
    expect(checkPiece(check("ceiling run"), { tries: 40 }).fair.rate).toBeLessThan(0.2);
  });

  it("puts it down to the voice: lag, reactions and partners out of step alone still cross every ceiling Piece", () => {
    const steadyVoice = { ...HUMAN_MODEL, voicePeakErrorDb: 0 };
    for (const c of CEILING_CHECKS) expect(checkPiece(c, { model: steadyVoice, tries: 10 }).fair.rate, c.name).toBe(1);
  });

  it("counts how every failed try went wrong: bonked or short, under a ceiling", () => {
    const { fair } = checkPiece(check("ceiling run"), { tries: 40 });
    const failed = FAILURES.reduce((n, f) => n + fair.failures[f], 0);
    expect(failed).toBe(Math.round(fair.tries * (1 - fair.rate)));
    expect(fair.failures.bonk).toBeGreaterThan(0);
    expect(fair.failures.short).toBeGreaterThan(0);
    expect(fair.failures.stuck).toBe(0);
  });

  it("measures the Thrust window in dB of voice: a few dB, the same for the same ceiling and gap", () => {
    const low = checkPiece(check("low ceiling"), { model: FLAWLESS, tries: 1 }).thrustWindow!;
    const roof = checkPiece(check("opening roof"), { model: FLAWLESS, tries: 1 }).thrustWindow!;
    // Both are a 1 m gap under a 1.8 m ceiling.
    expect(roof).toEqual(low);
    expect(low.from).toBe(0.6);
    expect(low.db).toBeGreaterThan(1);
    expect(low.db).toBeLessThan(5);
    // A lower ceiling leaves less room for a loud jump.
    const run = checkPiece(check("ceiling run"), { model: FLAWLESS, tries: 1 }).thrustWindow!;
    expect(run.to).toBeLessThan(low.to);
  });
});

describe("the fairness report", { timeout: 30_000 }, () => {
  it("prints a row per Piece with its Fair rate, Thrust window in dB and most common failure", () => {
    const results = CEILING_CHECKS.map((c) => checkPiece(c, { tries: 10 }));
    const lines = fairnessReport(results).split("\n");
    for (const r of results) {
      const row = lines.find((l) => l.startsWith(r.name))!;
      expect(row, r.name).toBeDefined();
      expect(row).toContain(`${Math.round(r.fair.rate * 100)}%`);
      expect(row).toContain(`${r.thrustWindow!.db.toFixed(1)} dB`);
      // The Opening's roof can show none: a Bird that bonks into its dip climbs out (see fairness-rope.test.ts).
      expect(row).toMatch(/bonk|short|overshoot|stuck|none/);
    }
  });

  it("says so when no plan crosses a Piece", () => {
    const wall: PieceCheck = {
      name: "wall",
      piece: { name: "wall", tier: "easy", length: 10, ground: [{ from: 0, to: 4, height: 0 }, { from: 9, to: 10, height: 0 }], ceilings: [] },
    };
    const result = checkPiece(wall, { tries: 5 });
    expect(result.plan).toBeNull();
    expect(fairnessReport([result])).toMatch(/wall.*no plan/);
  });
});

describe("planning the timing and going-together Pieces", { timeout: 30_000 }, () => {
  const planned = (name: string): PieceCheck => PIECE_CHECKS.find((c) => c.name === name)!;

  it("checks every Easy Piece and the Medium and Hard Pieces crossed by timing and going together", () => {
    expect(PIECE_CHECKS.map((c) => c.name)).toEqual([
      "flat walk",
      "small gap",
      "gap",
      "steps",
      "step",
      "low ceiling",
      "opening roof",
      "together gap",
      "crumbling platforms",
      "ceiling gap",
      "moving platform",
      "gusts",
      "narrow pillars",
      "ceiling run",
    ]);
  });

  it.each(PIECE_CHECKS.map((c) => c.name))("finds a plan that crosses %s every time when the Human Models have no flaws", (name) => {
    const result = checkPiece(planned(name), { model: FLAWLESS, tries: 3 });
    expect(result.plan).not.toBeNull();
    expect(result.fair.rate).toBe(1);
  });

  it("hops the together gap together", () => {
    const { plan } = checkPiece(planned("together gap"), { tries: 10 });
    expect((plan!.moves as Hop[]).map((m) => [m.edge, m.inStep ?? false])).toEqual([[5, false]]);
  });

  it("waits for the calm between gusts, and for the moving platform to come near", () => {
    const moves = (name: string) => checkPiece(planned(name), { tries: 10 }).plan!.moves as Hop[];
    expect(moves("gusts").map((m) => m.wait)).toEqual(["calm"]);
    expect(moves("moving platform").map((m) => [m.edge, m.wait])).toEqual([[5, "near"], [7.6, "near"]]);
  });

  it("hops up steps as well as over gaps, and plans no hops for the flat walk", () => {
    expect(checkPiece(planned("steps"), { model: FLAWLESS, tries: 1 }).plan!.moves.map((m) => m.edge)).toEqual([3, 5.5]);
    const flat = checkPiece(planned("flat walk"), { tries: 5 });
    expect(flat).toMatchObject({ plan: { moves: [] }, thrustWindow: null, fair: { rate: 1 } });
    expect(fairnessReport([flat])).toMatch(/flat walk.*100%.*no hops/);
  });

  it("gives the same numbers for the same seed on a timed Piece, every time", () => {
    expect(checkPiece(planned("gusts"), { tries: 10, seed: 3 })).toEqual(checkPiece(planned("gusts"), { tries: 10, seed: 3 }));
  });

  it("counts a Bird that stayed on a crumbling platform too long as crumbled: pairs slow to react", () => {
    const slow = { ...HUMAN_MODEL, reactionSeconds: 1.2 };
    const { fair } = checkPiece(planned("crumbling platforms"), { model: slow, tries: 20 });
    expect(fair.failures.crumbled).toBeGreaterThan(fair.tries / 2);
  });

  it("counts a Bird the Rope held short, its partner hanging back, as left behind", () => {
    const { teeth } = checkPiece(planned("together gap"), { tries: 20 });
    expect(teeth!.carelessness).toBe("one Bird alone");
    expect(teeth!.failures["left behind"]).toBeGreaterThan(teeth!.tries / 2);
  });

  it("counts a Bird that a gust blew back into the gap as blown back", () => {
    // A gust that never stops: there is no calm to wait for.
    const windy: PieceCheck = {
      name: "windy gap",
      piece: { name: "gusts", tier: "hard", length: 12, ground: [{ from: 0, to: 5, height: 0 }, { from: 5.8, to: 12, height: 0 }], ceilings: [], gusts: [{ from: 0, to: 9, push: -1, period: 4, on: 4 }] },
    };
    const { fair } = checkPiece(windy, { tries: 20 });
    expect(fair.failures["blown back"]).toBeGreaterThan(0);
    expect(fair.failures["blown back"]).toBe(Math.round(fair.tries * (1 - fair.rate)));
  });
});

describe("checking the whole Opening, stretch by stretch", { timeout: 30_000 }, () => {
  it("covers the Opening from the start line to its end with consecutive stretches: the first hop, the roof, the together gap, the pit", () => {
    expect(OPENING_CHECKS.map((c) => c.name)).toEqual(["opening hop", "opening roof", "opening together gap", "opening pit"]);
    expect(OPENING_CHECKS.every((c) => c.piece === OPENING)).toBe(true);
    // The Birds set off where they stand in a Run: a check starts them 3 m before its `from`.
    expect(OPENING_CHECKS[0]!.from! - 3).toBe(OPENING_START);
    for (let i = 1; i < OPENING_CHECKS.length; i++) expect(OPENING_CHECKS[i]!.from).toBe(OPENING_CHECKS[i - 1]!.to);
    expect(OPENING_CHECKS.at(-1)!.to ?? OPENING.length).toBe(OPENING.length);
  });

  it("is crossed every time by flawless pairs", () => {
    const opening = checkOpening({ model: FLAWLESS, tries: 2 });
    expect(opening.stretches.map((r) => r.plan !== null)).toEqual([true, true, true, true]);
    expect(opening.fair).toBe(1);
  });
});

describe("a Bird that walks off the edge as its hop's voice rises", { timeout: 30_000 }, () => {
  it("still hops, as the game lets it just off a ledge: careful pairs lose no tries on a 1 m gap after a long walk", () => {
    // Walking in from 12 m back, a Bird seen late can stop a hair from the edge and walk off it
    // on the way up to its hop's peak.
    const piece: Piece = { name: "small gap", tier: "easy", length: 14, ground: [{ from: 0, to: 9, height: 0 }, { from: 10, to: 14, height: 0 }], ceilings: [] };
    expect(checkPiece({ name: "1 m gap", piece }, { tries: 40 }).fair.rate).toBe(1);
  });
});
