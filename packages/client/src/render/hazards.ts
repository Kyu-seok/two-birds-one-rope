/**
 * Each hazard in its own flat pastel material, drawn from the same Piece data and Run clock the
 * server collides with: a crumbling platform is a biscuit, a moving one a plank hung on strings with
 * cloth hanging from it down to the bottom of the screen (the server holds it solid all the way down),
 * a low ceiling a curtain and a Gust curling wind ribbons. What moves here (a biscuit's shake,
 * crumbs, ribbons) moves inside or around a hazard, never its edges.
 */
import { hasCrumbled, isBlowing, spanKey, type Course, type Crumbling, type Gust, type Layout, type PlacedSpan, type Span } from "@tbob/shared";
import { groundBox, type BoxColors, type GroundLook, type Rect } from "./course.ts";
import { INK, mix, type Palette } from "./palette.ts";
import type { View } from "./view.ts";

/** Each hazard's materials, by day. */
const DAYLIT = {
  biscuit: { top: "#f3d9a4", grass: "#e6bf7a", soil: "#efcf94", soilStripe: "#e6c283", wall: "#d4ab6b" } as BoxColors,
  hole: "#c99a5a",
  crumb: "#d9ae6c",
  plank: { top: "#e8c9b0", front: "#d4ab8e", edge: "#c09678" },
  /** The cloth hung from a plank: its face and side walls (its top and grass band are the plank's). */
  drape: { top: "#e8c9b0", grass: "#d4ab8e", soil: "#c7b8d8", soilStripe: "#c7b8d8", wall: "#ad9cc2" } as BoxColors,
  fold: "#b9a9cc",
};
export type HazardColors = typeof DAYLIT;

/** The moonlight every hazard colour leans toward at night, and how far it leans at full night. */
const MOONLIGHT = "#6a6bd4";
const MOONLIT = 0.5;

/** Each hazard's materials under `pal`'s light: by day as they are, moonlit like the Course at night. */
export function hazardColors(pal: Palette): HazardColors {
  const t = MOONLIT * pal.night;
  const lit = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).map(([k, c]) => [k, mix(c as string, MOONLIGHT, t)])) as T;
  return {
    biscuit: lit(DAYLIT.biscuit),
    hole: mix(DAYLIT.hole, MOONLIGHT, t),
    crumb: mix(DAYLIT.crumb, MOONLIGHT, t),
    plank: lit(DAYLIT.plank),
    drape: lit(DAYLIT.drape),
    fold: mix(DAYLIT.fold, MOONLIGHT, t),
  };
}

const STRING = `${INK}99`;
const GUST = "#ffffffcc";
/** How thick a moving platform's plank is drawn (m). */
const PLANK_DEPTH = 0.3;
/** How far in from each end of a plank its strings are tied (m). */
const STRING_INSET = 0.2;
/** How far (px) the biscuit's holes jiggle inside it at full shake. */
const SHAKE_PX = 2.5;
/** How far apart a biscuit's docking holes are (px), and their size. */
const HOLE_EVERY = 16;
const HOLE = 2;

/** How each ground span looks: a crumbling one a biscuit, a moving one a plank. */
export const hazardLook: GroundLook = (g: PlacedSpan, pal: Palette) => {
  if (g.crumble) return { colors: hazardColors(pal).biscuit };
  if (g.move) return { colors: hazardColors(pal).drape };
  return {};
};

/** A moving platform on screen: its plank on top, and the cloth hanging from it to the bottom of the screen. */
export function plankAndDrape(g: Span, view: View): { plank: Rect; drape: Rect } {
  const x = view.x(g.from);
  const w = view.x(g.to) - x;
  const top = view.y(g.height);
  const under = view.y(g.height - PLANK_DEPTH);
  return { plank: { x, y: top, w, h: under - top }, drape: { x, y: under, w, h: view.h - under } };
}

