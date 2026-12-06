/**
 * What the Birds and the Rope show of the moments they live through (`moments.ts`): faces, squash
 * and stretch, dust and feathers, the Bonk shake and the haul glow. Everything here only
 * decorates: none of it moves a Bird, a ledge or the shared camera's target.
 */
import { BIRDS, partnerOf, type Bird, type PerBird, type WorldState } from "@tbob/shared";
import type { Moment } from "../moments.ts";
import { BIRD_COLORS } from "./birds.ts";
import { PX_PER_M, type View } from "./view.ts";

export type Face = "calm" | "happy" | "dizzy" | "strain";

/** How long (s) a Bird looks happy after landing, and dizzy after a Bonk. */
const HAPPY_SECONDS = 0.9;
const DIZZY_SECONDS = 1.6;

/** Each Bird glances at its partner for `GLANCE_SECONDS` every `GLANCE_EVERY` seconds of the Run. */
const GLANCE_EVERY = 6;
const GLANCE_SECONDS = 0.8;
/** Where in that cycle each Bird glances (s), apart so the two don't glance together. */
const GLANCE_AT: PerBird<number> = { pink: 1.5, blue: 4.5 };

/** How long (s) a landing squash takes to spring back, and how flat it gets per m/s of landing speed. */
const SQUASH_SECONDS = 0.25;
const SQUASH_PER_SPEED = 0.035;
const SQUASH_MAX = 0.3;
/** How tall a Bird stretches per m/s of rising speed, and at most. */
const STRETCH_PER_SPEED = 0.025;
const STRETCH_MAX = 0.2;

/** How a Bird's body is scaled about its feet: wider (`sx`) and taller (`sy`) than its own shape. */
export interface Squash {
  sx: number;
  sy: number;
}

/** Dust puffed by a landing: a few, plus this many per m/s of landing speed, at most `DUST_MAX`. */
const DUST_BASE = 3;
const DUST_PER_SPEED = 0.8;
const DUST_MAX = 10;
/** Feathers let loose by a fall. */
const FEATHERS = 5;
/** With reduced motion, this fraction of the particles (rounded up). */
const REDUCED_PARTICLES = 1 / 3;
/** How long (s) dust and a feather last. */
const DUST_SECONDS = 0.6;
const FEATHER_SECONDS = 2.2;

/** How far (px) the screen shakes on a Bonk, and how long (s) it takes to settle. */
const SHAKE_PX = 4;
const SHAKE_SECONDS = 0.3;

/** The haul glow comes up over this long (s), and fades over `GLOW_FADE_SECONDS` once the Rope stops shortening. */
const GLOW_RISE_SECONDS = 0.05;
const GLOW_FADE_SECONDS = 0.4;

/** A speck of dust or a feather, in world meters, drifting on its own. */
export interface Particle {
  kind: "dust" | "feather";
  /** Whose feather, or whose landing. */
  bird: Bird;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Seconds since it appeared, and how long it lasts. */
  age: number;
  life: number;
  /** Size (m), and for a feather its sway phase. */
  size: number;
  phase: number;
}

export interface EffectsOptions {
  /** Whether the browser asks for reduced motion (`prefers-reduced-motion`), read every frame. */
  reducedMotion: () => boolean;
  /** 0..1 dice for particles; `Math.random` by default. */
  random?: () => number;
}

