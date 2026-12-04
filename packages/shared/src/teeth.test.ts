import { describe, expect, it } from "vitest";
import { PIECES } from "./course.ts";
import { OPENING } from "./opening.ts";
import { checkPiece } from "./fairness.ts";
import { fairnessReport } from "./fairness-report.ts";
import type { Hop, Move, PieceCheck, Plan } from "./fairness-types.ts";
import { HUMAN_MODEL } from "./human-model.ts";
import { findCheck } from "./piece-checks.ts";

const CEILING_CHECKS = ["low ceiling", "opening roof", "ceiling gap", "ceiling run"].map(findCheck);
import { careless, carelessnessOf } from "./teeth.ts";

const catalogCheck = (name: string): PieceCheck => ({ name, piece: PIECES.find((p) => p.name === name)! });

describe("the carelessness each Piece exists to punish", () => {
  it("is named for every Piece in the catalog", () => {
    for (const p of PIECES) expect(() => carelessnessOf(p), p.name).not.toThrow();
  });

  it("matches the spec: too loud under ceilings and on the pillars, too soft on the gaps, ignoring timing on the timed hazards, one Bird alone where the pair must go together", () => {
    const named = (name: string) => carelessnessOf(PIECES.find((p) => p.name === name)!);
    expect(["low ceiling", "ceiling gap", "ceiling run", "narrow pillars"].map(named)).toEqual(Array(4).fill("too loud"));
    expect(["small gap", "gap"].map(named)).toEqual(["too soft", "too soft"]);
    expect(["crumbling platforms", "moving platform", "gusts"].map(named)).toEqual(Array(3).fill("ignoring timing"));
    expect(["together gap", "rope swing"].map(named)).toEqual(["one Bird alone", "one Bird alone"]);
  });

  it("is none for the Opening: it teaches, it shouldn't punish", () => {
    expect(carelessnessOf(OPENING)).toBeNull();
  });

  it("is an error for a Piece that doesn't name one", () => {
    expect(() => carelessnessOf({ name: "new piece", tier: "easy", length: 5, ground: [], ceilings: [] })).toThrow(/new piece/);
  });
});

describe("Teeth: careless pairs fail", { timeout: 30_000 }, () => {
  it("is measured too loud on the ceiling Pieces, and too-loud pairs bonk almost every time, as the 'too loud bonks' tests have it", () => {
    for (const c of CEILING_CHECKS.filter((c) => c.name !== "opening roof")) {
      const { teeth } = checkPiece(c, { tries: 40 });
      expect(teeth!.carelessness, c.name).toBe("too loud");
      expect(teeth!.rate, c.name).toBeGreaterThanOrEqual(0.95);
      expect(teeth!.failures.bonk, c.name).toBeGreaterThanOrEqual(0.9 * teeth!.tries);
    }
  });

  it("is measured too soft on the gaps: aimed a few dB low, careless pairs land short", () => {
    for (const name of ["small gap", "gap"]) {
      const { teeth } = checkPiece(catalogCheck(name), { tries: 40 });
      expect(teeth!.carelessness, name).toBe("too soft");
      expect(teeth!.failures.short, name).toBe(Math.round(teeth!.rate * teeth!.tries));
    }
    // Most of them, where the careful aim is within a few dB of the softest jump that crosses.
    expect(checkPiece(catalogCheck("gap"), { tries: 40 }).teeth!.rate).toBeGreaterThan(0.5);
  });

  it("is measured with one Bird alone on the together gap: the Rope holds back a Bird that goes while its partner hangs back", () => {
    const { fair, teeth } = checkPiece(catalogCheck("together gap"), { tries: 40 });
    expect(fair.rate).toBeGreaterThan(0.9);
    expect(teeth).toMatchObject({ carelessness: "one Bird alone", rate: 1 });
  });

  it("is measured ignoring timing on the crumbling platforms: pairs that linger on them fall through", () => {
    const { teeth } = checkPiece(catalogCheck("crumbling platforms"), { tries: 20 });
    expect(teeth!.carelessness).toBe("ignoring timing");
    expect(teeth!.rate).toBeGreaterThanOrEqual(0.9);
    expect(teeth!.failures.crumbled).toBe(Math.round(teeth!.rate * teeth!.tries));
  });

  it("is none for the Opening's roof", () => {
    expect(checkPiece(findCheck("opening roof"), { tries: 5 }).teeth).toBeNull();
  });
});

describe("a careless plan", () => {
  const flat = PIECES.find((p) => p.name === "flat walk")!;
  const plan: Plan = { moves: [{ kind: "hop", edge: 4, thrust: 0.7 }, { kind: "haul", edge: 6, thrust: 0.35 }, { kind: "hop", edge: 8, thrust: 0.8 }] };

  it("ignoring timing hops without waiting for the calm or the platform", () => {
    const waiting: Plan = { moves: [{ kind: "hop", edge: 5, thrust: 0.9, wait: "calm" }, { kind: "hop", edge: 7.6, thrust: 0.9, wait: "near", inStep: true }] };
    expect(careless("ignoring timing", waiting, HUMAN_MODEL, flat).plan.moves).toEqual([
      { kind: "hop", edge: 5, thrust: 0.9 },
      { kind: "hop", edge: 7.6, thrust: 0.9, inStep: true },
    ]);
  });

  it("ignoring timing on crumbling ground lingers on each crumbling platform longer than it holds before hopping off it", () => {
    const crumbling = PIECES.find((p) => p.name === "crumbling platforms")!;
    const hops: Plan = { moves: [4, 6.8, 9.6].map((edge): Move => ({ kind: "hop", edge, thrust: 0.9 })) };
    const moves = careless("ignoring timing", hops, HUMAN_MODEL, crumbling).plan.moves as Hop[];
    expect(moves.map((m) => m.edge)).toEqual([4, 6.8, 9.6]);
    // Off the first ledge there is nothing to linger on; off each platform, longer than its 1.5 s.
    expect(moves[0]!.linger).toBeUndefined();
    expect(moves[1]!.linger).toBeGreaterThan(1.5);
    expect(moves[2]!.linger).toBeGreaterThan(1.5);
  });

  it("too loud turns every jump up to Thrust 1; too soft aims each 6 dB lower", () => {
    // A haul's talking voice is no jump: it is left as it is.
    const thrusts = (p: Plan) => p.moves.map((m) => Math.round(m.thrust * 100) / 100);
    expect(thrusts(careless("too loud", plan, HUMAN_MODEL, flat).plan)).toEqual([1, 0.35, 1]);
    expect(thrusts(careless("too soft", plan, HUMAN_MODEL, flat).plan)).toEqual([0.4, 0.35, 0.5]);
  });
});

describe("the fairness report's Teeth column", { timeout: 30_000 }, () => {
  it("shows the carelessness and the share of careless pairs that failed, and none for the Opening", () => {
    const results = CEILING_CHECKS.map((c) => checkPiece(c, { tries: 10 }));
    const lines = fairnessReport(results).split("\n");
    expect(lines[0]).toMatch(/Fair\s+Teeth/);
    for (const r of results) {
      const row = lines.find((l) => l.startsWith(r.name))!;
      if (r.teeth) expect(row, r.name).toContain(`${Math.round(r.teeth.rate * 100)}% ${r.teeth.carelessness}`);
      else expect(row, r.name).toMatch(/%\s+none\s/);
    }
  });
});
