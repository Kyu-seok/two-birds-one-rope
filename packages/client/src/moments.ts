/**
 * Game moments: the things that happen to the Birds and the Rope in a Run (a step, a jump, a
 * landing, a Bonk, the Rope snapping taut, a fall, Run End), read off two consecutive server
 * states. Sound plays them; anything else that reacts to them (dust, feathers, camera shake) can
 * read the same list.
 */
import { BIRDS, PHYSICS, type Bird, type RunEndReason, type RunState, type WorldState } from "@tbob/shared";

/** One server state as the moment detector reads it. */
export interface Frame {
  world: WorldState;
  run: RunState;
}

export type Moment =
  | { kind: "step" | "jump" | "bonk" | "fall"; bird: Bird }
  /** `speed`: how fast it was coming down (m/s). */
  | { kind: "landing"; bird: Bird; speed: number }
  /** The Rope went tight with the Birds moving apart at `speed` (m/s). */
  | { kind: "ropeTaut"; speed: number }
  | { kind: "runEnd"; end: RunEndReason };

/** A walking Bird takes one step each time its feet cross a multiple of this (m). */
export const STRIDE = 0.4;

/**
 * A Bird back on the ground after less air than this (s), and slower than `LANDING_MIN_SPEED`
 * (m/s), was only lifted for a tick (the Rope pulling it off a pit's floor), not landing.
 */
const LANDING_MIN_AIR = 0.15;
const LANDING_MIN_SPEED = 1;

/**
 * A rising Bird that lost this much more upward speed (m/s) in a tick than gravity takes hit
 * something: a low ceiling, unless the Rope just went tight.
 */
const BONK_SPEED_LOST = 1;
/** How much slack still counts as a tight Rope (m). */
const TIGHT = 0.05;
/** The Birds must be moving apart at least this fast (m/s) for the Rope going tight to snap. */
const SNAP_SPEED = 1.5;

/** What happened between server states `prev` and `cur`, the next one. */
export function detectMoments(prev: Frame, cur: Frame): Moment[] {
  const moments: Moment[] = [];
  // Only a running Run moves the Birds; a new one puts them back at the start.
  if (prev.run.phase === "running") moments.push(...worldMoments(prev.world, cur.world));
  if (cur.run.phase === "ended" && prev.run.phase !== "ended") moments.push({ kind: "runEnd", end: cur.run.end });
  return moments;
}

function worldMoments(prev: WorldState, cur: WorldState): Moment[] {
  const moments: Moment[] = [];
  const dt = cur.time - prev.time;
  const tight = ropeSpan(cur) >= cur.ropeLength - TIGHT;
  for (const bird of BIRDS) {
    const a = prev.birds[bird];
    const b = cur.birds[bird];
    // Its own walking, not a moving platform carrying it.
    const walking = a.grounded && b.grounded && b.vx > 0;
    if (walking && Math.floor(b.x / STRIDE) !== Math.floor(a.x / STRIDE)) moments.push({ kind: "step", bird });
    if (b.jumped && !a.jumped) moments.push({ kind: "jump", bird });
    if (!a.grounded && b.grounded && (a.airTime >= LANDING_MIN_AIR || -a.vy >= LANDING_MIN_SPEED)) {
      moments.push({ kind: "landing", bird, speed: Math.max(0, -a.vy) });
    }
    const speedLost = a.vy - PHYSICS.gravity * dt - b.vy;
    if (!b.grounded && a.vy > 0 && b.vy <= 0 && speedLost >= BONK_SPEED_LOST && !tight) {
      moments.push({ kind: "bonk", bird });
    }
    // Only a gap goes below ground level.
    if (a.y >= 0 && b.y < 0 && !b.grounded) moments.push({ kind: "fall", bird });
  }
  const wasTight = ropeSpan(prev) >= prev.ropeLength - TIGHT;
  if (tight && !wasTight) {
    const speed = separatingSpeed(prev);
    if (speed >= SNAP_SPEED) moments.push({ kind: "ropeTaut", speed });
  }
  return moments;
}

/** How far apart the Birds are (m). */
function ropeSpan(w: WorldState): number {
  const { pink, blue } = w.birds;
  return Math.hypot(blue.x - pink.x, blue.y - pink.y);
}

/** How fast the Birds are moving apart along the Rope (m/s). */
function separatingSpeed(w: WorldState): number {
  const { pink, blue } = w.birds;
  const span = ropeSpan(w);
  if (span === 0) return 0;
  return ((blue.vx - pink.vx) * (blue.x - pink.x) + (blue.vy - pink.vy) * (blue.y - pink.y)) / span;
}
