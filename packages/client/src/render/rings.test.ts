import { describe, expect, it } from "vitest";
import { PHYSICS } from "@tbob/shared";
import { createVoiceRings } from "./rings.ts";

/** Voice rings after `seconds` of a steady Thrust, stepped at 60 fps. */
function after(seconds: number, thrust: number) {
  const voice = createVoiceRings();
  for (let t = 0; t < seconds; t += 1 / 60) voice.step(1 / 60, thrust);
  return voice;
}

describe("a Bird's voice rings", () => {
  it("are none in silence", () => {
    expect(after(2, 0).rings()).toEqual([]);
  });

  it("come out of a speaking Bird, bigger with a louder voice", () => {
    const quiet = after(2, 0.2).rings();
    const loud = after(2, 0.5).rings();
    expect(quiet.length).toBeGreaterThan(0);
    const biggest = (rs: { radius: number }[]) => Math.max(...rs.map((r) => r.radius));
    expect(biggest(loud)).toBeGreaterThan(biggest(quiet));
  });

  it("come closer together with a louder voice, a few at a time", () => {
    const quiet = after(2, 0.2).rings().length;
    const loud = after(2, 0.5).rings().length;
    expect(quiet).toBeGreaterThanOrEqual(1);
    expect(loud).toBeGreaterThan(quiet);
    expect(after(2, 1).rings().length).toBeLessThanOrEqual(6);
  });

  it("show a jump coming: jump rings at the jump threshold and above, plain rings below it", () => {
    expect(after(1, PHYSICS.jumpThreshold - 0.05).rings().every((r) => !r.jump)).toBe(true);
    expect(after(1, PHYSICS.jumpThreshold).rings().every((r) => r.jump)).toBe(true);
    expect(after(1, 0.9).rings().every((r) => r.jump)).toBe(true);
  });

  it("are faint, fading as they spread", () => {
    const rings = after(2, 1).rings().sort((a, b) => a.radius - b.radius);
    for (const r of rings) expect(r.alpha).toBeLessThanOrEqual(0.6);
    expect(rings.at(-1)!.alpha).toBeLessThan(rings[0]!.alpha);
  });

  it("are gone within a second of the Bird falling silent", () => {
    const voice = after(2, 1);
    for (let t = 0; t < 1; t += 1 / 60) voice.step(1 / 60, 0);
    expect(voice.rings()).toEqual([]);
  });
});
