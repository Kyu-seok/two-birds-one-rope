import { BIRDS, PHYSICS, loudnessToDb, wholeSecondsLeft, type Bird } from "@tbob/shared";
import { BIRD_COLORS, BIRD_NAMES } from "./birds.ts";
import type { Frame } from "./frame.ts";
import { INK } from "./palette.ts";

const METER_BG = "#ffffff99";
/** A pale edge around the HUD's text, so it reads over any sky, dawn to night. */
const HALO = "#fffaf0cc";

function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number) {
  ctx.strokeStyle = HALO;
  ctx.lineWidth = 3;
  ctx.lineJoin = "round";
  ctx.strokeText(s, x, y);
  ctx.fillText(s, x, y);
}

export function drawHud(ctx: CanvasRenderingContext2D, f: Frame, w: number, h: number) {
  ctx.fillStyle = INK;
  ctx.font = "14px system-ui";
  ctx.textAlign = "left";
  text(ctx, `Room ${f.roomCode} · you are ${BIRD_NAMES[f.myBird]}`, 16, 24);
  if ("distance" in f.run) text(ctx, `Distance ${f.run.distance.toFixed(1)} m`, 16, 44);
  text(ctx, "Hold Space for full Thrust (test)", 16, 64);

  const pingText = (bird: Bird) => {
    const you = bird === f.myBird ? " (you)" : "";
    if (!f.present[bird]) return `${BIRD_NAMES[bird]}${you}: waiting…`;
    const ms = f.pings[bird];
    return `${BIRD_NAMES[bird]}${you}: ${ms === null ? "–" : `${ms} ms`}`;
  };
  ctx.textAlign = "right";
  BIRDS.forEach((bird, i) => {
    ctx.fillStyle = BIRD_COLORS[bird];
    ctx.fillRect(w - 16 - ctx.measureText(pingText(bird)).width - 16, 14 + i * 20, 10, 10);
    ctx.fillStyle = INK;
    text(ctx, pingText(bird), w - 16, 24 + i * 20);
  });

  if (f.run.phase === "countdown") {
    // 3, 2, 1, each shrinking and fading through its second.
    const n = wholeSecondsLeft(f.run.secondsLeft);
    const through = n - f.run.secondsLeft;
    ctx.textAlign = "center";
    ctx.font = `bold ${Math.round(96 - 32 * through)}px system-ui`;
    ctx.globalAlpha = 1 - 0.6 * through;
    text(ctx, String(n), w / 2, h * 0.32);
    ctx.globalAlpha = 1;
  }

  // Own meter, in your Bird's colour: filled to the Thrust it gives, with the jump threshold marked.
  const mine = f.myBird;
  const mx = 16;
  const mh = Math.min(200, h * 0.4);
  const my = h - 24 - mh;
  ctx.fillStyle = METER_BG;
  ctx.fillRect(mx, my, 20, mh);
  ctx.fillStyle = BIRD_COLORS[mine];
  const fill = f.thrust[mine];
  ctx.fillRect(mx, my + mh * (1 - fill), 20, mh * fill);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  ctx.strokeRect(mx, my, 20, mh);
  const jumpY = my + mh * (1 - PHYSICS.jumpThreshold);
  ctx.beginPath();
  ctx.moveTo(mx - 4, jumpY);
  ctx.lineTo(mx + 24, jumpY);
  ctx.stroke();
  ctx.textAlign = "left";
  ctx.fillStyle = INK;
  ctx.font = "12px system-ui";
  text(ctx, "jump", mx + 28, jumpY + 4);
  text(ctx, `Loudness ${loudnessToDb(f.myLoudness).toFixed(0)} dB · Thrust ${fill.toFixed(2)}`, 16, h - 8);
}
