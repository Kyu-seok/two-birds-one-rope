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
}

/** Full day: the prototype's 120 m palette (variant A). */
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
};

/** Text and outlines: the Birds, signs and the HUD. Not Scenery, so it stays put through the day. */
export const INK = "#3d3a4b";
