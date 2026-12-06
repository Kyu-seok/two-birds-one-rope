import { describe, expect, it } from "vitest";
import { checkPiece } from "./fairness.ts";
import { fairnessReport } from "./fairness-report.ts";
import { FAILURES, type Hop, type PieceCheck } from "./fairness-types.ts";
import { FLAWLESS, HUMAN_MODEL } from "./human-model.ts";
import { findCheck, openingRoofHopOnly } from "./piece-checks.ts";
import type { Piece } from "./course.ts";

/** The Pieces where a gap sits under a low ceiling, the Opening's roof among them. */
const CEILING_CHECKS = ["low ceiling", "opening roof", "ceiling gap", "ceiling run"].map(findCheck);
const check = findCheck;

/** The ceiling run before #27: three 1 m gaps and 1.4 m landings under a 1.6 m ceiling. */
const OLD_CEILING_RUN: PieceCheck = {
  name: "ceiling run",
  piece: {
    name: "ceiling run",
    tier: "hard",
    length: 17,
    ground: [
      { from: 0, to: 4, height: 0 },
      { from: 5, to: 6.4, height: 0 },
      { from: 7.4, to: 8.8, height: 0 },
      { from: 9.8, to: 11.2, height: 0 },
      { from: 12.2, to: 17, height: 0 },
    ],
    ceilings: [{ from: 2.5, to: 14, height: 1.6 }],
  },
};

describe("checking the ceiling Pieces with Human Models", () => {
  it("finds a plan that crosses every ceiling Piece every time when the Human Models have no flaws", () => {
    for (const c of CEILING_CHECKS) {
      const result = checkPiece(c, { model: FLAWLESS, tries: 5 });
      expect(result.plan, c.name).not.toBeNull();
      expect(result.fair.rate, c.name).toBe(1);
    }
  });

  it("hops each gap of the ceiling run in turn, together", () => {
    const { plan } = checkPiece(check("ceiling run"), { model: FLAWLESS, tries: 1 });
    expect(plan!.moves.map((m) => m.edge)).toEqual([4, 7.4]);
  });

  it("gives the same numbers for the same seed, every time", () => {
    const once = checkPiece(check("ceiling gap"), { tries: 20, seed: 7 });
    const again = checkPiece(check("ceiling gap"), { tries: 20, seed: 7 });
    expect(again).toEqual(once);
  });

  it("chooses the same plan whatever the number of tries, and scores it on tries apart from those it was chosen on", () => {
    for (const c of CEILING_CHECKS.filter((c) => c.name !== "opening roof")) {
      const few = checkPiece(c, { tries: 10 });
      const more = checkPiece(c, { tries: 30 });
      expect(more.plan, c.name).toEqual(few.plan);
      // Scored on a seed of its own: another seed scores the same plan afresh.
      const reseeded = checkPiece(c, { tries: 30, seed: 2 });
      expect(reseeded.plan, c.name).toEqual(more.plan);
    }
  });

  it("finds the ceiling run as it was, three gaps under 1.6 m, far from Fair for Hard (40%), as the playtest found", () => {
    expect(checkPiece(OLD_CEILING_RUN, { tries: 40 }).fair.rate).toBeLessThan(0.2);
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

  it("measures the Thrust window in dB of voice: a few dB, wider under a higher ceiling over the same gap", () => {
    const low = checkPiece(check("low ceiling"), { model: FLAWLESS, tries: 1 }).thrustWindow!;
    const roof = checkPiece(openingRoofHopOnly, { model: FLAWLESS, tries: 1 }).thrustWindow!;
    // Both are a 1 m gap under a ceiling, the Opening's roof the higher: it leaves room for a louder hop.
    expect(roof.from).toBe(low.from);
    expect(roof.to).toBeGreaterThan(low.to);
    // A Full Voice jump still bonks under it.
    expect(roof.to).toBeLessThan(1);
    expect(low.from).toBe(0.6);
    expect(low.db).toBeGreaterThan(1);
    expect(low.db).toBeLessThan(5);
    // A lower ceiling leaves less room for a loud jump, a higher one more.
    const lower = checkPiece(OLD_CEILING_RUN, { model: FLAWLESS, tries: 1 }).thrustWindow!;
    expect(lower.to).toBeLessThan(low.to);
    const higher = checkPiece(check("ceiling run"), { model: FLAWLESS, tries: 1 }).thrustWindow!;
    expect(higher.to).toBeGreaterThan(low.to);
  });
});

describe("the fairness report", () => {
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

describe("planning the timing and going-together Pieces", () => {
  const planned = findCheck;
  // Every Piece crossed by hops: all but the rope swing (see fairness-rope.test.ts).
  const hopped = ["flat walk", "small gap", "gap", "steps", "step", "low ceiling", "opening roof", "together gap", "crumbling platforms", "ceiling gap", "moving platform", "gusts", "narrow pillars", "ceiling run"];

  it.each(hopped)("finds a plan that crosses %s every time when the Human Models have no flaws", (name) => {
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

  it("measures how late after the moment to go a flawless pair can take off and still cross: any time on a still gap, less than a platform holds on crumbling ones", () => {
    expect(checkPiece(planned("gap"), { model: FLAWLESS, tries: 1 }).timingWindow).toBe(Infinity);
    const crumbling = checkPiece(planned("crumbling platforms"), { model: FLAWLESS, tries: 1 }).timingWindow!;
    expect(crumbling).toBeGreaterThan(0.5);
    expect(crumbling).toBeLessThan(1.5);
    expect(checkPiece(planned("moving platform"), { model: FLAWLESS, tries: 1 }).timingWindow).toBeLessThan(1);
  });

  it("shows the timing window in the report", () => {
    const report = fairnessReport(["gap", "crumbling platforms"].map((name) => checkPiece(planned(name), { model: FLAWLESS, tries: 1 })));
    expect(report.split("\n")[0]).toMatch(/Thrust window\s+Timing window/);
    expect(report).toMatch(/gap .*dB\s+any/);
    expect(report).toMatch(/crumbling platforms .*dB\s+up to \d\.\d s late/);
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

describe("a Bird that walks off the edge as its hop's voice rises", () => {
  it("still hops, as a Run lets it just off a ledge: careful pairs lose no tries on a 1 m gap after a long walk", () => {
    // Walking in from 12 m back, a Bird seen late can stop a hair from the edge and walk off it
    // on the way up to its hop's peak.
    const piece: Piece = { name: "small gap", tier: "easy", length: 14, ground: [{ from: 0, to: 9, height: 0 }, { from: 10, to: 14, height: 0 }], ceilings: [] };
    expect(checkPiece({ name: "1 m gap", piece }, { tries: 40 }).fair.rate).toBe(1);
  });
});