/** A low ceiling's curtain on screen: from `left` to `right`, its straight hem at `hem`, with folds at `folds`. */
export interface Curtain {
  left: number;
  right: number;
  hem: number;
  folds: number[];
}

/** How far apart a curtain's folds hang (m). */
const FOLD_EVERY = 0.5;

/** The curtain a low ceiling is drawn as: its hem exactly at the height the Piece gives it. */
export function curtain(c: Span, view: View): Curtain {
  const folds: number[] = [];
  const n = Math.max(2, Math.round((c.to - c.from) / FOLD_EVERY));
  for (let i = 1; i < n; i++) folds.push(view.x(c.from + ((c.to - c.from) * i) / n));
  return { left: view.x(c.from), right: view.x(c.to), hem: view.y(c.height), folds };
}

/** How tall a curtain's hem band is (px), and how wide each fold's shadow. */
const HEM = 6;
const FOLD = 5;

/**
 * Everything on the hazards beyond their boxes, drawn over the Course: biscuit holes jiggling as
 * it shakes, crumbs, the strings a plank hangs on, and low ceilings as curtains.
 */
export function drawHazards(
  ctx: CanvasRenderingContext2D,
  view: View,
  pal: Palette,
  course: Course,
  near: Layout,
  time: number,
  crumbling: Crumbling,
  reducedMotion: boolean,
) {
  const colors = hazardColors(pal);
  for (const g of near.ground) {
    if (g.crumble) drawBiscuit(ctx, groundBox(g, view).front, view, crumbleShake(g, crumbling[g.key], time), time, colors);
    if (g.move) {
      drawPlank(ctx, view, g, colors);
      drawStrings(ctx, view, g);
    }
  }

  ctx.fillStyle = colors.crumb;
  for (const c of crumbs(course, view.left, view.right, time, crumbling, reducedMotion)) {
    ctx.fillRect(view.x(c.x) - c.size / 2, view.y(c.y) - c.size / 2, c.size, c.size);
  }

  for (const c of near.ceilings) {
    const { left, right, hem, folds } = curtain(c, view);
    if (hem <= 0) continue;
    ctx.fillStyle = pal.ceiling;
    ctx.fillRect(left, 0, right - left, hem);
    ctx.fillStyle = pal.ceilingWall;
    for (const x of folds) ctx.fillRect(x - FOLD / 2, 0, FOLD, hem - HEM);
    ctx.fillStyle = pal.ceilingEdge;
    ctx.fillRect(left, hem - HEM, right - left, HEM);
  }
}

/** A biscuit's front face: rows of docking holes that jiggle inside it as it shakes, its edges still. */
function drawBiscuit(ctx: CanvasRenderingContext2D, front: Rect, view: View, shake: number, time: number, colors: HazardColors) {
  const bottom = Math.min(view.h, front.y + front.h);
  if (front.y >= bottom) return;
  const dx = shake * SHAKE_PX * Math.sin(time * 60);
  const dy = shake * SHAKE_PX * 0.5 * Math.sin(time * 47);
  ctx.save();
  ctx.beginPath();
  ctx.rect(front.x, front.y, front.w, bottom - front.y);
  ctx.clip();
  ctx.fillStyle = colors.hole;
  for (let row = 0, y = front.y + HOLE_EVERY; y < bottom; row++, y += HOLE_EVERY) {
    for (let x = front.x + (row % 2 ? HOLE_EVERY : HOLE_EVERY / 2); x < front.x + front.w; x += HOLE_EVERY) {
      ctx.fillRect(x + dx - HOLE / 2, y + dy - HOLE / 2, HOLE, HOLE);
    }
  }
  ctx.restore();
}

