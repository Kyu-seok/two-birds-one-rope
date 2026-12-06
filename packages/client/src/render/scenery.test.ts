import { describe, expect, it } from "vitest";
import { CLOUD_DEPTH, HILLS, chasmFade } from "./scenery.ts";
import { viewFor } from "./view.ts";

/** How far (px) a thing `z` meters back slides across the screen when the camera moves 1 m along. */
function drift(z: number): number {
  const before = viewFor(800, 600, { x: 0, y: 0 }).at(10, 1, z);
  const after = viewFor(800, 600, { x: 1, y: 0 }).at(10, 1, z);
  return before[0] - after[0];
}

describe("Scenery behind the Course", () => {
  it("has two hill layers, far and near, which drift at different speeds", () => {
    expect(HILLS).toHaveLength(2);
    const [far, near] = HILLS.map((layer) => drift(layer.z));
    expect(far).toBeGreaterThan(0);
    expect(far).toBeLessThan(near!);
    // Both slower than the Course itself, which moves 48 px per meter.
    expect(near).toBeLessThan(48);
  });

  it("has clouds drifting slower than both hill layers", () => {
    expect(drift(CLOUD_DEPTH)).toBeLessThan(drift(HILLS[0]!.z));
  });
});

describe("a gap", () => {
  const view = viewFor(800, 600, { x: 0, y: 0 });

  it("shows Scenery at its top: clear from the back edge of the Course's top strip", () => {
    // Ground level is screen y 360; half a meter back it is 360 - 132 * (1 - 40 / 40.5).
    expect(chasmFade(view).clear).toBeCloseTo(358.37, 1);
  });

  it("fades to dark further down, so it still reads as a fall", () => {
    expect(chasmFade(view).dark).toBeGreaterThan(view.y(-6));
    expect(chasmFade(view).dark).toBeLessThan(600 * 3);
  });
});
