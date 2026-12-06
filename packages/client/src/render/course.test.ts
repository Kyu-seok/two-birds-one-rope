import { describe, expect, it } from "vitest";
import { ceilingBox, groundBox } from "./course.ts";
import { viewFor } from "./view.ts";

// An 800 x 600 screen with the camera at x 4 m, y 0.2 m: the eye is at screen x 400, the front
// plane puts camera height at screen y 360 (0.6 down) and 48 px make a meter.
const view = viewFor(800, 600, { x: 4, y: 0.2 });

describe("a ground span drawn as a box", () => {
  const step = { from: 3, to: 5.5, height: 0.4 };

  it("has the front edge of its top strip exactly where the span ends and stands", () => {
    const [frontLeft, frontRight] = groundBox(step, view).top;
    expect(frontLeft).toEqual([352, 350.4]);
    expect(frontRight).toEqual([472, 350.4]);
  });

  it("puts that edge exactly where a Bird standing on the span is drawn", () => {
    const [frontLeft] = groundBox(step, view).top;
    expect(frontLeft).toEqual([view.x(3), view.y(0.4)]);
  });

  it("has a top strip going back half a meter, up and in toward the eye", () => {
    const [, , backRight, backLeft] = groundBox(step, view).top;
    // 40 m focal distance: half a meter back shrinks toward the eye (400, 228) by 40 / 40.5.
    expect(backLeft[0]).toBeCloseTo(352.593, 2);
    expect(backLeft[1]).toBeCloseTo(348.889, 2);
    expect(backRight[0]).toBeCloseTo(471.111, 2);
  });

  it("has a front face hanging from the front edge to the bottom of the screen", () => {
    expect(groundBox(step, view).front).toEqual({ x: 352, y: 350.4, w: 120, h: 600 - 350.4 });
  });

  it("shows only the side wall that faces the eye", () => {
    const right = groundBox({ from: 9, to: 12, height: 0 }, view);
    expect(right.walls).toHaveLength(1);
    expect(right.walls[0]![0][0]).toBe(view.x(9));

    const left = groundBox({ from: -6, to: 1, height: 0 }, view);
    expect(left.walls).toHaveLength(1);
    expect(left.walls[0]![0][0]).toBe(view.x(1));

    expect(groundBox({ from: 0, to: 8, height: 0 }, view).walls).toHaveLength(0);
  });

  it("can be a plank of a given thickness, its edges still exactly where the span is", () => {
    const plank = groundBox(step, view, 0.3);
    expect(plank.top).toEqual(groundBox(step, view).top);
    expect(plank.front).toMatchObject({ x: 352, y: 350.4, w: 120 });
    // 0.3 m at 48 px a meter.
    expect(plank.front.h).toBeCloseTo(14.4, 6);
    const wall = groundBox({ from: 9, to: 12, height: 0 }, view, 0.3).walls[0]!;
    expect(wall[3]).toEqual([view.x(9), view.y(-0.3)]);
  });

  it("draws a Pit floor the same way, below ground level", () => {
    const [frontLeft] = groundBox({ from: 6, to: 7, height: -1.5 }, view).top;
    expect(frontLeft).toEqual([496, 441.6]);
  });
});

describe("a low ceiling drawn as a box", () => {
  const ceiling = { from: 7, to: 10, height: 1.8 };

  it("has the bottom edge of its front face exactly at the ceiling's height and ends", () => {
    expect(ceilingBox(ceiling, view).front).toEqual({ x: 544, y: 0, w: 144, h: 283.2 });
  });

  it("shows only the side wall that faces the eye", () => {
    const { walls } = ceilingBox(ceiling, view);
    expect(walls).toHaveLength(1);
    expect(walls[0]![0]).toEqual([544, 283.2]);
  });
});
