import { TIER_RAMP } from "@tbob/shared";
import { BIRDS } from "@tbob/shared";
import { describe, expect, it } from "vitest";
import { BIRD_COLORS } from "./birds.ts";
import { DAY, followDistance, paletteAt, timesOfDay, type Palette } from "./palette.ts";

const channels = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
/** Relative luminance (WCAG), 0 for black to 1 for white. */
function luminance(c: string): number {
  const [r, g, b] = channels(c).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
const colourKeys = (pal: Palette) => (Object.keys(pal) as (keyof Palette)[]).filter((k) => typeof pal[k] === "string");


describe("the times of day", () => {
  it("fall where the Tier ramp turns: dawn at 0, day as Hard starts, night as Easy turns rare", () => {
    const t = timesOfDay();
    expect(t.dawn).toBe(0);
    expect(t.day).toBe(120);
    expect(Math.abs(t.dusk - 450)).toBeLessThanOrEqual(30);
    expect(Math.abs(t.night - 800)).toBeLessThanOrEqual(30);
  });

  it("move when the ramp moves", () => {
    const later = timesOfDay({ ...TIER_RAMP, hard: { ...TIER_RAMP.hard, start: 200 }, easy: { ...TIER_RAMP.easy, span: 1000 } });
    expect(later.day).toBe(200);
    expect(later.night).toBeGreaterThan(timesOfDay().night);
  });
});

describe("the palette along a Run", () => {
  const t = timesOfDay();

  it("is full day as Hard Pieces start", () => {
    expect(paletteAt(t.day)).toEqual(DAY);
  });

  it("starts at dawn, warmer than day, and is the same before the first meter", () => {
    expect(paletteAt(0)).toEqual(paletteAt(-5));
    expect(paletteAt(0).skyTop).not.toBe(DAY.skyTop);
    expect(paletteAt(0).night).toBe(0);
  });

  it("is night from the night point on: dark sky, full stars, and it stays night", () => {
    const night = paletteAt(t.night);
    expect(luminance(night.skyTop)).toBeLessThan(0.05);
    expect(night.night).toBe(1);
    expect(paletteAt(5000)).toEqual(night);
  });

  it("darkens one way, from day through dusk to night", () => {
    const sky = [t.day, t.dusk, t.night].map((d) => luminance(paletteAt(d).skyTop));
    expect(sky[0]).toBeGreaterThan(sky[1]!);
    expect(sky[1]).toBeGreaterThan(sky[2]!);
  });

  it("changes smoothly: no colour moves more than a few steps per meter", () => {
    let prev = paletteAt(-1);
    for (let d = 0; d <= t.night + 10; d += 1) {
      const cur = paletteAt(d);
      for (const k of colourKeys(cur)) {
        const diff = channels(cur[k] as string).map((v, i) => Math.abs(v - channels(prev[k] as string)[i]!));
        expect(Math.max(...diff), `${k} at ${d} m`).toBeLessThanOrEqual(3);
      }
      expect(Math.abs(cur.night - prev.night)).toBeLessThanOrEqual(0.01);
      prev = cur;
    }
  });
});

/** WCAG contrast ratio between two colours: 1 (none) to 21 (black on white). */
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe("reading the Course at night", () => {
  const t = timesOfDay();
  const evening = Array.from({ length: Math.ceil((t.night + 100 - t.dusk) / 10) }, (_, i) => paletteAt(t.dusk + i * 10));

  it("a ledge's top strip stands out from a gap and from the hills behind as well as by day", () => {
    for (const pal of evening) {
      expect(contrast(pal.top, pal.chasm)).toBeGreaterThanOrEqual(contrast(DAY.top, DAY.chasm));
      expect(contrast(pal.top, pal.nearHills)).toBeGreaterThanOrEqual(contrast(DAY.top, DAY.nearHills));
    }
  });

  it("a ledge's front face stands out from the dark of a gap as well as by day", () => {
    for (const pal of evening) expect(contrast(pal.soil, pal.chasm)).toBeGreaterThanOrEqual(contrast(DAY.soil, DAY.chasm));
  });

  it("both Birds stand out from the sky and hills as well as by day", () => {
    const behind = (pal: Palette) => [pal.skyTop, pal.skyBottom, pal.farHills, pal.nearHills];
    for (const bird of BIRDS) {
      const byDay = Math.min(...behind(DAY).map((c) => contrast(BIRD_COLORS[bird], c)));
      for (const pal of evening.filter((p) => p.night >= 0.5)) {
        expect(Math.min(...behind(pal).map((c) => contrast(BIRD_COLORS[bird], c)))).toBeGreaterThanOrEqual(byDay);
      }
    }
  });
});

describe("the Distance the sky shows", () => {
  const frame = 1 / 60;

  it("keeps up with a Run as it goes", () => {
    let shown = 0;
    for (let i = 0; i <= 250; i++) shown = followDistance(shown, i * 0.2, frame);
    expect(shown).toBe(50);
  });

  it("sweeps back to dawn in a couple of seconds when a new Run starts after night, never jumping", () => {
    const night = timesOfDay().night + 200;
    let shown = night;
    let frames = 0;
    while (shown > 0) {
      const next = followDistance(shown, 0, frame);
      expect(shown - next).toBeLessThanOrEqual(night / 60);
      shown = next;
      frames++;
    }
    expect(frames / 60).toBeGreaterThan(1);
    expect(frames / 60).toBeLessThan(4);
  });
});
