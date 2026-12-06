import { drawNightSky } from "./night.ts";
import type { Palette } from "./palette.ts";
import { FOCAL, PX_PER_M, TOP_DEPTH, type View } from "./view.ts";

/** A hill layer behind the Course: `z` meters back, its ridge `base` to `base + amp` meters up. */
export interface HillLayer {
  z: number;
  base: number;
  amp: number;
  seed: number;
  color: (pal: Palette) => string;
}

/** Far, then near: drawn in this order, each drifting slower the further back it is. */
export const HILLS: readonly HillLayer[] = [
  { z: 80, base: 3, amp: 4, seed: 0, color: (pal) => pal.farHills },
  { z: 30, base: 0.8, amp: 2, seed: 7.7, color: (pal) => pal.nearHills },
];

/** How far back the clouds are (m): behind the far hills, so slowest of all. */
export const CLOUD_DEPTH = 120;
/** How far apart clouds are (m), how fast they drift (m/s) and how high they float (m). */
const CLOUD_SPACING = 40;
const CLOUD_DRIFT = 0.4;
const CLOUD_HEIGHT = 14;
/** How far below ground level a gap has faded to dark (m). */
const GAP_DEPTH = 10;

/** The sky (with stars and moon at night), clouds and hills, back to front: everything behind the Course. */
export function drawScenery(ctx: CanvasRenderingContext2D, view: View, pal: Palette, time: number) {
  const sky = ctx.createLinearGradient(0, 0, 0, view.h);
  sky.addColorStop(0, pal.skyTop);
  sky.addColorStop(1, pal.skyBottom);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, view.w, view.h);
  drawNightSky(ctx, view, pal, time);
  drawClouds(ctx, view, pal, time);
  for (const layer of HILLS) drawHills(ctx, view, pal, layer);
}

function drawClouds(ctx: CanvasRenderingContext2D, view: View, pal: Palette, time: number) {
  const drift = time * CLOUD_DRIFT;
  // Half the width of the screen, at the clouds' depth, in meters.
  const reach = view.w / 2 / PX_PER_M / (FOCAL / (FOCAL + CLOUD_DEPTH)) + CLOUD_SPACING;
  const first = Math.floor((view.cam.x - drift - reach) / CLOUD_SPACING);
  const last = Math.ceil((view.cam.x - drift + reach) / CLOUD_SPACING);
  ctx.fillStyle = pal.cloud;
  ctx.globalAlpha = 0.7;
  ctx.beginPath();
  for (let k = first; k <= last; k++) {
    // Each cloud keeps its own place and size, whatever the camera does.
    const x = k * CLOUD_SPACING + 13 * Math.sin(k * 3.1) + drift;
    const [px, py] = view.at(x, CLOUD_HEIGHT + 3 * Math.sin(k * 1.7), CLOUD_DEPTH);
    const r = 22 + 8 * Math.sin(k);
    ctx.moveTo(px + r * 1.8, py);
    ctx.ellipse(px, py, r * 1.8, r * 0.7, 0, 0, Math.PI * 2);
    ctx.moveTo(px + 2 * r, py - r * 0.4);
    ctx.ellipse(px + r, py - r * 0.4, r, r * 0.7, 0, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.globalAlpha = 1;
}

/** Smooth, fixed wiggle along x, between -1 and 1. */
function ridge(x: number, seed: number): number {
  return Math.sin(x * 0.11 + seed) * 0.5 + Math.sin(x * 0.27 + seed * 2.3) * 0.3 + Math.sin(x * 0.71 + seed * 5.1) * 0.2;
}

function drawHills(ctx: CanvasRenderingContext2D, view: View, pal: Palette, layer: HillLayer) {
  const s = FOCAL / (FOCAL + layer.z);
  const reach = view.w / 2 / PX_PER_M / s + 2;
  // Sample the ridge at fixed points in the world, so it doesn't shimmer as the camera moves.
  const step = 0.4 / s;
  const from = Math.floor((view.cam.x - reach) / step) * step;
  const to = view.cam.x + reach;
  ctx.beginPath();
  ctx.moveTo(view.at(from, 0, layer.z)[0], view.h);
  for (let x = from; x <= to + step; x += step) {
    ctx.lineTo(...view.at(x, layer.base + layer.amp * (0.5 + 0.5 * ridge(x, layer.seed)), layer.z));
  }
  ctx.lineTo(view.at(to + step, 0, layer.z)[0], view.h);
  ctx.closePath();
  ctx.fillStyle = layer.color(pal);
  ctx.fill();
}

/**
 * Where a gap's fade runs, in screen y: clear from the back edge of the Course's top strip at
 * ground level, so Scenery shows at the top of a gap, to dark `GAP_DEPTH` below ground.
 */
export function chasmFade(view: View): { clear: number; dark: number } {
  return { clear: view.at(0, 0, TOP_DEPTH)[1], dark: view.y(-GAP_DEPTH) };
}

/** Below ground level, behind the Course: what shows through gaps and Pits, fading to dark. */
export function drawChasm(ctx: CanvasRenderingContext2D, view: View, pal: Palette) {
  const { clear, dark } = chasmFade(view);
  if (clear >= view.h) return;
  const fade = ctx.createLinearGradient(0, clear, 0, dark);
  fade.addColorStop(0, `${pal.chasm}00`);
  fade.addColorStop(0.35, `${pal.chasm}88`);
  fade.addColorStop(1, pal.chasm);
  ctx.fillStyle = fade;
  ctx.fillRect(0, Math.max(0, clear), view.w, view.h - Math.max(0, clear));
}
