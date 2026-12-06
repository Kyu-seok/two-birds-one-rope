import { OPENING, OPENING_HINTS, type Course, type Layout, type PlacedSpan, type Span } from "@tbob/shared";
import { INK, type Palette } from "./palette.ts";
import { TOP_DEPTH, type Px, type View } from "./view.ts";

/** How far down (and up, for ceilings) a box's side walls go past the camera before they stop (m). */
const WALL_REACH = 30;

export type Quad = [Px, Px, Px, Px];
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * A ground span as a box seen from a little above: its top strip (front edge first: front left,
 * front right, back right, back left), its front face, and the side walls that face the eye. The
 * front edge of the top strip is the span itself, exactly where the Birds stand on it.
 */
export interface GroundBox {
  top: Quad;
  front: Rect;
  walls: Quad[];
}

export function groundBox(g: Span, view: View, depth?: number): GroundBox {
  const x0 = view.x(g.from);
  const x1 = view.x(g.to);
  const y = view.y(g.height);
  const bottom = depth === undefined ? view.cam.y - WALL_REACH : g.height - depth;
  return {
    top: [view.at(g.from, g.height, 0), view.at(g.to, g.height, 0), view.at(g.to, g.height, TOP_DEPTH), view.at(g.from, g.height, TOP_DEPTH)],
    front: { x: x0, y, w: x1 - x0, h: (depth === undefined ? view.h : view.y(bottom)) - y },
    walls: wallsFacingEye(g, g.height, bottom, view),
  };
}

/** A low ceiling as a box seen from a little above: its front face and the side walls that face the eye. */
export interface CeilingBox {
  front: Rect;
  walls: Quad[];
}

export function ceilingBox(c: Span, view: View): CeilingBox {
  const x0 = view.x(c.from);
  const x1 = view.x(c.to);
  return {
    front: { x: x0, y: 0, w: x1 - x0, h: view.y(c.height) },
    walls: wallsFacingEye(c, c.height, view.cam.y + WALL_REACH, view),
  };
}

/** The side walls of a box from height `edge` to `far`, going back `TOP_DEPTH`: only those the eye can see. */
function wallsFacingEye(s: Span, edge: number, far: number, view: View): Quad[] {
  const wall = (x: number): Quad => [view.at(x, edge, 0), view.at(x, edge, TOP_DEPTH), view.at(x, far, TOP_DEPTH), view.at(x, far, 0)];
  const walls: Quad[] = [];
  if (view.x(s.from) > view.eyeX) walls.push(wall(s.from));
  if (view.x(s.to) < view.eyeX) walls.push(wall(s.to));
  return walls;
}

/** The colours of one ground box. */
export interface BoxColors {
  top: string;
  grass: string;
  soil: string;
  soilStripe: string;
  wall: string;
}

/** How tall the grass band is, and how far apart and tall the soil stripes are, in px. */
const GRASS_BAND = 7;
const STRIPE_EVERY = 26;
const STRIPE = 9;

/**
 * How a ground span differs from plain ground: its own colours, and, for one that isn't solid
 * to the bottom of the screen, how thick it is drawn (m).
 */
export type GroundLook = (g: PlacedSpan) => { colors?: BoxColors; depth?: number };

/**
 * The Course from the same Piece data and Run clock the server collides with, as boxes seen from
 * a little above. Walls first, then top strips, then front faces, so nearer faces cover further ones.
 * Low ceilings get only their side walls here: their fronts are curtains (`hazards.ts`).
 */
export function drawCourse(ctx: CanvasRenderingContext2D, view: View, pal: Palette, near: Layout, look: GroundLook) {
  const plain: BoxColors = { top: pal.top, grass: pal.grass, soil: pal.soil, soilStripe: pal.soilStripe, wall: pal.wall };
  const ground = near.ground.map((g) => {
    const { colors = plain, depth } = look(g);
    return { box: groundBox(g, view, depth), colors };
  });
  const ceilings = near.ceilings.map((c) => ceilingBox(c, view));

  for (const { box, colors } of ground) {
    ctx.fillStyle = colors.wall;
    for (const wall of box.walls) fillQuad(ctx, wall);
  }
  ctx.fillStyle = pal.ceilingWall;
  for (const box of ceilings) for (const wall of box.walls) fillQuad(ctx, wall);

  for (const { box, colors } of ground) {
    ctx.fillStyle = colors.top;
    fillQuad(ctx, box.top);
  }

  for (const { box, colors } of ground) {
    const { x, y, w } = box.front;
    const bottom = Math.min(view.h, y + box.front.h);
    if (y >= view.h) continue;
    ctx.fillStyle = colors.soil;
    ctx.fillRect(x, y, w, bottom - y);
    ctx.fillStyle = colors.grass;
    ctx.fillRect(x, y, w, Math.min(GRASS_BAND, bottom - y));
    ctx.fillStyle = colors.soilStripe;
    for (let sy = y + GRASS_BAND + STRIPE_EVERY; sy < bottom; sy += STRIPE_EVERY) ctx.fillRect(x, sy, w, Math.min(STRIPE, bottom - sy));
  }
}

function fillQuad(ctx: CanvasRenderingContext2D, q: Quad) {
  ctx.beginPath();
  ctx.moveTo(q[0][0], q[0][1]);
  for (let i = 1; i < 4; i++) ctx.lineTo(q[i]![0], q[i]![1]);
  ctx.closePath();
  ctx.fill();
}

/** Distance markers every 5 m, faint lines down to ground level, so walking is visible on flat ground. */
export function drawMarkers(ctx: CanvasRenderingContext2D, view: View) {
  ctx.strokeStyle = MARKER;
  ctx.fillStyle = MARKER;
  ctx.lineWidth = 1;
  ctx.font = "12px system-ui";
  ctx.textAlign = "left";
  for (let m = Math.ceil(view.left / 5) * 5; m < view.right; m += 5) {
    ctx.beginPath();
    ctx.moveTo(view.x(m), 0);
    ctx.lineTo(view.x(m), view.y(0));
    ctx.stroke();
    ctx.fillText(`${m} m`, view.x(m) + 4, view.y(0) - 6);
  }
}

const MARKER = "#3d3a4b22";
const SIGN = "#fffaf0ee";

/** The Opening's hints, each a little sign standing on the ground by its teaching step. */
export function drawHints(ctx: CanvasRenderingContext2D, view: View, pal: Palette, course: Course) {
  ctx.font = "bold 15px system-ui";
  ctx.textAlign = "center";
  for (const { x, piece } of course.piecesBetween(view.left - 10, view.right + 10)) {
    if (piece !== OPENING) continue;
    OPENING_HINTS.forEach((hint, i) => {
      // Neighbouring signs stand at alternate heights so their text doesn't overlap.
      const cx = view.x(x + hint.at);
      const cy = view.y(i % 2 ? 3.4 : 2.5);
      const width = ctx.measureText(hint.text).width + 20;
      ctx.strokeStyle = pal.grass;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx, view.y(0));
      ctx.stroke();
      ctx.fillStyle = SIGN;
      ctx.fillRect(cx - width / 2, cy - 16, width, 28);
      ctx.strokeRect(cx - width / 2, cy - 16, width, 28);
      ctx.fillStyle = INK;
      ctx.fillText(hint.text, cx, cy + 3);
    });
  }
}
