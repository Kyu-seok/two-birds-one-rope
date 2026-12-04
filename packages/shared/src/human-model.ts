import type { HumanModel } from "./fairness-types.ts";

/** The Human Model Pieces are checked with (ADR 0009): estimates of a real player's flaws. */
export const HUMAN_MODEL: HumanModel = {
  lagSeconds: [0.1, 0.18],
  voicePeakErrorDb: 2.5,
  riseTicks: 3,
  reactionSeconds: 0.25,
  outOfStepSeconds: 0.15,
};

/** A Human Model with every flaw turned off: it plays like the perfect scripts. */
export const FLAWLESS: HumanModel = { lagSeconds: [0, 0], voicePeakErrorDb: 0, riseTicks: 1, reactionSeconds: 0, outOfStepSeconds: 0 };
