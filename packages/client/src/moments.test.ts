import { describe, expect, it } from "vitest";
import { TICK_MS, courseOf, initialWorld, stepWorld, type BirdState, type Course, type Thrusts, type RunState, type WorldState } from "@tbob/shared";
import { detectMoments, type Snapshot } from "./moments.ts";

const TICK = 1 / 30;
const COURSE = { seed: 1, opening: false };
const RUNNING: RunState = { phase: "running", course: COURSE, distance: 0 };

/** A running frame with pink changed by `pink` and blue by `blue`, at `time`. */
function frame(time: number, pink: Partial<BirdState> = {}, blue: Partial<BirdState> = {}, world: Partial<WorldState> = {}): Snapshot {
  const w = initialWorld();
  return {
    run: RUNNING,
    world: { ...w, time, birds: { pink: { ...w.birds.pink, ...pink }, blue: { ...w.birds.blue, ...blue } }, ...world },
  };
}

describe("game moments", () => {
  it("a Bird leaving the ground by its voice is a jump", () => {
    const before = frame(1);
    const after = frame(1 + TICK, { grounded: false, jumped: true, y: 0.2, vy: 6, vx: 3, airTime: TICK });
    expect(detectMoments(before, after)).toEqual([{ kind: "jump", bird: "pink" }]);
  });

  it("a walking Bird takes a step every stride, not every tick", () => {
    const steps = (from: number, to: number, vx: number) =>
      detectMoments(frame(1, {}, { x: from, vx }), frame(1 + TICK, {}, { x: to, vx })).filter((m) => m.kind === "step");
    expect(steps(1.5, 1.55, 1.5)).toEqual([]);
    expect(steps(1.58, 1.63, 1.5)).toEqual([{ kind: "step", bird: "blue" }]);
  });

  it("a Bird standing still on a moving platform takes no steps", () => {
    const moments = detectMoments(frame(1, {}, { x: 1.58, vx: 0 }), frame(1 + TICK, {}, { x: 1.63, vx: 0 }));
    expect(moments).toEqual([]);
  });

  it("a Bird coming down onto ground lands, as hard as it was falling", () => {
    const before = frame(2, { grounded: false, jumped: true, y: 0.1, vy: -5, airTime: 0.5 });
    const after = frame(2 + TICK, { grounded: true, jumped: false, y: 0, vy: 0, airTime: 0 });
    expect(detectMoments(before, after)).toEqual([{ kind: "landing", bird: "pink", speed: 5 }]);
  });

  it("a Bird the Rope lifted off a pit's floor for a tick hasn't landed when it settles back", () => {
    const before = frame(2, { grounded: false, y: -1, vy: 0, airTime: 0 });
    const after = frame(2 + TICK, { grounded: true, y: -1, vy: 0, airTime: 0 });
    expect(detectMoments(before, after)).toEqual([]);
  });

  it("a rising Bird stopped dead by a low ceiling Bonks its head", () => {
    const before = frame(3, { grounded: false, jumped: true, y: 0.5, vy: 4, vx: 3, airTime: 0.1 });
    const after = frame(3 + TICK, { grounded: false, jumped: true, y: 0.6, vy: 0, vx: 0, airTime: 0.1 + TICK });
    expect(detectMoments(before, after)).toEqual([{ kind: "bonk", bird: "pink" }]);
  });

  it("the top of an ordinary jump is no Bonk", () => {
    const before = frame(3, { grounded: false, jumped: true, y: 1, vy: 0.3, vx: 3, airTime: 0.3 });
    const after = frame(3 + TICK, { grounded: false, jumped: true, y: 1, vy: -0.37, vx: 3, airTime: 0.3 + TICK });
    expect(detectMoments(before, after)).toEqual([]);
  });

  it("the Rope going tight with the Birds flying apart snaps taut", () => {
    const before = frame(4, { x: 0 }, { grounded: false, jumped: true, x: 3.5, y: 0, vx: 3, vy: 0, airTime: 0.4 });
    const after = frame(4 + TICK, { x: 0 }, { grounded: false, jumped: true, x: 4, y: 0.4, vx: 0, vy: -0.6, airTime: 0.4 + TICK });
    expect(detectMoments(before, after)).toEqual([{ kind: "ropeTaut", speed: 3 }]);
  });

  it("a Bird jumping up into a tight Rope snaps it taut rather than Bonking", () => {
    const before = frame(4, { x: 0 }, { grounded: false, jumped: true, x: 0.3, y: 3.9, vx: 0, vy: 5, airTime: 0.3 });
    const after = frame(4 + TICK, { x: 0 }, { grounded: false, jumped: true, x: 0.3, y: 3.99, vx: 0, vy: 0, airTime: 0.3 + TICK });
    expect(detectMoments(before, after).map((m) => m.kind)).toEqual(["ropeTaut"]);
  });

  it("a Bird walking gently to the end of the Rope doesn't snap it", () => {
    const before = frame(4, { x: 0 }, { x: 3.9, vx: 0.8 });
    const after = frame(4 + TICK, { x: 0 }, { x: 4, vx: 0 });
    expect(detectMoments(before, after).map((m) => m.kind)).not.toContain("ropeTaut");
  });

  it("a Bird dropping below ground level, into a gap, falls", () => {
    const before = frame(5, {}, { grounded: false, x: 3, y: 0.02, vy: -1, airTime: 0.25 });
    const after = frame(5 + TICK, {}, { grounded: false, x: 3, y: -0.05, vy: -1.7, airTime: 0.25 + TICK });
    expect(detectMoments(before, after)).toEqual([{ kind: "fall", bird: "blue" }]);
  });

  it("the Run ending is Run End, once, with how it ended", () => {
    const ended: RunState = { phase: "ended", course: COURSE, distance: 12, ready: { pink: false, blue: false }, end: "fallen" };
    const last = frame(9, { y: -3 }, { y: -3 }, { fallen: true });
    const before = frame(9 - TICK, { y: -3 }, { y: -3 });
    expect(detectMoments(before, { ...last, run: ended })).toEqual([{ kind: "runEnd", end: "fallen" }]);
    expect(detectMoments({ ...last, run: ended }, { ...last, run: ended })).toEqual([]);
  });

  it("a new Run putting the Birds back at the start is no moment", () => {
    const countdown: RunState = { phase: "countdown", course: COURSE, secondsLeft: 0.1 };
    const before = { ...frame(30, { grounded: false, x: 80, y: -3, vy: -9, airTime: 2 }, { x: 90, y: -3, grounded: false, airTime: 2 }), run: countdown };
    expect(detectMoments(before, frame(0))).toEqual([]);
  });

  describe("from real physics", () => {
    /** Every moment of `seconds` of a Run on `course`, pink with Thrust `pink(t)` and blue silent. */
    function play(course: Course, pink: (t: number) => number, seconds: number) {
      let world = initialWorld();
      const moments = [];
      for (let t = 0; t < seconds; t += TICK_MS / 1000) {
        const thrust: Thrusts = { pink: pink(t), blue: 0 };
        const next = stepWorld(world, thrust, TICK_MS / 1000, course);
        moments.push(...detectMoments({ world, run: RUNNING }, { world: next, run: RUNNING }));
        world = next;
      }
      return moments;
    }
    const once = (t: number) => (t < 0.05 ? 0.7 : 0);

    it("one jump on open ground is a jump and then a landing", () => {
      const course = courseOf([{ from: -10, to: 50, height: 0 }]);
      expect(play(course, once, 2).map((m) => m.kind)).toEqual(["jump", "landing"]);
    });

    it("one jump under a low ceiling is a jump, a Bonk and a landing", () => {
      const course = courseOf([{ from: -10, to: 50, height: 0 }], [{ from: -10, to: 50, height: 1.1 }]);
      expect(play(course, once, 2).map((m) => m.kind)).toEqual(["jump", "bonk", "landing"]);
    });
  });
});
