import type { BirdState, PerBird, Span } from "@tbob/shared";
import type { Face, Squash } from "./effects.ts";
import { INK } from "./palette.ts";
import { PX_PER_M, type Px, type View } from "./view.ts";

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

/** A shadow this far (m) above its surface has shrunk to its smallest and faded out most of the way. */
const SHADOW_FADE_HEIGHT = 3;
/** A Bird this close above a surface (m) stands on it. */
const ON_SURFACE = 0.01;

/** A Bird's flat shadow: where it lies on the surface below, how big (1 = standing) and how dark. */
export interface Shadow {
  x: number;
  y: number;
  scale: number;
  alpha: number;
}

/** The shadow under Bird `b` on the highest surface below it, or none over a gap. */
export function shadowUnder(b: BirdState, ground: readonly Span[]): Shadow | null {
  let surface = -Infinity;
  for (const g of ground) {
    if (b.x >= g.from && b.x <= g.to && g.height <= b.y + ON_SURFACE) surface = Math.max(surface, g.height);
  }
  if (surface === -Infinity) return null;
  const up = Math.min(1, Math.max(0, b.y - surface) / SHADOW_FADE_HEIGHT);
  return { x: b.x, y: surface, scale: 1 - 0.6 * up, alpha: 0.22 * (1 - 0.75 * up) };
}

/** Strain starts showing with this much of the Rope's length (as a fraction) still slack. */
const STRAIN_FROM = 0.1;

/** How strained the Rope looks, 0 (slack) to 1 (the Birds a whole Rope apart). */
export function ropeStrain(a: BirdState, b: BirdState, length: number): number {
  const slack = 1 - Math.hypot(b.x - a.x, b.y - a.y) / length;
  return Math.min(1, Math.max(0, 1 - slack / STRAIN_FROM));
}

/** The twine's colours: slack, and pulled taut. */
const ROPE_TAUT = "#c0643c";
const ROPE_TWIST = "#b98a5e";
const HAUL_GLOW = "#ffe27a";

/** A point a fraction `t` along the quadratic curve from `a` through control `c` to `b`. */
function along(a: Px, c: Px, b: Px, t: number): Px {
  const u = 1 - t;
  return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]];
}

/**
 * The Rope between the two Birds' bodies: twisted twine sagging when it has slack, straightening,
 * thinning and reddening with `strain` (0..1, `ropeStrain`), glowing with `glow` (0..1) while a
 * Bird is hauled up.
 */
