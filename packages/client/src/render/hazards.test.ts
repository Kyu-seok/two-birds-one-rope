import { describe, expect, it } from "vitest";
import { courseOf } from "@tbob/shared";
import { groundBox } from "./course.ts";
import { contrast, luminance } from "../testing.ts";
import { crumbleShake, crumbs, curtain, gustRibbons, hazardColors, plankAndDrape } from "./hazards.ts";
import { DAY, paletteAt, timesOfDay } from "./palette.ts";
import { viewFor } from "./view.ts";

// Blows forward at 2 m/s over 10..14 m for the first 2 s of every 5 s.
const gust = { from: 10, to: 14, push: 2, period: 5, on: 2 };

describe("a Gust's wind ribbons", () => {
  it("are gone while it is calm", () => {
    expect(gustRibbons(gust, 3, false)).toEqual([]);
  });

  it("show faint just before it starts, and full while it blows", () => {
    const warning = gustRibbons(gust, 4.8, false);
    const blowing = gustRibbons(gust, 1, false);
    expect(warning.length).toBeGreaterThan(0);
    expect(blowing.length).toBeGreaterThan(0);
    for (const r of warning) expect(r.alpha).toBeLessThan(0.5);
    for (const r of blowing) expect(r.alpha).toBeGreaterThan(0.5);
  });

  it("stay over the Gust", () => {
    for (const t of [0, 0.5, 1, 1.5, 1.9]) {
      for (const r of gustRibbons(gust, t, false)) {
        expect(Math.min(r.x, r.x + r.length)).toBeGreaterThanOrEqual(10);
        expect(Math.max(r.x, r.x + r.length)).toBeLessThanOrEqual(14);
      }
    }
  });

  it("drift the way it blows", () => {
    const along = (g: typeof gust) => gustRibbons(g, 0.6, false)[0]!.x - gustRibbons(g, 0.5, false)[0]!.x;
    expect(along(gust)).toBeGreaterThan(0);
    expect(along({ ...gust, push: -2 })).toBeLessThan(0);
    expect(gustRibbons(gust, 0.5, false)[0]!.length).toBeGreaterThan(0);
    expect(gustRibbons({ ...gust, push: -2 }, 0.5, false)[0]!.length).toBeLessThan(0);
  });

  it("are fewer with reduced motion", () => {
    expect(gustRibbons(gust, 1, true).length).toBeLessThan(gustRibbons(gust, 1, false).length);
    expect(gustRibbons(gust, 1, true).length).toBeGreaterThan(0);
  });
});

// A biscuit over 2..4 m that holds 1.5 s after it is first stood on, then is gone for 3 s.
const biscuit = { from: 2, to: 4, height: 0.5, crumble: { holdSeconds: 1.5, goneSeconds: 3 } };
const course = courseOf([{ from: 0, to: 1, height: 0 }, biscuit]);
const stoodOnAt = { "0:1": 10 };
const crumbsAt = (time: number, reducedMotion = false) => crumbs(course, -5, 10, time, stoodOnAt, reducedMotion);

describe("a crumbling platform", () => {
  it("is still and whole until a Bird stands on it", () => {
    expect(crumbleShake(biscuit, undefined, 12)).toBe(0);
    expect(crumbs(course, -5, 10, 12, {}, false)).toEqual([]);
  });

  it("shakes harder as it is about to give way", () => {
    expect(crumbleShake(biscuit, 10, 10.2)).toBeGreaterThan(0);
    expect(crumbleShake(biscuit, 10, 11.4)).toBeGreaterThan(crumbleShake(biscuit, 10, 10.2));
    expect(crumbleShake(biscuit, 10, 11.49)).toBeLessThanOrEqual(1);
  });

  it("sheds crumbs from under it while it holds, and a shower of them as it gives way", () => {
    const holding = crumbsAt(11);
    expect(holding.length).toBeGreaterThan(0);
    for (const c of holding) {
      expect(c.x).toBeGreaterThanOrEqual(2);
      expect(c.x).toBeLessThanOrEqual(4);
      expect(c.y).toBeLessThanOrEqual(0.5);
    }
    expect(crumbsAt(11.6).length).toBeGreaterThan(holding.length);
  });

  it("drops its crumbs as it falls away", () => {
    const mean = (t: number) => crumbsAt(t).reduce((sum, c) => sum + c.y, 0) / crumbsAt(t).length;
    expect(mean(11.9)).toBeLessThan(mean(11.6));
  });

  it("is whole again, without a crumb, when it comes back", () => {
    expect(crumbleShake(biscuit, 10, 14.6)).toBe(0);
    expect(crumbsAt(14.6)).toEqual([]);
  });

  it("sheds fewer crumbs with reduced motion", () => {
    expect(crumbsAt(11.6, true).length).toBeLessThan(crumbsAt(11.6).length);
    expect(crumbsAt(11.6, true).length).toBeGreaterThan(0);
  });
});

describe("a low ceiling's curtain", () => {
  const view = viewFor(800, 600, { x: 4, y: 0.2 });
  const ceiling = { from: 7, to: 10, height: 1.8 };

  it("hangs with its hem exactly at the ceiling's height, from end to end", () => {
    const c = curtain(ceiling, view);
    expect(c.hem).toBe(view.y(1.8));
    expect(c.left).toBe(view.x(7));
    expect(c.right).toBe(view.x(10));
  });

  it("is pleated in folds that stay between its ends", () => {
    const { folds, left, right } = curtain(ceiling, view);
    expect(folds.length).toBeGreaterThan(1);
    for (const x of folds) {
      expect(x).toBeGreaterThan(left);
      expect(x).toBeLessThan(right);
    }
  });
});

describe("a moving platform", () => {
  const view = viewFor(800, 600, { x: 4, y: 0.2 });
  const platform = { from: 3, to: 5.5, height: 0.4, move: { dx: 2, period: 4 } };

  it("is drawn solid from its surface to the bottom of the screen, as the server collides with it", () => {
    const { plank, drape } = plankAndDrape(platform, view);
    const solid = groundBox(platform, view).front;
    expect(plank).toMatchObject({ x: solid.x, y: solid.y, w: solid.w });
    expect(drape).toMatchObject({ x: solid.x, y: plank.y + plank.h, w: solid.w });
    expect(drape.y + drape.h).toBe(600);
  });

  it("has a plank a little thick on top, hung with cloth below", () => {
    const { plank, drape } = plankAndDrape(platform, view);
    expect(plank.h).toBeGreaterThan(5);
    expect(drape.h).toBeGreaterThan(plank.h);
  });
});

describe("hazards at night", () => {
  const night = paletteAt(timesOfDay().night);
  const faces = (pal: typeof DAY) => {
    const c = hazardColors(pal);
    return [c.biscuit.soil, c.plank.front, c.drape.soil];
  };

  it("are moonlit like the Course: dimmer than by day", () => {
    const [byDay, byNight] = [faces(DAY), faces(night)];
    byNight.forEach((c, i) => expect(luminance(c)).toBeLessThan(luminance(byDay[i]!)));
  });

  it("still stand out from the dark of a gap as well as by day", () => {
    const [byDay, byNight] = [faces(DAY), faces(night)];
    byNight.forEach((c, i) => expect(contrast(c, night.chasm)).toBeGreaterThanOrEqual(contrast(byDay[i]!, DAY.chasm)));
  });
});