/** A plank and the cloth hung from it, folds and all: solid to the bottom of the screen. */
function drawPlank(ctx: CanvasRenderingContext2D, view: View, g: Span, colors: HazardColors) {
  const { plank, drape } = plankAndDrape(g, view);
  if (drape.h > 0) {
    ctx.fillStyle = colors.drape.soil;
    ctx.fillRect(drape.x, drape.y, drape.w, drape.h);
    ctx.fillStyle = colors.fold;
    const n = Math.max(2, Math.round((g.to - g.from) / FOLD_EVERY));
    for (let i = 1; i < n; i++) ctx.fillRect(drape.x + (drape.w * i) / n - FOLD / 2, drape.y, FOLD, drape.h);
  }
  ctx.fillStyle = colors.plank.front;
  ctx.fillRect(plank.x, plank.y, plank.w, plank.h);
  ctx.fillStyle = colors.plank.edge;
  ctx.fillRect(plank.x, plank.y + plank.h - 2, plank.w, 2);
}

/** The two strings a plank hangs on, from near each end of it up out of the top of the screen. */
function drawStrings(ctx: CanvasRenderingContext2D, view: View, g: Span) {
  const y = view.y(g.height);
  if (y <= 0) return;
  ctx.strokeStyle = STRING;
  ctx.lineWidth = 1.5;
  const inset = Math.min(STRING_INSET, (g.to - g.from) / 4);
  for (const x of [view.x(g.from + inset), view.x(g.to - inset)]) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, y);
    ctx.stroke();
  }
}

/** How a crumbling span that was first stood on at `touchedAt` shakes at Run `time`: 0 still, up to 1 as it is about to give way. */
export function crumbleShake(span: Span, touchedAt: number | undefined, time: number): number {
  if (!span.crumble || touchedAt === undefined) return 0;
  const since = time - touchedAt;
  if (since < 0 || since >= span.crumble.holdSeconds) return 0;
  return Math.max(0.15, (since / span.crumble.holdSeconds) ** 2);
}

/** A crumb, in Course meters. */
export interface Crumb {
  x: number;
  y: number;
  size: number;
}

/** Crumbs a shaking platform drops at most per meter, and the shower per meter as it gives way. */
const DRIBBLE_PER_M = 3;
const SHOWER_PER_M = 14;
/** With reduced motion, a fraction of the crumbs. */
const REDUCED_CRUMBS = 0.3;
/** How long one dribbled crumb falls, and how long the shower lasts once it gives way (s). */
const DRIBBLE_FALL = 0.5;
const SHOWER = 0.9;
/** How fast crumbs pick up speed as they fall (m/s²): slower than a Bird (`PHYSICS.gravity`), so they can be seen. */
const CRUMB_FALL = 9.8;

/** Fixed spread of crumb `i` along 0..1. */
const spread = (i: number) => (i * 0.6180339887) % 1;

/**
 * The crumbs falling from the crumbling platforms between `from` and `to` at Run `time`: a dribble
 * from under each one as it shakes, a shower as it gives way, and none once it is back whole.
 * Drawn from the Piece data and the crumble state alone, so both players see the same crumbs.
 */
export function crumbs(course: Course, from: number, to: number, time: number, crumbling: Crumbling, reducedMotion: boolean): Crumb[] {
  const out: Crumb[] = [];
  const share = reducedMotion ? REDUCED_CRUMBS : 1;
  for (const { x, piece } of course.piecesBetween(from, to)) {
    piece.ground.forEach((s, i) => {
      const touched = crumbling[spanKey(x, i)];
      if (!s.crumble || touched === undefined) return;
      const width = s.to - s.from;
      const at = (k: number) => x + s.from + 0.05 + spread(k) * (width - 0.1);
      const shake = crumbleShake(s, touched, time);
      if (shake > 0) {
        const n = Math.ceil(width * DRIBBLE_PER_M * shake * share);
        for (let k = 0; k < n; k++) {
          const fall = (((time + k * 0.17) % DRIBBLE_FALL) + DRIBBLE_FALL) % DRIBBLE_FALL;
          out.push({ x: at(k), y: s.height - 0.1 - (CRUMB_FALL / 2) * fall * fall, size: 2 });
        }
        return;
      }
      const falling = time - touched - s.crumble.holdSeconds;
      if (!hasCrumbled(s, touched, time) || falling >= SHOWER) return;
      const n = Math.max(1, Math.round(width * SHOWER_PER_M * share));
      for (let k = 0; k < n; k++) {
        // Each crumb starts somewhere in the biscuit's top layer and falls, the heavier ones faster.
        const drop = (CRUMB_FALL / 2) * falling * falling * (0.7 + 0.3 * spread(k + 7));
        out.push({ x: at(k), y: s.height - 0.05 - (k % 4) * 0.08 - drop, size: 2 + (k % 3) });
      }
    });
  }
  return out;
}

