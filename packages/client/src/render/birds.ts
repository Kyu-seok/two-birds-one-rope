import type { BirdState, PerBird, Span } from "@tbob/shared";
import { INK } from "./palette.ts";
import { PX_PER_M, type View } from "./view.ts";

/** A Bird's body sits this far above its feet. */
const BODY_Y = 0.38;
/** How high a slack Rope lying on the ground is drawn, so it sits on the surface. */
const ROPE_REST_Y = 0.04;
const ROPE = "#8a5a32";
const BEAK = "#f4d06f";

/** Each Bird's colour, shared with anything else that marks a Bird (the chat). */
export const BIRD_COLORS: PerBird<string> = { pink: "#f4a6a6", blue: "#8ec5f2" };
/** Each Bird's name, as players see it. */
export const BIRD_NAMES: PerBird<string> = { pink: "Pink", blue: "Blue" };

/** The Rope between the two Birds' bodies, sagging when it has slack. */
export function drawRope(ctx: CanvasRenderingContext2D, view: View, a: BirdState, b: BirdState, length: number, ground: Span[]) {
  const ax = a.x;
  const ay = a.y + BODY_Y;
  const bx = b.x;
  const by = b.y + BODY_Y;
  const dist = Math.hypot(bx - ax, by - ay);
  // Rough sag: how far the middle drops for a Rope of this length hung across this distance.
  const sag = dist < length ? Math.sqrt(length * length - dist * dist) / 2 : 0;
  // A quadratic curve's middle sits halfway between its control point and its ends' midpoint,
  // so the control point drops twice the sag.
  let controlY = (ay + by) / 2 - sag * 2;
  // Slack Rope over ground rests on the ground instead of passing through it.
  const midX = (ax + bx) / 2;
  const under = ground.filter((g) => midX >= g.from && midX <= g.to).map((g) => g.height);
  if (under.length) controlY = Math.max(controlY, 2 * (Math.max(...under) + ROPE_REST_Y) - (ay + by) / 2);
  ctx.strokeStyle = ROPE;
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(view.x(ax), view.y(ay));
  ctx.quadraticCurveTo(view.x(midX), view.y(controlY), view.x(bx), view.y(by));
  ctx.stroke();
}

/** A Bird standing at its feet, its wing flapping at `phase`, faster and wider with more Thrust. */
export function drawBird(ctx: CanvasRenderingContext2D, view: View, b: BirdState, color: string, phase: number, thrust: number, present: boolean) {
  ctx.save();
  ctx.translate(view.x(b.x), view.y(b.y + BODY_Y));
  ctx.scale(PX_PER_M, PX_PER_M);
  ctx.globalAlpha = present ? 1 : 0.35;
  ctx.fillStyle = color;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.04;
  // Legs
  ctx.beginPath();
  ctx.moveTo(-0.1, 0.25);
  ctx.lineTo(-0.12, BODY_Y);
  ctx.moveTo(0.1, 0.25);
  ctx.lineTo(0.12, BODY_Y);
  ctx.stroke();
  // Body
  ctx.beginPath();
  ctx.ellipse(0, 0, 0.4, 0.3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Eye and beak face forward, the way the Course goes.
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(0.2, -0.08, 0.05, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = BEAK;
  ctx.beginPath();
  ctx.moveTo(0.38, -0.05);
  ctx.lineTo(0.58, 0.02);
  ctx.lineTo(0.38, 0.08);
  ctx.fill();
  // Wing: flaps faster and wider with more Thrust.
  const lift = Math.sin(phase) * (0.2 + 0.9 * thrust);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0.05, -0.05);
  ctx.lineTo(-0.55, -0.05 - lift * 0.5);
  ctx.lineTo(0, 0.15);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}
