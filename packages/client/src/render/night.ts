import type { BirdState, PerBird } from "@tbob/shared";
import type { Palette } from "./palette.ts";
import { PX_PER_M, type View } from "./view.ts";

/** How many stars there are, and how far down the sky they reach (fraction of screen height). */
const STARS = 90;
const STAR_LINE = 0.55;
const STAR = "#fffbe8";
const MOON = "#f6f1da";
/** The moon's place on screen (fractions of width and height) and radius (px). */
const MOON_AT = [0.8, 0.17] as const;
const MOON_R = 22;
/** The glow around each Bird at night: its colour, radius (m) and strength at full night. */
const GLOW = "255, 244, 214";
const GLOW_R = 1.3;
const GLOW_ALPHA = 0.45;
/** A Bird's body sits this far above its feet (as in `birds.ts`). */
const BODY_Y = 0.38;

/** A fixed, even scatter between 0 and 1 for star `k`, coordinate `c`. */
function scatter(k: number, c: number): number {
  const v = Math.sin(k * 127.1 + c * 311.7) * 43758.5453;
  return v - Math.floor(v);
}

/**
 * Stars and the moon, fading in from dusk with `pal.night`. Drawn on the sky, behind the clouds
 * and hills; so far away that they stay put on screen as the camera moves.
 */
export function drawNightSky(ctx: CanvasRenderingContext2D, view: View, pal: Palette, time: number) {
  if (pal.night <= 0) return;
  ctx.fillStyle = STAR;
  for (let k = 0; k < STARS; k++) {
    const twinkle = 0.75 + 0.25 * Math.sin(time * (0.8 + scatter(k, 3)) + k);
    ctx.globalAlpha = pal.night * twinkle * (0.4 + 0.6 * scatter(k, 2));
    const size = scatter(k, 4) < 0.15 ? 2 : 1.2;
    ctx.fillRect(scatter(k, 0) * view.w, scatter(k, 1) * view.h * STAR_LINE, size, size);
  }
  const [mx, my] = [view.w * MOON_AT[0], view.h * MOON_AT[1]];
  const halo = ctx.createRadialGradient(mx, my, MOON_R, mx, my, MOON_R * 3);
  halo.addColorStop(0, `${MOON}55`);
  halo.addColorStop(1, `${MOON}00`);
  ctx.globalAlpha = pal.night;
  ctx.fillStyle = halo;
  ctx.fillRect(mx - MOON_R * 3, my - MOON_R * 3, MOON_R * 6, MOON_R * 6);
  ctx.fillStyle = MOON;
  ctx.beginPath();
  ctx.arc(mx, my, MOON_R, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
}

/** A soft glow around each Bird, growing with `pal.night`, so both stay easy to spot in the dark. */
export function drawNightGlow(ctx: CanvasRenderingContext2D, view: View, pal: Palette, birds: PerBird<BirdState>) {
  if (pal.night <= 0) return;
  const r = GLOW_R * PX_PER_M;
  for (const b of [birds.pink, birds.blue]) {
    const [x, y] = [view.x(b.x), view.y(b.y + BODY_Y)];
    const glow = ctx.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, `rgba(${GLOW}, ${GLOW_ALPHA * pal.night})`);
    glow.addColorStop(1, `rgba(${GLOW}, 0)`);
    ctx.fillStyle = glow;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
}
