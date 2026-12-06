import { PHYSICS } from "@tbob/shared";
import type { Px } from "./view.ts";

/** One ring of a Bird's voice, spreading out from its beak. */
export interface Ring {
  /** How far it has spread from the beak (px). */
  radius: number;
  /** How opaque to draw it (0..1): faint, fading as it spreads. */
  alpha: number;
  /** Whether the voice was at the jump threshold or above: drawn sharper and brighter. */
  jump: boolean;
}

/** How long a ring lives (s): short, so rings never linger over a ledge or a gap. */
const LIFE = 0.6;
/** How far a ring spreads over its life (px), at the faintest voice and at full Thrust. */
const REACH_MIN = 10;
const REACH_MAX = 46;
/** Time between rings (s), at the faintest voice and at full Thrust: louder rings come closer together. */
const GAP_MIN_THRUST = 0.4;
const GAP_FULL_THRUST = 0.12;
/** A new ring's opacity, before it fades out as it spreads. */
const ALPHA = 0.5;

interface Live {
  age: number;
  reach: number;
  jump: boolean;
}

/** A Bird's voice rings: `step` it each frame with the Bird's Thrust, then draw `rings()`. */
export function createVoiceRings() {
  let live: Live[] = [];
  // Seconds until the next ring; a voice starting from silence rings at once.
  let untilNext = 0;
  return {
    step(dt: number, thrust: number) {
      for (const r of live) r.age += dt;
      live = live.filter((r) => r.age < LIFE);
      untilNext -= dt;
      if (thrust <= 0) {
        untilNext = 0;
        return;
      }
      if (untilNext > 0) return;
      live.push({ age: 0, reach: REACH_MIN + (REACH_MAX - REACH_MIN) * thrust, jump: thrust >= PHYSICS.jumpThreshold });
      untilNext = GAP_MIN_THRUST + (GAP_FULL_THRUST - GAP_MIN_THRUST) * thrust;
    },
    rings(): Ring[] {
      return live.map((r) => ({ radius: (r.age / LIFE) * r.reach, alpha: ALPHA * (1 - r.age / LIFE), jump: r.jump }));
    },
  };
}

/** Half the angle a ring's arc spans, either side of straight ahead (radians). */
const ARC = 0.85;
const JUMP_CORE = "#ffffff";

/**
 * A Bird's voice rings as arcs opening forward from its beak at `beak`, in the Bird's `color`:
 * thin and soft below the jump threshold, thicker with a bright core at it and above.
 */
export function drawVoiceRings(ctx: CanvasRenderingContext2D, beak: Px, rings: readonly Ring[], color: string) {
  ctx.save();
  ctx.lineCap = "round";
  for (const r of rings) {
    if (r.radius <= 0) continue;
    const arc = () => {
      ctx.beginPath();
      ctx.arc(beak[0], beak[1], r.radius, -ARC, ARC);
    };
    ctx.globalAlpha = r.alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = r.jump ? 3.2 : 1.6;
    arc();
    ctx.stroke();
    if (r.jump) {
      ctx.strokeStyle = JUMP_CORE;
      ctx.lineWidth = 1.1;
      arc();
      ctx.stroke();
    }
  }
  ctx.restore();
}
