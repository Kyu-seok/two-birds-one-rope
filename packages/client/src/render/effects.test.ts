import { initialWorld, type BirdState, type WorldState } from "@tbob/shared";
import { describe, expect, it } from "vitest";
import { createEffects } from "./effects.ts";

/** The starting world with pink and blue changed, at Run `time`. */
function world(pink: Partial<BirdState> = {}, blue: Partial<BirdState> = {}, rest: Partial<WorldState> = {}): WorldState {
  const w = initialWorld();
  return { ...w, birds: { pink: { ...w.birds.pink, ...pink }, blue: { ...w.birds.blue, ...blue } }, ...rest };
}

/** Effects as on a screen without reduced motion, with a fixed dice roll. */
const effects = (reducedMotion = false) => createEffects({ reducedMotion: () => reducedMotion, random: () => 0.5 });

/** Lets `seconds` of frames go by at 60 fps over the same world. */
function wait(fx: ReturnType<typeof createEffects>, seconds: number, w = world()) {
  for (let t = 0; t < seconds; t += 1 / 60) fx.step(1 / 60, w);
}

describe("a Bird's face", () => {
  it("is calm by default", () => {
    const fx = effects();
    wait(fx, 0.1);
    expect(fx.face("pink")).toBe("calm");
  });

  it("looks happy for a moment after landing, then calm again", () => {
    const fx = effects();
    fx.react([{ kind: "landing", bird: "pink", speed: 5 }], world());
    wait(fx, 0.1);
    expect(fx.face("pink")).toBe("happy");
    expect(fx.face("blue")).toBe("calm");
    wait(fx, 2);
    expect(fx.face("pink")).toBe("calm");
  });

  it("looks dizzy after a Bonk, even once it has landed", () => {
    const fx = effects();
    fx.react([{ kind: "bonk", bird: "blue" }], world());
    wait(fx, 0.3);
    fx.react([{ kind: "landing", bird: "blue", speed: 3 }], world());
    wait(fx, 0.1);
    expect(fx.face("blue")).toBe("dizzy");
    wait(fx, 3);
    expect(fx.face("blue")).toBe("calm");
  });

  it("strains while hanging from the Rope below its standing partner", () => {
    const fx = effects();
    const hanging = world({ x: 2, y: 0, grounded: true }, { x: 2.5, y: -3, grounded: false });
    wait(fx, 0.1, hanging);
    expect(fx.face("blue")).toBe("strain");
    expect(fx.face("pink")).toBe("calm");
  });

  it("strains while swinging on a taut Rope below a partner on a raised ledge, above ground level", () => {
    const fx = effects();
    // Pink stands on a ledge 3 m up; blue swings 1 m up, the Rope's full 4 m from it.
    const swinging = world({ x: 2, y: 3, grounded: true }, { x: 2 + Math.sqrt(12), y: 1, grounded: false }, { ropeLength: 4 });
    wait(fx, 0.1, swinging);
    expect(fx.face("blue")).toBe("strain");
    expect(fx.face("pink")).toBe("calm");
  });

  it("glances at its partner now and then, not all the time, both Birds at different times", () => {
    const fx = effects();
    const glances = { pink: 0, blue: 0, both: 0 };
    const frames = 20 * 60;
    for (let i = 0; i < frames; i++) {
      fx.step(1 / 60, world({}, {}, { time: i / 60 }));
      if (fx.glancing("pink")) glances.pink++;
      if (fx.glancing("blue")) glances.blue++;
      if (fx.glancing("pink") && fx.glancing("blue")) glances.both++;
    }
    for (const n of [glances.pink, glances.blue]) {
      expect(n).toBeGreaterThan(0);
      expect(n).toBeLessThan(frames / 4);
    }
    expect(glances.both).toBe(0);
  });
});

describe("squash and stretch", () => {
  it("leaves a standing Bird its own shape", () => {
    const fx = effects();
    wait(fx, 0.1);
    expect(fx.squash("pink")).toEqual({ sx: 1, sy: 1 });
  });

  it("stretches a Bird tall and thin as it springs up", () => {
    const fx = effects();
    wait(fx, 0.1, world({ grounded: false, jumped: true, y: 0.3, vy: 7 }));
    const { sx, sy } = fx.squash("pink");
    expect(sy).toBeGreaterThan(1);
    expect(sx).toBeLessThan(1);
  });

  it("squashes a Bird flat as it lands, the harder the flatter, then springs back", () => {
    const soft = effects();
    const hard = effects();
    soft.react([{ kind: "landing", bird: "pink", speed: 2 }], world());
    hard.react([{ kind: "landing", bird: "pink", speed: 8 }], world());
    wait(soft, 0.03);
    wait(hard, 0.03);
    expect(soft.squash("pink").sy).toBeLessThan(1);
    expect(soft.squash("pink").sx).toBeGreaterThan(1);
    expect(hard.squash("pink").sy).toBeLessThan(soft.squash("pink").sy);
    wait(hard, 1);
    expect(hard.squash("pink")).toEqual({ sx: 1, sy: 1 });
  });
});

