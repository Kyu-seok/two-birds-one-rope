import { describe, expect, it } from "vitest";
import { FakeStorage } from "./testing.ts";
import { rememberMuted, savedMuted } from "./sound.ts";

describe("the game-sound mute", () => {
  it("starts with sound on", () => {
    expect(savedMuted(new FakeStorage())).toBe(false);
  });

  it("is remembered in this browser", () => {
    const storage = new FakeStorage();
    rememberMuted(storage, true);
    expect(savedMuted(storage)).toBe(true);
    rememberMuted(storage, false);
    expect(savedMuted(storage)).toBe(false);
  });
});
