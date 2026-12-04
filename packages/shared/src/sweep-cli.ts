/** `npm run fairness -- "<piece>" --vary <setting> [--from x --to y --step s]`: sweeps one of a Piece's settings. */
import { DEFAULT_SEED, DEFAULT_TRIES } from "./fairness.ts";
import { HUMAN_MODEL } from "./human-model.ts";
import { findCheck } from "./piece-checks.ts";
import { settingOf, sweep, sweepReport } from "./sweep.ts";

const USAGE = 'npm run fairness -- "<piece>" --vary <setting> [--from <value> --to <value>] [--step <value>]';

/** Runs the sweep `args` ask for and prints it; returns the exit code. */
export function sweepCli(args: readonly string[]): number {
  const option = (name: string) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const number = (name: string) => (option(name) === undefined ? undefined : Number(option(name)));
  const [name] = args;
  if (!name || name.startsWith("--")) return fail(`Name a Piece. Usage: ${USAGE}`);
  try {
    const check = findCheck(name);
    const setting = settingOf(check, option("vary"));
    const step = number("step") ?? setting.step;
    const [from, to] = [number("from"), number("to")];
    const values = from !== undefined && to !== undefined && step > 0 ? Array.from({ length: Math.floor((to - from) / step + 1e-9) + 1 }, (_, i) => Math.round((from + i * step) * 1000) / 1000) : undefined;
    const tries = DEFAULT_TRIES;
    const seed = DEFAULT_SEED;
    console.log(`Each value checked as \`npm run fairness\` checks a Piece: ${tries} tries per plan by pairs of Human Models (seed ${seed}),`);
    console.log(`  lag ${HUMAN_MODEL.lagSeconds.join("–")} s, jump peak off by ±${HUMAN_MODEL.voicePeakErrorDb} dB (1 sd). Only the Piece's own setting changes, never PHYSICS.\n`);
    console.log(sweepReport(sweep(check, setting.name, { values, tries, seed })));
    return 0;
  } catch (error) {
    return fail(`${(error as Error).message}\nUsage: ${USAGE}`);
  }
}

function fail(message: string): number {
  console.error(message);
  return 1;
}
