import { describe, expect, it } from "vitest";
import { PIECES } from "./course.ts";
import type { PieceCheck } from "./fairness-types.ts";
import { FLAWLESS } from "./human-model.ts";
import { CEILING_CHECKS } from "./piece-checks.ts";
import { findCheck, settingsOf, sweep, sweepReport } from "./sweep.ts";

const named = (name: string) => PIECES.find((p) => p.name === name)!;

describe("a Piece's own settings", () => {
  it("are its ceiling's height and ends, and where each gap starts and ends", () => {
    const settings = settingsOf(named("ceiling gap"));
    expect(settings.map((s) => `${s.name}=${s.value}`)).toEqual(["gap.from=5", "gap.to=6.2", "ceiling=1.7", "ceiling.from=2.5", "ceiling.to=8.5"]);
  });

  it("are numbered when a Piece has more than one of a kind", () => {
    const names = settingsOf(named("ceiling run")).map((s) => s.name);
    expect(names).toContain("gap 1.from");
    expect(names).toContain("gap 4.to");
    expect(names).toContain("ceiling");
  });

  it("include a gust's push, timing and reach", () => {
    const gust = settingsOf(named("gusts")).filter((s) => s.name.startsWith("gust"));
    expect(gust.map((s) => `${s.name}=${s.value}`)).toEqual(["gust=-1.5", "gust.period=4", "gust.on=2", "gust.from=0", "gust.to=9"]);
  });

  it("include a moving platform's travel and period, and how long a crumbling one holds", () => {
    expect(settingsOf(named("moving platform")).map((s) => s.name)).toEqual(expect.arrayContaining(["ground 2.dx", "ground 2.period"]));
    expect(settingsOf(named("crumbling platforms")).map((s) => s.name)).toEqual(expect.arrayContaining(["ground 2.hold", "ground 2.gone"]));
  });

  it("change a copy of the Piece, never the Piece itself", () => {
    const piece = named("ceiling gap");
    const lower = settingsOf(piece).find((s) => s.name === "ceiling")!.set(piece, 1.5);
    expect(lower.ceilings[0]!.height).toBe(1.5);
    expect(piece.ceilings[0]!.height).toBe(1.7);
    const wider = settingsOf(piece).find((s) => s.name === "gap.to")!.set(piece, 6.5);
    expect(wider.ground[1]).toEqual({ from: 6.5, to: 11, height: 0 });
    expect(piece.ground[1]!.from).toBe(6.2);
  });
});

const ceilingRun: PieceCheck = CEILING_CHECKS.find((c) => c.name === "ceiling run")!;

// The low ceiling (Easy: Fair at least 80%, Teeth at least 50%) at its own 1.8 m, and higher.
const lowCeiling = sweep(findCheck("low ceiling"), "ceiling", { values: [1.8, 2.2, 2.6], tries: 20 });

describe("sweeping one setting", { timeout: 30_000 }, () => {
  it("checks the Piece at each value, with Fair and Teeth for each: a higher ceiling is fairer, until it loses its Teeth", () => {
    expect(lowCeiling.rows.map((r) => r.value)).toEqual([1.8, 2.2, 2.6]);
    const [now, higher, highest] = lowCeiling.rows.map((r) => r.result);
    expect(now!.fair.rate).toBeLessThan(higher!.fair.rate);
    expect(higher!.fair.rate).toBeLessThan(highest!.fair.rate);
    expect(now!.teeth!.rate).toBe(1);
    expect(highest!.teeth!.rate).toBeLessThan(0.5);
  });

  it("marks which values pass each check for the Piece's Tier", () => {
    expect(lowCeiling.thresholds).toEqual({ fair: 0.8, teeth: 0.5 });
    expect(lowCeiling.rows.map((r) => [r.fair, r.teeth])).toEqual([
      [false, true],
      [true, true],
      [true, false],
    ]);
  });

  it("tries values a step apart around the Piece's own, by default", () => {
    const { rows } = sweep(ceilingRun, "ceiling", { model: FLAWLESS, tries: 1 });
    expect(rows.map((r) => r.value)).toEqual([1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2, 2.1]);
  });

  it("skips a value that would break the Piece, such as a gap that ends before it starts", () => {
    const { rows } = sweep(ceilingRun, "gap 1.from", { values: [3.8, 5.5], model: FLAWLESS, tries: 1 });
    expect(rows.map((r) => r.value)).toEqual([3.8]);
  });

  it("gives the same numbers for the same seed, every time", () => {
    const once = sweep(ceilingRun, "ceiling", { values: [1.7], tries: 10, seed: 3 }).rows;
    expect(sweep(ceilingRun, "ceiling", { values: [1.7], tries: 10, seed: 3 }).rows).toEqual(once);
  });

  it("names the settings there are, for a setting the Piece doesn't have", () => {
    expect(() => sweep(ceilingRun, "roof", { tries: 1 })).toThrow(/ceiling run.*roof.*gap 1\.from.*ceiling\.to/s);
  });
});

describe("finding the Piece to sweep", () => {
  it("finds any Piece in the catalog by name, and the Opening's roof as the report checks it", () => {
    expect(findCheck("gusts").piece.name).toBe("gusts");
    expect(findCheck("opening roof")).toBe(CEILING_CHECKS.find((c) => c.name === "opening roof"));
  });

  it("names the Pieces there are, for a name it doesn't know", () => {
    expect(() => findCheck("cieling run")).toThrow(/cieling run.*opening roof.*ceiling run.*narrow pillars/s);
  });
});

describe("the sweep report", () => {
  it("has a row per value, the Tier's thresholds in its heading, the Piece's own value marked, and which values pass both", () => {
    const report = sweepReport(lowCeiling);
    const lines = report.split("\n");
    expect(lines[0]).toMatch(/low ceiling.*easy.*ceiling.*Fair at least 80%.*Teeth at least 50%/);
    expect(lines.find((l) => l.startsWith("1.80"))).toMatch(/^1\.80 \(now\).*no: not Fair$/);
    expect(lines.find((l) => l.startsWith("2.20"))).toMatch(/YES$/);
    expect(lines.find((l) => l.startsWith("2.60"))).toMatch(/no: no Teeth$/);
  });
});
