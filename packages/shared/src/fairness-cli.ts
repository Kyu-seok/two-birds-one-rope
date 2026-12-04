/** `npm run fairness`: checks the Pieces with pairs of Human Models (ADR 0009) and prints the report. */
import { DEFAULT_SEED, DEFAULT_TRIES, checkPiece } from "./fairness.ts";
import { fairnessReport } from "./fairness-report.ts";
import { HUMAN_MODEL } from "./human-model.ts";
import { PIECE_CHECKS, ROPE_CHECKS, checkOpening } from "./piece-checks.ts";
import { sweepCli } from "./sweep-cli.ts";

// `npm run fairness -- "<piece>" --vary <setting>` sweeps one setting instead (#24).
if (process.argv.length > 2) process.exit(sweepCli(process.argv.slice(2)));

const tries = DEFAULT_TRIES;
const seed = DEFAULT_SEED;
console.log(`Each Piece played ${tries} times per plan by pairs of Human Models (seed ${seed}):`);
console.log(`  lag ${HUMAN_MODEL.lagSeconds.join("–")} s, jump peak off by ±${HUMAN_MODEL.voicePeakErrorDb} dB (1 sd), reaction ${HUMAN_MODEL.reactionSeconds} s, partner up to ${HUMAN_MODEL.outOfStepSeconds} s out of step.`);
console.log(`  Aim: the Thrust the best plan jumps at. Thrust window: the Thrusts a flawless pair crosses with.\n`);
const results = [...PIECE_CHECKS, ...ROPE_CHECKS].map((c) => checkPiece(c, { tries, seed }));
console.log(fairnessReport(results));
const opening = checkOpening({ tries, seed }, results);
const stretches = opening.stretches.map((r) => `${r.name} ${Math.round(r.fair.rate * 100)}%`).join(", ");
console.log(`\nWhole Opening: ${Math.round(opening.fair * 100)}% Fair, every stretch crossed in turn (${stretches}).`);
