/**
 * The game, drawn on Canvas 2D as a flat pastel layer cake (PLAN.md, Art). Each part has its own
 * module: `view` (world to screen, depth), `palette` (Scenery and Course colours, following
 * Distance from dawn to night), `scenery` (sky, clouds, hills, the dark below gaps), `night`
 * (stars, moon, the glow around each Bird), `course` (ground and ceiling boxes, markers, hints),
 * `hazards` (biscuits, planks, curtains, Gusts), `birds` (Birds and Rope) and `hud`.
 */
import { followCamera, type Point } from "../camera.ts";
import { BIRDS, layoutAt, runCourse, type Bird, type PerBird, type RunState, type WorldState } from "@tbob/shared";
import { BIRD_COLORS, drawBird, drawRope } from "./birds.ts";
import { drawCourse, drawHints, drawMarkers } from "./course.ts";
import { drawGusts, drawHazards, hazardLook } from "./hazards.ts";
import { drawHud } from "./hud.ts";
import { drawNightGlow } from "./night.ts";
import { followDistance, paletteAt } from "./palette.ts";
import { drawChasm, drawScenery } from "./scenery.ts";
import { viewFor } from "./view.ts";

export { BIRD_COLORS, BIRD_NAMES } from "./birds.ts";

export interface Frame {
  world: WorldState;
  /** The Run, for its countdown and Distance. */
  run: RunState;
  /** What each Bird is doing this frame: own Bird from the local mic, partner's from the server. */
  thrust: PerBird<number>;
  present: PerBird<boolean>;
  myBird: Bird;
  myLoudness: number;
  pings: PerBird<number | null>;
  roomCode: string;
  dt: number;
}

export function createRenderer(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d")!;
  const flapPhase: PerBird<number> = { pink: 0, blue: 0 };
  let cam: Point | null = null;
  // The Distance the sky shows: the Run's, but sweeping rather than jumping back when a Run starts.
  let skyDistance = 0;
  // Whether the player asked for less motion: fewer crumbs and wind ribbons.
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = canvas.clientWidth * dpr;
    canvas.height = canvas.clientHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener("resize", resize);
  resize();

  return function draw(f: Frame) {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const { pink, blue } = f.world.birds;
    const time = f.world.time;
    for (const bird of BIRDS) flapPhase[bird] += f.dt * (3 + 18 * f.thrust[bird]);

    // One shared camera, following the point between the two Birds: the same view on both screens.
    const target = { x: (pink.x + blue.x) / 2, y: (pink.y + blue.y) / 2 };
    cam = cam ? followCamera(cam, target, f.dt) : target;
    const view = viewFor(w, h, cam);
    skyDistance = followDistance(skyDistance, "distance" in f.run ? f.run.distance : 0, f.dt);
    const pal = paletteAt(skyDistance);
    const course = runCourse(f.run);
    const near = layoutAt(course, view.left, view.right, time, f.world.crumbling);

    drawScenery(ctx, view, pal, time);
    drawChasm(ctx, view, pal);
    drawMarkers(ctx, view);
    const reducedMotion = reduceMotion.matches;
    drawCourse(ctx, view, pal, near, hazardLook);
    drawHazards(ctx, view, pal, course, near, time, f.world.crumbling, reducedMotion);
    drawGusts(ctx, view, near, time, reducedMotion);
    drawHints(ctx, view, pal, course);
    drawNightGlow(ctx, view, pal, f.world.birds);
    drawRope(ctx, view, pink, blue, f.world.ropeLength, near.ground);
    for (const bird of BIRDS) drawBird(ctx, view, f.world.birds[bird], BIRD_COLORS[bird], flapPhase[bird], f.thrust[bird], f.present[bird]);
    drawHud(ctx, f, w, h);
  };
}
