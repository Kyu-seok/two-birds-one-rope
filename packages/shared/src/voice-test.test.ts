import { describe, expect, it } from "vitest";
import { hupPeak, hupTimingProblem, voiceTestStats, type VoiceTestResults } from "./voice-test.ts";

/** A range 20 dB wide: −60 dB is Thrust 0, −40 dB is Thrust 1, so each 2 dB is 0.1 Thrust. */
const RANGE = { floorDb: -60, fullDb: -40 };
/** The Loudness at a dBFS reading. */
const at = (db: number) => 10 ** (db / 20);
/** One sample per tick, given as the Thrust each gives in RANGE. */
const hup = (...thrusts: number[]) => thrusts.map((t) => at(-60 + 20 * t));

describe("Voice Test hup peak", () => {
  it("takes the highest Thrust in the 0.2 s after Thrust first crosses the jump threshold", () => {
    // Crosses 0.6 at tick 2, the take-off. Physics boosts while air time is under 0.2 s: ticks 3–8
    // (air time 1/30 to 6/30). The 0.95 at tick 9 is too late to shape the jump.
    const p = hupPeak(hup(0, 0.3, 0.65, 0.7, 0.8, 0.75, 0.7, 0.7, 0.85, 0.95), RANGE);
    expect(p.peakThrust).toBeCloseTo(0.85);
    expect(p.peakDb).toBeCloseTo(-43);
    // Voice starts at tick 1 and peaks at tick 8.
    expect(p.riseTicks).toBe(8);
  });

  it("keeps a hup that never reaches the jump threshold, peaking over the whole hup", () => {
    const p = hupPeak(hup(0, 0, 0.2, 0.4, 0.5, 0.45, 0.3, 0.55, 0.1), RANGE);
    expect(p.peakThrust).toBeCloseTo(0.55);
    expect(p.riseTicks).toBe(6);
  });

  it("records the raw dB of a peak clamped at full Thrust", () => {
    // −38 dB is 2 dB past full: Thrust stops at 1, but the dB still shows how far over it went.
    const p = hupPeak([at(-70), at(-50), at(-38), at(-39), at(-41)], RANGE);
    expect(p.peakThrust).toBe(1);
    expect(p.peakDb).toBeCloseTo(-38);
    expect(p.riseTicks).toBe(2);
  });

  it("counts the rise of a clamped hup to its first tick at full Thrust, as the game sees it", () => {
    const p = hupPeak([at(-70), at(-50), at(-39.6), at(-38)], RANGE);
    expect(p.peakThrust).toBe(1);
    expect(p.peakDb).toBeCloseTo(-38);
    expect(p.riseTicks).toBe(2);
  });

  it("counts the rise from the voicing that leads to the peak, not an earlier blip", () => {
    const p = hupPeak(hup(0.2, 0, 0, 0.3, 0.7, 0.8), RANGE);
    expect(p.riseTicks).toBe(3);
  });

  it("counts a silent hup as a peak of 0", () => {
    const p = hupPeak(hup(0, 0, 0), RANGE);
    expect(p.peakThrust).toBe(0);
    expect(p.riseTicks).toBe(1);
  });
});

describe("Voice Test hup timing", () => {
  it("takes a hup that starts and peaks inside its window", () => {
    expect(hupTimingProblem(hup(0, 0, 0.4, 0.8, 0.5, 0, 0, 0, 0, 0, 0, 0, 0), RANGE)).toBeNull();
  });

  it("keeps a silent hup: one aimed too low to register misses low, and dropping it would shrink the Spread", () => {
    expect(hupTimingProblem(hup(0, 0, 0, 0), RANGE)).toBeNull();
  });

  it("asks again for a hup already going when its window opens: its start was missed", () => {
    expect(hupTimingProblem(hup(0.3, 0.7, 0.5, 0, 0, 0, 0, 0, 0, 0), RANGE)).toBe("early");
  });

  it("asks again for a hup that takes off too late for its boost to fit in the window", () => {
    // Take-off at tick 4 of 8: the boost would run to tick 10.
    expect(hupTimingProblem(hup(0, 0, 0, 0.3, 0.7, 0.8, 0.8, 0.8), RANGE)).toBe("late");
  });
});