export function drawRope(ctx: CanvasRenderingContext2D, view: View, a: BirdState, b: BirdState, length: number, ground: Span[], strain = 0, glow = 0) {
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
  const p0: Px = [view.x(ax), view.y(ay)];
  const pc: Px = [view.x(midX), view.y(controlY)];
  const p1: Px = [view.x(bx), view.y(by)];
  const curve = () => {
    ctx.beginPath();
    ctx.moveTo(...p0);
    ctx.quadraticCurveTo(...pc, ...p1);
  };

  ctx.save();
  ctx.lineCap = "round";
  if (glow > 0) {
    ctx.strokeStyle = HAUL_GLOW;
    for (const [width, alpha] of [[14, 0.25], [8, 0.45]] as const) {
      ctx.globalAlpha = alpha * glow;
      ctx.lineWidth = width;
      curve();
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  // The twine thins a little as it pulls taut.
  const width = 3.4 - 0.9 * strain;
  ctx.strokeStyle = mix(ROPE, ROPE_TAUT, strain);
  ctx.lineWidth = width;
  curve();
  ctx.stroke();
  // Twists: short slanted strokes across the twine, every few pixels along it.
  const twists = Math.max(2, Math.round(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) / 7));
  ctx.strokeStyle = strain > 0 ? mix(ROPE_TWIST, "#e09a72", strain) : ROPE_TWIST;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 1; i < twists; i++) {
    const t = i / twists;
    const [x, y] = along(p0, pc, p1, t);
    const [nx, ny] = along(p0, pc, p1, Math.min(1, t + 0.01));
    const d = Math.hypot(nx - x, ny - y) || 1;
    // Along and across the twine, as unit vectors.
    const ux = (nx - x) / d;
    const uy = (ny - y) / d;
    const half = width / 2;
    ctx.moveTo(x - uy * half - ux * 1.2, y + ux * half - uy * 1.2);
    ctx.lineTo(x + uy * half + ux * 1.2, y - ux * half + uy * 1.2);
  }
  ctx.stroke();
  // Strain marks: little ticks beside each end when the Rope is pulled hard.
  if (strain > 0.6) {
    ctx.globalAlpha = (strain - 0.6) / 0.4;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (const [end, toward] of [[p0, p1], [p1, p0]] as const) {
      const d = Math.hypot(toward[0] - end[0], toward[1] - end[1]) || 1;
      const ux = (toward[0] - end[0]) / d;
      const uy = (toward[1] - end[1]) / d;
      for (const side of [-1, 1]) {
        const sx = end[0] + ux * 16 - uy * side * 6;
        const sy = end[1] + uy * 16 + ux * side * 6;
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx - uy * side * 4, sy + ux * side * 4);
      }
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** `a` blended `t` (0..1) of the way to `b`, both `#rrggbb`. */
function mix(a: string, b: string, t: number): string {
  const ch = (s: string, i: number) => Number.parseInt(s.slice(1 + 2 * i, 3 + 2 * i), 16);
  const out = [0, 1, 2].map((i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t).toString(16).padStart(2, "0"));
  return `#${out.join("")}`;
}

/** A Bird's flat shadow (`shadowUnder`) on the surface below it. */
export function drawShadow(ctx: CanvasRenderingContext2D, view: View, s: Shadow) {
  ctx.save();
  ctx.globalAlpha = s.alpha;
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.ellipse(view.x(s.x), view.y(s.y), 0.42 * PX_PER_M * s.scale, 0.08 * PX_PER_M * s.scale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Where the eye sits on the body, and the beak's tip, in meters from the body's middle (y down). */
const EYE: Px = [0.2, -0.08];
const BEAK_TIP: Px = [0.58, 0.02];
const BLUSH = "#ff8a8a";
const SWEAT = "#bfe4ff";

/**
 * Screen point of Bird `b`'s beak tip, where its voice comes from. It faces forward, the way the
 * Course goes; squash and stretch only nudge it.
 */
export function beakAt(view: View, b: BirdState): Px {
  return [view.x(b.x + BEAK_TIP[0]), view.y(b.y + BODY_Y - BEAK_TIP[1])];
}

/** How a Bird looks this frame, beyond where it stands (`effects.ts`). */
export interface BirdLook {
  face: Face;
  squash: Squash;
  /** Where its partner is, when its eyes are on it. */
  glanceAt: BirdState | null;
  /** A running clock (s) for things that spin: the dizzy stars. */
  clock: number;
}

const CALM_LOOK: BirdLook = { face: "calm", squash: { sx: 1, sy: 1 }, glanceAt: null, clock: 0 };

/** A Bird standing at its feet, its wing flapping at `phase`, faster and wider with more Thrust. */
export function drawBird(ctx: CanvasRenderingContext2D, view: View, b: BirdState, color: string, phase: number, thrust: number, present: boolean, look: BirdLook = CALM_LOOK) {
  ctx.save();
  // Squash and stretch about the feet, so the Bird stays standing where it stands.
  ctx.translate(view.x(b.x), view.y(b.y));
  ctx.scale(PX_PER_M * look.squash.sx, PX_PER_M * look.squash.sy);
  ctx.translate(0, -BODY_Y);
  ctx.globalAlpha = present ? 1 : 0.35;
  ctx.fillStyle = color;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.04;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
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
  drawFace(ctx, b, look);
  // Beak, facing forward, the way the Course goes.
  ctx.fillStyle = BEAK;
  ctx.beginPath();
  ctx.moveTo(0.38, -0.05);
  ctx.lineTo(BEAK_TIP[0], BEAK_TIP[1]);
  ctx.lineTo(0.38, 0.08);
  ctx.fill();
  // Wing: flaps faster and wider with more Thrust; held up high while hanging on.
  const lift = look.face === "strain" ? 0.9 + Math.sin(phase) * 0.15 : Math.sin(phase) * (0.2 + 0.9 * thrust);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0.05, -0.05);
  ctx.lineTo(-0.55, -0.05 - lift * 0.5);
  ctx.lineTo(0, 0.15);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  if (look.face === "dizzy") drawDizzyStars(ctx, look.clock);
  ctx.restore();
}

/** The eye (and blush, sweat) for the Bird's face, in body meters. */
function drawFace(ctx: CanvasRenderingContext2D, b: BirdState, look: BirdLook) {
  const [ex, ey] = EYE;
  ctx.strokeStyle = INK;
  ctx.fillStyle = INK;
  switch (look.face) {
    case "happy":
      // A smiling eye, curved up, and a blush.
      ctx.lineWidth = 0.045;
      ctx.beginPath();
      ctx.arc(ex, ey + 0.03, 0.065, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
      ctx.globalAlpha *= 0.55;
      ctx.fillStyle = BLUSH;
      ctx.beginPath();
      ctx.ellipse(ex - 0.04, ey + 0.13, 0.07, 0.045, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha /= 0.55;
      return;
    case "dizzy": {
      // A spiral eye.
      ctx.lineWidth = 0.03;
      ctx.beginPath();
      for (let i = 0; i <= 24; i++) {
        const a = i * 0.55 + look.clock * 8;
        const r = 0.008 + i * 0.0035;
        if (i === 0) ctx.moveTo(ex + Math.cos(a) * r, ey + Math.sin(a) * r);
        else ctx.lineTo(ex + Math.cos(a) * r, ey + Math.sin(a) * r);
      }
      ctx.stroke();
      return;
    }
    case "strain":
      // Screwed-up eye and a drop of sweat.
      ctx.lineWidth = 0.045;
      ctx.beginPath();
      ctx.moveTo(ex - 0.06, ey - 0.06);
      ctx.lineTo(ex + 0.05, ey);
      ctx.lineTo(ex - 0.06, ey + 0.06);
      ctx.stroke();
      ctx.fillStyle = SWEAT;
      ctx.beginPath();
      ctx.moveTo(-0.12, -0.42);
      ctx.quadraticCurveTo(-0.06, -0.3, -0.12, -0.28);
      ctx.quadraticCurveTo(-0.18, -0.3, -0.12, -0.42);
      ctx.fill();
      return;
    case "calm": {
      // White of the eye, and its pupil looking ahead, or at the partner during a glance.
      let lx = 1;
      let ly = 0;
      if (look.glanceAt) {
        const dx = look.glanceAt.x - b.x;
        const dy = -(look.glanceAt.y - b.y);
        const d = Math.hypot(dx, dy) || 1;
        lx = dx / d;
        ly = dy / d;
      }
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(ex, ey, 0.085, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(ex + lx * 0.035, ey + ly * 0.035, 0.05, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Three little stars circling over a dizzy Bird's head. */
function drawDizzyStars(ctx: CanvasRenderingContext2D, clock: number) {
  ctx.fillStyle = BEAK;
  for (let i = 0; i < 3; i++) {
    const a = clock * 5 + (i * Math.PI * 2) / 3;
    const x = Math.cos(a) * 0.3;
    const y = -0.45 + Math.sin(a) * 0.08;
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const r = k % 2 ? 0.03 : 0.075;
      const t = (k * Math.PI) / 5 - Math.PI / 2;
      ctx.lineTo(x + Math.cos(t) * r, y + Math.sin(t) * r);
    }
    ctx.closePath();
    ctx.fill();
  }
}
