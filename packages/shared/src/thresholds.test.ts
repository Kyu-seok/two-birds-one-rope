import { describe, expect, it } from "vitest";
import { PIECES } from "./course.ts";
import { OPENING } from "./opening.ts";
import { thresholdsFor } from "./thresholds.ts";

const named = (name: string) => PIECES.find((p) => p.name === name)!;

describe("the thresholds a Piece must meet for its Tier (ADR 0009)", () => {
  it("asks careful pairs to cross less often, and careless pairs to fail more often, as the Tier rises", () => {
    expect(thresholdsFor(named("small gap"))).toEqual({ fair: 0.8, teeth: 0.5 });
    expect(thresholdsFor(named("ceiling gap"))).toEqual({ fair: 0.6, teeth: 0.7 });
    expect(thresholdsFor(named("ceiling run"))).toEqual({ fair: 0.4, teeth: 0.8 });
  });

  it("asks the Opening to be Fair to nearly everyone, and to punish nothing", () => {
    expect(thresholdsFor(OPENING)).toEqual({ fair: 0.9, teeth: null });
  });
});
