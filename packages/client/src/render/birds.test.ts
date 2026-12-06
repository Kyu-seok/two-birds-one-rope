import type { BirdState } from "@tbob/shared";
import { describe, expect, it } from "vitest";
import { ropeStrain, shadowUnder } from "./birds.ts";

const bird = (x: number, y: number, grounded = false): BirdState => ({ x, y, vx: 0, vy: 0, grounded, airTime: 0, jumped: false });

describe("a Bird's shadow", () => {
  const ground = [
    { from: 0, to: 4, height: 0 },
    { from: 4, to: 6, height: 0.8 },
    { from: 8, to: 10, height: -1.5 },
  ];

  it("lies on the surface right under a standing Bird, full size", () => {
    const s = shadowUnder(bird(2, 0, true), ground)!;
    expect(s.x).toBe(2);
    expect(s.y).toBe(0);
    expect(s.scale).toBe(1);
  });

  it("shrinks and fades the higher the Bird is above that surface", () => {
    const low = shadowUnder(bird(2, 0.5), ground)!;
    const high = shadowUnder(bird(2, 1.5), ground)!;
    expect(low.y).toBe(0);
    expect(high.scale).toBeLessThan(low.scale);
    expect(high.alpha).toBeLessThan(low.alpha);
    expect(high.scale).toBeGreaterThan(0);
  });

  it("falls on the step a Bird is above, not the lower ground behind it", () => {
    expect(shadowUnder(bird(5, 1.2), ground)!.y).toBe(0.8);
  });

  it("falls on a pit's floor below the surface", () => {
    expect(shadowUnder(bird(9, -0.5), ground)!.y).toBe(-1.5);
  });

  it("is not drawn over a gap with nothing under the Bird", () => {
    expect(shadowUnder(bird(7, 0.5), ground)).toBeNull();
  });

  it("is not drawn on a step above the Bird", () => {
    expect(shadowUnder(bird(5, 0.3), ground)).toBeNull();
  });
});

describe("the Rope's strain", () => {
  it("is none while the Rope sags slack", () => {
    expect(ropeStrain(bird(0, 0, true), bird(2, 0, true), 4)).toBe(0);
  });

  it("is full when the Birds are a whole Rope apart", () => {
    expect(ropeStrain(bird(0, 0, true), bird(0, -4), 4)).toBe(1);
  });

  it("builds as the last of the slack is taken up", () => {
    const nearly = ropeStrain(bird(0, 0, true), bird(3.8, 0, true), 4);
    expect(nearly).toBeGreaterThan(0);
    expect(nearly).toBeLessThan(1);
  });
});
