import type { Piece, Tier } from "./course.ts";
import { OPENING } from "./opening.ts";

/**
 * What a Piece must meet for its Tier (ADR 0009): careful pairs of Human Models cross it at least
 * `fair` of the time, and careless pairs fail it at least `teeth` of the time (null: it need not
 * punish anything). The one place these numbers live; they are expected to be tuned.
 */
export interface Thresholds {
  fair: number;
  teeth: number | null;
}

export const TIER_THRESHOLDS: Readonly<Record<Tier, Thresholds>> = {
  easy: { fair: 0.8, teeth: 0.5 },
  medium: { fair: 0.6, teeth: 0.7 },
  hard: { fair: 0.4, teeth: 0.8 },
};

/** The Opening teaches: nearly every pair should cross it, and it punishes nothing. */
export const OPENING_THRESHOLDS: Thresholds = { fair: 0.9, teeth: null };

/** The thresholds `piece` must meet: the Opening's own, or its Tier's. */
export function thresholdsFor(piece: Piece): Thresholds {
  return piece.name === OPENING.name ? OPENING_THRESHOLDS : TIER_THRESHOLDS[piece.tier];
}
