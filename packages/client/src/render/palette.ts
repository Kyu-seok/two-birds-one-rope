import { TIER_RAMP, type RampStretch, type Tier } from "@tbob/shared";

/**
 * Every colour the Scenery and the Course are drawn in, as `#rrggbb` (drawing adds its own alpha).
 * One object, so it can follow Distance through the times of day: swap the `Palette` passed to
 * the drawing for another and everything behind the Birds follows.
 */
export interface Palette {
  skyTop: string;
  skyBottom: string;
  cloud: string;
  farHills: string;
  nearHills: string;
  /** The Course's top strip, where the Birds walk. */
  top: string;
  /** The band of grass along the top of the Course's front face. */
  grass: string;
  /** The Course's front face, and the stripes of soil across it. */
  soil: string;
  soilStripe: string;
  /** Side walls at steps and gaps. */
  wall: string;
  ceiling: string;
  ceilingEdge: string;
  ceilingWall: string;
  /** What a gap fades to as it falls away. */
  chasm: string;
  /** How far into night, 0 to 1: how bright the stars, the moon and the glow around each Bird are. */
  night: number;
}

/** Dawn, at the start of every Run and through the Opening: peach sky, rosy far hills. */
export const DAWN: Palette = {
  skyTop: "#f6c7b6",
  skyBottom: "#fde8d0",
  cloud: "#fff1e6",
  farHills: "#e8bfcf",
  nearHills: "#a9cf9a",
  top: "#cbe8b8",
  grass: "#b3cca2",
  soil: "#e2c4a2",
  soilStripe: "#d2b696",
  wall: "#c19f80",
  ceiling: "#a99aae",
  ceilingEdge: "#9b8ca0",
  ceilingWall: "#a093a5",
  chasm: "#5a4660",
  night: 0,
};

/** Full day, as Hard Pieces start: blue sky, green ledges on sandy soil. */
export const DAY: Palette = {
  skyTop: "#a6d8f4",
  skyBottom: "#fdf6ec",
  cloud: "#fefaf5",
  farHills: "#bcd3ea",
  nearHills: "#8cc485",
  top: "#b8e0b0",
  grass: "#a2c59b",
  soil: "#e6cfa8",
  soilStripe: "#d6c19c",
  wall: "#c4a984",
  ceiling: "#9a8f9e",
  ceilingEdge: "#8c8290",
  ceilingWall: "#918795",
  chasm: "#3d3a4b",
  night: 0,
};

/** Dusk: lilac sky over a peach horizon, the first stars. */
export const DUSK: Palette = {
  skyTop: "#8f7fb8",
  skyBottom: "#f7b89a",
  cloud: "#f6d3c8",
  farHills: "#a88fb6",
  nearHills: "#6f9a78",
  top: "#a3cc9c",
  grass: "#8fb48a",
  soil: "#d1a98c",
  soilStripe: "#c19c82",
  wall: "#a5846f",
  ceiling: "#7d6f8a",
  ceilingEdge: "#70637d",
  ceilingWall: "#756883",
  chasm: "#231a33",
  night: 0.2,
};

/**
 * Night: deep blue sky with stars and a moon. The Course's top strips stay moonlit-bright and its
 * front faces moonlit lilac, well clear of the dark below gaps, so ledges and gaps read as well as by day.
 */
export const NIGHT: Palette = {
  skyTop: "#161a36",
  skyBottom: "#353a68",
  cloud: "#4a4f7a",
  farHills: "#2b3157",
  nearHills: "#2b4645",
  top: "#b4dcc8",
  grass: "#86b49e",
  soil: "#a89dbe",
  soilStripe: "#9a8fb1",
  wall: "#7d7294",
  ceiling: "#5a5574",
  ceilingEdge: "#4d4866",
  ceilingWall: "#534e6d",
  chasm: "#0c0c1a",
  night: 1,
};

/** Text and outlines: the Birds, signs and the HUD. Not Scenery, so it stays put through the day. */
export const INK = "#3d3a4b";

/** Where each time of day is at its fullest, in meters of Distance. */
export interface TimesOfDay {
  dawn: number;
  day: number;
  dusk: number;
  night: number;
}

/**
 * The times of day, taken from the Tier ramp so they move with it: dawn at the start (the Opening
 * too), full day as Hard Pieces start, night as Easy ones turn rare, dusk halfway between.
 */
export function timesOfDay(ramp: Readonly<Record<Tier, RampStretch>> = TIER_RAMP): TimesOfDay {
  const day = ramp.hard.start;
  const night = ramp.easy.start + ramp.easy.span;
  return { dawn: 0, day, dusk: (day + night) / 2, night };
}

const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));

/** `a` blended `t` (0..1) of the way to `b`, both `#rrggbb`. */
export function mix(a: string, b: string, t: number): string {
  const [x, y] = [hex(a), hex(b)];
  return "#" + x.map((v, i) => Math.round(v + (y[i]! - v) * t).toString(16).padStart(2, "0")).join("");
}

/**
 * The palette at `distance` meters into a Run: one way from dawn through day and dusk to night,
 * which then stays. Between two times of day every colour eases from one to the next.
 */
export function paletteAt(distance: number, times: TimesOfDay = timesOfDay()): Palette {
  const keys: [number, Palette][] = [
    [times.dawn, DAWN],
    [times.day, DAY],
    [times.dusk, DUSK],
    [times.night, NIGHT],
  ];
  let i = 0;
  while (i < keys.length - 2 && distance > keys[i + 1]![0]) i++;
  const [d0, from] = keys[i]!;
  const [d1, to] = keys[i + 1]!;
  const x = Math.min(1, Math.max(0, (distance - d0) / (d1 - d0)));
  if (x === 0) return from;
  if (x === 1) return to;
  const t = x * x * (3 - 2 * x);
  const out = { night: from.night + (to.night - from.night) * t } as Palette;
  for (const k of Object.keys(from) as (keyof Palette)[]) {
    if (k !== "night") out[k] = mix(from[k], to[k], t);
  }
  return out;
}

/** How fast (m/s) the sky may sweep towards the Run's Distance: back from night to dawn in about 2 s. */
const SKY_SWEEP = 500;

/**
 * The Distance the sky shows, one frame on: the Run's own Distance while it goes on, but when a
 * new Run starts back at 0 the sky sweeps back to dawn over a moment instead of jumping there.
 */
export function followDistance(shown: number, distance: number, dt: number): number {
  const step = SKY_SWEEP * dt;
  return Math.abs(distance - shown) <= step ? distance : shown + Math.sign(distance - shown) * step;
}