/** One results file whose hups peak at `peaks[target]`. */
function results(name: string, peaks: Record<number, number[]>, riseTicks = 3): VoiceTestResults {
  const hups = Object.entries(peaks).flatMap(([target, ps]) =>
    ps.map((peakThrust) => ({ target: Number(target), peakThrust, peakDb: -60 + 20 * peakThrust, rangeDb: 20, riseTicks })),
  );
  return { name, date: "2026-12-06", sensitivity: 6, calibration: { noiseFloorDb: -65, fullVoiceDb: -40 }, hups };
}

describe("Voice Test statistics", () => {
  it("gives a player's Spread around their own average and their Bias from the target, at each target", () => {
    const stats = voiceTestStats([results("ann", { 0.65: [0.55, 0.65, 0.75], 0.8: [0.7, 0.7, 0.7] })]);
    const [ann] = stats.players;
    expect(ann!.name).toBe("ann");
    const [low, mid] = ann!.targets;
    expect(low).toMatchObject({ target: 0.65, hups: 3 });
    expect(low!.spread).toBeCloseTo(0.1);
    expect(low!.bias).toBeCloseTo(0);
    expect(mid!.spread).toBeCloseTo(0);
    expect(mid!.bias).toBeCloseTo(-0.1);
  });

  it("at 0.95 measures Spread only on hups that peaked below full Thrust, and counts the rest in the Bias", () => {
    const [ann] = voiceTestStats([results("ann", { 0.95: [0.85, 0.95, 1, 1] })]).players;
    const [top] = ann!.targets;
    expect(top).toMatchObject({ hups: 4, spreadHups: 2 });
    expect(top!.spread).toBeCloseTo(Math.SQRT1_2 * 0.1);
    expect(top!.bias).toBeCloseTo(0);
  });

  it("pools each target's Spread across players, weighting each by its hups", () => {
    const stats = voiceTestStats([
      results("ann", { 0.65: [0.55, 0.65, 0.75], 0.8: [0.7, 0.8, 0.9] }),
      // Bob always misses the same way: no Spread, all Bias. His second file adds to the same player.
      results("bob", { 0.65: [0.7, 0.7] }),
      results("bob", { 0.65: [0.7] }),
    ]);
    expect(stats.players.map((p) => p.name)).toEqual(["ann", "bob"]);
    expect(stats.players[1]!.targets[0]!.hups).toBe(3);
    expect(stats.players[1]!.targets[0]!.spread).toBeCloseTo(0);
    // 0.65: ann's 2 degrees of freedom at variance 0.01, bob's 2 at 0: sqrt(0.02 / 4).
    expect(stats.pooled.map((l) => l.target)).toEqual([0.65, 0.8]);
    expect(stats.pooled[0]!.spread).toBeCloseTo(Math.sqrt(0.005));
    expect(stats.pooled[1]!.spread).toBeCloseTo(0.1);
    // All targets: (0.02 + 0 + 0.02) / 6.
    expect(stats.spread).toBeCloseTo(Math.sqrt(0.04 / 6));
  });

  it("flags a target whose pooled Spread is more than 1.5× another's", () => {
    const even = voiceTestStats([results("ann", { 0.65: [0.6, 0.7], 0.8: [0.74, 0.86] })]);
    expect(even.uneven).toBe(false);
    const uneven = voiceTestStats([results("ann", { 0.65: [0.6, 0.7], 0.8: [0.72, 0.88] })]);
    expect(uneven.uneven).toBe(true);
  });

  it("pools the rise ticks of every hup", () => {
    const stats = voiceTestStats([results("ann", { 0.65: [0.6, 0.7] }, 2), results("bob", { 0.65: [0.6, 0.7, 0.65] }, 5)]);
    expect(stats.riseTicks).toEqual({ mean: 3.8, median: 5 });
  });

  it("leaves silent hups out of the rise ticks: there was no rise to count", () => {
    const ann = results("ann", { 0.65: [0.7] }, 4);
    // hupPeak gives a silent hup a rise of 1.
    ann.hups.push({ target: 0.65, peakThrust: 0, peakDb: -80, rangeDb: 20, riseTicks: 1 });
    expect(voiceTestStats([ann]).riseTicks).toEqual({ mean: 4, median: 4 });
  });
});