describe("dust, feathers and the Bonk shake", () => {
  const dust = (fx: ReturnType<typeof createEffects>) => fx.particles().filter((p) => p.kind === "dust");
  const feathers = (fx: ReturnType<typeof createEffects>) => fx.particles().filter((p) => p.kind === "feather");

  it("puffs dust at a landing Bird's feet, more for a harder landing", () => {
    const soft = effects();
    const hard = effects();
    const w = world({}, { x: 3, y: 0.8 });
    soft.react([{ kind: "landing", bird: "blue", speed: 2 }], w);
    hard.react([{ kind: "landing", bird: "blue", speed: 8 }], w);
    expect(dust(soft).length).toBeGreaterThan(0);
    expect(dust(hard).length).toBeGreaterThan(dust(soft).length);
    for (const p of dust(hard)) {
      expect(p.x).toBeCloseTo(3, 0);
      expect(p.y).toBeCloseTo(0.8, 0);
    }
  });

  it("lets a few feathers loose when a Bird falls", () => {
    const fx = effects();
    fx.react([{ kind: "fall", bird: "pink" }], world({ x: 5, y: -0.1 }));
    expect(feathers(fx).length).toBeGreaterThanOrEqual(3);
    expect(feathers(fx).length).toBeLessThanOrEqual(8);
  });

  it("lets dust and feathers fade away", () => {
    const fx = effects();
    fx.react([{ kind: "landing", bird: "blue", speed: 8 }, { kind: "fall", bird: "pink" }], world());
    wait(fx, 5);
    expect(fx.particles()).toEqual([]);
  });

  it("shakes the screen a little on a Bonk, settling within a moment", () => {
    const fx = effects();
    expect(fx.shake()).toEqual({ x: 0, y: 0 });
    fx.react([{ kind: "bonk", bird: "pink" }], world());
    let most = 0;
    for (let i = 0; i < 6; i++) {
      wait(fx, 1 / 60);
      most = Math.max(most, Math.hypot(fx.shake().x, fx.shake().y));
    }
    expect(most).toBeGreaterThan(0.5);
    expect(most).toBeLessThan(8);
    wait(fx, 1);
    expect(fx.shake()).toEqual({ x: 0, y: 0 });
  });

  it("with reduced motion asked for, never shakes and puffs fewer particles", () => {
    const calm = effects(true);
    const full = effects();
    const moments = [{ kind: "bonk", bird: "pink" } as const, { kind: "landing", bird: "blue", speed: 8 } as const, { kind: "fall", bird: "pink" } as const];
    calm.react(moments, world());
    full.react(moments, world());
    for (let i = 0; i < 20; i++) {
      wait(calm, 1 / 60);
      expect(calm.shake()).toEqual({ x: 0, y: 0 });
    }
    expect(dust(calm).length).toBeGreaterThan(0);
    expect(dust(calm).length).toBeLessThan(dust(full).length);
    expect(feathers(calm).length).toBeLessThan(feathers(full).length);
  });
});

describe("the Rope's haul glow", () => {
  const hanging = (ropeLength: number) => world({ x: 2, y: 0, grounded: true }, { x: 2.5, y: -ropeLength + 0.2, grounded: false }, { ropeLength });

  it("glows while a hanging Bird is hauled up, through frames between server ticks", () => {
    const fx = effects();
    let length = 4;
    for (let tick = 0; tick < 10; tick++) {
      length -= 0.05;
      // Two frames a tick: the second shows the same Rope length.
      fx.step(1 / 60, hanging(length));
      fx.step(1 / 60, hanging(length));
      if (tick > 2) expect(fx.haulGlow()).toBeGreaterThan(0.5);
    }
  });

  it("glows while a swinging Bird above ground level is hauled up", () => {
    const fx = effects();
    // Pink stands on a ledge 3 m up; blue swings 1 m up on a taut Rope.
    const swinging = (ropeLength: number) => world({ x: 2, y: 3, grounded: true }, { x: 2 + Math.sqrt(ropeLength ** 2 - 4), y: 1, grounded: false }, { ropeLength });
    for (let i = 0; i < 10; i++) fx.step(1 / 60, swinging(4 - i * 0.05));
    expect(fx.haulGlow()).toBeGreaterThan(0.5);
  });

  it("fades once the hauling stops", () => {
    const fx = effects();
    for (let i = 0; i < 10; i++) fx.step(1 / 60, hanging(4 - i * 0.05));
    wait(fx, 1, hanging(3.5));
    expect(fx.haulGlow()).toBe(0);
  });

  it("does not glow when nobody is hanging", () => {
    const fx = effects();
    for (let i = 0; i < 10; i++) fx.step(1 / 60, world({}, {}, { ropeLength: 4 - i * 0.05 }));
    expect(fx.haulGlow()).toBe(0);
  });
});
