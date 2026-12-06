import type { Point } from "../camera.ts";

/** Screen pixels per meter on the front plane, where the Birds, the Rope and every ledge are. */
export const PX_PER_M = 48;
/** How far the eye is from the front plane (m): the smaller, the stronger the perspective. */
export const FOCAL = 40;
/** Where the eye sits, as a fraction of screen height from the top: a little above the Course. */
export const EYE_LINE = 0.38;
/** Where the camera's height sits on screen, as a fraction of screen height from the top. */
const CAMERA_LINE = 0.6;
/** How far back the top strip of the Course goes (m). */
export const TOP_DEPTH = 0.5;

/** A screen point, in CSS pixels. */
export type Px = [number, number];

/**
 * How the world maps onto the screen this frame. The front plane (depth 0) is the flat view the
 * Birds play in; anything further back (depth z, in meters) shrinks toward the eye. Depth only
 * ever changes how things behind the front plane look: nothing drawn moves a ledge or a Bird.
 */
export interface View {
  w: number;
  h: number;
  /** The camera: the point between the Birds, eased. */
  cam: Point;
  /** Screen x of the eye: walls left of it face right, walls right of it face left. */
  eyeX: number;
  /** The Course's x at the screen's left and right edges, on the front plane. */
  left: number;
  right: number;
  /** Screen x and y of a point on the front plane. */
  x(x: number): number;
  y(y: number): number;
  /** Screen point of world (x, y), `z` meters behind the front plane. */
  at(x: number, y: number, z: number): Px;
}

export function viewFor(w: number, h: number, cam: Point): View {
  const eyeX = w / 2;
  const eyeY = h * EYE_LINE;
  const x = (x: number) => w / 2 + (x - cam.x) * PX_PER_M;
  const y = (y: number) => h * CAMERA_LINE - (y - cam.y) * PX_PER_M;
  return {
    w,
    h,
    cam,
    eyeX,
    left: cam.x - w / 2 / PX_PER_M,
    right: cam.x + w / 2 / PX_PER_M,
    x,
    y,
    at(wx, wy, z) {
      if (z === 0) return [x(wx), y(wy)];
      const s = FOCAL / (FOCAL + z);
      return [eyeX + (x(wx) - eyeX) * s, eyeY + (y(wy) - eyeY) * s];
    },
  };
}
