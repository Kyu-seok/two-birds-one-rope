/** `npm run fairness`: checks the Pieces with pairs of Human Models (ADR 0009) and prints the report. */
import { PIECE_CHECKS, HUMAN_MODEL, checkOpening, checkPiece, fairnessReport } from "./fairness.ts";
import { ROPE_CHECKS } from "./fairness-rope.ts";
import { sweepCli } from "./sweep-cli.ts";

// `npm run fairness -- "<piece>" --vary <setting>` sweeps one setting instead (#24).
if (process.argv.length > 2) process.exit(sweepCli(process.argv.slice(2)));

const tries = 200;
const seed = 1;
console.log(`Each Piece played ${tries} times per plan by pairs of Human Models (seed ${seed}):`);
console.log(`  lag ${HUMAN_MODEL.lagSeconds.join("–")} s, jump peak off by ±${HUMAN_MODEL.voicePeakErrorDb} dB (1 sd), reaction ${HUMAN_MODEL.reactionSeconds} s, partner up to ${HUMAN_MODEL.outOfStepSeconds} s out of step.`);
console.log(`  Aim: the Thrust the best plan jumps at. Thrust window: the Thrusts a flawless pair crosses with.\n`);
const results = [...PIECE_CHECKS, ...ROPE_CHECKS].map((c) => checkPiece(c, { tries, seed }));
console.log(fairnessReport(results));
const opening = checkOpening({ tries, seed }, results);
const stretches = opening.stretches.map((r) => `${r.name} ${Math.round(r.fair.rate * 100)}%`).join(", ");
console.log(`\nWhole Opening: ${Math.round(opening.fair * 100)}% Fair, every stretch crossed in turn (${stretches}).`);
