/** `npm run fairness -- "<piece>" --vary <setting> [--from x --to y --step s]`: sweeps one of a Piece's settings. */
import { HUMAN_MODEL } from "./fairness.ts";
import { findCheck, settingsOf, sweep, sweepReport } from "./sweep.ts";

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
    const vary = option("vary");
    const settings = settingsOf(check.piece);
    const setting = settings.find((s) => s.name === vary);
    if (!setting) return fail(`${vary ? `"${check.name}" has no setting "${vary}".` : "Name a setting to vary."} Its settings: ${settings.map((s) => s.name).join(", ")}\nUsage: ${USAGE}`);
    const step = number("step") ?? setting.step;
    const [from, to] = [number("from"), number("to")];
    const values = from !== undefined && to !== undefined && step > 0 ? Array.from({ length: Math.floor((to - from) / step + 1e-9) + 1 }, (_, i) => Math.round((from + i * step) * 1000) / 1000) : undefined;
    const tries = 200;
    const seed = 1;
    console.log(`Each value checked as \`npm run fairness\` checks a Piece: ${tries} tries per plan by pairs of Human Models (seed ${seed}),`);
    console.log(`  lag ${HUMAN_MODEL.lagSeconds.join("–")} s, jump peak off by ±${HUMAN_MODEL.voicePeakErrorDb} dB (1 sd). Only the Piece's own setting changes, never PHYSICS.\n`);
    console.log(sweepReport(sweep(check, setting.name, { values, tries, seed })));
    return 0;
  } catch (error) {
    return fail((error as Error).message);
  }
}

function fail(message: string): number {
  console.error(message);
  return 1;
}