export function createEffects({ reducedMotion, random = Math.random }: EffectsOptions) {
  let world: WorldState | null = null;
  const happy: PerBird<number> = { pink: 0, blue: 0 };
  const dizzy: PerBird<number> = { pink: 0, blue: 0 };
  // Each Bird's last landing: how flat it squashes it, and how long ago (s).
  const landed: PerBird<{ amount: number; ago: number }> = { pink: { amount: 0, ago: Infinity }, blue: { amount: 0, ago: Infinity } };
  let particles: Particle[] = [];
  // Seconds since the last Bonk.
  let bonked = Infinity;
  let glow = 0;

  const howMany = (n: number) => (reducedMotion() ? Math.ceil(n * REDUCED_PARTICLES) : n);

  function puffDust(bird: Bird, x: number, y: number, speed: number) {
    const n = howMany(Math.min(DUST_MAX, Math.round(DUST_BASE + speed * DUST_PER_SPEED)));
    for (let i = 0; i < n; i++) {
      // Out to both sides along the ground, a little up.
      const side = i % 2 ? 1 : -1;
      const vx = side * (0.6 + 1.4 * random()) * (0.5 + speed / 8);
      particles.push({ kind: "dust", bird, x, y: y + 0.02, vx, vy: 0.3 + 0.5 * random(), age: 0, life: DUST_SECONDS * (0.7 + 0.6 * random()), size: 0.07 + 0.06 * random(), phase: 0 });
    }
  }

  function looseFeathers(bird: Bird, x: number, y: number) {
    const n = howMany(FEATHERS);
    for (let i = 0; i < n; i++) {
      particles.push({ kind: "feather", bird, x: x + (random() - 0.5) * 0.5, y: y + 0.3 + random() * 0.3, vx: (random() - 0.5) * 0.8, vy: 0.6 + random() * 0.6, age: 0, life: FEATHER_SECONDS * (0.8 + 0.4 * random()), size: 0.12, phase: random() * Math.PI * 2 });
    }
  }

  return {
    /** The moments between the last two server states, `world` being the newer. */
    react(moments: readonly Moment[], w: WorldState) {
      for (const m of moments) {
        if (m.kind === "landing") puffDust(m.bird, w.birds[m.bird].x, w.birds[m.bird].y, m.speed);
        if (m.kind === "fall") looseFeathers(m.bird, w.birds[m.bird].x, w.birds[m.bird].y);
        if (m.kind === "bonk") bonked = 0;
        if (m.kind === "landing") {
          happy[m.bird] = HAPPY_SECONDS;
          landed[m.bird] = { amount: Math.min(SQUASH_MAX, m.speed * SQUASH_PER_SPEED), ago: 0 };
        }
        if (m.kind === "bonk") dizzy[m.bird] = DIZZY_SECONDS;
      }
    },

    /** One drawn frame, `dt` seconds after the last, showing `w`. */
    step(dt: number, w: WorldState) {
      // Only a hanging Bird climbing takes in Rope.
      const hauling = world !== null && w.ropeLength < world.ropeLength && BIRDS.some((bird) => isHanging(w, bird));
      glow = hauling ? Math.min(1, glow + dt / GLOW_RISE_SECONDS) : Math.max(0, glow - dt / GLOW_FADE_SECONDS);
      world = w;
      for (const bird of BIRDS) {
        happy[bird] = Math.max(0, happy[bird] - dt);
        dizzy[bird] = Math.max(0, dizzy[bird] - dt);
        landed[bird].ago += dt;
      }
      bonked += dt;
      for (const p of particles) {
        p.age += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.kind === "dust") {
          // Dust slows as it spreads.
          p.vx *= Math.exp(-4 * dt);
          p.vy *= Math.exp(-4 * dt);
        } else {
          // A feather drifts down, swaying.
          p.vy = Math.max(-0.5, p.vy - 3 * dt);
          p.vx = 0.5 * Math.cos(p.phase + p.age * 4);
        }
      }
      particles = particles.filter((p) => p.age < p.life);
    },

    squash(bird: Bird): Squash {
      const { amount, ago } = landed[bird];
      if (ago < SQUASH_SECONDS) {
        const flat = amount * (1 - ago / SQUASH_SECONDS);
        return { sx: 1 + flat, sy: 1 - flat };
      }
      const b = world?.birds[bird];
      if (!b || b.grounded || b.vy <= 0) return { sx: 1, sy: 1 };
      const tall = Math.min(STRETCH_MAX, b.vy * STRETCH_PER_SPEED);
      return { sx: 1 - tall * 0.6, sy: 1 + tall };
    },

    particles(): readonly Particle[] {
      return particles;
    },

    /** How far (px) to shift the drawn world this frame: a Bonk's shake, none with reduced motion. */
    shake(): { x: number; y: number } {
      if (reducedMotion() || bonked >= SHAKE_SECONDS) return { x: 0, y: 0 };
      const size = SHAKE_PX * (1 - bonked / SHAKE_SECONDS);
      return { x: size * Math.sin(bonked * 90), y: size * Math.cos(bonked * 70) };
    },

    /** How brightly the Rope glows, 0..1: while a hanging Bird is being hauled up. */
    haulGlow(): number {
      return glow;
    },

    face(bird: Bird): Face {
      if (world && isHanging(world, bird)) return "strain";
      if (dizzy[bird] > 0) return "dizzy";
      if (happy[bird] > 0) return "happy";
      return "calm";
    },

    /** Whether the Bird's eyes are on its partner just now. Run time, so both screens agree. */
    glancing(bird: Bird): boolean {
      if (!world) return false;
      const into = (((world.time - GLANCE_AT[bird]) % GLANCE_EVERY) + GLANCE_EVERY) % GLANCE_EVERY;
      return into < GLANCE_SECONDS;
    },
  };
}

export type Effects = ReturnType<typeof createEffects>;

/** Dropped below ground level, off its feet, its partner standing at or above it: hanging from the Rope. */
function isHanging(w: WorldState, bird: Bird): boolean {
  const b = w.birds[bird];
  const partner = w.birds[partnerOf(bird)];
  return !b.grounded && b.y < 0 && partner.grounded && partner.y >= 0;
}

const DUST = "#f3e7d3";

/** Dust and feathers, in front of the Birds. */
export function drawParticles(ctx: CanvasRenderingContext2D, view: View, particles: readonly Particle[]) {
  ctx.save();
  for (const p of particles) {
    const left = 1 - p.age / p.life;
    const x = view.x(p.x);
    const y = view.y(p.y);
    if (p.kind === "dust") {
      ctx.globalAlpha = 0.8 * left;
      ctx.fillStyle = DUST;
      ctx.beginPath();
      ctx.arc(x, y, p.size * PX_PER_M * (1 + p.age / p.life), 0, Math.PI * 2);
      ctx.fill();
    } else {
      // A feather: a small leaf shape in the Bird's colour, rocking as it drifts.
      ctx.globalAlpha = Math.min(1, 2 * left);
      ctx.fillStyle = BIRD_COLORS[p.bird];
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(0.6 * Math.sin(p.phase + p.age * 4));
      ctx.beginPath();
      ctx.ellipse(0, 0, p.size * PX_PER_M, p.size * PX_PER_M * 0.35, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  ctx.restore();
}