/** How long before a gust its ribbons warn of it, faint. */
const GUST_WARNING = 0.6;
/** Wind ribbons per meter of Gust, and per meter with reduced motion. */
const RIBBONS_PER_M = 1.5;
const RIBBONS_PER_M_REDUCED = 0.5;
/** How long a ribbon is (m), and how fast it drifts for each m/s the Gust pushes. */
const RIBBON = 0.9;
const RIBBON_DRIFT = 1.5;

/** One curling wind ribbon, in Course meters: from `x` to `x + length` (negative blows back), at height `y`. */
export interface Ribbon {
  x: number;
  y: number;
  length: number;
  alpha: number;
  /** Where along its curl the ribbon is, 0..1. */
  curl: number;
}

/** The wind ribbons over `gust` at Run `time`: faint just before it blows, drifting the way it blows. */
export function gustRibbons(gust: Gust, time: number, reducedMotion: boolean): Ribbon[] {
  const blowing = isBlowing(gust, time);
  if (!blowing && !isBlowing(gust, time + GUST_WARNING)) return [];
  const width = gust.to - gust.from;
  const length = Math.sign(gust.push) * Math.min(RIBBON, width / 2);
  const room = width - Math.abs(length);
  const count = Math.max(1, Math.round(width * (reducedMotion ? RIBBONS_PER_M_REDUCED : RIBBONS_PER_M)));
  const ribbons: Ribbon[] = [];
  for (let i = 0; i < count; i++) {
    // Each ribbon drifts along at the gust's speed, wrapping round within the gust.
    const along = (((i * 1.37 + time * Math.abs(gust.push) * RIBBON_DRIFT) % room) + room) % room;
    const start = length > 0 ? gust.from + along : gust.to - along;
    ribbons.push({ x: start, y: 0.4 + ((i * 0.37) % 1) * 2.2, length, alpha: blowing ? 0.85 : 0.3, curl: along / room });
  }
  return ribbons;
}

/** Curling wind ribbons over each Gust, faint just before it starts. */
export function drawGusts(ctx: CanvasRenderingContext2D, view: View, near: Layout, time: number, reducedMotion: boolean) {
  ctx.strokeStyle = GUST;
  ctx.lineCap = "round";
  ctx.lineWidth = 2.5;
  for (const g of near.gusts) {
    for (const r of gustRibbons(g, time, reducedMotion)) {
      ctx.globalAlpha = r.alpha;
      // A ribbon: a gentle wave along its length, curling over into a loop at its leading end.
      const x0 = view.x(r.x);
      const x1 = view.x(r.x + r.length);
      const y = view.y(r.y);
      const lift = 4 * Math.sin(r.curl * Math.PI * 2);
      const loop = 5 * Math.sign(r.length);
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.bezierCurveTo(x0 + (x1 - x0) * 0.35, y - 6 + lift, x0 + (x1 - x0) * 0.65, y + 6 - lift, x1 - loop, y);
      ctx.arc(x1 - loop, y - Math.abs(loop), Math.abs(loop), Math.PI / 2, Math.PI / 2 - Math.sign(r.length) * Math.PI * 1.5, r.length < 0);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}
