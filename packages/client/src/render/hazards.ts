import { isBlowing, type Crumbling, type Layout, type PlacedSpan } from "@tbob/shared";
import type { BoxColors, GroundLook } from "./course.ts";
import type { View } from "./view.ts";

// Crumbling and moving platforms keep their old tints, drawn as layer-cake boxes, until they get
// a look of their own.
const CRUMBLING: BoxColors = { top: "#e9d7b4", grass: "#c4a46a", soil: "#e2c99a", soilStripe: "#d2bb8f", wall: "#aa9774" };
const MOVING: BoxColors = { top: "#d7e2f2", grass: "#8fa8cc", soil: "#c9d8ee", soilStripe: "#bbc9dd", wall: "#97a2b3" };
const GUST = "#ffffffcc";

/** How each ground span looks at Run `time`: hazards in their own colours, a crumbling one shaking. */
export function hazardLook(time: number, crumbling: Crumbling): GroundLook {
  return (g: PlacedSpan) => {
    if (g.crumble) {
      // A crumbling platform that's been stood on shakes harder as it is about to give way.
      const touched = crumbling[g.key];
      const shake = touched === undefined ? 0 : Math.sin(time * 60) * 2 * Math.min(1, (time - touched) / g.crumble.holdSeconds);
      return { colors: CRUMBLING, shake };
    }
    return { colors: g.move ? MOVING : undefined, shake: 0 };
  };
}

/** How long before a gust a faint flurry warns of it. */
const GUST_WARNING = 0.6;

/** Streaks of wind over each blowing gust, drifting the way it blows; faint just before it starts. */
export function drawGusts(ctx: CanvasRenderingContext2D, view: View, near: Layout, time: number) {
  ctx.strokeStyle = GUST;
  ctx.lineCap = "round";
  for (const g of near.gusts) {
    const blowing = isBlowing(g, time);
    if (!blowing && !isBlowing(g, time + GUST_WARNING)) continue;
    ctx.globalAlpha = blowing ? 0.9 : 0.3;
    ctx.lineWidth = blowing ? 3 : 2;
    const width = g.to - g.from;
    for (let i = 0; i < width * 2; i++) {
      // Each streak drifts along at the gust's speed, wrapping round within the gust.
      const along = (((i * 0.53 + time * g.push * 2) % width) + width) % width;
      const x = g.from + along;
      const y = 0.4 + ((i * 0.37) % 1) * 2.2;
      ctx.beginPath();
      ctx.moveTo(view.x(x), view.y(y));
      ctx.lineTo(view.x(x + Math.sign(g.push) * 0.6), view.y(y));
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}
