/**
 * The game, drawn on Canvas 2D as a flat pastel layer cake (PLAN.md, Art). Each part has its own
 * module: `view` (world to screen, depth), `palette` (Scenery and Course colours, following
 * Distance from dawn to night), `scenery` (sky, clouds, hills, the dark below gaps), `night`
 * (stars, moon, the glow around each Bird), `course` (ground and ceiling boxes, markers, hints),
 * `hazards` (biscuits, planks, curtains, Gusts), `birds` (Birds and Rope), `rings` (each Bird's
 * voice from its beak), `effects` (what the Birds show of game moments: faces, dust, feathers,
 * shake) and `hud`.
 */
import { followCamera, type Point } from "../camera.ts";
import { BIRDS, layoutAt, partnerOf, runCourse, type Bird, type PerBird, type RunState, type WorldState } from "@tbob/shared";
import { BIRD_COLORS, beakAt, drawBird, drawRope, drawShadow, ropeStrain, shadowUnder } from "./birds.ts";
import { drawCourse, drawHints, drawMarkers } from "./course.ts";
import { drawParticles, type Effects } from "./effects.ts";
import { drawGusts, drawHazards, hazardLook } from "./hazards.ts";
import { drawHud } from "./hud.ts";
import { drawNightGlow } from "./night.ts";
import { followDistance, paletteAt } from "./palette.ts";
import { createVoiceRings, drawVoiceRings } from "./rings.ts";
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

/** Draws each frame; `effects` hears the game moments (from `main.ts`) and decorates the Birds with them. */
export function createRenderer(canvas: HTMLCanvasElement, effects: Effects) {
  const ctx = canvas.getContext("2d")!;
  const flapPhase: PerBird<number> = { pink: 0, blue: 0 };
  // Each Bird's voice, shown as rings from its beak.
  const voices: PerBird<ReturnType<typeof createVoiceRings>> = { pink: createVoiceRings(), blue: createVoiceRings() };
  let cam: Point | null = null;
  // The Distance the sky shows: the Run's, but sweeping rather than jumping back when a Run starts.
  let skyDistance = 0;
  // Whether the player asked for less motion: fewer crumbs and wind ribbons.
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  // A clock (s) for things that spin, running whatever the Run does.
  let clock = 0;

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
    for (const bird of BIRDS) voices[bird].step(f.dt, f.present[bird] ? f.thrust[bird] : 0);
    clock += f.dt;
    effects.step(f.dt, f.world);

    // One shared camera, following the point between the two Birds: the same view on both screens.
    const target = { x: (pink.x + blue.x) / 2, y: (pink.y + blue.y) / 2 };
    cam = cam ? followCamera(cam, target, f.dt) : target;
    const view = viewFor(w, h, cam);
    skyDistance = followDistance(skyDistance, "distance" in f.run ? f.run.distance : 0, f.dt);
    const pal = paletteAt(skyDistance);
    const course = runCourse(f.run);
    const near = layoutAt(course, view.left, view.right, time, f.world.crumbling);

    drawScenery(ctx, view, pal, time);
    // A Bonk shakes the Course and the Birds, not the far Scenery: the view only, never the camera.
    const shake = effects.shake();
    ctx.save();
    ctx.translate(shake.x, shake.y);
    drawChasm(ctx, view, pal);
    drawMarkers(ctx, view);
    const reducedMotion = reduceMotion.matches;
    drawCourse(ctx, view, pal, near, hazardLook);
    drawHazards(ctx, view, pal, course, near, time, f.world.crumbling, reducedMotion);
    drawGusts(ctx, view, near, time, reducedMotion);
    drawHints(ctx, view, pal, course);
    drawNightGlow(ctx, view, pal, f.world.birds);
    for (const bird of BIRDS) {
      const shadow = shadowUnder(f.world.birds[bird], near.ground);
      if (shadow) drawShadow(ctx, view, shadow);
    }
    drawRope(ctx, view, pink, blue, f.world.ropeLength, near.ground, ropeStrain(pink, blue, f.world.ropeLength), effects.haulGlow());
    drawParticles(ctx, view, effects.particles(), "dust");
    for (const bird of BIRDS) {
      const look = {
        face: effects.face(bird),
        squash: effects.squash(bird),
        glanceAt: effects.glancing(bird) ? f.world.birds[partnerOf(bird)] : null,
        clock,
      };
      drawBird(ctx, view, f.world.birds[bird], BIRD_COLORS[bird], flapPhase[bird], f.thrust[bird], f.present[bird], look);
    }
    for (const bird of BIRDS) drawVoiceRings(ctx, beakAt(view, f.world.birds[bird]), voices[bird].rings(), BIRD_COLORS[bird]);
    drawParticles(ctx, view, effects.particles(), "feather");
    ctx.restore();
    drawHud(ctx, f, w, h);
  };
}
